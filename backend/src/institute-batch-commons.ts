import { Router } from "express";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();
const uuid = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  next();
});

// ── helpers ───────────────────────────────────────────────────────────────────

type BatchAccess = { membershipId: string; role: "student" | "teacher" };

async function getBatchAccess(
  userId: string,
  organizationId: string,
  batchId: string,
): Promise<BatchAccess> {
  // Check active membership
  const mem = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.status = 'active'
       AND m.role IN ('student','teacher')`,
    [userId, organizationId],
  );
  if (!mem.rows[0]) throw new ApiError(403, "Active institute membership required");

  const { id: membershipId, role } = mem.rows[0];

  if (role === "student") {
    const enrolled = await pool.query(
      `SELECT 1 FROM institute_batch_enrollments
       WHERE batch_id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [batchId, organizationId, membershipId],
    );
    if (!enrolled.rowCount) throw new ApiError(403, "You are not enrolled in this batch");
  } else {
    const assigned = await pool.query(
      `SELECT 1 FROM institute_batch_teachers
       WHERE batch_id = $1 AND organization_id = $2 AND teacher_membership_id = $3`,
      [batchId, organizationId, membershipId],
    );
    if (!assigned.rowCount) throw new ApiError(403, "You are not assigned to this batch");
  }

  return { membershipId, role: role as "student" | "teacher" };
}

function catchErr(err: unknown, res: import("express").Response, next: import("express").NextFunction) {
  if (err instanceof z.ZodError) {
    res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" });
    return;
  }
  if (err instanceof ApiError) {
    res.status(err.status).json({ success: false, message: err.message });
    return;
  }
  next(err);
}

// ── List batches the user belongs to ──────────────────────────────────────────

router.get("/:organizationId/batches", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const mem = await pool.query<{ id: string; role: string }>(
      `SELECT m.id, m.role FROM memberships m
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
       WHERE m.user_id = $1 AND m.organization_id = $2
         AND m.organization_type = 'institute' AND m.status = 'active'
         AND m.role IN ('student','teacher')`,
      [req.session.userId!, organizationId],
    );
    if (!mem.rows[0]) { res.status(403).json({ success: false, message: "No access" }); return; }

    const { id: membershipId, role } = mem.rows[0];
    let batches;
    if (role === "student") {
      batches = await pool.query<{ id: string; name: string; course_name: string }>(
        `SELECT b.id, b.name, c.title AS course_name
         FROM institute_batch_enrollments e
         JOIN institute_batches b ON b.id = e.batch_id AND b.organization_id = e.organization_id
         JOIN institute_courses c ON c.id = b.course_id AND c.organization_id = b.organization_id
         WHERE e.organization_id = $1 AND e.student_membership_id = $2
         ORDER BY b.start_date DESC`,
        [organizationId, membershipId],
      );
    } else {
      batches = await pool.query<{ id: string; name: string; course_name: string }>(
        `SELECT b.id, b.name, c.title AS course_name
         FROM institute_batch_teachers t
         JOIN institute_batches b ON b.id = t.batch_id AND b.organization_id = t.organization_id
         JOIN institute_courses c ON c.id = b.course_id AND c.organization_id = b.organization_id
         WHERE t.organization_id = $1 AND t.teacher_membership_id = $2
         ORDER BY b.start_date DESC`,
        [organizationId, membershipId],
      );
    }
    res.json({ success: true, role, batches: batches.rows });
  } catch (err) { catchErr(err, res, next); }
});

// ── List posts in a batch ─────────────────────────────────────────────────────

router.get("/:organizationId/:batchId/posts", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const { role } = await getBatchAccess(req.session.userId!, organizationId, batchId);

    const filter = role === "student"
      ? `AND p.is_removed = false AND p.is_hidden = false`
      : `AND p.is_removed = false`;

    const posts = await pool.query(
      `SELECT p.id, p.category, p.title, p.body, p.is_locked, p.is_hidden, p.challenge_id,
              p.created_at, p.updated_at,
              u.full_name AS author_name, p.author_membership_id,
              (SELECT COUNT(*)::int FROM batch_commons_replies r
               WHERE r.post_id = p.id AND r.is_removed = false ${role === "student" ? "AND r.is_hidden = false" : ""}) AS reply_count,
              (SELECT COUNT(*)::int FROM batch_commons_reports rp
               WHERE rp.post_id = p.id AND rp.status = 'pending') AS report_count
       FROM batch_commons_posts p
       JOIN memberships m ON m.id = p.author_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE p.organization_id = $1 AND p.batch_id = $2 ${filter}
       ORDER BY p.created_at DESC
       LIMIT 100`,
      [organizationId, batchId],
    );

    res.json({ success: true, role, posts: posts.rows });
  } catch (err) { catchErr(err, res, next); }
});

// ── Create post ───────────────────────────────────────────────────────────────

const postSchema = z.object({
  category: z.enum(["ask_the_batch", "build_together"]),
  title: z.string().trim().min(1).max(300),
  body: z.string().max(5000).default(""),
});

router.post("/:organizationId/:batchId/posts", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const { membershipId, role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "student") throw new ApiError(403, "Only students can create posts");

    const data = postSchema.parse(req.body);
    const result = await pool.query<{ id: string }>(
      `INSERT INTO batch_commons_posts (organization_id, batch_id, author_membership_id, category, title, body)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [organizationId, batchId, membershipId, data.category, data.title, data.body],
    );

    res.status(201).json({ success: true, postId: result.rows[0].id });
  } catch (err) { catchErr(err, res, next); }
});

// ── Get single post with replies ──────────────────────────────────────────────

router.get("/:organizationId/:batchId/posts/:postId", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const postId = uuid.parse(req.params.postId);
    const { role } = await getBatchAccess(req.session.userId!, organizationId, batchId);

    const post = await pool.query(
      `SELECT p.*, u.full_name AS author_name
       FROM batch_commons_posts p
       JOIN memberships m ON m.id = p.author_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE p.id = $1 AND p.organization_id = $2 AND p.batch_id = $3
         AND p.is_removed = false ${role === "student" ? "AND p.is_hidden = false" : ""}`,
      [postId, organizationId, batchId],
    );
    if (!post.rows[0]) throw new ApiError(404, "Post not found");

    const replyFilter = role === "student" ? "AND r.is_removed = false AND r.is_hidden = false" : "AND r.is_removed = false";
    const replies = await pool.query(
      `SELECT r.id, r.body, r.is_highlighted, r.is_hidden, r.created_at,
              r.author_membership_id, u.full_name AS author_name, m.role AS author_role
       FROM batch_commons_replies r
       JOIN memberships m ON m.id = r.author_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE r.post_id = $1 AND r.organization_id = $2 ${replyFilter}
       ORDER BY r.is_highlighted DESC, r.created_at`,
      [postId, organizationId],
    );

    // Challenge info if linked
    let challenge = null;
    if (post.rows[0].challenge_id) {
      const ch = await pool.query(
        `SELECT id, title, description, created_at FROM batch_commons_challenges WHERE id = $1`,
        [post.rows[0].challenge_id],
      );
      challenge = ch.rows[0] ?? null;
    }

    res.json({ success: true, role, post: post.rows[0], replies: replies.rows, challenge });
  } catch (err) { catchErr(err, res, next); }
});

// ── Create reply ──────────────────────────────────────────────────────────────

const replySchema = z.object({
  body: z.string().trim().min(1).max(5000),
});

router.post("/:organizationId/:batchId/posts/:postId/replies", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const postId = uuid.parse(req.params.postId);
    const { membershipId } = await getBatchAccess(req.session.userId!, organizationId, batchId);

    // Check post exists and is not locked
    const post = await pool.query<{ is_locked: boolean }>(
      `SELECT is_locked FROM batch_commons_posts
       WHERE id = $1 AND organization_id = $2 AND batch_id = $3 AND is_removed = false`,
      [postId, organizationId, batchId],
    );
    if (!post.rows[0]) throw new ApiError(404, "Post not found");
    if (post.rows[0].is_locked) throw new ApiError(403, "This thread is locked");

    const data = replySchema.parse(req.body);
    const result = await pool.query<{ id: string }>(
      `INSERT INTO batch_commons_replies (organization_id, batch_id, post_id, author_membership_id, body)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [organizationId, batchId, postId, membershipId, data.body],
    );

    res.status(201).json({ success: true, replyId: result.rows[0].id });
  } catch (err) { catchErr(err, res, next); }
});

// ── Report post or reply ──────────────────────────────────────────────────────

const reportSchema = z.object({
  postId: z.string().uuid().optional(),
  replyId: z.string().uuid().optional(),
  reason: z.string().trim().min(1).max(500),
}).refine((d) => d.postId || d.replyId, "Must specify a post or reply to report");

router.post("/:organizationId/:batchId/reports", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const { membershipId, role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "student") throw new ApiError(403, "Only students can report content");

    const data = reportSchema.parse(req.body);
    await pool.query(
      `INSERT INTO batch_commons_reports (organization_id, batch_id, post_id, reply_id, reporter_membership_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [organizationId, batchId, data.postId ?? null, data.replyId ?? null, membershipId, data.reason],
    );
    res.status(201).json({ success: true });
  } catch (err) { catchErr(err, res, next); }
});

// ── Teacher: needs-review queue (reported + flagged) ──────────────────────────

router.get("/:organizationId/:batchId/review", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const { role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "teacher") throw new ApiError(403, "Teacher access required");

    const reports = await pool.query(
      `SELECT rp.id, rp.post_id, rp.reply_id, rp.reason, rp.status, rp.created_at,
              u.full_name AS reporter_name,
              COALESCE(p.title, LEFT(r.body, 80)) AS target_preview
       FROM batch_commons_reports rp
       JOIN memberships m ON m.id = rp.reporter_membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN batch_commons_posts p ON p.id = rp.post_id
       LEFT JOIN batch_commons_replies r ON r.id = rp.reply_id
       WHERE rp.organization_id = $1 AND rp.batch_id = $2 AND rp.status = 'pending'
       ORDER BY rp.created_at DESC
       LIMIT 50`,
      [organizationId, batchId],
    );

    res.json({ success: true, reports: reports.rows });
  } catch (err) { catchErr(err, res, next); }
});

// ── Teacher: moderate (hide/unhide/remove/lock/unlock/highlight/unhighlight/flag) ──

const modSchema = z.object({
  action: z.enum(["hide", "unhide", "remove", "lock", "unlock", "highlight", "unhighlight", "flag"]),
  postId: z.string().uuid().optional(),
  replyId: z.string().uuid().optional(),
  reason: z.string().max(500).default(""),
  reportId: z.string().uuid().optional(),
}).refine((d) => d.postId || d.replyId, "Specify postId or replyId");

router.post("/:organizationId/:batchId/moderate", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const { membershipId, role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "teacher") throw new ApiError(403, "Teacher access required");

    const data = modSchema.parse(req.body);
    const { action, postId, replyId, reason, reportId } = data;

    if (postId) {
      if (action === "hide") await pool.query(`UPDATE batch_commons_posts SET is_hidden = true WHERE id = $1 AND organization_id = $2`, [postId, organizationId]);
      if (action === "unhide") await pool.query(`UPDATE batch_commons_posts SET is_hidden = false WHERE id = $1 AND organization_id = $2`, [postId, organizationId]);
      if (action === "remove") await pool.query(`UPDATE batch_commons_posts SET is_removed = true WHERE id = $1 AND organization_id = $2`, [postId, organizationId]);
      if (action === "lock") await pool.query(`UPDATE batch_commons_posts SET is_locked = true WHERE id = $1 AND organization_id = $2`, [postId, organizationId]);
      if (action === "unlock") await pool.query(`UPDATE batch_commons_posts SET is_locked = false WHERE id = $1 AND organization_id = $2`, [postId, organizationId]);
    }

    if (replyId) {
      if (action === "hide") await pool.query(`UPDATE batch_commons_replies SET is_hidden = true WHERE id = $1 AND organization_id = $2`, [replyId, organizationId]);
      if (action === "unhide") await pool.query(`UPDATE batch_commons_replies SET is_hidden = false WHERE id = $1 AND organization_id = $2`, [replyId, organizationId]);
      if (action === "remove") await pool.query(`UPDATE batch_commons_replies SET is_removed = true WHERE id = $1 AND organization_id = $2`, [replyId, organizationId]);
      if (action === "highlight") await pool.query(`UPDATE batch_commons_replies SET is_highlighted = true WHERE id = $1 AND organization_id = $2`, [replyId, organizationId]);
      if (action === "unhighlight") await pool.query(`UPDATE batch_commons_replies SET is_highlighted = false WHERE id = $1 AND organization_id = $2`, [replyId, organizationId]);
    }

    // Log it
    await pool.query(
      `INSERT INTO batch_commons_mod_log (organization_id, batch_id, moderator_membership_id, action, post_id, reply_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [organizationId, batchId, membershipId, action, postId ?? null, replyId ?? null, reason],
    );

    // If resolving a report
    if (reportId) {
      await pool.query(
        `UPDATE batch_commons_reports SET status = 'reviewed' WHERE id = $1 AND organization_id = $2`,
        [reportId, organizationId],
      );
    }

    res.json({ success: true });
  } catch (err) { catchErr(err, res, next); }
});

// ── Teacher: dismiss a report ─────────────────────────────────────────────────

router.post("/:organizationId/:batchId/reports/:reportId/dismiss", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const reportId = uuid.parse(req.params.reportId);
    const { role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "teacher") throw new ApiError(403, "Teacher access required");

    await pool.query(
      `UPDATE batch_commons_reports SET status = 'dismissed' WHERE id = $1 AND organization_id = $2 AND batch_id = $3`,
      [reportId, organizationId, batchId],
    );
    res.json({ success: true });
  } catch (err) { catchErr(err, res, next); }
});

// ── Teacher: create challenge from thread ─────────────────────────────────────

const challengeSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(5000).default(""),
});

router.post("/:organizationId/:batchId/posts/:postId/challenge", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const batchId = uuid.parse(req.params.batchId);
    const postId = uuid.parse(req.params.postId);
    const { membershipId, role } = await getBatchAccess(req.session.userId!, organizationId, batchId);
    if (role !== "teacher") throw new ApiError(403, "Teacher access required");

    const data = challengeSchema.parse(req.body);

    // Check post exists
    const post = await pool.query(
      `SELECT id FROM batch_commons_posts WHERE id = $1 AND organization_id = $2 AND batch_id = $3 AND is_removed = false`,
      [postId, organizationId, batchId],
    );
    if (!post.rows[0]) throw new ApiError(404, "Post not found");

    const ch = await pool.query<{ id: string }>(
      `INSERT INTO batch_commons_challenges (organization_id, batch_id, source_post_id, created_by_membership_id, title, description)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [organizationId, batchId, postId, membershipId, data.title, data.description],
    );

    // Link the original post
    await pool.query(
      `UPDATE batch_commons_posts SET challenge_id = $1 WHERE id = $2`,
      [ch.rows[0].id, postId],
    );

    res.status(201).json({ success: true, challengeId: ch.rows[0].id });
  } catch (err) { catchErr(err, res, next); }
});

export default router;
