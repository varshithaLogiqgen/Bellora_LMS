import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import { evaluateAndIssueCompletion } from "./institute-completion-service.js";

const router = Router();
const uuid = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const questionSchema = z.object({
  prompt: z.string().trim().max(2000).default(""),
  options: z.array(z.string().trim().max(500)).min(2).max(6).default(["", ""]),
  correctOptionIndex: z.number().int().min(0).max(5).default(0),
}).strict().refine(
  (question) => question.correctOptionIndex < question.options.length,
  "Choose a correct option for each question",
);

const createQuizSchema = z.object({
  title: z.string().trim().max(200).default(""),
  instructions: z.string().trim().max(5000).default(""),
  passingScore: z.number().finite().min(1).max(100).default(70),
  attemptLimit: z.number().int().min(1).max(50).default(1),
  questions: z.array(questionSchema).max(100).default([]),
  status: z.enum(["draft", "published"]).default("draft"),
}).strict();

const updateQuizSchema = z.object({
  title: z.string().trim().max(200).optional(),
  instructions: z.string().trim().max(5000).optional(),
  passingScore: z.number().finite().min(1).max(100).optional(),
  attemptLimit: z.number().int().min(1).max(50).optional(),
  questions: z.array(questionSchema).max(100).optional(),
  status: z.enum(["draft", "published"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

const attemptSchema = z.object({
  requestKey: uuid,
  answers: z.array(z.object({
    questionId: uuid,
    optionId: uuid,
  }).strict()).max(100),
}).strict().refine(
  (value) => new Set(value.answers.map((answer) => answer.questionId)).size === value.answers.length,
  "Submit exactly one answer for each question",
);

type QuizQuestionInput = z.infer<typeof questionSchema>;
type QuizRow = {
  id: string;
  batch_id: string;
  organization_id: string;
  title: string;
  instructions: string;
  passing_score: string | number;
  attempt_limit: number;
  status: "draft" | "published";
};

function orgId(req: Request) {
  return String(req.params.organizationId);
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
  } else if (error instanceof z.ZodError) {
    res.status(400).json({
      success: false,
      message: error.issues[0]?.message ?? "Invalid request",
    });
  } else {
    next(error);
  }
}

async function getMembership(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
) {
  const result = await db.query<{ id: string; role: string }>(
    `SELECT m.id, m.role
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.status = 'active'
       AND u.status = 'active' AND o.type = 'institute' AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active Institute membership is required");
  return result.rows[0];
}

async function requireAssignedTeacher(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const membership = await getMembership(db, userId, organizationId);
  if (membership.role !== "teacher") {
    throw new ApiError(403, "Active Institute Teacher access is required");
  }
  const assignment = await db.query(
    `SELECT 1
     FROM institute_batch_teachers a
     JOIN memberships m ON m.id = a.teacher_membership_id
       AND m.organization_id = a.organization_id
       AND m.organization_type = 'institute'
       AND m.role = 'teacher' AND m.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN institute_batches b ON b.id = a.batch_id
       AND b.organization_id = a.organization_id
     JOIN organizations o ON o.id = b.organization_id
       AND o.type = 'institute' AND o.status = 'active'
     WHERE a.organization_id = $1 AND a.batch_id = $2 AND m.user_id = $3`,
    [organizationId, batchId, userId],
  );
  if (!assignment.rowCount) throw new ApiError(403, "You are not assigned to this batch");
  return membership;
}

async function studentEnrollment(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
  lock = false,
) {
  const member = await getMembership(db, userId, organizationId);
  if (member.role !== "student") {
    throw new ApiError(403, "Active Institute Student access is required");
  }
  const enrollment = await db.query(
    `SELECT e.batch_id
     FROM institute_batch_enrollments e
     JOIN memberships m ON m.id = e.student_membership_id
       AND m.organization_id = e.organization_id
       AND m.organization_type = 'institute'
       AND m.role = 'student' AND m.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = e.organization_id
       AND o.type = 'institute' AND o.status = 'active'
     WHERE e.organization_id = $1 AND e.batch_id = $2
       AND e.student_membership_id = $3${lock ? " FOR UPDATE OF e" : ""}`,
    [organizationId, batchId, member.id],
  );
  if (!enrollment.rowCount) {
    throw new ApiError(403, "Active enrollment in this batch is required");
  }
  return member;
}

async function teacherBatch<T>(
  req: Request,
  batchId: string,
  action: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const organization = await client.query(
      `SELECT id FROM organizations
       WHERE id=$1 AND type='institute' AND status='active' FOR UPDATE`,
      [orgId(req)],
    );
    if (!organization.rowCount) throw new ApiError(403, "Institute is unavailable");
    if (!req.session.userId) throw new ApiError(401, "Please sign in");
    await requireAssignedTeacher(client, req.session.userId, orgId(req), batchId);
    const batch = await client.query(
      "SELECT id FROM institute_batches WHERE id=$1 AND organization_id=$2 FOR UPDATE",
      [batchId, orgId(req)],
    );
    if (!batch.rowCount) throw new ApiError(404, "Batch not found");
    const value = await action(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function validateQuestions(
  title: string,
  questions: QuizQuestionInput[],
) {
  if (!title.trim()) throw new ApiError(400, "Enter a quiz title before publishing");
  if (!questions.length) throw new ApiError(400, "Add at least one question before publishing");
  for (const [index, question] of questions.entries()) {
    if (!question.prompt.trim()) {
      throw new ApiError(400, `Enter a prompt for question ${index + 1}`);
    }
    if (question.options.length < 2 || question.options.some((option) => !option.trim())) {
      throw new ApiError(400, `Enter at least two options for question ${index + 1}`);
    }
    const normalized = question.options.map((option) => option.trim().toLocaleLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      throw new ApiError(400, `Question ${index + 1} has duplicate options`);
    }
    if (question.correctOptionIndex >= question.options.length) {
      throw new ApiError(400, `Choose a correct option for question ${index + 1}`);
    }
  }
}

async function readQuestions(
  db: Pick<PoolClient, "query">,
  quiz: Pick<QuizRow, "id" | "batch_id" | "organization_id">,
): Promise<QuizQuestionInput[]> {
  const result = await db.query<{
    prompt: string;
    options: string[];
    correct_index: number;
  }>(
    `SELECT q.prompt,
       COALESCE(
         json_agg(o.option_text ORDER BY o.position) FILTER (WHERE o.id IS NOT NULL),
         '[]'::json
       ) AS options,
       COALESCE(
         min(o.position) FILTER (WHERE o.is_correct),
         0
       )::int AS correct_index
     FROM institute_quiz_questions q
     LEFT JOIN institute_quiz_options o
       ON o.question_id = q.id AND o.quiz_id = q.quiz_id
      AND o.batch_id = q.batch_id AND o.organization_id = q.organization_id
     WHERE q.quiz_id=$1 AND q.batch_id=$2 AND q.organization_id=$3
     GROUP BY q.id
     ORDER BY q.position, q.id`,
    [quiz.id, quiz.batch_id, quiz.organization_id],
  );
  return result.rows.map((row) => ({
    prompt: row.prompt,
    options: row.options,
    correctOptionIndex: row.correct_index,
  }));
}

async function writeQuestions(
  db: Pick<PoolClient, "query">,
  quiz: Pick<QuizRow, "id" | "batch_id" | "organization_id">,
  questions: QuizQuestionInput[],
) {
  await db.query(
    `DELETE FROM institute_quiz_questions
     WHERE quiz_id=$1 AND batch_id=$2 AND organization_id=$3`,
    [quiz.id, quiz.batch_id, quiz.organization_id],
  );
  for (const [position, question] of questions.entries()) {
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO institute_quiz_questions
       (quiz_id,batch_id,organization_id,prompt,position)
       VALUES($1,$2,$3,$4,$5) RETURNING id`,
      [quiz.id, quiz.batch_id, quiz.organization_id, question.prompt, position],
    );
    const questionId = inserted.rows[0].id;
    for (const [optionPosition, option] of question.options.entries()) {
      await db.query(
        `INSERT INTO institute_quiz_options
         (question_id,quiz_id,batch_id,organization_id,option_text,is_correct,position)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          questionId, quiz.id, quiz.batch_id, quiz.organization_id,
          option, optionPosition === question.correctOptionIndex, optionPosition,
        ],
      );
    }
  }
}

async function listQuizzes(
  organizationId: string,
  batchId: string,
  role: "teacher" | "student",
  membershipId: string,
) {
  const includeKey = role === "teacher";
  const result = await pool.query(
    `SELECT q.id,q.title,q.instructions,q.passing_score,q.attempt_limit,q.status,
       ${role === "teacher" ? `EXISTS (
         SELECT 1 FROM institute_quiz_attempts attempts
         WHERE attempts.quiz_id=q.id AND attempts.batch_id=q.batch_id
           AND attempts.organization_id=q.organization_id
       )` : "false"} AS has_attempts,
       COALESCE((
         SELECT jsonb_agg(
           jsonb_build_object(
             'id',question.id,
             'prompt',question.prompt,
             'position',question.position,
             'options',(
               SELECT COALESCE(jsonb_agg(
                 jsonb_build_object(
                   'id',option.id,
                   'text',option.option_text
                   ${includeKey ? ", 'isCorrect',option.is_correct" : ""}
                 ) ORDER BY option.position
               ),'[]'::jsonb)
               FROM institute_quiz_options option
               WHERE option.question_id=question.id
                 AND option.quiz_id=question.quiz_id
                 AND option.batch_id=question.batch_id
                 AND option.organization_id=question.organization_id
             )
           ) ORDER BY question.position,question.id
         )
         FROM institute_quiz_questions question
         WHERE question.quiz_id=q.id AND question.batch_id=q.batch_id
           AND question.organization_id=q.organization_id
       ),'[]'::jsonb) AS questions,
       ${role === "student" ? `(
         SELECT COALESCE(jsonb_agg(
           jsonb_build_object(
             'id',attempt.id,
             'attempt_number',attempt.attempt_number,
             'score',attempt.score,
             'passed',attempt.passed,
             'submitted_at',attempt.submitted_at
           ) ORDER BY attempt.attempt_number DESC
         ),'[]'::jsonb)
         FROM institute_quiz_attempts attempt
         WHERE attempt.quiz_id=q.id AND attempt.batch_id=q.batch_id
           AND attempt.organization_id=q.organization_id
           AND attempt.student_membership_id=$4
       ) AS attempts,
       (
         SELECT count(*)::int FROM institute_quiz_attempts attempt
         WHERE attempt.quiz_id=q.id AND attempt.batch_id=q.batch_id
           AND attempt.organization_id=q.organization_id
           AND attempt.student_membership_id=$4
       ) AS attempts_taken,
       EXISTS (
         SELECT 1 FROM institute_quiz_attempts attempt
         WHERE attempt.quiz_id=q.id AND attempt.batch_id=q.batch_id
           AND attempt.organization_id=q.organization_id
           AND attempt.student_membership_id=$4 AND attempt.passed
       ) AS student_passed` : "NULL::jsonb AS attempts, 0::int AS attempts_taken, false AS student_passed"}
     FROM institute_quizzes q
     WHERE q.organization_id=$1 AND q.batch_id=$2
       AND ($3::text='teacher' OR q.status='published')
     ORDER BY q.created_at,q.id`,
    role === "student"
      ? [organizationId, batchId, role, membershipId]
      : [organizationId, batchId, role],
  );
  return result.rows;
}

router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const parsed = uuid.safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid institute ID" });
    return;
  }
  try {
    await getMembership(pool, req.session.userId, parsed.data);
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/batches/:batchId/quizzes", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const membership = await getMembership(pool, req.session.userId!, orgId(req));
    if (membership.role === "teacher") {
      await requireAssignedTeacher(pool, req.session.userId!, orgId(req), batchId);
    } else if (membership.role === "student") {
      await studentEnrollment(pool, req.session.userId!, orgId(req), batchId);
    } else {
      throw new ApiError(403, "Teacher or Student access is required");
    }
    const quizzes = await listQuizzes(orgId(req), batchId, membership.role, membership.id);
    res.json({ success: true, quizzes });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post("/:organizationId/batches/:batchId/quizzes", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const input = createQuizSchema.parse(req.body);
    const quiz = await teacherBatch(req, batchId, async (client) => {
      if (input.status === "published") validateQuestions(input.title, input.questions);
      const inserted = await client.query<QuizRow>(
        `INSERT INTO institute_quizzes
         (organization_id,batch_id,title,instructions,passing_score,attempt_limit,status,created_by_user_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id,batch_id,organization_id,title,instructions,
           passing_score,attempt_limit,status`,
        [
          orgId(req), batchId, input.title, input.instructions,
          input.passingScore, input.attemptLimit, input.status, req.session.userId,
        ],
      );
      await writeQuestions(client, inserted.rows[0], input.questions);
      return inserted.rows[0];
    });
    res.status(201).json({ success: true, quiz });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch(
  "/:organizationId/batches/:batchId/quizzes/:quizId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const quizId = uuid.parse(req.params.quizId);
      const input = updateQuizSchema.parse(req.body);
      const quiz = await teacherBatch(req, batchId, async (client) => {
        const found = await client.query<QuizRow>(
          `SELECT id,batch_id,organization_id,title,instructions,
             passing_score,attempt_limit,status
           FROM institute_quizzes
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3 FOR UPDATE`,
          [quizId, batchId, orgId(req)],
        );
        const current = found.rows[0];
        if (!current) throw new ApiError(404, "Quiz not found in this batch");
        const attempts = await client.query(
          `SELECT 1 FROM institute_quiz_attempts
           WHERE quiz_id=$1 AND batch_id=$2 AND organization_id=$3 LIMIT 1`,
          [quizId, batchId, orgId(req)],
        );
        const locked = Boolean(attempts.rowCount);
        if (locked && (
          input.questions !== undefined ||
          input.passingScore !== undefined ||
          input.attemptLimit !== undefined ||
          (input.status !== undefined && input.status !== current.status)
        )) {
          throw new ApiError(
            409,
            "Questions, answer key, passing score, and attempt limit are locked after the first attempt",
          );
        }
        const values = {
          title: input.title ?? current.title,
          instructions: input.instructions ?? current.instructions,
          passingScore: input.passingScore ?? Number(current.passing_score),
          attemptLimit: input.attemptLimit ?? current.attempt_limit,
          status: input.status ?? current.status,
        };
        const questions = input.questions ?? await readQuestions(client, current);
        if (values.status === "published") validateQuestions(values.title, questions);
        const updated = await client.query<QuizRow>(
          `UPDATE institute_quizzes
           SET title=$1,instructions=$2,passing_score=$3,attempt_limit=$4,
             status=$5,updated_at=now()
           WHERE id=$6 AND batch_id=$7 AND organization_id=$8
           RETURNING id,batch_id,organization_id,title,instructions,
             passing_score,attempt_limit,status`,
          [
            values.title, values.instructions, values.passingScore,
            values.attemptLimit, values.status, quizId, batchId, orgId(req),
          ],
        );
        if (input.questions !== undefined) {
          await writeQuestions(client, updated.rows[0], input.questions);
        }
        return updated.rows[0];
      });
      res.json({ success: true, quiz });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.get(
  "/:organizationId/batches/:batchId/quizzes/:quizId/results",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const quizId = uuid.parse(req.params.quizId);
      const results = await teacherBatch(req, batchId, async (client) => {
        const quiz = await client.query(
          `SELECT id,title,passing_score,attempt_limit
           FROM institute_quizzes
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3`,
          [quizId, batchId, orgId(req)],
        );
        if (!quiz.rows[0]) throw new ApiError(404, "Quiz not found");
        const attempts = await client.query(
          `SELECT m.id AS student_membership_id,u.full_name,u.email,
             a.id AS attempt_id,a.attempt_number,a.score,a.passed,a.submitted_at,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'prompt',question.prompt,
                 'selected_option',selected.option_text,
                 'correct_option',correct.option_text,
                 'correct',selected.is_correct
               ) ORDER BY question.position)
               FROM institute_quiz_attempt_answers answer
               JOIN institute_quiz_questions question
                 ON question.id=answer.question_id AND question.quiz_id=answer.quiz_id
                 AND question.batch_id=answer.batch_id
                 AND question.organization_id=answer.organization_id
               JOIN institute_quiz_options selected
                 ON selected.id=answer.option_id AND selected.question_id=question.id
                 AND selected.quiz_id=question.quiz_id AND selected.batch_id=question.batch_id
                 AND selected.organization_id=question.organization_id
               JOIN institute_quiz_options correct
                 ON correct.question_id=question.id AND correct.quiz_id=question.quiz_id
                 AND correct.batch_id=question.batch_id
                 AND correct.organization_id=question.organization_id
                 AND correct.is_correct
               WHERE answer.attempt_id=a.id
             ),'[]'::jsonb) AS answers
           FROM institute_batch_enrollments e
           JOIN memberships m ON m.id=e.student_membership_id
             AND m.organization_id=e.organization_id
             AND m.organization_type='institute' AND m.role='student' AND m.status='active'
           JOIN users u ON u.id=m.user_id AND u.status='active'
           LEFT JOIN institute_quiz_attempts a
             ON a.quiz_id=$1 AND a.batch_id=e.batch_id
             AND a.organization_id=e.organization_id
             AND a.student_membership_id=e.student_membership_id
           WHERE e.organization_id=$2 AND e.batch_id=$3
           ORDER BY lower(u.full_name),u.id,a.attempt_number`,
          [quizId, orgId(req), batchId],
        );
        return { quiz: quiz.rows[0], attempts: attempts.rows };
      });
      res.json({ success: true, ...results });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.post(
  "/:organizationId/batches/:batchId/quizzes/:quizId/attempts",
  async (req, res, next) => {
    const parsedBody = attemptSchema.safeParse(req.body);
    const parsedBatchId = uuid.safeParse(req.params.batchId);
    const parsedQuizId = uuid.safeParse(req.params.quizId);
    if (!parsedBody.success || !parsedBatchId.success || !parsedQuizId.success) {
      sendError(parsedBody.success
        ? new ApiError(400, "Enter a valid batch and quiz.")
        : parsedBody.error, res, next);
      return;
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!req.session.userId) throw new ApiError(401, "Please sign in");
      const membership = await studentEnrollment(
        client,
        req.session.userId,
        orgId(req),
        parsedBatchId.data,
        true,
      );
      const found = await client.query<QuizRow>(
        `SELECT id,batch_id,organization_id,title,instructions,
           passing_score,attempt_limit,status
         FROM institute_quizzes
         WHERE id=$1 AND batch_id=$2 AND organization_id=$3
         FOR UPDATE`,
        [parsedQuizId.data, parsedBatchId.data, orgId(req)],
      );
      const quiz = found.rows[0];
      if (!quiz || quiz.status !== "published") {
        throw new ApiError(404, "Published quiz not found in this batch");
      }

      const prior = await client.query(
        `SELECT id,attempt_number,score,passed,submitted_at
         FROM institute_quiz_attempts
         WHERE quiz_id=$1 AND batch_id=$2 AND organization_id=$3
           AND student_membership_id=$4 AND request_key=$5`,
        [
          quiz.id, parsedBatchId.data, orgId(req), membership.id,
          parsedBody.data.requestKey,
        ],
      );
      if (prior.rows[0]) {
        const count = await client.query<{ total: string; has_passed: boolean }>(
          `SELECT count(*)::int AS total,
             COALESCE(bool_or(passed),false) AS has_passed
           FROM institute_quiz_attempts
           WHERE quiz_id=$1 AND student_membership_id=$2`,
          [quiz.id, membership.id],
        );
        await client.query("COMMIT");
        res.json({
          success: true,
          attempt: prior.rows[0],
          attemptsRemaining: count.rows[0].has_passed
            ? 0
            : Math.max(0, quiz.attempt_limit - Number(count.rows[0].total)),
          idempotentReplay: true,
        });
        return;
      }

      const currentAttempts = await client.query<{ total: string; has_passed: boolean }>(
        `SELECT count(*)::int AS total,
           COALESCE(bool_or(passed),false) AS has_passed
         FROM institute_quiz_attempts
         WHERE quiz_id=$1 AND batch_id=$2 AND organization_id=$3
           AND student_membership_id=$4`,
        [quiz.id, parsedBatchId.data, orgId(req), membership.id],
      );
      const attemptCount = Number(currentAttempts.rows[0].total);
      if (currentAttempts.rows[0].has_passed) {
        throw new ApiError(409, "You have passed this quiz; no more attempts are available");
      }
      if (attemptCount >= quiz.attempt_limit) {
        throw new ApiError(409, "You have reached the attempt limit for this quiz");
      }

      const questions = await client.query<{
        id: string;
        correct_option_id: string | null;
      }>(
        `SELECT q.id,
           (
             SELECT o.id FROM institute_quiz_options o
             WHERE o.question_id=q.id AND o.quiz_id=q.quiz_id
               AND o.batch_id=q.batch_id AND o.organization_id=q.organization_id
               AND o.is_correct
             LIMIT 1
           ) AS correct_option_id
         FROM institute_quiz_questions q
         WHERE q.quiz_id=$1 AND q.batch_id=$2 AND q.organization_id=$3
         ORDER BY q.position,q.id`,
        [quiz.id, parsedBatchId.data, orgId(req)],
      );
      if (!questions.rows.length) throw new ApiError(409, "This quiz has no valid questions");
      if (parsedBody.data.answers.length !== questions.rows.length) {
        throw new ApiError(400, "Answer every question before submitting");
      }
      const questionMap = new Map(questions.rows.map((question) => [question.id, question]));
      let correctCount = 0;
      for (const answer of parsedBody.data.answers) {
        const question = questionMap.get(answer.questionId);
        if (!question) throw new ApiError(400, "An answer does not belong to this quiz");
        const selected = await client.query<{ is_correct: boolean }>(
          `SELECT is_correct FROM institute_quiz_options
           WHERE id=$1 AND question_id=$2 AND quiz_id=$3
             AND batch_id=$4 AND organization_id=$5`,
          [
            answer.optionId, answer.questionId, quiz.id,
            parsedBatchId.data, orgId(req),
          ],
        );
        if (!selected.rows[0]) {
          throw new ApiError(400, "An answer option does not belong to its question");
        }
        if (!question.correct_option_id) {
          throw new ApiError(409, "This quiz contains an invalid question");
        }
        if (selected.rows[0].is_correct) correctCount += 1;
      }

      const score = Math.round((correctCount / questions.rows.length) * 10_000) / 100;
      const passed = score >= Number(quiz.passing_score);
      const inserted = await client.query(
        `INSERT INTO institute_quiz_attempts
         (organization_id,batch_id,quiz_id,student_membership_id,
          attempt_number,request_key,score,passed)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id,attempt_number,score,passed,submitted_at`,
        [
          orgId(req), parsedBatchId.data, quiz.id, membership.id,
          attemptCount + 1, parsedBody.data.requestKey, score, passed,
        ],
      );
      const attempt = inserted.rows[0];
      for (const answer of parsedBody.data.answers) {
        await client.query(
          `INSERT INTO institute_quiz_attempt_answers
           (attempt_id,quiz_id,batch_id,organization_id,question_id,option_id)
           VALUES($1,$2,$3,$4,$5,$6)`,
          [
            attempt.id, quiz.id, parsedBatchId.data, orgId(req),
            answer.questionId, answer.optionId,
          ],
        );
      }
      await evaluateAndIssueCompletion(
        client,
        orgId(req),
        parsedBatchId.data,
        membership.id,
      );
      await client.query("COMMIT");
      res.status(201).json({
        success: true,
        attempt,
        attemptsRemaining: passed ? 0 : Math.max(0, quiz.attempt_limit - attemptCount - 1),
        idempotentReplay: false,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      sendError(error, res, next);
    } finally {
      client.release();
    }
  },
);

export default router;
