import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import pg from "pg";
import { pool } from "./db.js";

type PoolClient = pg.PoolClient;

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();

// ── Helpers ──────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function sendError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ApiError) res.status(err.status).json({ success: false, message: err.message });
  else next(err);
}

function requireAuth(req: Request): string {
  const userId = req.session?.userId;
  if (!userId) throw new ApiError(401, "Please sign in");
  return userId;
}

const uuidSchema = z.string().uuid();

function parseOrgId(req: Request): string {
  const r = uuidSchema.safeParse(req.params.organizationId);
  if (!r.success) throw new ApiError(400, "Invalid organization ID");
  return r.data;
}

function parseId(val: string | string[], label: string): string {
  const r = uuidSchema.safeParse(Array.isArray(val) ? val[0] : val);
  if (!r.success) throw new ApiError(400, `Invalid ${label}`);
  return r.data;
}

async function getMembership(userId: string, orgId: string): Promise<{ id: string; role: string } | null> {
  const r = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role FROM memberships m
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.status = 'active'`,
    [userId, orgId],
  );
  return r.rows[0] ?? null;
}

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "student") throw new ApiError(403, "Active Institute Student access is required");
  return m.id;
}

async function requireTeacher(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "teacher") throw new ApiError(403, "Active Institute Teacher access is required");
  return m.id;
}

function validateZoomUrl(raw: string): string {
  const trimmed = raw.trim();
  let url: URL;
  try { url = new URL(trimmed); } catch {
    throw new ApiError(400, "Zoom URL must be a valid HTTPS URL (e.g. https://zoom.us/j/...)");
  }
  if (url.protocol !== "https:") throw new ApiError(400, "Zoom URL must use HTTPS");
  const h = url.hostname.toLowerCase();
  if (!/^([\w-]+\.)?zoom\.us$|^([\w-]+\.)?zoomgov\.com$/.test(h)) {
    throw new ApiError(400, "Zoom URL must be from zoom.us or zoomgov.com. Paste the participant join link.");
  }
  if (!url.pathname.startsWith("/j/")) {
    throw new ApiError(
      400,
      "Must be a participant join link (URL path must start with /j/). Host start links (/s/, /start/) are not accepted. " +
      "In Zoom: schedule the meeting, then copy the 'Join URL'.",
    );
  }
  return trimmed;
}


async function checkOverlap(
  client: PoolClient,
  studentMembershipId: string,
  teacherMembershipId: string,
  time: Date,
  durationMinutes: number,
  excludeSessionId?: string,
): Promise<void> {
  const end = new Date(time.getTime() + durationMinutes * 60_000);
  const r = await client.query<{ id: string; topic: string }>(
    `SELECT id, topic FROM institute_mentoring_sessions
     WHERE status = 'confirmed'
       AND ($1::uuid IS NULL OR id != $1)
       AND (student_membership_id = $2 OR teacher_membership_id = $3)
       AND confirmed_time < $5::timestamptz
       AND confirmed_time + (duration_minutes || ' minutes')::interval > $4::timestamptz
     FOR UPDATE`,
    [excludeSessionId ?? null, studentMembershipId, teacherMembershipId, time.toISOString(), end.toISOString()],
  );
  if (r.rows[0]) {
    throw new ApiError(409, `This time is already booked ("${r.rows[0].topic}"). Choose another time.`);
  }
}

async function notify(
  client: PoolClient,
  orgId: string,
  recipientMembershipId: string,
  kind: string,
  sessionId: string,
  title: string,
  message: string,
): Promise<void> {
  await client.query(
    `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
     SELECT $1, m.user_id, $2, $3::uuid, $4, $5
     FROM memberships m WHERE m.id = $6 AND m.status = 'active'
     ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
    [orgId, kind, sessionId, title, message, recipientMembershipId],
  );
}

// Standalone notification — creates its own client (use outside transactions)
async function notifyAsync(
  orgId: string,
  recipientMembershipId: string,
  kind: string,
  sessionId: string,
  title: string,
  message: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
     SELECT $1, m.user_id, $2, $3::uuid, $4, $5
     FROM memberships m WHERE m.id = $6 AND m.status = 'active'
     ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
    [orgId, kind, sessionId, title, message, recipientMembershipId],
  );
}

const SESSION_SELECT = `
  SELECT
    s.id, s.topic, s.notes, s.status,
    s.requested_time, s.proposed_time, s.confirmed_time, s.duration_minutes,
    s.decline_note, s.cancel_note,
    s.batch_id, s.student_membership_id, s.teacher_membership_id,
    b.name   AS batch_name,
    c.title  AS course_name,
    su.full_name AS student_name,
    tu.full_name AS teacher_name,
    s.created_at, s.updated_at,
    CASE WHEN s.status = 'confirmed' THEN s.zoom_join_url ELSE NULL END AS zoom_join_url
  FROM institute_mentoring_sessions s
  JOIN memberships sm ON sm.id = s.student_membership_id
  JOIN users su       ON su.id = sm.user_id
  JOIN memberships tm ON tm.id = s.teacher_membership_id
  JOIN users tu       ON tu.id = tm.user_id
  LEFT JOIN institute_batches b
    ON b.id = s.batch_id AND b.organization_id = s.organization_id
  LEFT JOIN institute_courses c
    ON c.id = s.course_id AND c.organization_id = s.organization_id
`;

// ── GET /:organizationId/my-contexts — batches + teachers for the student ────

router.get("/:organizationId/my-contexts", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const studentMembershipId = await requireStudent(userId, orgId);

    const r = await pool.query<{
      batch_id: string; batch_name: string;
      course_id: string; course_name: string;
      teacher_membership_id: string; teacher_name: string;
    }>(
      `SELECT
         b.id    AS batch_id,
         b.name  AS batch_name,
         c.id    AS course_id,
         c.title AS course_name,
         bt.teacher_membership_id,
         u.full_name AS teacher_name
       FROM institute_batch_enrollments e
       JOIN institute_batches b
         ON b.id = e.batch_id AND b.organization_id = e.organization_id
       JOIN institute_courses c
         ON c.id = b.course_id AND c.organization_id = b.organization_id
       LEFT JOIN institute_batch_teachers bt
         ON bt.batch_id = b.id AND bt.organization_id = b.organization_id
       LEFT JOIN memberships m
         ON m.id = bt.teacher_membership_id AND m.organization_id = b.organization_id
            AND m.organization_type = 'institute' AND m.status = 'active'
       LEFT JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE e.student_membership_id = $1 AND e.organization_id = $2
       ORDER BY b.name, u.full_name`,
      [studentMembershipId, orgId],
    );

    const batchMap = new Map<string, {
      batch_id: string; batch_name: string;
      course_id: string; course_name: string;
      teachers: { membership_id: string; name: string }[];
    }>();

    for (const row of r.rows) {
      if (!batchMap.has(row.batch_id)) {
        batchMap.set(row.batch_id, {
          batch_id: row.batch_id,
          batch_name: row.batch_name,
          course_id: row.course_id,
          course_name: row.course_name,
          teachers: [],
        });
      }
      if (row.teacher_membership_id) {
        batchMap.get(row.batch_id)!.teachers.push({
          membership_id: row.teacher_membership_id,
          name: row.teacher_name,
        });
      }
    }

    res.json({ success: true, contexts: Array.from(batchMap.values()) });
  } catch (err) { sendError(err, res, next); }
});

// ── POST /:organizationId/sessions — student creates a session request ────────

const createSchema = z.object({
  batchId:            z.string().uuid(),
  teacherMembershipId: z.string().uuid(),
  topic:              z.string().trim().min(1, "Topic is required").max(300),
  notes:              z.string().trim().max(2000).optional(),
  requestedTime:      z.string().datetime({ message: "Invalid date/time — use ISO 8601 format" }),
}).strict();

router.post("/:organizationId/sessions", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const studentMembershipId = await requireStudent(userId, orgId);

    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { batchId, teacherMembershipId, topic, notes, requestedTime } = parsed.data;

    if (new Date(requestedTime) <= new Date()) {
      res.status(400).json({ success: false, message: "Requested time must be in the future" });
      return;
    }

    // Verify student is enrolled in this batch
    const enrolled = await pool.query(
      `SELECT 1 FROM institute_batch_enrollments
       WHERE student_membership_id = $1 AND batch_id = $2 AND organization_id = $3`,
      [studentMembershipId, batchId, orgId],
    );
    if (!enrolled.rows[0]) throw new ApiError(403, "You are not enrolled in this batch");

    // Verify teacher is assigned to this batch
    const assigned = await pool.query(
      `SELECT 1 FROM institute_batch_teachers
       WHERE batch_id = $1 AND organization_id = $2 AND teacher_membership_id = $3`,
      [batchId, orgId, teacherMembershipId],
    );
    if (!assigned.rows[0]) throw new ApiError(403, "This teacher is not assigned to the selected batch");

    // Prevent duplicate active requests for same student+teacher
    const dup = await pool.query<{ id: string }>(
      `SELECT id FROM institute_mentoring_sessions
       WHERE organization_id = $1 AND student_membership_id = $2
         AND teacher_membership_id = $3
         AND status IN ('pending', 'new_time_proposed')`,
      [orgId, studentMembershipId, teacherMembershipId],
    );
    if (dup.rows[0]) {
      res.status(409).json({
        success: false,
        message: "You already have a pending request with this teacher. Wait for them to respond before sending another.",
      });
      return;
    }

    const batchRes = await pool.query<{ course_id: string }>(
      `SELECT course_id FROM institute_batches WHERE id = $1 AND organization_id = $2`,
      [batchId, orgId],
    );

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO institute_mentoring_sessions
         (organization_id, student_membership_id, teacher_membership_id,
          batch_id, course_id, topic, notes, requested_time, duration_minutes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, 15, 'pending')
       RETURNING id`,
      [
        orgId, studentMembershipId, teacherMembershipId,
        batchId, batchRes.rows[0]?.course_id ?? null,
        topic, notes ?? null, requestedTime,
      ],
    );
    const sessionId = inserted.rows[0]!.id;

    await notifyAsync(
      orgId, teacherMembershipId,
      "institute_mentoring_requested", sessionId,
      "New mentoring request",
      `A student has requested a 1:1 session on "${topic}".`,
    ).catch(() => {});

    res.status(201).json({ success: true, id: sessionId });
  } catch (err) { sendError(err, res, next); }
});

// ── GET /:organizationId/sessions — list sessions for the acting user ─────────

router.get("/:organizationId/sessions", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);

    const m = await getMembership(userId, orgId);
    if (!m) throw new ApiError(403, "Active Institute membership required");

    const col = m.role === "teacher" ? "s.teacher_membership_id" : "s.student_membership_id";

    const r = await pool.query(
      `${SESSION_SELECT}
       WHERE s.organization_id = $1 AND ${col} = $2
       ORDER BY
         CASE s.status
           WHEN 'pending'           THEN 1
           WHEN 'new_time_proposed' THEN 2
           WHEN 'confirmed'         THEN 3
           ELSE 4
         END,
         COALESCE(s.confirmed_time, s.requested_time) ASC`,
      [orgId, m.id],
    );

    res.json({ success: true, sessions: r.rows });
  } catch (err) { sendError(err, res, next); }
});

// ── GET /:organizationId/sessions/:sessionId — session detail (participants only)

router.get("/:organizationId/sessions/:sessionId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");

    const m = await getMembership(userId, orgId);
    if (!m) throw new ApiError(403, "Active Institute membership required");

    const r = await pool.query(
      `${SESSION_SELECT}
       WHERE s.id = $1 AND s.organization_id = $2
         AND (s.student_membership_id = $3 OR s.teacher_membership_id = $3)`,
      [sessionId, orgId, m.id],
    );
    if (!r.rows[0]) throw new ApiError(404, "Session not found");
    res.json({ success: true, session: r.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/confirm — teacher confirms the requested time ────────────────────

const confirmSchema = z.object({ zoomUrl: z.string().min(1, "Zoom URL is required") }).strict();

router.patch("/:organizationId/sessions/:sessionId/confirm", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const teacherMembershipId = await requireTeacher(userId, orgId);

    const parsed = confirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const zoomUrl = validateZoomUrl(parsed.data.zoomUrl);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const sRes = await client.query<{
        status: string; student_membership_id: string;
        requested_time: string; duration_minutes: number; topic: string;
      }>(
        `SELECT status, student_membership_id, requested_time, duration_minutes, topic
         FROM institute_mentoring_sessions
         WHERE id = $1 AND organization_id = $2 AND teacher_membership_id = $3
         FOR UPDATE`,
        [sessionId, orgId, teacherMembershipId],
      );
      if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
      const s = sRes.rows[0];
      if (s.status !== "pending") {
        throw new ApiError(409, s.status === "confirmed"
          ? "Session is already confirmed"
          : "Session cannot be confirmed in its current state");
      }

      await checkOverlap(
        client, s.student_membership_id, teacherMembershipId,
        new Date(s.requested_time), s.duration_minutes, sessionId,
      );

      await client.query(
        `UPDATE institute_mentoring_sessions
         SET status = 'confirmed', confirmed_time = requested_time,
             zoom_join_url = $1, updated_at = now()
         WHERE id = $2`,
        [zoomUrl, sessionId],
      );

      await notify(
        client, orgId, s.student_membership_id,
        "institute_mentoring_confirmed", sessionId,
        "Session confirmed!",
        `Your 1:1 session on "${s.topic}" has been confirmed.`,
      );

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/propose-time — teacher proposes a different time ─────────────────

const proposeTimeSchema = z.object({
  proposedTime: z.string().datetime({ message: "Invalid date/time" }),
  zoomUrl:      z.string().min(1, "Zoom URL is required"),
}).strict();

router.patch("/:organizationId/sessions/:sessionId/propose-time", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const teacherMembershipId = await requireTeacher(userId, orgId);

    const parsed = proposeTimeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const zoomUrl = validateZoomUrl(parsed.data.zoomUrl);
    const proposedTime = new Date(parsed.data.proposedTime);
    if (proposedTime <= new Date()) {
      res.status(400).json({ success: false, message: "Proposed time must be in the future" });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const sRes = await client.query<{
        status: string; student_membership_id: string; duration_minutes: number; topic: string;
      }>(
        `SELECT status, student_membership_id, duration_minutes, topic
         FROM institute_mentoring_sessions
         WHERE id = $1 AND organization_id = $2 AND teacher_membership_id = $3
         FOR UPDATE`,
        [sessionId, orgId, teacherMembershipId],
      );
      if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
      const s = sRes.rows[0];
      if (s.status !== "pending") {
        throw new ApiError(409, "A new time can only be proposed for pending requests");
      }

      await checkOverlap(
        client, s.student_membership_id, teacherMembershipId,
        proposedTime, s.duration_minutes, sessionId,
      );

      await client.query(
        `UPDATE institute_mentoring_sessions
         SET status = 'new_time_proposed', proposed_time = $1,
             zoom_join_url = $2, updated_at = now()
         WHERE id = $3`,
        [proposedTime.toISOString(), zoomUrl, sessionId],
      );

      await notify(
        client, orgId, s.student_membership_id,
        "institute_mentoring_time_proposed", sessionId,
        "New time proposed",
        `Your teacher has proposed a different time for "${s.topic}". Accept or decline in Mentoring.`,
      );

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/accept-time — student accepts the proposed time ──────────────────

router.patch("/:organizationId/sessions/:sessionId/accept-time", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const studentMembershipId = await requireStudent(userId, orgId);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const sRes = await client.query<{
        status: string; teacher_membership_id: string;
        proposed_time: string; duration_minutes: number; topic: string;
        zoom_join_url: string;
      }>(
        `SELECT status, teacher_membership_id, proposed_time, duration_minutes, topic, zoom_join_url
         FROM institute_mentoring_sessions
         WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3
         FOR UPDATE`,
        [sessionId, orgId, studentMembershipId],
      );
      if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
      const s = sRes.rows[0];
      if (s.status !== "new_time_proposed") {
        throw new ApiError(409, "There is no proposed time to accept");
      }
      if (!s.proposed_time) throw new ApiError(409, "Proposed time is missing");

      await checkOverlap(
        client, studentMembershipId, s.teacher_membership_id,
        new Date(s.proposed_time), s.duration_minutes, sessionId,
      );

      await client.query(
        `UPDATE institute_mentoring_sessions
         SET status = 'confirmed', confirmed_time = proposed_time, updated_at = now()
         WHERE id = $1`,
        [sessionId],
      );

      await notify(
        client, orgId, s.teacher_membership_id,
        "institute_mentoring_time_accepted", sessionId,
        "Student accepted new time",
        `The student accepted the proposed time for "${s.topic}". Session is now confirmed.`,
      );

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/decline-time — student declines the proposed time ────────────────

router.patch("/:organizationId/sessions/:sessionId/decline-time", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const studentMembershipId = await requireStudent(userId, orgId);

    const sRes = await pool.query<{
      status: string; teacher_membership_id: string; topic: string;
    }>(
      `SELECT status, teacher_membership_id, topic
       FROM institute_mentoring_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [sessionId, orgId, studentMembershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status !== "new_time_proposed") {
      throw new ApiError(409, "There is no proposed time to decline");
    }

    await pool.query(
      `UPDATE institute_mentoring_sessions
       SET status = 'declined', updated_at = now()
       WHERE id = $1`,
      [sessionId],
    );

    await notifyAsync(
      orgId, sRes.rows[0].teacher_membership_id,
      "institute_mentoring_time_declined", sessionId,
      "Student declined proposed time",
      `The student declined the proposed time for "${sRes.rows[0].topic}".`,
    ).catch(() => {});

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/decline — teacher declines the original request ──────────────────

const declineSchema = z.object({
  note: z.string().trim().max(1000).optional(),
}).strict();

router.patch("/:organizationId/sessions/:sessionId/decline", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const teacherMembershipId = await requireTeacher(userId, orgId);

    const parsed = declineSchema.safeParse(req.body);
    const note = parsed.success ? (parsed.data.note ?? null) : null;

    const sRes = await pool.query<{
      status: string; student_membership_id: string; topic: string;
    }>(
      `SELECT status, student_membership_id, topic
       FROM institute_mentoring_sessions
       WHERE id = $1 AND organization_id = $2 AND teacher_membership_id = $3`,
      [sessionId, orgId, teacherMembershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status !== "pending") {
      throw new ApiError(409, "Only pending requests can be declined");
    }

    await pool.query(
      `UPDATE institute_mentoring_sessions
       SET status = 'declined', decline_note = $1, updated_at = now()
       WHERE id = $2`,
      [note, sessionId],
    );

    await notifyAsync(
      orgId, sRes.rows[0].student_membership_id,
      "institute_mentoring_declined", sessionId,
      "Session request declined",
      `Your mentoring request for "${sRes.rows[0].topic}" was declined.`,
    ).catch(() => {});

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/cancel — student or teacher cancels a confirmed session ───────────

const cancelSchema = z.object({
  note: z.string().trim().max(1000).optional(),
}).strict();

router.patch("/:organizationId/sessions/:sessionId/cancel", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");

    const m = await getMembership(userId, orgId);
    if (!m || (m.role !== "student" && m.role !== "teacher")) {
      throw new ApiError(403, "Active Institute membership required");
    }

    const parsed = cancelSchema.safeParse(req.body);
    const note = parsed.success ? (parsed.data.note ?? null) : null;

    const col = m.role === "teacher" ? "teacher_membership_id" : "student_membership_id";
    const sRes = await pool.query<{
      status: string; student_membership_id: string; teacher_membership_id: string; topic: string;
    }>(
      `SELECT status, student_membership_id, teacher_membership_id, topic
       FROM institute_mentoring_sessions
       WHERE id = $1 AND organization_id = $2 AND ${col} = $3`,
      [sessionId, orgId, m.id],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    const s = sRes.rows[0];
    if (s.status !== "confirmed" && s.status !== "pending") {
      throw new ApiError(409, "Only pending or confirmed sessions can be cancelled");
    }

    await pool.query(
      `UPDATE institute_mentoring_sessions
       SET status = 'cancelled', cancel_note = $1, updated_at = now()
       WHERE id = $2`,
      [note, sessionId],
    );

    const recipientId = m.role === "teacher" ? s.student_membership_id : s.teacher_membership_id;
    const byWhom = m.role === "teacher" ? "Your teacher" : "The student";

    await notifyAsync(
      orgId, recipientId,
      "institute_mentoring_cancelled", sessionId,
      "Session cancelled",
      `${byWhom} cancelled the mentoring session on "${s.topic}".`,
    ).catch(() => {});

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── PATCH …/complete — teacher marks a confirmed session as completed ─────────

router.patch("/:organizationId/sessions/:sessionId/complete", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const teacherMembershipId = await requireTeacher(userId, orgId);

    const sRes = await pool.query<{
      status: string; student_membership_id: string; topic: string;
    }>(
      `SELECT status, student_membership_id, topic
       FROM institute_mentoring_sessions
       WHERE id = $1 AND organization_id = $2 AND teacher_membership_id = $3`,
      [sessionId, orgId, teacherMembershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status !== "confirmed") {
      throw new ApiError(409, "Only confirmed sessions can be marked as completed");
    }

    await pool.query(
      `UPDATE institute_mentoring_sessions
       SET status = 'completed', updated_at = now()
       WHERE id = $1`,
      [sessionId],
    );

    await notifyAsync(
      orgId, sRes.rows[0].student_membership_id,
      "institute_mentoring_completed", sessionId,
      "Session completed",
      `Your mentoring session on "${sRes.rows[0].topic}" has been marked completed.`,
    ).catch(() => {});

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

export default router;
