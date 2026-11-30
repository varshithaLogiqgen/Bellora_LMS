import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();

// ── Shared helpers ────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function orgId(req: Request): string {
  return String(req.params.organizationId);
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  next(error);
}

async function getMembership(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
): Promise<{ id: string; role: string }> {
  const r = await client.query<{ id: string; role: string }>(
    `SELECT m.id, m.role
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1
       AND m.organization_id = $2
       AND m.organization_type = 'institute'
       AND m.status = 'active'
       AND u.status = 'active'
       AND o.type = 'institute'
       AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!r.rows[0]) throw new ApiError(403, "Active Institute membership is required");
  return r.rows[0];
}

async function requireAdmin(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
): Promise<{ id: string }> {
  const m = await getMembership(client, userId, organizationId);
  if (m.role !== "institute_admin") throw new ApiError(403, "Institute Admin access is required");
  return m;
}

async function requireCoordinator(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
): Promise<{ id: string }> {
  const m = await getMembership(client, userId, organizationId);
  if (m.role !== "coordinator" && m.role !== "institute_admin")
    throw new ApiError(403, "Coordinator access is required");
  return m;
}

async function requireCoordinatorForBatch(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
): Promise<{ membershipId: string }> {
  const m = await getMembership(client, userId, organizationId);
  if (m.role === "institute_admin") return { membershipId: m.id };

  if (m.role !== "coordinator") throw new ApiError(403, "Coordinator access is required");

  const assigned = await client.query(
    `SELECT 1 FROM institute_batch_coordinators
     WHERE batch_id = $1 AND coordinator_membership_id = $2`,
    [batchId, m.id],
  );
  if (!assigned.rowCount) throw new ApiError(403, "You are not assigned to this batch");
  return { membershipId: m.id };
}

async function txn<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// ── Auth guard middleware ─────────────────────────────────────────────────────

router.use("/:organizationId", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const uuid = z.string().uuid().safeParse(req.params.organizationId);
  if (!uuid.success) {
    res.status(400).json({ success: false, message: "Invalid institute ID" });
    return;
  }
  next();
});

// ══════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ══════════════════════════════════════════════════════════════════════════════

// GET /:orgId/admin/coordinators — list all coordinators with batch assignments
router.get("/:organizationId/admin/coordinators", async (req, res, next) => {
  try {
    await requireAdmin(pool, req.session.userId!, orgId(req));

    const rows = await pool.query(
      `SELECT
         m.id AS membership_id,
         u.full_name,
         u.email,
         m.status,
         u.status AS account_status,
         COALESCE(
           json_agg(
             json_build_object(
               'batch_id', ib.id,
               'batch_name', ib.name,
               'course_title', ic.title
             )
             ORDER BY ib.name
           ) FILTER (WHERE ib.id IS NOT NULL), '[]'
         ) AS batches
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN institute_batch_coordinators ibc ON ibc.coordinator_membership_id = m.id
       LEFT JOIN institute_batches ib ON ib.id = ibc.batch_id
       LEFT JOIN institute_courses ic ON ic.id = ib.course_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'institute'
         AND m.role = 'coordinator'
       GROUP BY m.id, u.full_name, u.email, m.status, u.status
       ORDER BY lower(u.full_name)`,
      [orgId(req)],
    );

    res.json({ success: true, coordinators: rows.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:orgId/admin/coordinator-batches — assign coordinator to batch
router.post("/:organizationId/admin/coordinator-batches", async (req, res, next) => {
  const schema = z.object({
    coordinatorMembershipId: z.string().uuid(),
    batchId: z.string().uuid(),
  }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "coordinatorMembershipId and batchId are required" });
    return;
  }
  try {
    await txn(async (client) => {
      await requireAdmin(client, req.session.userId!, orgId(req));

      // Verify coordinator membership belongs to this org
      const coord = await client.query(
        `SELECT 1 FROM memberships
         WHERE id = $1 AND organization_id = $2 AND role = 'coordinator' AND status = 'active'`,
        [parsed.data.coordinatorMembershipId, orgId(req)],
      );
      if (!coord.rowCount) throw new ApiError(400, "Active coordinator membership not found in this institute");

      // Verify batch belongs to this org
      const batch = await client.query(
        `SELECT 1 FROM institute_batches WHERE id = $1 AND organization_id = $2`,
        [parsed.data.batchId, orgId(req)],
      );
      if (!batch.rowCount) throw new ApiError(400, "Batch not found in this institute");

      await client.query(
        `INSERT INTO institute_batch_coordinators
           (batch_id, organization_id, coordinator_membership_id, assigned_by_user_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [parsed.data.batchId, orgId(req), parsed.data.coordinatorMembershipId, req.session.userId],
      );
    });
    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// DELETE /:orgId/admin/coordinator-batches/:batchId/:membershipId — remove assignment
router.delete(
  "/:organizationId/admin/coordinator-batches/:batchId/:membershipId",
  async (req, res, next) => {
    try {
      await txn(async (client) => {
        await requireAdmin(client, req.session.userId!, orgId(req));
        await client.query(
          `DELETE FROM institute_batch_coordinators
           WHERE batch_id = $1 AND coordinator_membership_id = $2 AND organization_id = $3`,
          [req.params.batchId, req.params.membershipId, orgId(req)],
        );
      });
      res.json({ success: true });
    } catch (err) {
      sendError(err, res, next);
    }
  },
);

// GET /:orgId/admin/attendance-overview — institute-wide attendance with filters
router.get("/:organizationId/admin/attendance-overview", async (req, res, next) => {
  try {
    await requireAdmin(pool, req.session.userId!, orgId(req));

    const batchId = typeof req.query.batchId === "string" ? req.query.batchId : null;
    const dateFrom = typeof req.query.from === "string" ? req.query.from : null;
    const dateTo = typeof req.query.to === "string" ? req.query.to : null;

    const sessions = await pool.query(
      `SELECT
         s.id, s.title, s.scheduled_at, s.batch_id,
         b.name AS batch_name,
         ic.title AS course_title,
         COUNT(ar.id) FILTER (WHERE ar.status = 'present') AS present_count,
         COUNT(ar.id) FILTER (WHERE ar.status = 'late') AS late_count,
         COUNT(ar.id) FILTER (WHERE ar.status = 'absent') AS absent_count,
         COUNT(ar.id) FILTER (WHERE ar.status = 'excused') AS excused_count,
         COUNT(ar.id) FILTER (WHERE ar.status = 'not_marked') AS not_marked_count,
         COUNT(e.student_membership_id) AS roster_size
       FROM institute_class_sessions s
       JOIN institute_batches b ON b.id = s.batch_id
       JOIN institute_courses ic ON ic.id = b.course_id
       LEFT JOIN institute_attendance_records ar ON ar.session_id = s.id
       LEFT JOIN institute_batch_enrollments e ON e.batch_id = s.batch_id
       WHERE s.organization_id = $1
         AND ($2::uuid IS NULL OR s.batch_id = $2::uuid)
         AND ($3::date IS NULL OR s.scheduled_at::date >= $3::date)
         AND ($4::date IS NULL OR s.scheduled_at::date <= $4::date)
       GROUP BY s.id, s.title, s.scheduled_at, s.batch_id, b.name, ic.title
       ORDER BY s.scheduled_at DESC
       LIMIT 100`,
      [orgId(req), batchId, dateFrom, dateTo],
    );

    const batches = await pool.query(
      `SELECT id, name FROM institute_batches WHERE organization_id = $1 ORDER BY name`,
      [orgId(req)],
    );

    res.json({ success: true, sessions: sessions.rows, batches: batches.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// COORDINATOR ROUTES
// ══════════════════════════════════════════════════════════════════════════════

// GET /:orgId/coordinator/batches — coordinator's assigned batches
router.get("/:organizationId/coordinator/batches", async (req, res, next) => {
  try {
    const m = await requireCoordinator(pool, req.session.userId!, orgId(req));

    let rows;
    if (m.id) {
      const isAdmin = (await getMembership(pool, req.session.userId!, orgId(req))).role === "institute_admin";

      if (isAdmin) {
        rows = await pool.query(
          `SELECT
             b.id, b.name, b.start_date, b.end_date,
             ic.title AS course_title,
             COUNT(DISTINCT e.student_membership_id) AS student_count,
             COUNT(DISTINCT s.id) AS session_count
           FROM institute_batches b
           JOIN institute_courses ic ON ic.id = b.course_id
           LEFT JOIN institute_batch_enrollments e ON e.batch_id = b.id
           LEFT JOIN institute_class_sessions s ON s.batch_id = b.id
           WHERE b.organization_id = $1
           GROUP BY b.id, b.name, b.start_date, b.end_date, ic.title
           ORDER BY b.name`,
          [orgId(req)],
        );
      } else {
        rows = await pool.query(
          `SELECT
             b.id, b.name, b.start_date, b.end_date,
             ic.title AS course_title,
             COUNT(DISTINCT e.student_membership_id) AS student_count,
             COUNT(DISTINCT s.id) AS session_count
           FROM institute_batch_coordinators ibc
           JOIN institute_batches b ON b.id = ibc.batch_id
           JOIN institute_courses ic ON ic.id = b.course_id
           LEFT JOIN institute_batch_enrollments e ON e.batch_id = b.id
           LEFT JOIN institute_class_sessions s ON s.batch_id = b.id
           WHERE ibc.coordinator_membership_id = $1
             AND b.organization_id = $2
           GROUP BY b.id, b.name, b.start_date, b.end_date, ic.title
           ORDER BY b.name`,
          [m.id, orgId(req)],
        );
      }
    }

    res.json({ success: true, batches: rows?.rows ?? [] });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/coordinator/batches/:batchId/sessions — sessions for a batch
router.get("/:organizationId/coordinator/batches/:batchId/sessions", async (req, res, next) => {
  try {
    await requireCoordinatorForBatch(pool, req.session.userId!, orgId(req), req.params.batchId);

    const sessions = await pool.query(
      `SELECT
         s.id, s.title, s.scheduled_at, s.created_at,
         u.full_name AS created_by_name,
         COUNT(ar.id) FILTER (WHERE ar.status != 'not_marked') AS marked_count,
         COUNT(e.student_membership_id) AS roster_size
       FROM institute_class_sessions s
       LEFT JOIN users u ON u.id = s.created_by_user_id
       LEFT JOIN institute_attendance_records ar ON ar.session_id = s.id
       LEFT JOIN institute_batch_enrollments e ON e.batch_id = s.batch_id
       WHERE s.batch_id = $1 AND s.organization_id = $2
       GROUP BY s.id, s.title, s.scheduled_at, s.created_at, u.full_name
       ORDER BY s.scheduled_at DESC`,
      [req.params.batchId, orgId(req)],
    );

    res.json({ success: true, sessions: sessions.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:orgId/coordinator/batches/:batchId/sessions — create a session
router.post("/:organizationId/coordinator/batches/:batchId/sessions", async (req, res, next) => {
  const schema = z.object({
    title: z.string().trim().min(1).max(200),
    scheduledAt: z.string().datetime(),
  }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "title and scheduledAt are required" });
    return;
  }
  try {
    const session = await txn(async (client) => {
      await requireCoordinatorForBatch(client, req.session.userId!, orgId(req), req.params.batchId);
      const r = await client.query<{ id: string }>(
        `INSERT INTO institute_class_sessions
           (batch_id, organization_id, title, scheduled_at, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [req.params.batchId, orgId(req), parsed.data.title, parsed.data.scheduledAt, req.session.userId],
      );
      return r.rows[0];
    });
    res.status(201).json({ success: true, session });
  } catch (err) {
    sendError(err, res, next);
  }
});

// DELETE /:orgId/coordinator/sessions/:sessionId — cancel a class session
router.delete("/:organizationId/coordinator/sessions/:sessionId", async (req, res, next) => {
  try {
    await txn(async (client) => {
      const sRes = await client.query<{
        batch_id: string; title: string; scheduled_at: string;
      }>(
        `SELECT batch_id, title, scheduled_at
         FROM institute_class_sessions
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [req.params.sessionId, orgId(req)],
      );
      if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
      const s = sRes.rows[0];

      await requireCoordinatorForBatch(
        client, req.session.userId!, orgId(req), s.batch_id,
      );

      await client.query(
        `DELETE FROM institute_class_sessions WHERE id = $1 AND organization_id = $2`,
        [req.params.sessionId, orgId(req)],
      );

      await client.query(
        `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
         SELECT $1, u.id, 'institute_class_cancelled', $2::uuid,
                'Class cancelled: ' || $3,
                'The class "' || $3 || '" scheduled for ' ||
                to_char($4::timestamptz AT TIME ZONE 'UTC', 'DD Mon YYYY HH24:MI') ||
                ' has been cancelled.'
         FROM institute_batch_enrollments e
         JOIN memberships m ON m.id = e.student_membership_id
           AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'
         JOIN users u ON u.id = m.user_id AND u.status = 'active'
         WHERE e.batch_id = $5 AND e.organization_id = $1
         ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
        [orgId(req), req.params.sessionId, s.title, s.scheduled_at, s.batch_id],
      );
    });

    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/coordinator/sessions/:sessionId/roster — attendance roster
router.get("/:organizationId/coordinator/sessions/:sessionId/roster", async (req, res, next) => {
  try {
    // Get session and validate it belongs to org
    const sessionRow = await pool.query<{ batch_id: string; title: string; scheduled_at: string }>(
      `SELECT s.batch_id, s.title, s.scheduled_at
       FROM institute_class_sessions s
       WHERE s.id = $1 AND s.organization_id = $2`,
      [req.params.sessionId, orgId(req)],
    );
    if (!sessionRow.rows[0]) throw new ApiError(404, "Session not found");

    await requireCoordinatorForBatch(
      pool, req.session.userId!, orgId(req), sessionRow.rows[0].batch_id,
    );

    const roster = await pool.query(
      `SELECT
         e.student_membership_id AS membership_id,
         u.full_name,
         u.email,
         COALESCE(ar.status, 'not_marked') AS status,
         ar.saved_at,
         ar.id AS record_id
       FROM institute_batch_enrollments e
       JOIN memberships m ON m.id = e.student_membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN institute_attendance_records ar
         ON ar.session_id = $1 AND ar.student_membership_id = e.student_membership_id
       WHERE e.batch_id = $2
       ORDER BY lower(u.full_name)`,
      [req.params.sessionId, sessionRow.rows[0].batch_id],
    );

    const corrections = await pool.query(
      `SELECT
         c.record_id,
         c.old_status, c.new_status, c.reason, c.actor_name, c.corrected_at
       FROM institute_attendance_corrections c
       JOIN institute_attendance_records ar ON ar.id = c.record_id
       WHERE ar.session_id = $1
       ORDER BY c.corrected_at DESC`,
      [req.params.sessionId],
    );

    res.json({
      success: true,
      session: sessionRow.rows[0],
      roster: roster.rows,
      corrections: corrections.rows,
    });
  } catch (err) {
    sendError(err, res, next);
  }
});

const attendanceStatusSchema = z.enum(["present", "late", "absent", "excused", "not_marked"]);

// POST /:orgId/coordinator/sessions/:sessionId/save — save attendance
router.post("/:organizationId/coordinator/sessions/:sessionId/save", async (req, res, next) => {
  const schema = z.object({
    statuses: z.array(z.object({
      membershipId: z.string().uuid(),
      status: attendanceStatusSchema,
      reason: z.string().trim().min(1).max(500).optional(),
    })).min(1).max(500),
  }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid attendance data" });
    return;
  }

  try {
    const actorName = await pool.query<{ full_name: string }>(
      `SELECT full_name FROM users WHERE id = $1`, [req.session.userId],
    );
    const actor = actorName.rows[0]?.full_name ?? "Unknown";

    await txn(async (client) => {
      const sessionRow = await client.query<{ batch_id: string }>(
        `SELECT batch_id FROM institute_class_sessions
         WHERE id = $1 AND organization_id = $2`,
        [req.params.sessionId, orgId(req)],
      );
      if (!sessionRow.rows[0]) throw new ApiError(404, "Session not found");

      await requireCoordinatorForBatch(
        client, req.session.userId!, orgId(req), sessionRow.rows[0].batch_id,
      );

      for (const entry of parsed.data.statuses) {
        // Verify student is enrolled
        const enrolled = await client.query(
          `SELECT 1 FROM institute_batch_enrollments
           WHERE batch_id = $1 AND student_membership_id = $2`,
          [sessionRow.rows[0].batch_id, entry.membershipId],
        );
        if (!enrolled.rowCount) continue;

        // Check for existing record
        const existing = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM institute_attendance_records
           WHERE session_id = $1 AND student_membership_id = $2`,
          [req.params.sessionId, entry.membershipId],
        );

        if (!existing.rows[0]) {
          // No existing record — insert fresh
          await client.query(
            `INSERT INTO institute_attendance_records
               (session_id, organization_id, student_membership_id, status, saved_by_user_id, saved_at)
             VALUES ($1, $2, $3, $4, $5, now())`,
            [req.params.sessionId, orgId(req), entry.membershipId, entry.status, req.session.userId],
          );
        } else if (existing.rows[0].status !== entry.status) {
          const oldStatus = existing.rows[0].status;
          // Changing a previously saved non-default status requires a reason
          if (oldStatus !== "not_marked" && !entry.reason) {
            throw new ApiError(400, `A reason is required to change ${entry.membershipId} from ${oldStatus}`);
          }
          // Record correction if changing from a real status
          if (oldStatus !== "not_marked") {
            await client.query(
              `INSERT INTO institute_attendance_corrections
                 (record_id, old_status, new_status, reason, actor_user_id, actor_name)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [existing.rows[0].id, oldStatus, entry.status, entry.reason ?? "", req.session.userId, actor],
            );
          }
          await client.query(
            `UPDATE institute_attendance_records
             SET status = $1, saved_by_user_id = $2, saved_at = now()
             WHERE id = $3`,
            [entry.status, req.session.userId, existing.rows[0].id],
          );
        }
      }
    });

    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/coordinator/batches/:batchId/progress — learning progress overview
router.get("/:organizationId/coordinator/batches/:batchId/progress", async (req, res, next) => {
  try {
    await requireCoordinatorForBatch(pool, req.session.userId!, orgId(req), req.params.batchId);

    const students = await pool.query(
      `SELECT
         e.student_membership_id AS membership_id,
         u.full_name,
         u.email,
         COUNT(DISTINCT lp.chapter_id) FILTER (WHERE lp.completed_at IS NOT NULL) AS chapters_done,
         COUNT(DISTINCT ch.id) AS chapters_total,
         COUNT(DISTINCT a.id) FILTER (WHERE a.deadline < now() AND sub.id IS NULL) AS overdue_assignments,
         MAX(qr.score) AS latest_quiz_score
       FROM institute_batch_enrollments e
       JOIN memberships m ON m.id = e.student_membership_id
       JOIN users u ON u.id = m.user_id
       JOIN institute_batches b ON b.id = e.batch_id
       LEFT JOIN institute_chapters ch ON ch.course_id = b.course_id AND ch.organization_id = b.organization_id
       LEFT JOIN institute_learning_progress lp
         ON lp.chapter_id = ch.id AND lp.student_membership_id = e.student_membership_id
       LEFT JOIN institute_assignments a
         ON a.batch_id = e.batch_id AND a.organization_id = b.organization_id
       LEFT JOIN institute_assignment_submissions sub
         ON sub.assignment_id = a.id AND sub.student_membership_id = e.student_membership_id
       LEFT JOIN (
         SELECT qa.student_membership_id, qa.batch_id, MAX(qa.score) AS score
         FROM institute_quiz_attempts qa
         WHERE qa.organization_id = $2
         GROUP BY qa.student_membership_id, qa.batch_id
       ) qr ON qr.student_membership_id = e.student_membership_id AND qr.batch_id = e.batch_id
       WHERE e.batch_id = $1
       GROUP BY e.student_membership_id, u.full_name, u.email
       ORDER BY lower(u.full_name)`,
      [req.params.batchId, orgId(req)],
    );

    res.json({ success: true, students: students.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/coordinator/batches/:batchId/notes — follow-up notes for batch
router.get("/:organizationId/coordinator/batches/:batchId/notes", async (req, res, next) => {
  try {
    await requireCoordinatorForBatch(pool, req.session.userId!, orgId(req), req.params.batchId);

    const statusFilter = req.query.status === "resolved" ? "resolved" : req.query.status === "all" ? null : "open";

    const notes = await pool.query(
      `SELECT
         n.id, n.content, n.note_status, n.created_at, n.updated_at,
         n.student_membership_id,
         su.full_name AS student_name,
         au.full_name AS author_name
       FROM institute_coordinator_notes n
       JOIN memberships sm ON sm.id = n.student_membership_id
       JOIN users su ON su.id = sm.user_id
       JOIN memberships am ON am.id = n.created_by_membership_id
       JOIN users au ON au.id = am.user_id
       WHERE n.batch_id = $1 AND n.organization_id = $2
         AND ($3::text IS NULL OR n.note_status = $3)
       ORDER BY n.created_at DESC`,
      [req.params.batchId, orgId(req), statusFilter],
    );

    res.json({ success: true, notes: notes.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:orgId/coordinator/batches/:batchId/notes — create follow-up note
router.post("/:organizationId/coordinator/batches/:batchId/notes", async (req, res, next) => {
  const schema = z.object({
    studentMembershipId: z.string().uuid(),
    content: z.string().trim().min(1).max(2000),
  }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "studentMembershipId and content are required" });
    return;
  }
  try {
    const note = await txn(async (client) => {
      const { membershipId } = await requireCoordinatorForBatch(
        client, req.session.userId!, orgId(req), req.params.batchId,
      );
      // Verify student is enrolled
      const enrolled = await client.query(
        `SELECT 1 FROM institute_batch_enrollments
         WHERE batch_id = $1 AND student_membership_id = $2`,
        [req.params.batchId, parsed.data.studentMembershipId],
      );
      if (!enrolled.rowCount) throw new ApiError(400, "Student is not enrolled in this batch");

      const r = await client.query<{ id: string }>(
        `INSERT INTO institute_coordinator_notes
           (organization_id, batch_id, student_membership_id, created_by_membership_id, content)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [orgId(req), req.params.batchId, parsed.data.studentMembershipId, membershipId, parsed.data.content],
      );
      return r.rows[0];
    });
    res.status(201).json({ success: true, note });
  } catch (err) {
    sendError(err, res, next);
  }
});

// PATCH /:orgId/coordinator/notes/:noteId — update note status/content
router.patch("/:organizationId/coordinator/notes/:noteId", async (req, res, next) => {
  const schema = z.object({
    noteStatus: z.enum(["open", "resolved"]).optional(),
    content: z.string().trim().min(1).max(2000).optional(),
  }).strict();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.noteStatus && !parsed.data.content)) {
    res.status(400).json({ success: false, message: "Provide noteStatus or content to update" });
    return;
  }
  try {
    await txn(async (client) => {
      const note = await client.query<{ batch_id: string; created_by_membership_id: string }>(
        `SELECT batch_id, created_by_membership_id
         FROM institute_coordinator_notes
         WHERE id = $1 AND organization_id = $2`,
        [req.params.noteId, orgId(req)],
      );
      if (!note.rows[0]) throw new ApiError(404, "Note not found");

      await requireCoordinatorForBatch(
        client, req.session.userId!, orgId(req), note.rows[0].batch_id,
      );

      await client.query(
        `UPDATE institute_coordinator_notes
         SET note_status = COALESCE($1, note_status),
             content = COALESCE($2, content),
             updated_at = now()
         WHERE id = $3`,
        [parsed.data.noteStatus ?? null, parsed.data.content ?? null, req.params.noteId],
      );
    });
    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/coordinator/batches/:batchId/followup-flags — absent/overdue flags
router.get("/:organizationId/coordinator/batches/:batchId/followup-flags", async (req, res, next) => {
  try {
    await requireCoordinatorForBatch(pool, req.session.userId!, orgId(req), req.params.batchId);

    const absenceFlags = await pool.query(
      `WITH recent_sessions AS (
         SELECT id FROM institute_class_sessions
         WHERE batch_id = $1 AND organization_id = $2
         ORDER BY scheduled_at DESC LIMIT 3
       ),
       absence_counts AS (
         SELECT
           ar.student_membership_id,
           COUNT(*) FILTER (WHERE ar.status = 'absent') AS absent_in_last_3
         FROM institute_attendance_records ar
         WHERE ar.session_id IN (SELECT id FROM recent_sessions)
         GROUP BY ar.student_membership_id
       )
       SELECT
         e.student_membership_id AS membership_id,
         u.full_name,
         u.email,
         COALESCE(ac.absent_in_last_3, 0) AS absent_in_last_3,
         (SELECT COUNT(*) FROM recent_sessions) AS sessions_checked
       FROM institute_batch_enrollments e
       JOIN memberships m ON m.id = e.student_membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN absence_counts ac ON ac.student_membership_id = e.student_membership_id
       WHERE e.batch_id = $1
         AND COALESCE(ac.absent_in_last_3, 0) >= 2
       ORDER BY ac.absent_in_last_3 DESC, lower(u.full_name)`,
      [req.params.batchId, orgId(req)],
    );

    const overdueFlags = await pool.query(
      `SELECT
         e.student_membership_id AS membership_id,
         u.full_name,
         u.email,
         COUNT(a.id) AS overdue_count,
         json_agg(json_build_object('title', a.title, 'deadline', a.deadline) ORDER BY a.deadline) AS overdue_assignments
       FROM institute_batch_enrollments e
       JOIN memberships m ON m.id = e.student_membership_id
       JOIN users u ON u.id = m.user_id
       JOIN institute_assignments a ON a.batch_id = e.batch_id AND a.organization_id = $2
       LEFT JOIN institute_assignment_submissions sub
         ON sub.assignment_id = a.id AND sub.student_membership_id = e.student_membership_id
       WHERE e.batch_id = $1
         AND a.deadline < now()
         AND sub.id IS NULL
       GROUP BY e.student_membership_id, u.full_name, u.email
       HAVING COUNT(a.id) > 0
       ORDER BY COUNT(a.id) DESC, lower(u.full_name)`,
      [req.params.batchId, orgId(req)],
    );

    res.json({
      success: true,
      absenceFlags: absenceFlags.rows,
      overdueFlags: overdueFlags.rows,
    });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT ROUTES
// ══════════════════════════════════════════════════════════════════════════════

// GET /:orgId/student/attendance — student's own class attendance
router.get("/:organizationId/student/attendance", async (req, res, next) => {
  try {
    const m = await getMembership(pool, req.session.userId!, orgId(req));
    if (m.role !== "student") throw new ApiError(403, "Student access is required");

    const records = await pool.query(
      `SELECT
         ar.status,
         ar.saved_at,
         s.title AS session_title,
         s.scheduled_at,
         b.name AS batch_name,
         ic.title AS course_title
       FROM institute_attendance_records ar
       JOIN institute_class_sessions s ON s.id = ar.session_id
       JOIN institute_batches b ON b.id = s.batch_id
       JOIN institute_courses ic ON ic.id = b.course_id
       WHERE ar.student_membership_id = $1
         AND ar.organization_id = $2
       ORDER BY s.scheduled_at DESC
       LIMIT 100`,
      [m.id, orgId(req)],
    );

    const summary = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'present') AS present,
         COUNT(*) FILTER (WHERE status = 'late') AS late,
         COUNT(*) FILTER (WHERE status = 'absent') AS absent,
         COUNT(*) FILTER (WHERE status = 'excused') AS excused,
         COUNT(*) FILTER (WHERE status = 'not_marked') AS not_marked,
         COUNT(*) AS total
       FROM institute_attendance_records
       WHERE student_membership_id = $1 AND organization_id = $2`,
      [m.id, orgId(req)],
    );

    res.json({ success: true, records: records.rows, summary: summary.rows[0] });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:orgId/student/login-streak — login day calendar data
router.get("/:organizationId/student/login-streak", async (req, res, next) => {
  try {
    const m = await getMembership(pool, req.session.userId!, orgId(req));
    if (m.role !== "student") throw new ApiError(403, "Student access is required");

    const days = await pool.query(
      `SELECT login_date::text, first_login_at
       FROM student_login_days
       WHERE membership_id = $1
       ORDER BY login_date DESC
       LIMIT 365`,
      [m.id],
    );

    const total = days.rows.length;

    res.json({ success: true, days: days.rows, totalDays: total });
  } catch (err) {
    sendError(err, res, next);
  }
});

export default router;
