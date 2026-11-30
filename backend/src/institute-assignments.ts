import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import multer from "multer";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import { evaluateAndIssueCompletion } from "./institute-completion-service.js";

const router = Router();
const uploadDirectory = resolve(
  process.env.INSTITUTE_LEARNING_UPLOAD_DIR ?? "uploads/institute-learning",
);
const uuid = z.string().uuid();
const formats = ["written", "file", "either", "url"] as const;
const allowedTypes: Record<string, string[]> = {
  ".csv": ["text/csv", "application/vnd.ms-excel"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".pdf": ["application/pdf"],
  ".ppt": ["application/vnd.ms-powerpoint"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ".txt": ["text/plain"],
  ".xls": ["application/vnd.ms-excel"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ".mov": ["video/quicktime"],
  ".mp4": ["video/mp4"],
  ".webm": ["video/webm"],
};

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const assignmentFields = z.object({
  title: z.string().trim().max(200).default(""),
  instructions: z.string().trim().max(10_000).default(""),
  deadline: z.string().datetime({ offset: true }).nullable().default(null),
  maximumScore: z.coerce.number().finite().positive().max(1_000_000).default(100),
  submissionFormat: z.enum(formats).default("either"),
  status: z.enum(["draft", "published"]).default("draft"),
}).strict();

const updateFields = z.object({
  title: z.string().trim().max(200).optional(),
  instructions: z.string().trim().max(10_000).optional(),
  deadline: z.string().datetime({ offset: true }).nullable().optional(),
  maximumScore: z.number().finite().positive().max(1_000_000).optional(),
  submissionFormat: z.enum(formats).optional(),
  status: z.enum(["draft", "published"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

const gradeSchema = z.object({
  score: z.number().finite().min(0).max(1_000_000),
  feedback: z.string().max(10_000).default(""),
  release: z.boolean().default(false),
}).strict();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      void mkdir(uploadDirectory, { recursive: true })
        .then(() => callback(null, uploadDirectory))
        .catch((error: NodeJS.ErrnoException) => callback(error, uploadDirectory));
    },
    filename: (_req, file, callback) =>
      callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1, fields: 4, fieldSize: 20_000, parts: 6 },
  fileFilter: (_req, file, callback) => {
    const types = allowedTypes[extname(file.originalname).toLowerCase()];
    if (!types || !types.includes(file.mimetype)) {
      callback(new ApiError(400, "Choose a supported document or video file"));
      return;
    }
    callback(null, true);
  },
});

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

async function assignedTeacher(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const member = await getMembership(db, userId, organizationId);
  if (member.role !== "teacher") throw new ApiError(403, "Active Institute Teacher access is required");
  const assignment = await db.query(
    `SELECT 1 FROM institute_batch_teachers a
     JOIN memberships m ON m.id = a.teacher_membership_id
       AND m.organization_id = a.organization_id
       AND m.organization_type = 'institute'
       AND m.role = 'teacher' AND m.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE a.organization_id = $1 AND a.batch_id = $2 AND m.user_id = $3`,
    [organizationId, batchId, userId],
  );
  if (!assignment.rowCount) throw new ApiError(403, "You are not assigned to this batch");
  return member;
}

async function enrolledStudent(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const member = await getMembership(db, userId, organizationId);
  if (member.role !== "student") throw new ApiError(403, "Active Institute Student access is required");
  const enrollment = await db.query(
    `SELECT 1 FROM institute_batch_enrollments e
     JOIN memberships m ON m.id = e.student_membership_id
       AND m.organization_id = e.organization_id
       AND m.organization_type = 'institute'
       AND m.role = 'student' AND m.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE e.organization_id = $1 AND e.batch_id = $2 AND m.user_id = $3`,
    [organizationId, batchId, userId],
  );
  if (!enrollment.rowCount) throw new ApiError(403, "Active enrollment in this batch is required");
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
      `SELECT id FROM organizations WHERE id=$1 AND type='institute' AND status='active' FOR UPDATE`,
      [orgId(req)],
    );
    if (!organization.rowCount) throw new ApiError(403, "Institute is unavailable");
    if (!req.session.userId) throw new ApiError(401, "Please sign in");
    await assignedTeacher(client, req.session.userId, orgId(req), batchId);
    const batch = await client.query(
      "SELECT id FROM institute_batches WHERE id=$1 AND organization_id=$2 FOR UPDATE",
      [batchId, orgId(req)],
    );
    if (!batch.rowCount) throw new ApiError(404, "Batch not found");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function removeFile(filename: string | null) {
  if (!filename || basename(filename) !== filename) return;
  try {
    await unlink(resolve(uploadDirectory, filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Could not remove replaced institute assignment file:", error);
    }
  }
}

function withSubmissionUpload(
  req: Request,
  res: Response,
  next: NextFunction,
  action: () => Promise<void>,
) {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(new ApiError(
        400,
        error.code === "LIMIT_FILE_SIZE"
          ? "Files must be 100 MB or smaller"
          : "Upload one supported file and the expected submission fields",
      ));
      return;
    }
    if (error) {
      sendError(error, res, next);
      return;
    }
    void action().catch(async (failure: unknown) => {
      await removeFile(req.file?.filename ?? null);
      sendError(failure, res, next);
    });
  });
}

function storedPath(filename: string) {
  if (
    basename(filename) !== filename ||
    !/^[a-f0-9-]+\.(csv|doc|docx|pdf|ppt|pptx|txt|xls|xlsx|mov|mp4|webm)$/i.test(filename)
  ) throw new ApiError(404, "Submission file not found");
  return resolve(uploadDirectory, filename);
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

router.get("/:organizationId/batches/:batchId/assignments", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const membership = await getMembership(pool, req.session.userId!, orgId(req));
    if (membership.role === "teacher") {
      await assignedTeacher(pool, req.session.userId!, orgId(req), batchId);
    } else if (membership.role === "student") {
      await enrolledStudent(pool, req.session.userId!, orgId(req), batchId);
    } else {
      throw new ApiError(403, "Teacher or Student access is required");
    }
    const result = await pool.query(
      `SELECT a.id, a.batch_id, a.title, a.instructions, a.deadline,
         a.maximum_score, a.submission_format, a.status,
         s.id AS submission_id, s.submitted_at,
         CASE WHEN s.score IS NOT NULL AND s.released_at IS NOT NULL THEN 'Graded'
              WHEN s.id IS NOT NULL THEN 'Submitted' ELSE 'Not submitted' END AS submission_status,
         CASE WHEN s.released_at IS NOT NULL THEN s.score ELSE NULL END AS score,
         CASE WHEN s.released_at IS NOT NULL THEN s.feedback ELSE NULL END AS feedback,
         s.written_answer,
         CASE WHEN s.released_at IS NOT NULL THEN s.graded_at ELSE NULL END AS graded_at,
         s.original_filename AS submission_filename,
         s.submission_url
       FROM institute_assignments a
       LEFT JOIN institute_assignment_submissions s
         ON s.assignment_id = a.id
        AND s.batch_id = a.batch_id
        AND s.organization_id = a.organization_id
        AND s.student_membership_id = $4
       WHERE a.organization_id = $1 AND a.batch_id = $2
         AND ($3::text = 'teacher' OR a.status = 'published')
       ORDER BY a.deadline NULLS LAST, a.created_at`,
      [orgId(req), batchId, membership.role, membership.id],
    );
    res.json({ success: true, assignments: result.rows });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post("/:organizationId/batches/:batchId/assignments", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const input = assignmentFields.parse(req.body);
    const assignment = await teacherBatch(req, batchId, async (client) => {
      if (input.status === "published") validatePublish(input);
      const result = await client.query(
        `INSERT INTO institute_assignments
          (organization_id,batch_id,title,instructions,deadline,maximum_score,submission_format,status,created_by_user_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id,batch_id,title,instructions,deadline,maximum_score,submission_format,status`,
        [
          orgId(req), batchId, input.title, input.instructions, input.deadline,
          input.maximumScore, input.submissionFormat, input.status, req.session.userId,
        ],
      );
      return result.rows[0];
    });
    res.status(201).json({ success: true, assignment });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch(
  "/:organizationId/batches/:batchId/assignments/:assignmentId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const assignmentId = uuid.parse(req.params.assignmentId);
      const input = updateFields.parse(req.body);
      const assignment = await teacherBatch(req, batchId, async (client) => {
        const existing = await client.query(
          `SELECT * FROM institute_assignments
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3 FOR UPDATE`,
          [assignmentId, batchId, orgId(req)],
        );
        if (!existing.rows[0]) throw new ApiError(404, "Assignment not found in this batch");
        const current = existing.rows[0];
        const values = {
          title: input.title ?? current.title,
          instructions: input.instructions ?? current.instructions,
          deadline: input.deadline === undefined ? current.deadline : input.deadline,
          maximumScore: input.maximumScore ?? Number(current.maximum_score),
          submissionFormat: input.submissionFormat ?? current.submission_format,
          status: input.status ?? current.status,
        };
        if (values.status === "published") validatePublish(values);
        const updated = await client.query(
          `UPDATE institute_assignments
           SET title=$1,instructions=$2,deadline=$3,maximum_score=$4,
               submission_format=$5,status=$6,updated_at=now()
           WHERE id=$7 AND batch_id=$8 AND organization_id=$9
           RETURNING id,batch_id,title,instructions,deadline,maximum_score,submission_format,status`,
          [
            values.title, values.instructions, values.deadline,
            values.maximumScore, values.submissionFormat, values.status,
            assignmentId, batchId, orgId(req),
          ],
        );
        // Notify enrolled students when an assignment is first published
        if (values.status === "published" && current.status !== "published") {
          await client.query(
            `INSERT INTO notifications
               (organization_id, recipient_user_id, kind, subject_id, title, message)
             SELECT a.organization_id, u.id, 'institute_assignment_published', a.id,
               'New assignment: ' || a.title,
               'A new assignment has been published in your batch. Open My courses to see it.'
             FROM institute_assignments a
             JOIN institute_batch_enrollments e
               ON e.batch_id = a.batch_id AND e.organization_id = a.organization_id
             JOIN memberships m ON m.id = e.student_membership_id
               AND m.organization_id = e.organization_id
               AND m.organization_type = 'institute'
               AND m.role = 'student' AND m.status = 'active'
             JOIN users u ON u.id = m.user_id AND u.status = 'active'
             WHERE a.id = $1
             ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
            [assignmentId],
          );
        }
        return updated.rows[0];
      });
      res.json({ success: true, assignment });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.post(
  "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions",
  (req, res, next) => {
    withSubmissionUpload(req, res, next, async () => {
      const batchId = uuid.parse(req.params.batchId);
      const assignmentId = uuid.parse(req.params.assignmentId);
      const writtenAnswer = typeof req.body.writtenAnswer === "string"
        ? req.body.writtenAnswer.trim()
        : "";
      const submissionUrl = typeof req.body.submissionUrl === "string"
        ? req.body.submissionUrl.trim()
        : "";
      if (writtenAnswer.length > 50_000) throw new ApiError(400, "Written answer is too long");
      if (submissionUrl && submissionUrl.length > 2048) throw new ApiError(400, "Submission URL is too long");
      if (submissionUrl) {
        try { new URL(submissionUrl); } catch { throw new ApiError(400, "Enter a valid submission URL"); }
      }
      if (req.file && !req.file.size) throw new ApiError(400, "The selected file is empty");
      const client = await pool.connect();
      let replacedFilename: string | null = null;
      try {
        await client.query("BEGIN");
        const membership = await getMembership(client, req.session.userId!, orgId(req));
        if (membership.role !== "student") {
          throw new ApiError(403, "Active Institute Student access is required");
        }
        await enrolledStudent(client, req.session.userId!, orgId(req), batchId);
        const assignment = await client.query(
          `SELECT * FROM institute_assignments
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3 AND status='published'
           FOR SHARE`,
          [assignmentId, batchId, orgId(req)],
        );
        if (!assignment.rows[0]) throw new ApiError(404, "Published assignment not found");
        const current = assignment.rows[0];
        if (current.deadline && new Date(current.deadline).getTime() <= Date.now()) {
          throw new ApiError(409, "The submission deadline has passed");
        }
        if (current.submission_format === "written" && (!writtenAnswer || req.file || submissionUrl)) {
          throw new ApiError(400, "Submit a written answer without an attached file");
        }
        if (current.submission_format === "file" && (!req.file || writtenAnswer || submissionUrl)) {
          throw new ApiError(400, "Upload one file without a written answer");
        }
        if (current.submission_format === "either" && !writtenAnswer && !req.file) {
          throw new ApiError(400, "Enter a written answer or upload a file");
        }
        if (current.submission_format === "url" && (!submissionUrl || writtenAnswer || req.file)) {
          throw new ApiError(400, "Submit a valid URL link for this assessment");
        }

        const existing = await client.query(
          `SELECT id, stored_filename, score
           FROM institute_assignment_submissions
           WHERE assignment_id=$1 AND batch_id=$2 AND organization_id=$3
             AND student_membership_id=$4 FOR UPDATE`,
          [assignmentId, batchId, orgId(req), membership.id],
        );
        if (existing.rows[0]?.score !== null && existing.rows[0]?.score !== undefined) {
          throw new ApiError(409, "A graded submission cannot be replaced");
        }
        replacedFilename = existing.rows[0]?.stored_filename ?? null;
        const file = req.file;
        const saved = await client.query(
          `INSERT INTO institute_assignment_submissions
             (organization_id,batch_id,assignment_id,student_membership_id,
              written_answer,stored_filename,original_filename,mime_type,file_size,
              submission_url,submitted_at,score,feedback,graded_by_user_id,graded_at,released_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),NULL,'',NULL,NULL,NULL)
           ON CONFLICT(assignment_id,student_membership_id) DO UPDATE SET
             written_answer=EXCLUDED.written_answer,
             stored_filename=EXCLUDED.stored_filename,
             original_filename=EXCLUDED.original_filename,
             mime_type=EXCLUDED.mime_type,
             file_size=EXCLUDED.file_size,
             submission_url=EXCLUDED.submission_url,
             submitted_at=now()
           RETURNING id,submitted_at`,
          [
            orgId(req), batchId, assignmentId, membership.id, writtenAnswer,
            file?.filename ?? null,
            file ? basename(file.originalname) : null,
            file?.mimetype ?? null,
            file?.size ?? null,
            submissionUrl || null,
          ],
        );
        await client.query("COMMIT");
        // Notify all teachers assigned to this batch about the new submission
        try {
          await pool.query(
            `INSERT INTO notifications
               (organization_id, recipient_user_id, kind, subject_id, title, message)
             SELECT asn.organization_id, u.id, 'institute_submission_received', $1::uuid,
               'New submission: ' || asn.title,
               'A student has submitted an assessment. Open your batch to review it.'
             FROM institute_assignments asn
             JOIN institute_batch_teachers t
               ON t.batch_id = asn.batch_id AND t.organization_id = asn.organization_id
             JOIN memberships m
               ON m.id = t.teacher_membership_id
               AND m.organization_id = t.organization_id
               AND m.organization_type = 'institute'
               AND m.role = 'teacher' AND m.status = 'active'
             JOIN users u ON u.id = m.user_id AND u.status = 'active'
             JOIN organizations org ON org.id = asn.organization_id AND org.status = 'active'
             WHERE asn.id = $2
             ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
            [saved.rows[0].id, assignmentId],
          );
        } catch {
          // Non-critical — submission already saved, don't fail the response
        }
        await removeFile(replacedFilename);
        res.status(201).json({ success: true, submission: saved.rows[0] });
      } catch (error) {
        await client.query("ROLLBACK");
        sendError(error, res, next);
      } finally {
        client.release();
      }
    });
  },
);

router.get(
  "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const assignmentId = uuid.parse(req.params.assignmentId);
      const submissions = await teacherBatch(req, batchId, async (client) => {
        const assignment = await client.query(
          `SELECT id,maximum_score FROM institute_assignments
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3`,
          [assignmentId, batchId, orgId(req)],
        );
        if (!assignment.rows[0]) throw new ApiError(404, "Assignment not found");
        const result = await client.query(
          `SELECT m.id AS student_membership_id,u.full_name,u.email,
             s.id AS submission_id,s.written_answer,s.original_filename,s.submission_url,
             s.submitted_at,s.score,s.feedback,s.graded_at,s.released_at,
             CASE WHEN s.score IS NOT NULL THEN 'Graded'
                  WHEN s.id IS NOT NULL THEN 'Submitted' ELSE 'Not submitted' END AS state
           FROM institute_batch_enrollments e
           JOIN memberships m ON m.id=e.student_membership_id
             AND m.organization_id=e.organization_id AND m.organization_type='institute'
             AND m.role='student' AND m.status='active'
           JOIN users u ON u.id=m.user_id AND u.status='active'
           LEFT JOIN institute_assignment_submissions s
             ON s.assignment_id=$1 AND s.batch_id=e.batch_id
             AND s.organization_id=e.organization_id
             AND s.student_membership_id=e.student_membership_id
           WHERE e.batch_id=$2 AND e.organization_id=$3
           ORDER BY lower(u.full_name),u.id`,
          [assignmentId, batchId, orgId(req)],
        );
        return { assignment: assignment.rows[0], submissions: result.rows };
      });
      res.json({ success: true, ...submissions });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.patch(
  "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions/:submissionId/grade",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const assignmentId = uuid.parse(req.params.assignmentId);
      const submissionId = uuid.parse(req.params.submissionId);
      const input = gradeSchema.parse(req.body);
      const grade = await teacherBatch(req, batchId, async (client) => {
        const row = await client.query(
          `SELECT a.maximum_score,s.id,s.student_membership_id
           FROM institute_assignments a
           JOIN institute_assignment_submissions s
             ON s.assignment_id=a.id AND s.batch_id=a.batch_id
             AND s.organization_id=a.organization_id
           WHERE a.id=$1 AND a.batch_id=$2 AND a.organization_id=$3
             AND s.id=$4 FOR UPDATE OF s`,
          [assignmentId, batchId, orgId(req), submissionId],
        );
        if (!row.rows[0]) throw new ApiError(404, "Submission not found");
        if (input.score > Number(row.rows[0].maximum_score)) {
          throw new ApiError(400, "Score cannot exceed the assignment maximum");
        }
        const saved = await client.query(
          `UPDATE institute_assignment_submissions
           SET score=$1,feedback=$2,graded_by_user_id=$3,graded_at=now(),
               released_at=CASE WHEN $4::boolean THEN now() ELSE NULL END
           WHERE id=$5
           RETURNING id,score,feedback,graded_at,released_at`,
          [input.score, input.feedback, req.session.userId, input.release, submissionId],
        );
        if (input.release) {
          // Notify the student their grade is now visible
          await client.query(
            `INSERT INTO notifications
               (organization_id, recipient_user_id, kind, subject_id, title, message)
             SELECT s.organization_id, u.id, 'institute_grade_released', s.id,
               'Grade released: ' || a.title,
               'Your teacher released your grade. Open My courses to see your result.'
             FROM institute_assignment_submissions s
             JOIN institute_assignments a
               ON a.id = s.assignment_id AND a.batch_id = s.batch_id
               AND a.organization_id = s.organization_id
             JOIN memberships m ON m.id = s.student_membership_id
               AND m.organization_id = s.organization_id
               AND m.organization_type = 'institute'
               AND m.role = 'student' AND m.status = 'active'
             JOIN users u ON u.id = m.user_id AND u.status = 'active'
             WHERE s.id = $1
             ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
            [submissionId],
          );
          await evaluateAndIssueCompletion(
            client,
            orgId(req),
            batchId,
            row.rows[0].student_membership_id,
          );
        }
        return saved.rows[0];
      });
      res.json({ success: true, grade });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.get("/:organizationId/submissions/:submissionId/file", async (req, res, next) => {
  try {
    const submissionId = uuid.parse(req.params.submissionId);
    const result = await pool.query<{
      batch_id: string;
      stored_filename: string;
      original_filename: string;
      mime_type: string;
      file_size: string;
    }>(
      `SELECT s.batch_id,s.stored_filename,s.original_filename,s.mime_type,s.file_size
       FROM institute_assignment_submissions s
       JOIN institute_assignments a
         ON a.id=s.assignment_id AND a.batch_id=s.batch_id AND a.organization_id=s.organization_id
       JOIN organizations o
         ON o.id=s.organization_id AND o.type='institute' AND o.status='active'
       WHERE s.id=$1 AND s.organization_id=$2 AND s.stored_filename IS NOT NULL
         AND (
           EXISTS (
             SELECT 1 FROM memberships m
             JOIN users u ON u.id=m.user_id AND u.status='active'
             JOIN institute_batch_teachers t
               ON t.batch_id=s.batch_id AND t.organization_id=s.organization_id
              AND t.teacher_membership_id=m.id
             WHERE m.user_id=$3 AND m.organization_id=s.organization_id
               AND m.organization_type='institute' AND m.role='teacher' AND m.status='active'
           )
           OR EXISTS (
             SELECT 1 FROM memberships m
             JOIN users u ON u.id=m.user_id AND u.status='active'
             JOIN institute_batch_enrollments e
               ON e.batch_id=s.batch_id AND e.organization_id=s.organization_id
              AND e.student_membership_id=m.id
             WHERE m.user_id=$3 AND m.organization_id=s.organization_id
               AND m.organization_type='institute' AND m.role='student' AND m.status='active'
               AND m.id=s.student_membership_id AND a.status='published'
           )
         )`,
      [submissionId, orgId(req), req.session.userId],
    );
    const file = result.rows[0];
    if (!file) throw new ApiError(404, "Submission file not found");
    const name = basename(file.original_filename.replace(/[\\/]/g, "/")).replace(/[\r\n"]/g, "_");
    const asciiName = name.replace(/[^\x20-\x7e]/g, "_");
    const download = req.query.download === "1" ||
      !["application/pdf", "text/plain"].includes(file.mime_type);
    res.setHeader("Content-Type", file.mime_type);
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors 'self' ${process.env.FRONTEND_URL ?? "http://localhost:3000"}`,
    );
    res.removeHeader("X-Frame-Options");
    res.sendFile(storedPath(file.stored_filename), { acceptRanges: true }, (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

function validatePublish(input: {
  title: string;
  instructions: string;
  deadline: string | Date | null;
  maximumScore: number;
}) {
  if (!input.title.trim()) throw new ApiError(400, "Enter an assignment title before publishing");
  if (!input.instructions.trim()) throw new ApiError(400, "Enter assignment instructions before publishing");
  if (!input.deadline) throw new ApiError(400, "Set a deadline before publishing");
  if (!Number.isFinite(Number(input.maximumScore)) || Number(input.maximumScore) <= 0) {
    throw new ApiError(400, "Maximum score must be greater than zero");
  }
}

export default router;
