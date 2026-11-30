import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import OpenAI from "openai";
import rateLimit from "express-rate-limit";
import { hasActiveExamAttempt } from "./institute-placement-exams.js";

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();

// Reuse the same AI env vars as ask-bellora.ts
const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL
  ?? (OPENAI_API_KEY.startsWith("sk-or-") ? "https://openrouter.ai/api/v1" : undefined);

function getOpenAIClient(): OpenAI {
  if (!OPENAI_API_KEY) {
    throw new ApiError(503, "AI is not configured. Add OPENAI_API_KEY to backend/.env and restart the server.");
  }
  return new OpenAI({ apiKey: OPENAI_API_KEY, ...(OPENAI_BASE_URL ? { baseURL: OPENAI_BASE_URL } : {}) });
}

// 30 interview AI requests per 15 minutes per user
const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.session?.userId ?? req.ip ?? "anon",
  message: { success: false, message: "Too many AI requests. Please wait a moment and try again." },
});

const uuidSchema = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function sendError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ApiError) {
    res.status(err.status).json({ success: false, message: err.message });
  } else {
    next(err);
  }
}

function requireAuth(req: Request): string {
  const userId = req.session?.userId;
  if (!userId) throw new ApiError(401, "Please sign in");
  return userId;
}

async function blockDuringExam(req: Request, res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (userId) {
    const blocked = await hasActiveExamAttempt(userId).catch(() => false);
    if (blocked) {
      res.status(403).json({ success: false, message: "AI features are disabled during an active placement exam." });
      return;
    }
  }
  next();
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

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `SELECT m.id FROM memberships m
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'`,
    [userId, orgId],
  );
  if (!r.rows[0]) throw new ApiError(403, "Active Institute Student access is required");
  return r.rows[0].id;
}

// ── AI helpers ───────────────────────────────────────────────────────────────

type PriorQA = { question: string; answer: string | null; skipped: boolean };

async function generateQuestion(
  topic: string,
  companyName: string | null,
  difficulty: string,
  position: number,
  total: number,
  priorQAs: PriorQA[],
): Promise<string> {
  const client = getOpenAIClient();

  const companyLine = companyName
    ? `Company context: This is practice for a ${companyName}-style interview. These are AI-generated practice questions only — never verified by ${companyName}.`
    : "";

  const historyBlock = priorQAs.length > 0
    ? "\n\nPrevious Q&A:\n" + priorQAs
        .map((qa, i) => `Q${i + 1}: ${qa.question}\nA: ${qa.skipped ? "[Skipped]" : (qa.answer ?? "[No answer]")}`)
        .join("\n\n")
    : "";

  const system = [
    "You are an AI interviewer conducting a technical practice interview.",
    `Topic: ${topic}`,
    `Difficulty: ${difficulty}`,
    companyLine,
    "Generate ONE focused, specific practice interview question appropriate for the topic and difficulty.",
    "Build naturally on prior answers when they exist. Never repeat a previous question.",
    "Respond with ONLY the question text — no labels, no preamble, no numbering.",
  ].filter(Boolean).join("\n");

  const user = `Generate question ${position} of ${total}.${historyBlock}`;

  const completion = await client.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0.7,
    max_tokens: 300,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });

  const text = (completion.choices[0]?.message?.content ?? "").trim();
  if (!text) throw new Error("AI returned an empty question");
  return text;
}

type QuestionEval = { id: string; score: number; feedback: string; model_answer: string };
type ReportEval = { questions: QuestionEval[]; summary: string };

async function generateReport(
  topic: string,
  companyName: string | null,
  difficulty: string,
  questions: { id: string; question_text: string; answer_text: string | null; skipped: boolean }[],
): Promise<ReportEval> {
  const client = getOpenAIClient();

  const qaBlock = questions
    .map((q, i) =>
      `Question ${i + 1} (id: ${q.id}):\n${q.question_text}\nAnswer: ${q.skipped ? "[Skipped]" : (q.answer_text || "[No answer]")}`,
    )
    .join("\n\n");

  const system = [
    "You are an expert interview coach evaluating a student's practice interview.",
    `Topic: ${topic}. Difficulty: ${difficulty}.`,
    companyName ? `Company context: ${companyName} (AI-generated practice, not verified).` : "",
    "",
    "Scoring rubric per question (0-10):",
    "0 = Skipped or no attempt",
    "1-3 = Major gaps or incorrect fundamentals",
    "4-6 = Partial understanding, some correct points",
    "7-9 = Good understanding, mostly correct with explanation",
    "10 = Excellent, complete, clearly explained",
    "",
    'Return ONLY valid JSON (no markdown, no code fences) in this exact structure:\n{"questions":[{"id":"<uuid>","score":<0-10>,"feedback":"<2-3 sentences citing specific points from the student\'s answer>","model_answer":"<example of a strong answer>"}],"summary":"<2-3 sentences: specific strengths and concrete areas to improve>"}',
  ].filter(Boolean).join("\n");

  const completion = await client.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0.3,
    max_tokens: 2500,
    messages: [
      { role: "system", content: system },
      { role: "user", content: `Evaluate these ${questions.length} interview questions and answers:\n\n${qaBlock}` },
    ],
  });

  const raw = (completion.choices[0]?.message?.content ?? "").trim();
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("AI report response was not valid JSON");

  let parsed: unknown;
  try { parsed = JSON.parse(jsonMatch[0]); } catch { throw new Error("Could not parse AI report JSON"); }

  const p = parsed as { questions?: unknown; summary?: unknown };
  if (!Array.isArray(p.questions) || typeof p.summary !== "string") {
    throw new Error("AI report had unexpected structure");
  }
  return parsed as ReportEval;
}

async function applyReport(sessionId: string, questionCount: number, report: ReportEval): Promise<void> {
  const pgClient = await pool.connect();
  try {
    await pgClient.query("BEGIN");
    for (const qe of report.questions) {
      if (!qe.id) continue;
      const score = Math.max(0, Math.min(10, Math.round(Number(qe.score) || 0)));
      await pgClient.query(
        `UPDATE institute_interview_questions
         SET score = $1, feedback = $2, model_answer = $3
         WHERE id = $4 AND session_id = $5`,
        [score, String(qe.feedback ?? ""), String(qe.model_answer ?? ""), qe.id, sessionId],
      );
    }
    const scoreRes = await pgClient.query<{ total_score: string }>(
      `SELECT COALESCE(SUM(COALESCE(score, 0)), 0) AS total_score
       FROM institute_interview_questions WHERE session_id = $1`,
      [sessionId],
    );
    const totalScore = parseInt(scoreRes.rows[0]?.total_score ?? "0");
    const overallScore = Math.round((totalScore / (questionCount * 10)) * 100);
    await pgClient.query(
      `UPDATE institute_interview_sessions
       SET status = 'completed', overall_score = $1, summary = $2, completed_at = now()
       WHERE id = $3`,
      [overallScore, String(report.summary ?? ""), sessionId],
    );
    await pgClient.query("COMMIT");
  } catch (err) {
    await pgClient.query("ROLLBACK");
    throw err;
  } finally {
    pgClient.release();
  }
}

// ── Auth middleware ──────────────────────────────────────────────────────────

router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ── POST /:organizationId/sessions — create session + generate Q1 ─────────

const createSchema = z.object({
  topic: z.string().trim().min(1, "Topic is required").max(300),
  companyName: z.string().trim().max(200).optional(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
  questionCount: z
    .number()
    .int()
    .refine((n) => [3, 5, 8].includes(n), "Must be 3, 5, or 8")
    .default(5),
  mode: z.enum(["text", "voice"]).default("text"),
}).strict();

router.post("/:organizationId/sessions", aiLimiter, blockDuringExam, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { topic, companyName, difficulty, questionCount, mode } = parsed.data;
    const membershipId = await requireStudent(userId, orgId);

    let questionText: string;
    try {
      questionText = await generateQuestion(topic, companyName ?? null, difficulty, 1, questionCount, []);
    } catch {
      res.status(502).json({
        success: false,
        code: "AI_UNAVAILABLE",
        message: "AI is unavailable. Check OPENAI_API_KEY in backend/.env and try again.",
      });
      return;
    }

    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      const sRes = await pgClient.query<{ id: string }>(
        `INSERT INTO institute_interview_sessions
           (organization_id, student_membership_id, topic, company_name, difficulty, question_count, mode)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [orgId, membershipId, topic, companyName?.length ? companyName : null, difficulty, questionCount, mode],
      );
      const sessionId = sRes.rows[0].id;
      const qRes = await pgClient.query<{ id: string }>(
        `INSERT INTO institute_interview_questions (session_id, position, question_text)
         VALUES ($1, 1, $2) RETURNING id`,
        [sessionId, questionText],
      );
      await pgClient.query("COMMIT");
      res.status(201).json({
        success: true,
        sessionId,
        question: { id: qRes.rows[0].id, position: 1, question_text: questionText },
      });
    } catch (err) {
      await pgClient.query("ROLLBACK");
      throw err;
    } finally {
      pgClient.release();
    }
  } catch (err) {
    sendError(err, res, next);
  }
});

// ── GET /:organizationId/sessions — history ──────────────────────────────────

router.get("/:organizationId/sessions", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const r = await pool.query(
      `SELECT s.id, s.topic, s.company_name, s.difficulty, s.question_count, s.status,
              s.mode, s.overall_score, s.created_at, s.completed_at,
              COUNT(q.id) FILTER (WHERE q.answer_text IS NOT NULL OR q.skipped) AS answered_count
       FROM institute_interview_sessions s
       LEFT JOIN institute_interview_questions q ON q.session_id = s.id
       WHERE s.organization_id = $1 AND s.student_membership_id = $2
       GROUP BY s.id
       ORDER BY s.created_at DESC
       LIMIT 50`,
      [orgId, membershipId],
    );
    res.json({ success: true, sessions: r.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ── GET /:organizationId/sessions/:sessionId — session detail ─────────────────

router.get("/:organizationId/sessions/:sessionId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const membershipId = await requireStudent(userId, orgId);

    const sRes = await pool.query(
      `SELECT id, topic, company_name, difficulty, question_count, status,
              mode, overall_score, summary, created_at, completed_at
       FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [sessionId, orgId, membershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Interview session not found");

    const qRes = await pool.query(
      `SELECT id, position, question_text, answer_text, skipped,
              score, feedback, model_answer, submitted_at
       FROM institute_interview_questions
       WHERE session_id = $1 ORDER BY position`,
      [sessionId],
    );
    res.json({ success: true, session: { ...sRes.rows[0], questions: qRes.rows } });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ── POST …/questions/:questionId/answer & /skip ──────────────────────────────

async function processResponse(req: Request, res: Response, next: NextFunction, isSkip: boolean): Promise<void> {
  const userId = requireAuth(req);
  const orgId = parseOrgId(req);
  const sessionId = parseId(req.params.sessionId, "session ID");
  const questionId = parseId(req.params.questionId, "question ID");
  const membershipId = await requireStudent(userId, orgId);

  let answerText = "";
  if (!isSkip) {
    const p = z.object({ answerText: z.string().trim().min(1, "Answer cannot be empty").max(5000) })
      .strict().safeParse(req.body);
    if (!p.success) {
      res.status(400).json({ success: false, message: p.error.issues[0]?.message ?? "Invalid answer" });
      return;
    }
    answerText = p.data.answerText;
  }

  type SessionRow = { topic: string; company_name: string | null; difficulty: string; question_count: number; status: string };
  type QuestionRow = { position: number; answer_text: string | null; skipped: boolean };

  const pgClient = await pool.connect();
  let sessionData: SessionRow | null = null;
  let questionPosition = 0;
  let totalAnswered = 0;

  try {
    await pgClient.query("BEGIN");

    const sRes = await pgClient.query<SessionRow>(
      `SELECT topic, company_name, difficulty, question_count, status
       FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3
       FOR UPDATE`,
      [sessionId, orgId, membershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status !== "in_progress") throw new ApiError(409, "This session is already completed");
    sessionData = sRes.rows[0];

    const qRes = await pgClient.query<QuestionRow>(
      `SELECT position, answer_text, skipped
       FROM institute_interview_questions
       WHERE id = $1 AND session_id = $2
       FOR UPDATE`,
      [questionId, sessionId],
    );
    if (!qRes.rows[0]) throw new ApiError(404, "Question not found");

    // Idempotency: already answered/skipped
    if (qRes.rows[0].answer_text !== null || qRes.rows[0].skipped) {
      await pgClient.query("ROLLBACK");
      pgClient.release();

      const pos = qRes.rows[0].position;
      const nextQ = await pool.query<{ id: string; position: number; question_text: string }>(
        `SELECT id, position, question_text FROM institute_interview_questions
         WHERE session_id = $1 AND position = $2`,
        [sessionId, pos + 1],
      );
      const statusQ = await pool.query<{ status: string }>(
        `SELECT status FROM institute_interview_sessions WHERE id = $1`,
        [sessionId],
      );
      if (statusQ.rows[0]?.status === "completed") {
        res.json({ success: true, completed: true });
        return;
      }
      if (nextQ.rows[0]) {
        res.json({ success: true, completed: false, nextQuestion: nextQ.rows[0] });
        return;
      }
      res.json({ success: true, reportPending: true });
      return;
    }

    questionPosition = qRes.rows[0].position;

    if (isSkip) {
      await pgClient.query(
        `UPDATE institute_interview_questions SET skipped = true, submitted_at = now()
         WHERE id = $1 AND session_id = $2`,
        [questionId, sessionId],
      );
    } else {
      await pgClient.query(
        `UPDATE institute_interview_questions SET answer_text = $1, submitted_at = now()
         WHERE id = $2 AND session_id = $3`,
        [answerText, questionId, sessionId],
      );
    }

    const countRes = await pgClient.query<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM institute_interview_questions
       WHERE session_id = $1 AND (answer_text IS NOT NULL OR skipped = true)`,
      [sessionId],
    );
    totalAnswered = parseInt(countRes.rows[0].cnt);

    await pgClient.query("COMMIT");
  } catch (err) {
    try { await pgClient.query("ROLLBACK"); } catch {}
    pgClient.release();
    sendError(err, res, next);
    return;
  }
  pgClient.release();

  if (!sessionData) { next(new Error("Session data missing")); return; }
  const isLast = totalAnswered >= sessionData.question_count;

  if (isLast) {
    const allQs = await pool.query<{
      id: string; question_text: string; answer_text: string | null; skipped: boolean;
    }>(
      `SELECT id, question_text, answer_text, skipped
       FROM institute_interview_questions WHERE session_id = $1 ORDER BY position`,
      [sessionId],
    );
    try {
      const report = await generateReport(sessionData.topic, sessionData.company_name, sessionData.difficulty, allQs.rows);
      await applyReport(sessionId, sessionData.question_count, report);
      res.json({ success: true, completed: true });
    } catch {
      res.json({
        success: true,
        reportPending: true,
        message: "Answers saved. Click 'Generate report' to see your results.",
      });
    }
  } else {
    const priorQAs = await pool.query<{
      question_text: string; answer_text: string | null; skipped: boolean;
    }>(
      `SELECT question_text, answer_text, skipped
       FROM institute_interview_questions WHERE session_id = $1 ORDER BY position`,
      [sessionId],
    );
    const nextPosition = questionPosition + 1;
    try {
      const nextText = await generateQuestion(
        sessionData.topic,
        sessionData.company_name,
        sessionData.difficulty,
        nextPosition,
        sessionData.question_count,
        priorQAs.rows.map((r) => ({ question: r.question_text, answer: r.answer_text, skipped: r.skipped })),
      );
      await pool.query(
        `INSERT INTO institute_interview_questions (session_id, position, question_text)
         VALUES ($1, $2, $3) ON CONFLICT (session_id, position) DO NOTHING`,
        [sessionId, nextPosition, nextText],
      );
      const nextQ = await pool.query<{ id: string; position: number; question_text: string }>(
        `SELECT id, position, question_text FROM institute_interview_questions
         WHERE session_id = $1 AND position = $2`,
        [sessionId, nextPosition],
      );
      res.json({ success: true, completed: false, nextQuestion: nextQ.rows[0] });
    } catch {
      res.status(502).json({
        success: false,
        code: "AI_UNAVAILABLE",
        message: "Answer saved. Next question could not be generated — please refresh to retry.",
      });
    }
  }
}

router.post(
  "/:organizationId/sessions/:sessionId/questions/:questionId/answer",
  aiLimiter,
  (req: Request, res: Response, next: NextFunction) => { void processResponse(req, res, next, false); },
);

router.post(
  "/:organizationId/sessions/:sessionId/questions/:questionId/skip",
  aiLimiter,
  (req: Request, res: Response, next: NextFunction) => { void processResponse(req, res, next, true); },
);

// ── POST …/sessions/:sessionId/report — generate / retry report ──────────────

router.post("/:organizationId/sessions/:sessionId/report", aiLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const membershipId = await requireStudent(userId, orgId);

    const sRes = await pool.query<{
      topic: string; company_name: string | null; difficulty: string; question_count: number; status: string;
    }>(
      `SELECT topic, company_name, difficulty, question_count, status
       FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [sessionId, orgId, membershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status === "completed") {
      res.json({ success: true, alreadyCompleted: true });
      return;
    }

    const countRes = await pool.query<{ total: string; answered: string }>(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE answer_text IS NOT NULL OR skipped) AS answered
       FROM institute_interview_questions WHERE session_id = $1`,
      [sessionId],
    );
    const { total, answered } = countRes.rows[0];
    if (parseInt(answered) < parseInt(total) || parseInt(total) === 0) {
      throw new ApiError(409, "Complete all questions before generating the report");
    }

    const qRes = await pool.query<{
      id: string; question_text: string; answer_text: string | null; skipped: boolean;
    }>(
      `SELECT id, question_text, answer_text, skipped
       FROM institute_interview_questions WHERE session_id = $1 ORDER BY position`,
      [sessionId],
    );

    const { topic, company_name, difficulty, question_count } = sRes.rows[0];
    let report: ReportEval;
    try {
      report = await generateReport(topic, company_name, difficulty, qRes.rows);
    } catch {
      res.status(502).json({
        success: false,
        code: "AI_UNAVAILABLE",
        message: "AI is unavailable. Check OPENAI_API_KEY in backend/.env and try again.",
      });
      return;
    }

    await applyReport(sessionId, question_count, report);
    res.json({ success: true, completed: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ── Voice Interview ──────────────────────────────────────────────────────────


async function preGenerateAllQuestions(
  sessionId: string,
  session: { topic: string; company_name: string | null; difficulty: string; question_count: number },
): Promise<{ id: string; position: number; question_text: string }[]> {
  const existing = await pool.query<{
    id: string; position: number; question_text: string; answer_text: string | null; skipped: boolean;
  }>(
    `SELECT id, position, question_text, answer_text, skipped
     FROM institute_interview_questions WHERE session_id = $1 ORDER BY position`,
    [sessionId],
  );

  for (let pos = existing.rows.length + 1; pos <= session.question_count; pos++) {
    const priorQAs: PriorQA[] = existing.rows.map((r) => ({
      question: r.question_text, answer: r.answer_text, skipped: r.skipped,
    }));
    const qText = await generateQuestion(
      session.topic, session.company_name, session.difficulty, pos, session.question_count, priorQAs,
    );
    await pool.query(
      `INSERT INTO institute_interview_questions (session_id, position, question_text)
       VALUES ($1, $2, $3) ON CONFLICT (session_id, position) DO NOTHING`,
      [sessionId, pos, qText],
    );
    existing.rows.push({ id: "", position: pos, question_text: qText, answer_text: null, skipped: false });
  }

  const final = await pool.query<{ id: string; position: number; question_text: string }>(
    `SELECT id, position, question_text FROM institute_interview_questions
     WHERE session_id = $1 ORDER BY position`,
    [sessionId],
  );
  return final.rows;
}

// POST /:organizationId/sessions/:sessionId/voice-session — pre-generate questions for browser Speech API

router.post("/:organizationId/sessions/:sessionId/voice-session", aiLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const membershipId = await requireStudent(userId, orgId);

    const sRes = await pool.query<{
      topic: string; company_name: string | null; difficulty: string; question_count: number; status: string;
    }>(
      `SELECT topic, company_name, difficulty, question_count, status
       FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [sessionId, orgId, membershipId],
    );
    if (!sRes.rows[0]) throw new ApiError(404, "Session not found");
    if (sRes.rows[0].status !== "in_progress") throw new ApiError(409, "Session already completed");

    const session = sRes.rows[0];

    let questions: { id: string; position: number; question_text: string }[];
    try {
      questions = await preGenerateAllQuestions(sessionId, session);
    } catch {
      res.status(502).json({
        success: false,
        code: "AI_UNAVAILABLE",
        message: "Could not prepare interview questions. Check OPENAI_API_KEY and try again.",
      });
      return;
    }

    res.json({ success: true, questions });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:organizationId/sessions/:sessionId/voice-answer — save a transcribed answer

const voiceAnswerSchema = z.object({
  questionId: z.string().uuid(),
  answerText: z.string().trim().min(1).max(5000),
}).strict();

router.post("/:organizationId/sessions/:sessionId/voice-answer", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const membershipId = await requireStudent(userId, orgId);

    const parsed = voiceAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { questionId, answerText } = parsed.data;

    const sCheck = await pool.query(
      `SELECT id FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3 AND status = 'in_progress'`,
      [sessionId, orgId, membershipId],
    );
    if (!sCheck.rows[0]) throw new ApiError(404, "Active session not found");

    await pool.query(
      `UPDATE institute_interview_questions
       SET answer_text = $1, submitted_at = now()
       WHERE id = $2 AND session_id = $3 AND answer_text IS NULL AND NOT skipped`,
      [answerText, questionId, sessionId],
    );

    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:organizationId/sessions/:sessionId/voice-complete — mark all unanswered questions as skipped

router.post("/:organizationId/sessions/:sessionId/voice-complete", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const sessionId = parseId(req.params.sessionId, "session ID");
    const membershipId = await requireStudent(userId, orgId);

    const sCheck = await pool.query(
      `SELECT id FROM institute_interview_sessions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3 AND status = 'in_progress'`,
      [sessionId, orgId, membershipId],
    );
    if (!sCheck.rows[0]) { res.json({ success: true }); return; }

    await pool.query(
      `UPDATE institute_interview_questions
       SET skipped = true, submitted_at = now()
       WHERE session_id = $1 AND answer_text IS NULL AND NOT skipped`,
      [sessionId],
    );

    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

// ── Practice by Topic ────────────────────────────────────────────────────────

// 10 AI-generate requests per 15 minutes per user (stricter than mock interview)
const practiceAiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.session?.userId ?? req.ip ?? "anon",
  message: { success: false, message: "Too many AI requests. Please wait a moment and try again." },
});

// Curated question bank (static, in-process — no extra table needed)
interface BankQuestion {
  id: string;
  topic: string;
  subtopic: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  question_text: string;
  answer_text: string;
  explanation: string;
}

const QUESTION_BANK: BankQuestion[] = [
  // ── SQL ────────────────────────────────────────────────────────────────────
  { id: "sql-b-01", topic: "SQL", subtopic: "Basics", difficulty: "beginner", question_text: "What is the difference between WHERE and HAVING in SQL?", answer_text: "WHERE filters rows before aggregation; HAVING filters groups after aggregation.", explanation: "Use WHERE to filter individual rows. Once you apply GROUP BY and aggregate functions like COUNT or SUM, use HAVING to filter those groups." },
  { id: "sql-b-02", topic: "SQL", subtopic: "Basics", difficulty: "beginner", question_text: "What does SELECT DISTINCT do?", answer_text: "It returns only unique rows, removing duplicates from the result set.", explanation: "If two rows have identical values for every selected column, DISTINCT keeps only one of them." },
  { id: "sql-i-01", topic: "SQL", subtopic: "Joins", difficulty: "intermediate", question_text: "What is the difference between INNER JOIN and LEFT JOIN?", answer_text: "INNER JOIN returns only rows where the join condition matches in both tables. LEFT JOIN returns all rows from the left table plus matched rows from the right; unmatched right-side columns are NULL.", explanation: "INNER JOIN = intersection. LEFT JOIN = all of left + intersection. This matters when the right table may not have a matching row for every left-table row." },
  { id: "sql-i-02", topic: "SQL", subtopic: "Joins", difficulty: "intermediate", question_text: "Write a query to find all customers who have never placed an order.", answer_text: "SELECT c.id, c.name FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL;", explanation: "A LEFT JOIN includes all customers. WHERE o.id IS NULL keeps only those with no matching order row." },
  { id: "sql-i-03", topic: "SQL", subtopic: "Aggregation", difficulty: "intermediate", question_text: "How do you find the second highest salary from an employees table?", answer_text: "SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees);", explanation: "The inner query finds the top salary. The outer query finds the highest value below it, which is the second highest." },
  { id: "sql-a-01", topic: "SQL", subtopic: "Performance", difficulty: "advanced", question_text: "What is a covering index and when would you use one?", answer_text: "A covering index includes all columns a query needs so the database can answer the query entirely from the index without touching the table (a heap fetch). Use it when a frequently-run query selects a small, predictable set of columns.", explanation: "In PostgreSQL this is done with INCLUDE columns on a CREATE INDEX. Eliminates the extra disk I/O of a 'table lookup' per row." },
  { id: "sql-a-02", topic: "SQL", subtopic: "Window Functions", difficulty: "advanced", question_text: "Explain ROW_NUMBER(), RANK(), and DENSE_RANK() with an example showing how they differ.", answer_text: "Given scores 100, 100, 90: ROW_NUMBER → 1,2,3 (always unique); RANK → 1,1,3 (gaps after ties); DENSE_RANK → 1,1,2 (no gaps).", explanation: "ROW_NUMBER never repeats. RANK repeats for ties but skips subsequent numbers. DENSE_RANK repeats for ties without skipping." },
  // ── Python ─────────────────────────────────────────────────────────────────
  { id: "py-b-01", topic: "Python", subtopic: "Basics", difficulty: "beginner", question_text: "What is the difference between a list and a tuple in Python?", answer_text: "Lists are mutable (can be changed after creation); tuples are immutable. Tuples are slightly faster and can be used as dictionary keys.", explanation: "Use a list when you need to add, remove, or modify elements. Use a tuple for fixed collections like coordinates or database rows." },
  { id: "py-b-02", topic: "Python", subtopic: "Basics", difficulty: "beginner", question_text: "What does the __init__ method do in a Python class?", answer_text: "It is the constructor — called automatically when a new object is created. It sets up initial state by assigning values to instance attributes.", explanation: "Every class can define __init__(self, ...). self refers to the new instance being created. Without it you can still create objects, but they start with no attributes." },
  { id: "py-i-01", topic: "Python", subtopic: "List Comprehensions", difficulty: "intermediate", question_text: "Rewrite this loop as a list comprehension: squares = []; for n in range(10): squares.append(n**2)", answer_text: "squares = [n**2 for n in range(10)]", explanation: "List comprehensions are syntactic sugar: [expression for item in iterable if condition]. They are generally faster than an equivalent for-loop because the loop runs in C internally." },
  { id: "py-i-02", topic: "Python", subtopic: "Decorators", difficulty: "intermediate", question_text: "What is a Python decorator and how do you write a simple timing decorator?", answer_text: "A decorator is a function that wraps another function to extend its behaviour. Example:\nimport time\ndef timer(fn):\n    def wrapper(*args, **kwargs):\n        t0 = time.perf_counter()\n        result = fn(*args, **kwargs)\n        print(f'{fn.__name__} took {time.perf_counter()-t0:.4f}s')\n        return result\n    return wrapper", explanation: "@timer is syntactic sugar for fn = timer(fn). The wrapper runs the original function and adds timing around it." },
  { id: "py-a-01", topic: "Python", subtopic: "Memory", difficulty: "advanced", question_text: "What is the difference between deepcopy and shallow copy in Python?", answer_text: "Shallow copy (copy.copy or list[:]) creates a new container but its elements still reference the same objects. Deep copy (copy.deepcopy) recursively copies all nested objects too.", explanation: "Matters with nested mutable objects: changing a nested list in a shallow copy affects the original. A deepcopy is fully independent." },
  // ── Java ───────────────────────────────────────────────────────────────────
  { id: "java-b-01", topic: "Java", subtopic: "OOP", difficulty: "beginner", question_text: "What is the difference between an abstract class and an interface in Java?", answer_text: "An abstract class can have state (fields), concrete methods, and constructors; a class can extend only one. An interface (pre-Java 8) only declares method signatures; a class can implement many. Java 8+ interfaces can have default and static methods.", explanation: "Use an abstract class for shared behaviour with common state. Use an interface to define a contract that multiple unrelated classes can fulfil." },
  { id: "java-i-01", topic: "Java", subtopic: "Collections", difficulty: "intermediate", question_text: "What is the difference between ArrayList and LinkedList in Java? When would you use each?", answer_text: "ArrayList uses a dynamic array — O(1) random access, O(n) insert/delete in the middle. LinkedList uses doubly-linked nodes — O(n) access, O(1) insert/delete given a pointer. Use ArrayList for read-heavy lists; LinkedList for frequent insertions/deletions.", explanation: "In practice ArrayList is preferred for most use cases due to cache locality. LinkedList is rarely the right choice for general storage." },
  { id: "java-a-01", topic: "Java", subtopic: "Concurrency", difficulty: "advanced", question_text: "What is a race condition and how do you prevent it in Java?", answer_text: "A race condition occurs when two threads access shared mutable state concurrently and the outcome depends on the order of execution. Prevent it with: synchronized blocks/methods, java.util.concurrent locks (ReentrantLock), atomic variables (AtomicInteger), or immutable objects.", explanation: "The classic example is two threads both reading a counter, incrementing it, and writing back — the second write overwrites the first. synchronized ensures only one thread runs the critical section at a time." },
  // ── Data Structures ────────────────────────────────────────────────────────
  { id: "ds-b-01", topic: "Data Structures", subtopic: "Basics", difficulty: "beginner", question_text: "What is the time complexity of searching for an element in a hash map?", answer_text: "O(1) average case, O(n) worst case (when all keys hash to the same bucket).", explanation: "A good hash function distributes keys evenly, making collisions rare. With open addressing or chaining, the average lookup is constant." },
  { id: "ds-i-01", topic: "Data Structures", subtopic: "Trees", difficulty: "intermediate", question_text: "What is a binary search tree (BST) and what invariant must it satisfy?", answer_text: "A BST is a binary tree where every node's left subtree contains only values less than the node, and the right subtree contains only values greater. This invariant holds for every node recursively.", explanation: "The invariant enables O(log n) search, insert, and delete on a balanced BST. An unbalanced BST degrades to O(n) in the worst case." },
  { id: "ds-i-02", topic: "Data Structures", subtopic: "Graphs", difficulty: "intermediate", question_text: "What is the difference between BFS and DFS? When would you prefer each?", answer_text: "BFS explores level by level using a queue — finds shortest path in unweighted graphs. DFS explores as deep as possible using a stack (or recursion) — good for cycle detection, topological sort, and exhaustive path search.", explanation: "BFS guarantees the shortest path in terms of edges. DFS uses O(h) space (h = tree height) vs O(w) for BFS (w = max width), which matters on very wide or very deep graphs." },
  { id: "ds-a-01", topic: "Data Structures", subtopic: "Advanced", difficulty: "advanced", question_text: "Explain how a hash table handles collisions using separate chaining vs. open addressing.", answer_text: "Separate chaining: each bucket holds a linked list of all entries that hash there. Open addressing: when a collision occurs, probe for the next empty slot using linear, quadratic, or double-hashing probing.", explanation: "Chaining uses extra memory for pointers but handles high load factors well. Open addressing is cache-friendly but degrades with load factor > ~0.7. Most modern implementations (Java HashMap) use chaining." },
  // ── Aptitude ───────────────────────────────────────────────────────────────
  { id: "apt-b-01", topic: "Aptitude", subtopic: "Number Systems", difficulty: "beginner", question_text: "A train 180 m long passes a pole in 9 seconds. What is the speed of the train in km/h?", answer_text: "Speed = 180/9 = 20 m/s = 20 × 3.6 = 72 km/h.", explanation: "Convert m/s to km/h by multiplying by 3.6 (since 1 m/s = 3600/1000 km/h)." },
  { id: "apt-i-01", topic: "Aptitude", subtopic: "Probability", difficulty: "intermediate", question_text: "A bag has 5 red and 3 blue balls. Two balls are drawn without replacement. What is the probability both are red?", answer_text: "P = (5/8) × (4/7) = 20/56 = 5/14 ≈ 0.357.", explanation: "First draw: 5 red out of 8. Second draw: 4 red out of 7 (one red already taken). Multiply the conditional probabilities." },
  { id: "apt-a-01", topic: "Aptitude", subtopic: "Permutations", difficulty: "advanced", question_text: "In how many ways can 6 people be arranged in a row such that two specific people are always together?", answer_text: "Treat the two people as one unit → 5 units, arranged in 5! = 120 ways. The two people within the unit can swap: × 2. Total = 240.", explanation: "Combining two elements into a 'block' reduces n by 1. Multiply by the internal arrangements of the block." },
  // ── HR ─────────────────────────────────────────────────────────────────────
  { id: "hr-b-01", topic: "HR", subtopic: "Behavioural", difficulty: "beginner", question_text: "Tell me about yourself.", answer_text: "A strong answer covers: (1) a brief professional background, (2) relevant skills and recent achievements, (3) why you're interested in this role. Keep it to 2 minutes.", explanation: "Interviewers want a concise professional summary, not a life story. Use the Present–Past–Future structure: what you do now, what led here, and what you're looking for." },
  { id: "hr-i-01", topic: "HR", subtopic: "Behavioural", difficulty: "intermediate", question_text: "Describe a situation where you resolved a conflict with a team member.", answer_text: "Use the STAR method: Situation (describe the conflict), Task (your responsibility), Action (how you approached it — listen first, find common ground, escalate if needed), Result (the outcome and what you learned).", explanation: "Interviewers look for self-awareness, communication skills, and professionalism. Focus on a constructive resolution, not on winning the argument." },
  { id: "hr-a-01", topic: "HR", subtopic: "Leadership", difficulty: "advanced", question_text: "Tell me about a time you led a team through a difficult project. What was your biggest challenge?", answer_text: "STAR: Situation — the project scope/team. Task — your role. Action — how you planned, motivated, resolved blockers. Result — delivered outcome and learnings. Be specific about your challenge and what you personally did differently.", explanation: "Advanced HR questions probe leadership style, decision-making under pressure, and self-reflection. Avoid generic answers — give a real example with concrete numbers or outcomes." },
];

const PRACTICE_TOPICS = ["SQL", "Python", "Java", "Data Structures", "Aptitude", "HR"];

// GET /:organizationId/practice/bank — list curated questions
router.get("/:organizationId/practice/bank", async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireAuth(req);
    parseOrgId(req);

    const topic = typeof req.query.topic === "string" ? req.query.topic : "";
    const difficulty = typeof req.query.difficulty === "string" ? req.query.difficulty : "";

    let filtered = QUESTION_BANK;
    if (topic) filtered = filtered.filter((q) => q.topic === topic);
    if (difficulty && ["beginner", "intermediate", "advanced"].includes(difficulty)) {
      filtered = filtered.filter((q) => q.difficulty === difficulty);
    }

    res.json({ success: true, topics: PRACTICE_TOPICS, questions: filtered });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:organizationId/practice/generate — AI-generate 5 questions
const generateSchema = z.object({
  topic: z.string().trim().min(1).max(300),
  subtopic: z.string().trim().max(200).optional(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
});

router.post("/:organizationId/practice/generate", practiceAiLimiter, blockDuringExam, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireStudent(userId, orgId);

    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { topic, subtopic, difficulty } = parsed.data;

    const client = getOpenAIClient();

    const topicLine = subtopic ? `Topic: ${topic} — ${subtopic}` : `Topic: ${topic}`;
    const system = [
      "You are a technical interview coach generating a practice question set.",
      topicLine,
      `Difficulty: ${difficulty}`,
      "Generate exactly 5 distinct interview practice questions at the specified difficulty.",
      "Each question must be self-contained: include any schema, code snippet, or context a candidate needs to answer it.",
      "Vary the question types (conceptual, applied, code, scenario) where the topic allows.",
      'Return ONLY valid JSON — no markdown, no code fences — in this exact structure:',
      '{"questions":[{"question":"<question text>","answer":"<concise model answer>","explanation":"<1-2 sentences explaining why this answer is correct or key points to know>"}]}',
      "Every field must be a non-empty string. Total response under 2000 tokens.",
    ].join("\n");

    let raw = "";
    try {
      const completion = await client.chat.completions.create({
        model: OPENAI_MODEL,
        temperature: 0.6,
        max_tokens: 2000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `Generate 5 ${difficulty} ${topicLine} practice questions.` },
        ],
      });
      raw = (completion.choices[0]?.message?.content ?? "").trim();
    } catch {
      res.status(502).json({
        success: false,
        code: "AI_UNAVAILABLE",
        message: "AI is currently unavailable. Please try again or use the Question Bank.",
      });
      return;
    }

    // Strip optional markdown code fences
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

    const p = parsed2 as { questions?: unknown };
    if (!Array.isArray(p.questions) || p.questions.length === 0) {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "AI did not return questions. Please try again." });
      return;
    }

    const questions = (p.questions as { question?: unknown; answer?: unknown; explanation?: unknown }[])
      .slice(0, 5)
      .filter((q) => typeof q.question === "string" && typeof q.answer === "string")
      .map((q, i) => ({
        id: `ai-${Date.now()}-${i}`,
        topic,
        subtopic: subtopic ?? null,
        difficulty,
        question_text: String(q.question).slice(0, 3000),
        answer_text: String(q.answer).slice(0, 5000),
        explanation: typeof q.explanation === "string" ? q.explanation.slice(0, 2000) : "",
      }));

    if (questions.length === 0) {
      res.status(502).json({ success: false, code: "AI_BAD_RESPONSE", message: "AI returned no valid questions. Please try again." });
      return;
    }

    res.json({ success: true, questions });
  } catch (err) {
    sendError(err, res, next);
  }
});

// GET /:organizationId/practice/saved — list saved questions
router.get("/:organizationId/practice/saved", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const r = await pool.query(
      `SELECT id, source, topic, subtopic, difficulty, question_text, answer_text, explanation, bank_question_id, created_at
       FROM institute_practice_saved_questions
       WHERE organization_id = $1 AND student_membership_id = $2
       ORDER BY created_at DESC`,
      [orgId, membershipId],
    );
    res.json({ success: true, saved: r.rows });
  } catch (err) {
    sendError(err, res, next);
  }
});

// POST /:organizationId/practice/saved — save a question
const saveSchema = z.object({
  source: z.enum(["bank", "ai"]),
  topic: z.string().trim().min(1).max(300),
  subtopic: z.string().trim().max(200).optional(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  question_text: z.string().trim().min(1).max(3000),
  answer_text: z.string().trim().min(1).max(5000),
  explanation: z.string().trim().max(2000).optional(),
  bank_question_id: z.string().trim().max(100).optional(),
});

router.post("/:organizationId/practice/saved", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const parsed = saveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
      return;
    }
    const { source, topic, subtopic, difficulty, question_text, answer_text, explanation, bank_question_id } = parsed.data;

    const r = await pool.query<{ id: string }>(
      `INSERT INTO institute_practice_saved_questions
         (organization_id, student_membership_id, source, topic, subtopic, difficulty, question_text, answer_text, explanation, bank_question_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT ON CONSTRAINT ipsq_bank_unique_idx DO NOTHING
       RETURNING id`,
      [orgId, membershipId, source, topic, subtopic ?? null, difficulty, question_text, answer_text, explanation ?? null, bank_question_id ?? null],
    );
    res.status(201).json({ success: true, id: r.rows[0]?.id ?? null, alreadySaved: !r.rows[0] });
  } catch (err) {
    sendError(err, res, next);
  }
});

// DELETE /:organizationId/practice/saved/:savedId — unsave a question
router.delete("/:organizationId/practice/saved/:savedId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const savedId = parseId(req.params.savedId, "saved question ID");

    await pool.query(
      `DELETE FROM institute_practice_saved_questions
       WHERE id = $1 AND organization_id = $2 AND student_membership_id = $3`,
      [savedId, orgId, membershipId],
    );
    res.json({ success: true });
  } catch (err) {
    sendError(err, res, next);
  }
});

export default router;

