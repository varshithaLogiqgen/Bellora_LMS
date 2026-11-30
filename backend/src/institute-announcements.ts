import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import pg from "pg";
import { pool } from "./db.js";

type PoolClient = pg.PoolClient;

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function sendError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ApiError) res.status(err.status).json({ success: false, message: err.message });
  else if (err instanceof z.ZodError) res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid request" });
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

function parseId(val: string | undefined, label: string): string {
  const r = uuidSchema.safeParse(val);
  if (!r.success) throw new ApiError(400, `Invalid ${label}`);
  return r.data;
}

async function getMembership(userId: string, orgId: string) {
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

async function requireAdminOrTeacher(
  userId: string,
  orgId: string,
): Promise<{ membershipId: string; role: string }> {
  const m = await getMembership(userId, orgId);
  if (!m || (m.role !== "institute_admin" && m.role !== "teacher")) {
    throw new ApiError(403, "Institute Admin or Teacher access required");
  }
  return { membershipId: m.id, role: m.role };
}

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "student") throw new ApiError(403, "Active Institute Student access required");
  return m.id;
}

/** Returns true if the student is eligible to see this announcement. */
async function isStudentEligible(
  announcementId: string,
  studentMembershipId: string,
  orgId: string,
): Promise<boolean> {
  const r = await pool.query<{ audience_type: string; status: string }>(
    `SELECT audience_type, status FROM public.institute_announcements
     WHERE id = $1 AND organization_id = $2`,
    [announcementId, orgId],
  );
  const ann = r.rows[0];
  if (!ann || ann.status !== "published") return false;
  if (ann.audience_type === "all") return true;

  const batchCheck = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM public.institute_announcement_batches iab
       JOIN public.institute_batch_enrollments ibe
         ON ibe.batch_id = iab.batch_id AND ibe.organization_id = iab.organization_id
       WHERE iab.announcement_id = $1
         AND ibe.student_membership_id = $2
     ) AS exists`,
    [announcementId, studentMembershipId],
  );
  return batchCheck.rows[0]?.exists ?? false;
}

/** Notify all eligible students (idempotent via ON CONFLICT). */
async function notifyEligibleStudents(
  client: PoolClient,
  announcementId: string,
  orgId: string,
  audienceType: string,
  batchIds: string[],
  title: string,
): Promise<void> {
  if (audienceType === "all") {
    await client.query(
      `INSERT INTO public.notifications
         (organization_id, recipient_user_id, kind, subject_id, title, message)
       SELECT m.organization_id, m.user_id, 'institute_announcement', $1::uuid,
              $2, $2
       FROM public.memberships m
       JOIN public.users u ON u.id = m.user_id AND u.status = 'active'
       WHERE m.organization_id = $3
         AND m.organization_type = 'institute'
         AND m.role = 'student'
         AND m.status = 'active'
       ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
      [announcementId, title, orgId],
    );
  } else {
    for (const batchId of batchIds) {
      await client.query(
        `INSERT INTO public.notifications
           (organization_id, recipient_user_id, kind, subject_id, title, message)
         SELECT ibe.organization_id, u.id, 'institute_announcement', $1::uuid, $2, $2
         FROM public.institute_batch_enrollments ibe
         JOIN public.memberships m ON m.id = ibe.student_membership_id
           AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'
         JOIN public.users u ON u.id = m.user_id AND u.status = 'active'
         WHERE ibe.organization_id = $3 AND ibe.batch_id = $4
         ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
        [announcementId, title, orgId, batchId],
      );
    }
  }
}

// ── Zod schemas ───────────────────────────────────────────────────────────────

const writeSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  message: z.string().trim().min(1, "Message is required").max(10000),
  audience_type: z.enum(["all", "selected_batches"]),
  batch_ids: z.array(z.string().uuid()).max(100).default([]),
  is_important: z.boolean().default(false),
});

const editSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  message: z.string().trim().min(1).max(10000).optional(),
  is_important: z.boolean().optional(),
  notify_update: z.boolean().default(false),
}).strict();

// ═══════════════════════════════════════════════════════════════════════════════
// AUTHOR ROUTES (admin + teacher)
// ═══════════════════════════════════════════════════════════════════════════════

/** GET /:orgId/author/batches — available batches for targeting */
router.get("/:organizationId/author/batches", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { role, membershipId } = await requireAdminOrTeacher(userId, orgId);

    let rows;
    if (role === "institute_admin") {
      rows = await pool.query(
        `SELECT b.id, b.name, c.title AS course_name
         FROM public.institute_batches b
         JOIN public.institute_courses c ON c.id = b.course_id AND c.organization_id = b.organization_id
         WHERE b.organization_id = $1
         ORDER BY c.title ASC, b.name ASC`,
        [orgId],
      );
    } else {
      rows = await pool.query(
        `SELECT b.id, b.name, c.title AS course_name
         FROM public.institute_batch_teachers t
         JOIN public.institute_batches b ON b.id = t.batch_id AND b.organization_id = t.organization_id
         JOIN public.institute_courses c ON c.id = b.course_id AND c.organization_id = b.organization_id
         WHERE t.organization_id = $1 AND t.teacher_membership_id = $2
         ORDER BY c.title ASC, b.name ASC`,
        [orgId, membershipId],
      );
    }
    res.json({ batches: rows.rows });
  } catch (err) { sendError(err, res, next); }
});

/** GET /:orgId/author/announcements — list own announcements */
router.get("/:organizationId/author/announcements", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId } = await requireAdminOrTeacher(userId, orgId);

    const statusFilter = String(req.query.status ?? "all");
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 25;
    const offset = (page - 1) * limit;

    const [rows, countRow] = await Promise.all([
      pool.query(
        `SELECT a.id, a.title, a.audience_type, a.is_important, a.status,
                a.published_at, a.created_at, a.updated_at,
                (SELECT STRING_AGG(b.name, ', ' ORDER BY b.name)
                 FROM public.institute_announcement_batches iab
                 JOIN public.institute_batches b ON b.id = iab.batch_id
                 WHERE iab.announcement_id = a.id) AS batch_names,
                (SELECT COUNT(*)::int FROM public.institute_announcement_reads
                 WHERE announcement_id = a.id) AS read_count
         FROM public.institute_announcements a
         WHERE a.organization_id = $1
           AND a.author_membership_id = $2
           AND ($3 = 'all' OR a.status = $3)
         ORDER BY a.created_at DESC
         LIMIT $4 OFFSET $5`,
        [orgId, membershipId, statusFilter, limit, offset],
      ),
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM public.institute_announcements
         WHERE organization_id = $1 AND author_membership_id = $2
           AND ($3 = 'all' OR status = $3)`,
        [orgId, membershipId, statusFilter],
      ),
    ]);

    const total = parseInt(countRow.rows[0]?.total ?? "0", 10);
    res.json({ announcements: rows.rows, total, pages: Math.ceil(total / limit) });
  } catch (err) { sendError(err, res, next); }
});

/** POST /:orgId/author/announcements — create draft or publish */
router.post("/:organizationId/author/announcements", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId, role } = await requireAdminOrTeacher(userId, orgId);

    const publish = req.query.publish === "true" || req.body.publish === true;
    const parsed = writeSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);
    const d = parsed.data;

    // Validate audience
    if (d.audience_type === "selected_batches" && d.batch_ids.length === 0) {
      throw new ApiError(400, "Select at least one batch");
    }

    // Teachers: validate they are assigned to all selected batches
    if (role === "teacher" && d.audience_type === "selected_batches") {
      const assignedRes = await pool.query<{ batch_id: string }>(
        `SELECT batch_id FROM public.institute_batch_teachers
         WHERE organization_id = $1 AND teacher_membership_id = $2`,
        [orgId, membershipId],
      );
      const assignedIds = new Set(assignedRes.rows.map((r) => r.batch_id));
      for (const bid of d.batch_ids) {
        if (!assignedIds.has(bid)) throw new ApiError(403, "You are not assigned to one of the selected batches");
      }
    }

    await client.query("BEGIN");

    const status = publish ? "published" : "draft";
    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO public.institute_announcements
         (organization_id, author_membership_id, title, message, audience_type,
          is_important, status, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7,
               CASE WHEN $7 = 'published' THEN now() ELSE NULL END)
       RETURNING id`,
      [orgId, membershipId, d.title, d.message, d.audience_type, d.is_important, status],
    );
    const announcementId = insertRes.rows[0].id;

    // Insert batch rows
    if (d.audience_type === "selected_batches") {
      for (const batchId of d.batch_ids) {
        await client.query(
          `INSERT INTO public.institute_announcement_batches (announcement_id, batch_id, organization_id)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [announcementId, batchId, orgId],
        );
      }
    }

    // Notify if publishing
    if (publish) {
      await notifyEligibleStudents(client, announcementId, orgId, d.audience_type, d.batch_ids, d.title);
    }

    await client.query("COMMIT");
    res.status(201).json({ success: true, id: announcementId, status });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    sendError(err, res, next);
  } finally {
    client.release();
  }
});

/** GET /:orgId/author/announcements/:id — get own announcement detail */
router.get("/:organizationId/author/announcements/:id", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId } = await requireAdminOrTeacher(userId, orgId);
    const id = parseId(req.params.id, "announcement ID");

    const [annRow, batchRows] = await Promise.all([
      pool.query(
        `SELECT a.id, a.title, a.message, a.audience_type, a.is_important, a.status,
                a.published_at, a.removed_at, a.created_at, a.updated_at,
                (SELECT COUNT(*)::int FROM public.institute_announcement_reads WHERE announcement_id = a.id) AS read_count
         FROM public.institute_announcements a
         WHERE a.id = $1 AND a.organization_id = $2 AND a.author_membership_id = $3`,
        [id, orgId, membershipId],
      ),
      pool.query(
        `SELECT iab.batch_id, b.name AS batch_name
         FROM public.institute_announcement_batches iab
         JOIN public.institute_batches b ON b.id = iab.batch_id
         WHERE iab.announcement_id = $1`,
        [id],
      ),
    ]);

    if (!annRow.rows[0]) throw new ApiError(404, "Announcement not found");
    res.json({ announcement: annRow.rows[0], batches: batchRows.rows });
  } catch (err) { sendError(err, res, next); }
});

/** PATCH /:orgId/author/announcements/:id — edit title/message/importance */
router.patch("/:organizationId/author/announcements/:id", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId } = await requireAdminOrTeacher(userId, orgId);
    const id = parseId(req.params.id, "announcement ID");

    const parsed = editSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);
    const d = parsed.data;

    await client.query("BEGIN");

    const existing = await client.query<{ status: string; title: string }>(
      `SELECT status, title FROM public.institute_announcements
       WHERE id = $1 AND organization_id = $2 AND author_membership_id = $3`,
      [id, orgId, membershipId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Announcement not found");
    if (existing.rows[0].status === "removed") throw new ApiError(400, "Cannot edit a removed announcement");

    await client.query(
      `UPDATE public.institute_announcements SET
         title      = COALESCE($1, title),
         message    = COALESCE($2, message),
         is_important = COALESCE($3, is_important),
         updated_at = now()
       WHERE id = $4`,
      [d.title ?? null, d.message ?? null, d.is_important ?? null, id],
    );

    // Notify about edit if requested and published
    if (d.notify_update && existing.rows[0].status === "published") {
      const title = d.title ?? existing.rows[0].title;
      const annInfo = await client.query<{ audience_type: string }>(
        `SELECT audience_type FROM public.institute_announcements WHERE id = $1`,
        [id],
      );
      const batchIds = await client.query<{ batch_id: string }>(
        `SELECT batch_id FROM public.institute_announcement_batches WHERE announcement_id = $1`,
        [id],
      );
      await notifyEligibleStudents(
        client, id, orgId,
        annInfo.rows[0].audience_type,
        batchIds.rows.map((r) => r.batch_id),
        `Updated: ${title}`,
      );
    }

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    sendError(err, res, next);
  } finally {
    client.release();
  }
});

/** POST /:orgId/author/announcements/:id/publish — publish a draft */
router.post("/:organizationId/author/announcements/:id/publish", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId } = await requireAdminOrTeacher(userId, orgId);
    const id = parseId(req.params.id, "announcement ID");

    await client.query("BEGIN");

    const existing = await client.query<{
      status: string; title: string; audience_type: string;
    }>(
      `SELECT status, title, audience_type FROM public.institute_announcements
       WHERE id = $1 AND organization_id = $2 AND author_membership_id = $3`,
      [id, orgId, membershipId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Announcement not found");
    if (existing.rows[0].status !== "draft") throw new ApiError(400, "Only drafts can be published");

    await client.query(
      `UPDATE public.institute_announcements
       SET status = 'published', published_at = now(), updated_at = now()
       WHERE id = $1`,
      [id],
    );

    const batchIds = await client.query<{ batch_id: string }>(
      `SELECT batch_id FROM public.institute_announcement_batches WHERE announcement_id = $1`,
      [id],
    );

    await notifyEligibleStudents(
      client, id, orgId,
      existing.rows[0].audience_type,
      batchIds.rows.map((r) => r.batch_id),
      existing.rows[0].title,
    );

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    sendError(err, res, next);
  } finally {
    client.release();
  }
});

/** DELETE /:orgId/author/announcements/:id — hard-delete draft, soft-remove published */
router.delete("/:organizationId/author/announcements/:id", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const { membershipId } = await requireAdminOrTeacher(userId, orgId);
    const id = parseId(req.params.id, "announcement ID");

    const existing = await pool.query<{ status: string }>(
      `SELECT status FROM public.institute_announcements
       WHERE id = $1 AND organization_id = $2 AND author_membership_id = $3`,
      [id, orgId, membershipId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Announcement not found");

    if (existing.rows[0].status === "draft") {
      await pool.query(`DELETE FROM public.institute_announcements WHERE id = $1`, [id]);
    } else {
      await pool.query(
        `UPDATE public.institute_announcements
         SET status = 'removed', removed_at = now(), removed_by_membership_id = $1, updated_at = now()
         WHERE id = $2`,
        [membershipId, id],
      );
    }
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// STUDENT ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

/** GET /:orgId/student/unread-count */
router.get("/:organizationId/student/unread-count", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const r = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM public.institute_announcements a
       WHERE a.organization_id = $1
         AND a.status = 'published'
         AND (
           a.audience_type = 'all'
           OR EXISTS (
             SELECT 1 FROM public.institute_announcement_batches iab
             JOIN public.institute_batch_enrollments ibe
               ON ibe.batch_id = iab.batch_id AND ibe.organization_id = iab.organization_id
             WHERE iab.announcement_id = a.id AND ibe.student_membership_id = $2
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.institute_announcement_reads iar
           WHERE iar.announcement_id = a.id AND iar.student_membership_id = $2
         )`,
      [orgId, membershipId],
    );
    res.json({ count: parseInt(r.rows[0]?.count ?? "0", 10) });
  } catch (err) { sendError(err, res, next); }
});

/** GET /:orgId/student/feed */
router.get("/:organizationId/student/feed", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const filter = String(req.query.filter ?? "all"); // 'all' | 'unread'
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;

    const [rows, countRow] = await Promise.all([
      pool.query(
        `SELECT a.id, a.title,
                LEFT(a.message, 200) AS preview,
                a.is_important, a.published_at, a.updated_at,
                u.full_name AS author_name,
                m.role AS author_role,
                EXISTS (
                  SELECT 1 FROM public.institute_announcement_reads iar
                  WHERE iar.announcement_id = a.id AND iar.student_membership_id = $2
                ) AS is_read
         FROM public.institute_announcements a
         JOIN public.memberships m ON m.id = a.author_membership_id
         JOIN public.users u ON u.id = m.user_id
         WHERE a.organization_id = $1
           AND a.status = 'published'
           AND (
             a.audience_type = 'all'
             OR EXISTS (
               SELECT 1 FROM public.institute_announcement_batches iab
               JOIN public.institute_batch_enrollments ibe
                 ON ibe.batch_id = iab.batch_id AND ibe.organization_id = iab.organization_id
               WHERE iab.announcement_id = a.id AND ibe.student_membership_id = $2
             )
           )
           AND (
             $3 = 'all'
             OR NOT EXISTS (
               SELECT 1 FROM public.institute_announcement_reads iar
               WHERE iar.announcement_id = a.id AND iar.student_membership_id = $2
             )
           )
         ORDER BY a.is_important DESC, a.published_at DESC
         LIMIT $4 OFFSET $5`,
        [orgId, membershipId, filter, limit, offset],
      ),
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.institute_announcements a
         WHERE a.organization_id = $1
           AND a.status = 'published'
           AND (
             a.audience_type = 'all'
             OR EXISTS (
               SELECT 1 FROM public.institute_announcement_batches iab
               JOIN public.institute_batch_enrollments ibe
                 ON ibe.batch_id = iab.batch_id AND ibe.organization_id = iab.organization_id
               WHERE iab.announcement_id = a.id AND ibe.student_membership_id = $2
             )
           )
           AND ($3 = 'all' OR NOT EXISTS (
             SELECT 1 FROM public.institute_announcement_reads iar
             WHERE iar.announcement_id = a.id AND iar.student_membership_id = $2
           ))`,
        [orgId, membershipId, filter],
      ),
    ]);

    const total = parseInt(countRow.rows[0]?.total ?? "0", 10);
    res.json({ announcements: rows.rows, total, pages: Math.ceil(total / limit) });
  } catch (err) { sendError(err, res, next); }
});

/** GET /:orgId/student/announcements/:id — get detail + mark read */
router.get("/:organizationId/student/announcements/:id", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const id = parseId(req.params.id, "announcement ID");

    const eligible = await isStudentEligible(id, membershipId, orgId);
    if (!eligible) throw new ApiError(404, "Announcement unavailable");

    const [annRow, batchRows] = await Promise.all([
      pool.query(
        `SELECT a.id, a.title, a.message, a.is_important, a.published_at, a.updated_at,
                u.full_name AS author_name, m.role AS author_role
         FROM public.institute_announcements a
         JOIN public.memberships m ON m.id = a.author_membership_id
         JOIN public.users u ON u.id = m.user_id
         WHERE a.id = $1 AND a.organization_id = $2`,
        [id, orgId],
      ),
      pool.query(
        `SELECT b.name FROM public.institute_announcement_batches iab
         JOIN public.institute_batches b ON b.id = iab.batch_id
         WHERE iab.announcement_id = $1`,
        [id],
      ),
    ]);

    if (!annRow.rows[0]) throw new ApiError(404, "Announcement unavailable");

    // Mark read (upsert)
    await pool.query(
      `INSERT INTO public.institute_announcement_reads
         (announcement_id, student_membership_id, organization_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [id, membershipId, orgId],
    );

    res.json({
      announcement: annRow.rows[0],
      batches: batchRows.rows,
    });
  } catch (err) { sendError(err, res, next); }
});

export default router;
