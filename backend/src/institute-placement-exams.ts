import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import OpenAI from "openai";
import rateLimit from "express-rate-limit";

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();

const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL   = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL
  ?? (OPENAI_API_KEY.startsWith("sk-or-") ? "https://openrouter.ai/api/v1" : undefined);

function getOpenAIClient(): OpenAI {
  if (!OPENAI_API_KEY) throw new ApiError(503, "AI is not configured. Add OPENAI_API_KEY to backend/.env and restart.");
  return new OpenAI({ apiKey: OPENAI_API_KEY, ...(OPENAI_BASE_URL ? { baseURL: OPENAI_BASE_URL } : {}) });
}

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.session?.userId ?? req.ip ?? "anon",
  message: { success: false, message: "Too many AI requests. Please wait and try again." },
});

const uuidSchema = z.string().uuid();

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
     WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
    [userId, orgId],
  );
  return r.rows[0] ?? null;
}

async function requireAdmin(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "institute_admin") throw new ApiError(403, "Institute Admin access required");
  return m.id;
}

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "student") throw new ApiError(403, "Active Institute Student access required");
  return m.id;
}

// Exported: used by ask-bellora and interview-prep to block AI during active exam
export async function hasActiveExamAttempt(userId: string): Promise<boolean> {
  const r = await pool.query<{ id: string }>(
    `SELECT a.id FROM institute_placement_exam_attempts a
     JOIN memberships m ON m.id = a.student_membership_id
     WHERE m.user_id = $1 AND a.status = 'active' AND a.deadline > now()
     LIMIT 1`,
    [userId],
  );
  return r.rows.length > 0;
}

async function computeScore(attemptId: string): Promise<{ score: number; total_marks: number }> {
  const r = await pool.query<{ correct_option: string; selected_option: string | null; marks: number }>(
    `SELECT q.correct_option, ans.selected_option, q.marks
     FROM institute_placement_exam_questions q
     JOIN institute_placement_exam_attempts a ON a.exam_id = q.exam_id AND a.id = $1
     LEFT JOIN institute_placement_exam_answers ans ON ans.attempt_id = $1 AND ans.question_id = q.id`,
    [attemptId],
  );
  let score = 0;
  let total = 0;
  for (const row of r.rows) {
    total += row.marks;
    if (row.selected_option && row.selected_option === row.correct_option) score += row.marks;
  }
  return { score, total_marks: total };
}

async function finalizeAttempt(
  attemptId: string,
  reason: "manual" | "timer" | "fullscreen_auto",
): Promise<{ score: number; total_marks: number }> {
  const { score, total_marks } = await computeScore(attemptId);
  await pool.query(
    `UPDATE institute_placement_exam_attempts
     SET status = 'submitted', submitted_at = now(), submission_reason = $1, score = $2, total_marks = $3
     WHERE id = $4 AND status = 'active'`,
    [reason, score, total_marks, attemptId],
  );
  return { score, total_marks };
}

router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

// ════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ════════════════════════════════════════════════════════════════════════════

// GET /:orgId/admin/exams — list exams
router.get("/:organizationId/admin/exams", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const r = await pool.query(
      `SELECT e.id, e.title, e.status, e.duration_minutes, e.marks_per_question,
              e.question_count, e.published_at, e.created_at,
              COALESCE(json_agg(DISTINCT eb.batch_id) FILTER (WHERE eb.batch_id IS NOT NULL), '[]') AS batch_ids,
              COUNT(DISTINCT a.id) AS attempt_count
       FROM institute_placement_exams e
       LEFT JOIN institute_placement_exam_batches eb ON eb.exam_id = e.id
       LEFT JOIN institute_placement_exam_attempts a ON a.exam_id = e.id
       WHERE e.organization_id = $1
       GROUP BY e.id
       ORDER BY e.created_at DESC`,
      [orgId],
    );
    res.json({ success: true, exams: r.rows });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/admin/exams — create exam
const createExamSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(2000).optional(),
  duration_minutes: z.number().int().min(5).max(300),
  marks_per_question: z.number().int().min(1).max(10).default(1),
  pass_mark: z.number().int().min(0).optional(),
  batch_ids: z.array(z.string().uuid()).max(50).default([]),
});

router.post("/:organizationId/admin/exams", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const adminId = await requireAdmin(userId, orgId);

    const parsed = createExamSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { title, description, duration_minutes, marks_per_question, pass_mark, batch_ids } = parsed.data;

    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      const r = await pgClient.query<{ id: string }>(
        `INSERT INTO institute_placement_exams
           (organization_id, created_by_membership_id, title, description, duration_minutes, marks_per_question, pass_mark)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [orgId, adminId, title, description ?? null, duration_minutes, marks_per_question, pass_mark ?? null],
      );
      const examId = r.rows[0].id;
      for (const batchId of batch_ids) {
        await pgClient.query(
          `INSERT INTO institute_placement_exam_batches (exam_id, batch_id, organization_id) VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [examId, batchId, orgId],
        );
      }
      await pgClient.query("COMMIT");
      res.status(201).json({ success: true, examId });
    } catch (err) { await pgClient.query("ROLLBACK"); throw err; }
    finally { pgClient.release(); }
  } catch (err) { sendError(err, res, next); }
});

// GET /:orgId/admin/exams/:examId — exam detail with questions
router.get("/:organizationId/admin/exams/:examId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query(
      `SELECT e.id, e.title, e.description, e.status, e.duration_minutes, e.marks_per_question,
              e.pass_mark, e.question_count, e.published_at, e.created_at, e.updated_at,
              COALESCE(json_agg(DISTINCT eb.batch_id) FILTER (WHERE eb.batch_id IS NOT NULL), '[]') AS batch_ids
       FROM institute_placement_exams e
       LEFT JOIN institute_placement_exam_batches eb ON eb.exam_id = e.id
       WHERE e.id = $1 AND e.organization_id = $2
       GROUP BY e.id`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");

    const qRes = await pool.query(
      `SELECT id, position, question_text, option_a, option_b, option_c, option_d, correct_option, marks
       FROM institute_placement_exam_questions WHERE exam_id = $1 ORDER BY position`,
      [examId],
    );
    res.json({ success: true, exam: eRes.rows[0], questions: qRes.rows });
  } catch (err) { sendError(err, res, next); }
});

// PATCH /:orgId/admin/exams/:examId — update exam (draft only for metadata)
const patchExamSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().max(2000).optional(),
  duration_minutes: z.number().int().min(5).max(300).optional(),
  marks_per_question: z.number().int().min(1).max(10).optional(),
  pass_mark: z.number().int().min(0).nullable().optional(),
  batch_ids: z.array(z.string().uuid()).max(50).optional(),
});

router.patch("/:organizationId/admin/exams/:examId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ status: string }>(
      `SELECT status FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");
    if (eRes.rows[0].status !== "draft") throw new ApiError(400, "Only draft exams can be edited");

    const parsed = patchExamSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { title, description, duration_minutes, marks_per_question, pass_mark, batch_ids } = parsed.data;

    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      const sets: string[] = ["updated_at = now()"];
      const vals: unknown[] = [];
      let idx = 1;
      if (title !== undefined)             { sets.push(`title = $${idx++}`);             vals.push(title); }
      if (description !== undefined)       { sets.push(`description = $${idx++}`);       vals.push(description); }
      if (duration_minutes !== undefined)  { sets.push(`duration_minutes = $${idx++}`);  vals.push(duration_minutes); }
      if (marks_per_question !== undefined){ sets.push(`marks_per_question = $${idx++}`);vals.push(marks_per_question); }
      if (pass_mark !== undefined)         { sets.push(`pass_mark = $${idx++}`);         vals.push(pass_mark); }
      if (sets.length > 1) {
        vals.push(examId); vals.push(orgId);
        await pgClient.query(`UPDATE institute_placement_exams SET ${sets.join(",")} WHERE id = $${idx++} AND organization_id = $${idx}`, vals);
      }
      if (batch_ids !== undefined) {
        await pgClient.query(`DELETE FROM institute_placement_exam_batches WHERE exam_id = $1`, [examId]);
        for (const bId of batch_ids) {
          await pgClient.query(
            `INSERT INTO institute_placement_exam_batches (exam_id, batch_id, organization_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [examId, bId, orgId],
          );
        }
      }
      await pgClient.query("COMMIT");
      res.json({ success: true });
    } catch (err) { await pgClient.query("ROLLBACK"); throw err; }
    finally { pgClient.release(); }
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/admin/exams/:examId/generate-questions — AI generate MCQs
const generateQSchema = z.object({
  topics: z.string().trim().min(1).max(500),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  count: z.number().int().min(3).max(30).default(10),
});

router.post("/:organizationId/admin/exams/:examId/generate-questions", aiLimiter, async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ status: string; title: string }>(
      `SELECT status, title FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");
    if (eRes.rows[0].status !== "draft") throw new ApiError(400, "Only draft exams can generate questions");

    const parsed = generateQSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { topics, difficulty, count } = parsed.data;

    const client = getOpenAIClient();
    const system = [
      `You are an expert placement exam question writer for a college hiring exam.`,
      `Exam title: ${eRes.rows[0].title}`,
      `Topics: ${topics}`,
      `Difficulty: ${difficulty}`,
      `Generate exactly ${count} distinct MCQ questions. Each must have exactly 4 options (a, b, c, d) and one correct answer.`,
      `Make questions practical and relevant for placement exams. Include code snippets or examples where the topic demands it.`,
      `Return ONLY valid JSON (no markdown, no code fences):`,
      `{"questions":[{"question":"<text>","option_a":"<text>","option_b":"<text>","option_c":"<text>","option_d":"<text>","correct_option":"a|b|c|d"}]}`,
      `Every field must be a non-empty string. correct_option must be exactly one of: a, b, c, d.`,
    ].join("\n");

    let raw = "";
    try {
      const completion = await client.chat.completions.create({
        model: OPENAI_MODEL,
        temperature: 0.5,
        max_tokens: 4000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `Generate ${count} ${difficulty} MCQ questions on: ${topics}` },
        ],
      });
      raw = (completion.choices[0]?.message?.content ?? "").trim();
    } catch {
      res.status(502).json({ success: false, code: "AI_UNAVAILABLE", message: "AI is unavailable. Check OPENAI_API_KEY and try again." });
      return;
    }

    const jsonMatch = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "AI returned an unexpected format. Please try again." });
      return;
    }
    let parsed2: unknown;
    try { parsed2 = JSON.parse(jsonMatch[0]); } catch {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "AI response could not be parsed. Please try again." });
      return;
    }
    const p = parsed2 as { questions?: unknown[] };
    if (!Array.isArray(p.questions) || p.questions.length === 0) {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "AI returned no questions. Please try again." });
      return;
    }

    type RawQ = { question?: unknown; option_a?: unknown; option_b?: unknown; option_c?: unknown; option_d?: unknown; correct_option?: unknown };
    const questions = (p.questions as RawQ[])
      .slice(0, count)
      .filter((q) =>
        typeof q.question === "string" && q.question.trim() &&
        typeof q.option_a === "string" && q.option_a.trim() &&
        typeof q.option_b === "string" && q.option_b.trim() &&
        typeof q.option_c === "string" && q.option_c.trim() &&
        typeof q.option_d === "string" && q.option_d.trim() &&
        typeof q.correct_option === "string" && ["a","b","c","d"].includes(q.correct_option),
      )
      .map((q, i) => ({
        position: i + 1,
        question_text: String(q.question).slice(0, 2000),
        option_a: String(q.option_a).slice(0, 500),
        option_b: String(q.option_b).slice(0, 500),
        option_c: String(q.option_c).slice(0, 500),
        option_d: String(q.option_d).slice(0, 500),
        correct_option: String(q.correct_option) as "a"|"b"|"c"|"d",
      }));

    if (questions.length === 0) {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "No valid questions in AI response. Please try again." });
      return;
    }

    res.json({ success: true, questions });
  } catch (err) { sendError(err, res, next); }
});

// PUT /:orgId/admin/exams/:examId/questions — save all questions (replaces existing)
const saveQuestionsSchema = z.object({
  questions: z.array(z.object({
    question_text:  z.string().trim().min(1).max(2000),
    option_a:       z.string().trim().min(1).max(500),
    option_b:       z.string().trim().min(1).max(500),
    option_c:       z.string().trim().min(1).max(500),
    option_d:       z.string().trim().min(1).max(500),
    correct_option: z.enum(["a","b","c","d"]),
    marks:          z.number().int().min(1).max(10).optional(),
  })).min(1).max(100),
});

router.put("/:organizationId/admin/exams/:examId/questions", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ status: string; marks_per_question: number }>(
      `SELECT status, marks_per_question FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");
    if (eRes.rows[0].status !== "draft") throw new ApiError(400, "Only draft exams can be edited");

    const parsed = saveQuestionsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const marksDefault = eRes.rows[0].marks_per_question;

    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      await pgClient.query(`DELETE FROM institute_placement_exam_questions WHERE exam_id = $1`, [examId]);
      for (let i = 0; i < parsed.data.questions.length; i++) {
        const q = parsed.data.questions[i];
        await pgClient.query(
          `INSERT INTO institute_placement_exam_questions
             (exam_id, position, question_text, option_a, option_b, option_c, option_d, correct_option, marks)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [examId, i + 1, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.correct_option, q.marks ?? marksDefault],
        );
      }
      await pgClient.query(
        `UPDATE institute_placement_exams SET question_count = $1, updated_at = now() WHERE id = $2`,
        [parsed.data.questions.length, examId],
      );
      await pgClient.query("COMMIT");
      res.json({ success: true, question_count: parsed.data.questions.length });
    } catch (err) { await pgClient.query("ROLLBACK"); throw err; }
    finally { pgClient.release(); }
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/admin/exams/:examId/publish — publish exam
router.post("/:organizationId/admin/exams/:examId/publish", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const adminId = await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ status: string; question_count: number }>(
      `SELECT status, question_count FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");
    if (eRes.rows[0].status !== "draft") throw new ApiError(400, "Exam is already published or archived");
    if (eRes.rows[0].question_count < 1) throw new ApiError(400, "Add at least one question before publishing");

    await pool.query(
      `UPDATE institute_placement_exams
       SET status = 'published', published_at = now(), published_by_membership_id = $1, updated_at = now()
       WHERE id = $2`,
      [adminId, examId],
    );

    const titleRes = await pool.query<{ title: string }>(
      `SELECT title FROM institute_placement_exams WHERE id = $1`,
      [examId],
    );
    const examTitle = titleRes.rows[0]?.title ?? "Placement Exam";

    pool.query(
      `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
       SELECT $1, u.id, 'institute_placement_exam_published', $2::uuid,
              'New exam: ' || $3,
              'A placement exam "' || $3 || '" is now available. Open Jobs & Placements to take it.'
       FROM institute_placement_exam_batches eb
       JOIN institute_batch_enrollments ie
         ON ie.batch_id = eb.batch_id AND ie.organization_id = eb.organization_id
       JOIN memberships m ON m.id = ie.student_membership_id
         AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE eb.exam_id = $2 AND eb.organization_id = $1
       ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
      [orgId, examId, examTitle],
    ).catch(() => {});

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/admin/exams/:examId/archive
router.post("/:organizationId/admin/exams/:examId/archive", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    await pool.query(
      `UPDATE institute_placement_exams SET status = 'archived', updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND status = 'published'`,
      [examId, orgId],
    );
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// GET /:orgId/admin/exams/:examId/results — results table
router.get("/:organizationId/admin/exams/:examId/results", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ id: string }>(
      `SELECT id FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");

    const r = await pool.query(
      `SELECT a.id, a.student_membership_id, u.full_name AS student_name,
              a.score, a.total_marks, a.submitted_at, a.submission_reason,
              a.fullscreen_exit_count, a.started_at, a.status,
              COALESCE(
                json_agg(DISTINCT eb.batch_id) FILTER (WHERE eb.batch_id IS NOT NULL),
                '[]'
              ) AS student_batch_ids
       FROM institute_placement_exam_attempts a
       JOIN memberships m ON m.id = a.student_membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN institute_batch_enrollments ibe ON ibe.student_membership_id = a.student_membership_id
                                                AND ibe.organization_id = $2
       LEFT JOIN institute_placement_exam_batches eb ON eb.exam_id = a.exam_id
                                                     AND eb.batch_id = ibe.batch_id
       WHERE a.exam_id = $1
       GROUP BY a.id, u.full_name
       ORDER BY a.score DESC NULLS LAST, a.submitted_at ASC`,
      [examId, orgId],
    );
    res.json({ success: true, results: r.rows });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/admin/exams/:examId/shortlist — compute shortlist
const shortlistSchema = z.object({
  rule: z.enum(["min_score", "top_n"]),
  min_score: z.number().int().min(0).optional(),
  top_n: z.number().int().min(1).optional(),
});

router.post("/:organizationId/admin/exams/:examId/shortlist", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const eRes = await pool.query<{ id: string; title: string }>(
      `SELECT id, title FROM institute_placement_exams WHERE id = $1 AND organization_id = $2`,
      [examId, orgId],
    );
    if (!eRes.rows[0]) throw new ApiError(404, "Exam not found");

    const parsed = shortlistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { rule, min_score, top_n } = parsed.data;

    const r = await pool.query<{
      student_membership_id: string; student_name: string;
      score: number; total_marks: number; submitted_at: string;
    }>(
      `SELECT a.student_membership_id, u.full_name AS student_name,
              a.score, a.total_marks, a.submitted_at
       FROM institute_placement_exam_attempts a
       JOIN memberships m ON m.id = a.student_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE a.exam_id = $1 AND a.status = 'submitted' AND a.score IS NOT NULL
       ORDER BY a.score DESC, a.submitted_at ASC`,
      [examId],
    );

    let shortlisted = r.rows;
    let cutoff_score: number | null = null;

    if (rule === "min_score" && min_score !== undefined) {
      shortlisted = shortlisted.filter((s) => s.score >= min_score);
      cutoff_score = min_score;
    } else if (rule === "top_n" && top_n !== undefined) {
      if (shortlisted.length > top_n) {
        const cutoffRow = shortlisted[top_n - 1];
        cutoff_score = cutoffRow?.score ?? 0;
        // Include all ties at the cutoff
        shortlisted = shortlisted.filter((s) => s.score >= cutoff_score!);
      }
    }

    res.json({
      success: true,
      shortlisted,
      total_submitted: r.rows.length,
      cutoff_score,
      exam_title: eRes.rows[0].title,
    });
  } catch (err) { sendError(err, res, next); }
});

// ════════════════════════════════════════════════════════════════════════════
// STUDENT ROUTES
// ════════════════════════════════════════════════════════════════════════════

// GET /:orgId/student/exams — eligible published exams
router.get("/:organizationId/student/exams", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const r = await pool.query(
      `SELECT DISTINCT e.id, e.title, e.description, e.duration_minutes,
              e.marks_per_question, e.question_count, e.published_at,
              a.id AS attempt_id, a.status AS attempt_status,
              a.score, a.total_marks, a.submitted_at, a.submission_reason
       FROM institute_placement_exams e
       LEFT JOIN institute_placement_exam_attempts a
         ON a.exam_id = e.id AND a.student_membership_id = $1
       WHERE e.organization_id = $2 AND e.status = 'published'
         AND (
           NOT EXISTS (SELECT 1 FROM institute_placement_exam_batches WHERE exam_id = e.id)
           OR EXISTS (
             SELECT 1 FROM institute_placement_exam_batches eb
             JOIN institute_batch_enrollments ibe ON ibe.batch_id = eb.batch_id
             WHERE eb.exam_id = e.id AND ibe.organization_id = $2 AND ibe.student_membership_id = $1
           )
         )
       ORDER BY e.published_at DESC`,
      [membershipId, orgId],
    );
    res.json({ success: true, exams: r.rows });
  } catch (err) { sendError(err, res, next); }
});

// GET /:orgId/student/exams/:examId — exam info (NO answer keys)
router.get("/:organizationId/student/exams/:examId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    // Verify eligibility — no batch targets means open to all students in org
    const eligCheck = await pool.query(
      `SELECT e.id FROM institute_placement_exams e
       WHERE e.id = $3 AND e.organization_id = $2 AND e.status = 'published'
         AND (
           NOT EXISTS (SELECT 1 FROM institute_placement_exam_batches WHERE exam_id = e.id)
           OR EXISTS (
             SELECT 1 FROM institute_placement_exam_batches eb
             JOIN institute_batch_enrollments ibe ON ibe.batch_id = eb.batch_id
             WHERE eb.exam_id = e.id AND ibe.organization_id = $2 AND ibe.student_membership_id = $1
           )
         )
       LIMIT 1`,
      [membershipId, orgId, examId],
    );
    if (!eligCheck.rows[0]) throw new ApiError(404, "Exam not found or you are not eligible");

    const eRes = await pool.query(
      `SELECT id, title, description, duration_minutes, marks_per_question, question_count, published_at
       FROM institute_placement_exams WHERE id = $1`,
      [examId],
    );

    // Questions WITHOUT correct_option
    const qRes = await pool.query(
      `SELECT id, position, question_text, option_a, option_b, option_c, option_d
       FROM institute_placement_exam_questions WHERE exam_id = $1 ORDER BY position`,
      [examId],
    );

    // Existing attempt if any
    const aRes = await pool.query(
      `SELECT id, status, started_at, deadline, submitted_at, submission_reason,
              score, total_marks, fullscreen_exit_count
       FROM institute_placement_exam_attempts WHERE exam_id = $1 AND student_membership_id = $2`,
      [examId, membershipId],
    );

    let savedAnswers: Record<string, string> = {};
    if (aRes.rows[0]) {
      const ansRes = await pool.query(
        `SELECT question_id, selected_option FROM institute_placement_exam_answers WHERE attempt_id = $1`,
        [aRes.rows[0].id],
      );
      for (const row of ansRes.rows) savedAnswers[row.question_id] = row.selected_option;
    }

    res.json({
      success: true,
      exam: eRes.rows[0],
      questions: qRes.rows,
      attempt: aRes.rows[0] ?? null,
      saved_answers: savedAnswers,
    });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/student/exams/:examId/attempt — create attempt (called after fullscreen confirmed)
router.post("/:organizationId/student/exams/:examId/attempt", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    // Eligibility — no batch targets means open to all students in org
    const eligCheck = await pool.query(
      `SELECT e.id, e.duration_minutes FROM institute_placement_exams e
       WHERE e.id = $3 AND e.organization_id = $2 AND e.status = 'published'
         AND (
           NOT EXISTS (SELECT 1 FROM institute_placement_exam_batches WHERE exam_id = e.id)
           OR EXISTS (
             SELECT 1 FROM institute_placement_exam_batches eb
             JOIN institute_batch_enrollments ibe ON ibe.batch_id = eb.batch_id
             WHERE eb.exam_id = e.id AND ibe.organization_id = $2 AND ibe.student_membership_id = $1
           )
         )
       LIMIT 1`,
      [membershipId, orgId, examId],
    );
    if (!eligCheck.rows[0]) throw new ApiError(404, "Exam not found or not eligible");

    // One attempt per student — return existing if already created
    const existing = await pool.query(
      `SELECT id, status, started_at, deadline, fullscreen_exit_count
       FROM institute_placement_exam_attempts WHERE exam_id = $1 AND student_membership_id = $2`,
      [examId, membershipId],
    );
    if (existing.rows[0]) {
      res.json({ success: true, attempt: existing.rows[0], existing: true });
      return;
    }

    const duration = eligCheck.rows[0].duration_minutes as number;
    const r = await pool.query<{ id: string; status: string; deadline: string; started_at: string; submitted_at: string | null; submission_reason: string | null; score: number | null; total_marks: number | null; fullscreen_exit_count: number }>(
      `INSERT INTO institute_placement_exam_attempts
         (exam_id, organization_id, student_membership_id, deadline)
       VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval)
       RETURNING id, status, started_at, deadline, submitted_at, submission_reason,
                 score, total_marks, fullscreen_exit_count`,
      [examId, orgId, membershipId, duration],
    );
    res.status(201).json({ success: true, attempt: r.rows[0], existing: false });
  } catch (err) { sendError(err, res, next); }
});

// PUT /:orgId/student/exams/:examId/attempt/answers — autosave
const saveAnswersSchema = z.object({
  answers: z.record(z.string().uuid(), z.enum(["a","b","c","d"])),
});

router.put("/:organizationId/student/exams/:examId/attempt/answers", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const aRes = await pool.query<{ id: string; status: string; deadline: string }>(
      `SELECT id, status, deadline FROM institute_placement_exam_attempts
       WHERE exam_id = $1 AND student_membership_id = $2`,
      [examId, membershipId],
    );
    const attempt = aRes.rows[0];
    if (!attempt) throw new ApiError(404, "No attempt found");
    if (attempt.status !== "active") throw new ApiError(400, "Attempt already submitted");
    if (new Date(attempt.deadline) < new Date()) {
      // Auto-finalize expired attempts on any request
      await finalizeAttempt(attempt.id, "timer").catch(() => null);
      throw new ApiError(400, "Time is up — exam has been submitted");
    }

    const parsed = saveAnswersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid answers format" });
      return;
    }

    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      for (const [questionId, option] of Object.entries(parsed.data.answers)) {
        await pgClient.query(
          `INSERT INTO institute_placement_exam_answers (attempt_id, question_id, selected_option, saved_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (attempt_id, question_id) DO UPDATE SET selected_option = $3, saved_at = now()`,
          [attempt.id, questionId, option],
        );
      }
      await pgClient.query("COMMIT");
    } catch (err) { await pgClient.query("ROLLBACK"); throw err; }
    finally { pgClient.release(); }

    res.json({ success: true, saved_at: new Date().toISOString() });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/student/exams/:examId/attempt/fullscreen-exit — idempotent exit count
const fsExitSchema = z.object({
  idempotency_key: z.string().uuid(),
});

router.post("/:organizationId/student/exams/:examId/attempt/fullscreen-exit", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const parsed = fsExitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "idempotency_key (UUID) is required" });
      return;
    }
    const { idempotency_key } = parsed.data;

    const aRes = await pool.query<{
      id: string; status: string; deadline: string;
      fullscreen_exit_count: number; last_exit_idempotency_key: string | null;
    }>(
      `SELECT id, status, deadline, fullscreen_exit_count, last_exit_idempotency_key
       FROM institute_placement_exam_attempts
       WHERE exam_id = $1 AND student_membership_id = $2`,
      [examId, membershipId],
    );
    const attempt = aRes.rows[0];
    if (!attempt) throw new ApiError(404, "No attempt found");
    if (attempt.status !== "active") {
      res.json({ success: true, exit_count: attempt.fullscreen_exit_count, action: "already_submitted" });
      return;
    }

    // Idempotent: same key → return current state without changing anything
    if (attempt.last_exit_idempotency_key === idempotency_key) {
      const count = attempt.fullscreen_exit_count;
      res.json({
        success: true,
        exit_count: count,
        action: count >= 3 ? "auto_submitted" : count === 2 ? "warn_2" : "warn_1",
      });
      return;
    }

    // Auto-finalize if deadline passed
    if (new Date(attempt.deadline) < new Date()) {
      await finalizeAttempt(attempt.id, "timer").catch(() => null);
      res.json({ success: true, exit_count: attempt.fullscreen_exit_count, action: "already_submitted" });
      return;
    }

    const newCount = attempt.fullscreen_exit_count + 1;

    if (newCount >= 3) {
      // Auto-submit
      const pgClient = await pool.connect();
      let result: { score: number; total_marks: number } = { score: 0, total_marks: 0 };
      try {
        await pgClient.query("BEGIN");
        await pgClient.query(
          `UPDATE institute_placement_exam_attempts
           SET fullscreen_exit_count = $1, last_exit_idempotency_key = $2 WHERE id = $3`,
          [newCount, idempotency_key, attempt.id],
        );
        result = await computeScore(attempt.id);
        await pgClient.query(
          `UPDATE institute_placement_exam_attempts
           SET status = 'submitted', submitted_at = now(), submission_reason = 'fullscreen_auto',
               score = $1, total_marks = $2 WHERE id = $3 AND status = 'active'`,
          [result.score, result.total_marks, attempt.id],
        );
        await pgClient.query("COMMIT");
      } catch (err) { await pgClient.query("ROLLBACK"); throw err; }
      finally { pgClient.release(); }

      res.json({ success: true, exit_count: 3, action: "auto_submitted", result });
    } else {
      await pool.query(
        `UPDATE institute_placement_exam_attempts
         SET fullscreen_exit_count = $1, last_exit_idempotency_key = $2 WHERE id = $3`,
        [newCount, idempotency_key, attempt.id],
      );
      res.json({
        success: true,
        exit_count: newCount,
        action: newCount === 2 ? "warn_2" : "warn_1",
      });
    }
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/student/exams/:examId/attempt/submit — finalize (manual or timer)
const submitSchema = z.object({
  reason: z.enum(["manual", "timer", "fullscreen_auto"]).default("manual"),
});

router.post("/:organizationId/student/exams/:examId/attempt/submit", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const examId = parseId(req.params.examId, "exam ID");

    const aRes = await pool.query<{ id: string; status: string; score: number | null; total_marks: number | null; submission_reason: string | null }>(
      `SELECT id, status, score, total_marks, submission_reason
       FROM institute_placement_exam_attempts
       WHERE exam_id = $1 AND student_membership_id = $2`,
      [examId, membershipId],
    );
    const attempt = aRes.rows[0];
    if (!attempt) throw new ApiError(404, "No attempt found");

    // Idempotent — already submitted
    if (attempt.status === "submitted") {
      res.json({ success: true, score: attempt.score, total_marks: attempt.total_marks, submission_reason: attempt.submission_reason, already_submitted: true });
      return;
    }

    const parsed = submitSchema.safeParse(req.body);
    const reason = parsed.success ? parsed.data.reason : "manual";

    const result = await finalizeAttempt(attempt.id, reason);
    res.json({ success: true, ...result, submission_reason: reason });
  } catch (err) { sendError(err, res, next); }
});

// ── Background: auto-finalize expired attempts ────────────────────────────────

export function startExamExpiry(): void {
  const sweep = async () => {
    try {
      const r = await pool.query<{ id: string }>(
        `SELECT id FROM institute_placement_exam_attempts
         WHERE status = 'active' AND deadline < now()
         LIMIT 50`,
      );
      for (const row of r.rows) {
        await finalizeAttempt(row.id, "timer").catch(() => null);
      }
    } catch { /* silent */ }
  };

  void sweep();
  const timer = setInterval(() => void sweep(), 60_000);
  timer.unref();
}

export default router;
