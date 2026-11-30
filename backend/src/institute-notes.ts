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

async function getMembership(userId: string, organizationId: string) {
  const result = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role IN ('student', 'teacher') AND m.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active institute access is required");
  return result.rows[0];
}

// GET /:orgId/notes — list owner's notes (non-archived)
router.get("/:orgId/notes", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);
    const q = (req.query.q as string || "").trim();

    let sql = `SELECT id, title, substring(body for 120) AS preview, updated_at, drive_file_id, drive_file_url
               FROM institute_notes
               WHERE membership_id = $1 AND organization_id = $2 AND is_archived = false`;
    const params: (string | boolean)[] = [membershipId, orgId];

    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (title ILIKE $3 OR body ILIKE $3)`;
    }
    sql += ` ORDER BY updated_at DESC LIMIT 200`;

    const result = await pool.query(sql, params);
    res.json({ success: true, notes: result.rows });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// GET /:orgId/notes/:noteId — single note
router.get("/:orgId/notes/:noteId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const noteId = uuid.parse(req.params.noteId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);

    const result = await pool.query(
      `SELECT id, title, body, drive_file_id, drive_file_url, is_archived, updated_at
       FROM institute_notes
       WHERE id = $1 AND membership_id = $2 AND organization_id = $3`,
      [noteId, membershipId, orgId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Note not found" }); return; }
    res.json({ success: true, note: result.rows[0] });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

const noteSchema = z.object({
  title: z.string().max(500).default(""),
  body: z.string().max(50000).default(""),
});

// POST /:orgId/notes — create
router.post("/:orgId/notes", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);
    const data = noteSchema.parse(req.body);

    const result = await pool.query<{ id: string; updated_at: string }>(
      `INSERT INTO institute_notes (membership_id, organization_id, title, body)
       VALUES ($1, $2, $3, $4)
       RETURNING id, updated_at`,
      [membershipId, orgId, data.title, data.body],
    );
    res.status(201).json({ success: true, note: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// PUT /:orgId/notes/:noteId — update (autosave)
router.put("/:orgId/notes/:noteId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const noteId = uuid.parse(req.params.noteId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);
    const data = noteSchema.parse(req.body);

    const result = await pool.query<{ updated_at: string }>(
      `UPDATE institute_notes SET title = $1, body = $2, updated_at = now()
       WHERE id = $3 AND membership_id = $4 AND organization_id = $5
       RETURNING updated_at`,
      [data.title, data.body, noteId, membershipId, orgId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Note not found" }); return; }
    res.json({ success: true, updated_at: result.rows[0].updated_at });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// DELETE /:orgId/notes/:noteId — permanent delete
router.delete("/:orgId/notes/:noteId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const noteId = uuid.parse(req.params.noteId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);

    const result = await pool.query(
      `DELETE FROM institute_notes WHERE id = $1 AND membership_id = $2 AND organization_id = $3`,
      [noteId, membershipId, orgId],
    );
    if (!result.rowCount) { res.status(404).json({ success: false, message: "Note not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/notes/:noteId/archive — archive (after Drive export)
router.post("/:orgId/notes/:noteId/archive", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const noteId = uuid.parse(req.params.noteId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);

    const result = await pool.query(
      `UPDATE institute_notes SET is_archived = true, updated_at = now()
       WHERE id = $1 AND membership_id = $2 AND organization_id = $3
       RETURNING id`,
      [noteId, membershipId, orgId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Note not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/notes/import-drive — save imported text as a new note
const importSchema = z.object({
  title: z.string().max(500),
  body: z.string().max(50000),
  drive_file_id: z.string().max(200).optional(),
});

router.post("/:orgId/notes/import-drive", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);
    const data = importSchema.parse(req.body);

    const result = await pool.query<{ id: string; updated_at: string }>(
      `INSERT INTO institute_notes (membership_id, organization_id, title, body, drive_file_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, updated_at`,
      [membershipId, orgId, data.title, data.body, data.drive_file_id ?? null],
    );
    res.status(201).json({ success: true, note: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/notes/:noteId/drive-link — store Drive file reference after export
const driveLinkSchema = z.object({
  drive_file_id: z.string().max(200),
  drive_file_url: z.string().max(500),
});

router.post("/:orgId/notes/:noteId/drive-link", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const noteId = uuid.parse(req.params.noteId);
    const { id: membershipId } = await getMembership(req.session.userId!, orgId);
    const data = driveLinkSchema.parse(req.body);

    const result = await pool.query(
      `UPDATE institute_notes SET drive_file_id = $1, drive_file_url = $2, updated_at = now()
       WHERE id = $3 AND membership_id = $4 AND organization_id = $5
       RETURNING id`,
      [data.drive_file_id, data.drive_file_url, noteId, membershipId, orgId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Note not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

export default router;
