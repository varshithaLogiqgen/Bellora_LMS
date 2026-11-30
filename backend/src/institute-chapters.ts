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
const maximumFileSize = 100 * 1024 * 1024;
const maximumFiles = 10;

const allowedTypes: Record<string, { kind: "document" | "video"; mimeTypes: string[] }> = {
  ".csv": { kind: "document", mimeTypes: ["text/csv", "application/vnd.ms-excel"] },
  ".doc": { kind: "document", mimeTypes: ["application/msword"] },
  ".docx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  },
  ".pdf": { kind: "document", mimeTypes: ["application/pdf"] },
  ".ppt": { kind: "document", mimeTypes: ["application/vnd.ms-powerpoint"] },
  ".pptx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  },
  ".txt": { kind: "document", mimeTypes: ["text/plain"] },
  ".xls": { kind: "document", mimeTypes: ["application/vnd.ms-excel"] },
  ".xlsx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  },
  ".mov": { kind: "video", mimeTypes: ["video/quicktime"] },
  ".mp4": { kind: "video", mimeTypes: ["video/mp4"] },
  ".webm": { kind: "video", mimeTypes: ["video/webm"] },
};

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const uuid = z.string().uuid();
const createSchema = z.object({
  title: z.string().trim().max(200).default(""),
  description: z.string().trim().max(5000).default(""),
  position: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();
const updateSchema = z.object({
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  position: z.number().int().min(0).max(100_000).optional(),
  status: z.enum(["draft", "published"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const reorderSchema = z.object({
  chapterIds: z.array(uuid).max(500),
}).strict().refine((value) => new Set(value.chapterIds).size === value.chapterIds.length);
const progressSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("video"),
    positionSeconds: z.number().finite().min(0).max(604_800),
    durationSeconds: z.number().finite().positive().max(604_800),
    ended: z.boolean().default(false),
  }).strict().refine(
    (value) => value.positionSeconds <= value.durationSeconds + 1,
    "Video position cannot exceed its duration",
  ),
  z.object({ action: z.literal("complete_document") }).strict(),
]);

type ChapterRow = {
  id: string;
  batch_id: string;
  organization_id: string;
  title: string;
  description: string;
  position: number;
  status: "draft" | "published";
};

function instituteId(req: Request) {
  return String(req.params.organizationId);
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({
      success: false,
      message: error.issues[0]?.message ?? "Invalid request",
    });
    return;
  }
  next(error);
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
       AND m.organization_type = 'institute'
       AND m.status = 'active' AND u.status = 'active'
       AND o.type = 'institute' AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) {
    throw new ApiError(403, "Active Institute membership is required");
  }
  return result.rows[0];
}

async function requireAssignedTeacher(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const result = await db.query<{ membership_id: string }>(
    `SELECT teacher.id AS membership_id
     FROM institute_batches b
     JOIN institute_batch_teachers assignment
       ON assignment.batch_id = b.id
      AND assignment.organization_id = b.organization_id
     JOIN memberships teacher
       ON teacher.id = assignment.teacher_membership_id
      AND teacher.organization_id = b.organization_id
      AND teacher.organization_type = 'institute'
      AND teacher.role = 'teacher'
      AND teacher.status = 'active'
     JOIN users u ON u.id = teacher.user_id AND u.status = 'active'
     WHERE b.id = $1 AND b.organization_id = $2 AND teacher.user_id = $3`,
    [batchId, organizationId, userId],
  );
  if (!result.rowCount) {
    throw new ApiError(403, "You must be an active Teacher assigned to this batch");
  }
  return result.rows[0].membership_id;
}

async function requireStudentEnrollment(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const result = await db.query<{ membership_id: string }>(
    `SELECT student.id AS membership_id
     FROM institute_batch_enrollments enrollment
     JOIN institute_batches b
       ON b.id = enrollment.batch_id
      AND b.organization_id = enrollment.organization_id
     JOIN memberships student
       ON student.id = enrollment.student_membership_id
      AND student.organization_id = enrollment.organization_id
      AND student.organization_type = 'institute'
      AND student.role = 'student'
      AND student.status = 'active'
     JOIN users u ON u.id = student.user_id AND u.status = 'active'
     JOIN organizations o
       ON o.id = b.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE enrollment.batch_id = $1
       AND enrollment.organization_id = $2
       AND student.user_id = $3`,
    [batchId, organizationId, userId],
  );
  if (!result.rowCount) {
    throw new ApiError(403, "An active enrollment in this batch is required");
  }
  return result.rows[0].membership_id;
}

async function assertTeacherBatch(
  db: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const membership = await getMembership(db, userId, organizationId);
  if (membership.role !== "teacher") {
    throw new ApiError(403, "Active Institute Teacher access is required");
  }
  await requireAssignedTeacher(db, userId, organizationId, batchId);
}

async function mutateBatch<T>(
  req: Request,
  batchId: string,
  action: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const org = await client.query(
      `SELECT id FROM organizations
       WHERE id = $1 AND type = 'institute' AND status = 'active'
       FOR UPDATE`,
      [instituteId(req)],
    );
    if (!org.rowCount) throw new ApiError(403, "Institute is unavailable");
    if (!req.session.userId) throw new ApiError(401, "Please sign in");
    await assertTeacherBatch(client, req.session.userId, instituteId(req), batchId);
    const batch = await client.query(
      "SELECT id FROM institute_batches WHERE id = $1 AND organization_id = $2 FOR UPDATE",
      [batchId, instituteId(req)],
    );
    if (!batch.rowCount) throw new ApiError(404, "Batch not found in this institute");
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
  limits: {
    fileSize: maximumFileSize,
    files: maximumFiles,
    fields: 4,
    fieldSize: 10_000,
    parts: maximumFiles + 4,
  },
  fileFilter: (_req, file, callback) => {
    const allowed = allowedTypes[extname(file.originalname).toLowerCase()];
    if (!allowed || !allowed.mimeTypes.includes(file.mimetype)) {
      callback(new ApiError(400, "Choose supported document or video files"));
      return;
    }
    callback(null, true);
  },
});

function storedPath(filename: string) {
  if (
    basename(filename) !== filename ||
    !/^[a-f0-9-]+\.(csv|doc|docx|pdf|ppt|pptx|txt|xls|xlsx|mov|mp4|webm)$/i.test(filename)
  ) {
    throw new ApiError(404, "Material not found");
  }
  return resolve(uploadDirectory, filename);
}

async function removeFiles(files: Express.Multer.File[]) {
  await Promise.all(files.map(async (file) => {
    try {
      await unlink(storedPath(file.filename));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("Could not remove unreferenced institute learning file:", error);
      }
    }
  }));
}

function withUploads(
  req: Request,
  res: Response,
  next: NextFunction,
  action: () => Promise<void>,
) {
  upload.array("files", maximumFiles)(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(new ApiError(
        400,
        error.code === "LIMIT_FILE_SIZE"
          ? "Each file must be 100 MB or smaller"
          : `Upload at most ${maximumFiles} files and include only the expected fields`,
      ));
      return;
    }
    if (error) {
      sendError(error, res, next);
      return;
    }
    void action().catch(async (failure: unknown) => {
      await removeFiles((req.files as Express.Multer.File[] | undefined) ?? []);
      sendError(failure, res, next);
    });
  });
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
    const membership = await getMembership(pool, req.session.userId, parsed.data);
    if (!["teacher", "student"].includes(membership.role)) {
      throw new ApiError(403, "Active Institute Teacher or Student access is required");
    }
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/batches/:batchId/chapters", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const organizationId = instituteId(req);
    const userId = req.session.userId!;
    const membership = await getMembership(pool, userId, organizationId);
    if (membership.role === "teacher") {
      await requireAssignedTeacher(pool, userId, organizationId, batchId);
    } else if (membership.role === "student") {
      await requireStudentEnrollment(pool, userId, organizationId, batchId);
    } else {
      throw new ApiError(403, "Active Institute Teacher or Student access is required");
    }

    const result = await pool.query(
      `SELECT c.id, c.batch_id, c.title, c.description, c.position, c.status,
         COALESCE(
           bool_and(COALESCE(progress.completed, false))
             FILTER (WHERE material.id IS NOT NULL),
           false
         ) AS complete,
         COALESCE(
           json_agg(json_build_object(
             'id', material.id,
             'kind', material.kind,
             'original_filename', material.original_filename,
             'mime_type', material.mime_type,
             'file_size', material.file_size,
             'note_body', material.note_body,
             'video_url', material.video_url,
             'position', material.position,
             'position_seconds', COALESCE(progress.position_seconds, 0)::float8,
             'completed', COALESCE(progress.completed, false)
           ) ORDER BY material.position, material.created_at, material.id)
           FILTER (WHERE material.id IS NOT NULL),
           '[]'::json
         ) AS materials
       FROM institute_chapters c
       LEFT JOIN institute_chapter_materials material
         ON material.chapter_id = c.id
        AND material.batch_id = c.batch_id
        AND material.organization_id = c.organization_id
       LEFT JOIN institute_material_progress progress
         ON progress.material_id = material.id
        AND progress.batch_id = material.batch_id
        AND progress.organization_id = material.organization_id
        AND progress.student_membership_id = $4
       WHERE c.organization_id = $1 AND c.batch_id = $2
         AND ($3::boolean = true OR c.status = 'published')
       GROUP BY c.id
       ORDER BY c.position, c.id`,
      [
        organizationId,
        batchId,
        membership.role === "teacher",
        membership.role === "student" ? membership.id : null,
      ],
    );
    const completedChapters = result.rows.filter((chapter) => chapter.complete).length;
    res.json({
      success: true,
      chapters: result.rows,
      progress: {
        completed_chapters: completedChapters,
        total_chapters: result.rows.length,
      },
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post(
  "/:organizationId/batches/:batchId/materials/:materialId/progress",
  async (req, res, next) => {
    const parsedBody = progressSchema.safeParse(req.body);
    const batchId = uuid.safeParse(req.params.batchId);
    const materialId = uuid.safeParse(req.params.materialId);
    if (!parsedBody.success || !batchId.success || !materialId.success) {
      sendError(
        parsedBody.success
          ? new ApiError(400, "Invalid batch, material, or progress values")
          : parsedBody.error,
        res,
        next,
      );
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const membership = await getMembership(
        client,
        req.session.userId!,
        instituteId(req),
      );
      if (membership.role !== "student") {
        throw new ApiError(403, "Active Institute Student access is required");
      }
      await requireStudentEnrollment(
        client,
        req.session.userId!,
        instituteId(req),
        batchId.data,
      );

      const material = await client.query<{ kind: "document" | "video" }>(
        `SELECT material.kind
         FROM institute_chapter_materials material
         JOIN institute_chapters chapter
           ON chapter.id = material.chapter_id
          AND chapter.batch_id = material.batch_id
          AND chapter.organization_id = material.organization_id
         WHERE material.id = $1
           AND material.batch_id = $2
           AND material.organization_id = $3
           AND chapter.status = 'published'
         FOR SHARE OF material, chapter`,
        [materialId.data, batchId.data, instituteId(req)],
      );
      if (!material.rows[0]) {
        throw new ApiError(404, "Published material not found in this batch");
      }

      let positionSeconds = 0;
      let completed = false;
      if (parsedBody.data.action === "complete_document") {
        if (material.rows[0].kind !== "document") {
          throw new ApiError(400, "Only documents can be marked complete this way");
        }
        completed = true;
      } else {
        if (material.rows[0].kind !== "video") {
          throw new ApiError(400, "Video progress can be saved only for a video");
        }
        positionSeconds = parsedBody.data.positionSeconds;
        completed =
          parsedBody.data.ended &&
          positionSeconds >= parsedBody.data.durationSeconds - 1.5;
      }

      const saved = await client.query(
        `INSERT INTO institute_material_progress (
           batch_id, organization_id, student_membership_id, material_id,
           position_seconds, completed
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (batch_id, student_membership_id, material_id)
         DO UPDATE SET
           position_seconds = CASE
             WHEN institute_material_progress.completed
               THEN institute_material_progress.position_seconds
             ELSE EXCLUDED.position_seconds
           END,
           completed = institute_material_progress.completed OR EXCLUDED.completed,
           updated_at = now()
         RETURNING material_id, position_seconds::float8 AS position_seconds,
                   completed, updated_at`,
        [
          batchId.data,
          instituteId(req),
          membership.id,
          materialId.data,
          positionSeconds,
          completed,
        ],
      );

      const chapterProgress = await client.query<{ completed: boolean; total: string }>(
        `SELECT
           bool_and(COALESCE(progress.completed, false)) AS completed,
           count(material.id)::text AS total
         FROM institute_chapter_materials material
         JOIN institute_chapters chapter
           ON chapter.id = material.chapter_id
          AND chapter.batch_id = material.batch_id
          AND chapter.organization_id = material.organization_id
         LEFT JOIN institute_material_progress progress
           ON progress.material_id = material.id
          AND progress.batch_id = material.batch_id
          AND progress.organization_id = material.organization_id
          AND progress.student_membership_id = $4
         WHERE material.batch_id = $1
           AND material.organization_id = $2
           AND chapter.id = (
             SELECT chapter_id
             FROM institute_chapter_materials
             WHERE id = $3 AND batch_id = $1 AND organization_id = $2
           )
           AND chapter.status = 'published'`,
        [batchId.data, instituteId(req), materialId.data, membership.id],
      );
      await evaluateAndIssueCompletion(
        client,
        instituteId(req),
        batchId.data,
        membership.id,
      );
      await client.query("COMMIT");
      res.json({
        success: true,
        progress: saved.rows[0],
        chapter: chapterProgress.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      sendError(error, res, next);
    } finally {
      client.release();
    }
  },
);

router.post("/:organizationId/batches/:batchId/chapters", (req, res, next) => {
  withUploads(req, res, next, async () => {
    const batchId = uuid.parse(req.params.batchId);
    const input = createSchema.parse(req.body);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    for (const file of files) {
      if (!file.size) throw new ApiError(400, "Selected files cannot be empty");
    }
    const chapter = await mutateBatch(req, batchId, async (client) => {
      const created = await client.query<ChapterRow>(
        `INSERT INTO institute_chapters (
           organization_id, batch_id, title, description, position, created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, batch_id, organization_id, title, description, position, status`,
        [
          instituteId(req), batchId, input.title, input.description,
          input.position, req.session.userId,
        ],
      );
      await insertMaterials(client, created.rows[0], files);
      return created.rows[0];
    });
    res.status(201).json({ success: true, chapter });
  });
});

router.patch("/:organizationId/batches/:batchId/chapters/reorder", async (req, res, next) => {
  try {
    const batchId = uuid.parse(req.params.batchId);
    const input = reorderSchema.parse(req.body);
    await mutateBatch(req, batchId, async (client) => {
      const chapters = await client.query<{ id: string }>(
        `SELECT id FROM institute_chapters
         WHERE batch_id = $1 AND organization_id = $2
         ORDER BY position, id FOR UPDATE`,
        [batchId, instituteId(req)],
      );
      if (
        chapters.rowCount !== input.chapterIds.length ||
        chapters.rows.some((chapter) => !input.chapterIds.includes(chapter.id))
      ) {
        throw new ApiError(400, "Reorder must include every chapter in this batch exactly once");
      }
      for (const [position, chapterId] of input.chapterIds.entries()) {
        await client.query(
          `UPDATE institute_chapters SET position = $1, updated_at = now()
           WHERE id = $2 AND batch_id = $3 AND organization_id = $4`,
          [position, chapterId, batchId, instituteId(req)],
        );
      }
    });
    res.json({ success: true });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch(
  "/:organizationId/batches/:batchId/chapters/:chapterId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const input = updateSchema.parse(req.body);
      const chapter = await mutateBatch(req, batchId, async (client) => {
        const existing = await client.query<ChapterRow>(
          `SELECT id, batch_id, organization_id, title, description, position, status
           FROM institute_chapters
           WHERE id = $1 AND batch_id = $2 AND organization_id = $3
           FOR UPDATE`,
          [chapterId, batchId, instituteId(req)],
        );
        if (!existing.rows[0]) throw new ApiError(404, "Chapter not found in this batch");
        const current = existing.rows[0];
        const title = input.title ?? current.title;
        const description = input.description ?? current.description;
        const position = input.position ?? current.position;
        const status = input.status ?? current.status;
        if (status === "published") {
          if (!title.trim()) throw new ApiError(400, "Add a chapter title before publishing");
          const materialCount = await client.query(
            `SELECT 1 FROM institute_chapter_materials
             WHERE chapter_id = $1 AND batch_id = $2 AND organization_id = $3
             LIMIT 1`,
            [chapterId, batchId, instituteId(req)],
          );
          if (!materialCount.rowCount) {
            throw new ApiError(400, "Upload at least one material before publishing");
          }
        }
        const updated = await client.query<ChapterRow>(
          `UPDATE institute_chapters
           SET title = $1, description = $2, position = $3, status = $4, updated_at = now()
           WHERE id = $5 AND batch_id = $6 AND organization_id = $7
           RETURNING id, batch_id, organization_id, title, description, position, status`,
          [title, description, position, status, chapterId, batchId, instituteId(req)],
        );
        return updated.rows[0];
      });
      res.json({ success: true, chapter });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.post(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials",
  (req, res, next) => {
    withUploads(req, res, next, async () => {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (!files.length) throw new ApiError(400, "Choose at least one file to upload");
      if (files.some((file) => !file.size)) {
        throw new ApiError(400, "Selected files cannot be empty");
      }
      const materials = await mutateBatch(req, batchId, async (client) => {
        const chapter = await client.query<ChapterRow>(
          `SELECT id, batch_id, organization_id, title, description, position, status
           FROM institute_chapters
           WHERE id = $1 AND batch_id = $2 AND organization_id = $3
           FOR UPDATE`,
          [chapterId, batchId, instituteId(req)],
        );
        if (!chapter.rows[0]) throw new ApiError(404, "Chapter not found in this batch");
        return insertMaterials(client, chapter.rows[0], files);
      });
      res.status(201).json({ success: true, materials });
    });
  },
);

router.get("/:organizationId/materials/:materialId/file", async (req, res, next) => {
  try {
    const materialId = uuid.parse(req.params.materialId);
    const organizationId = instituteId(req);
    const userId = req.session.userId!;
    const access = await pool.query<{
      id: string;
      batch_id: string;
      chapter_id: string;
      status: string;
      kind: "document" | "video";
      original_filename: string;
      stored_filename: string;
      mime_type: string;
      file_size: string;
    }>(
      `SELECT material.id, material.batch_id, material.chapter_id, chapter.status,
         material.kind, material.original_filename, material.stored_filename,
         material.mime_type, material.file_size
       FROM institute_chapter_materials material
       JOIN institute_chapters chapter
         ON chapter.id = material.chapter_id
        AND chapter.batch_id = material.batch_id
        AND chapter.organization_id = material.organization_id
       JOIN institute_batches b
         ON b.id = material.batch_id AND b.organization_id = material.organization_id
       JOIN organizations o
         ON o.id = b.organization_id AND o.type = 'institute' AND o.status = 'active'
       WHERE material.id = $1 AND material.organization_id = $2
         AND EXISTS (
           SELECT 1 FROM memberships m
           JOIN users u ON u.id = m.user_id AND u.status = 'active'
           WHERE m.user_id = $3 AND m.organization_id = $2
             AND m.organization_type = 'institute' AND m.status = 'active'
             AND (
               (m.role = 'teacher' AND EXISTS (
                 SELECT 1 FROM institute_batch_teachers assignment
                 WHERE assignment.batch_id = material.batch_id
                   AND assignment.organization_id = material.organization_id
                   AND assignment.teacher_membership_id = m.id
               ))
               OR
               (m.role = 'student' AND chapter.status = 'published' AND EXISTS (
                 SELECT 1 FROM institute_batch_enrollments enrollment
                 WHERE enrollment.batch_id = material.batch_id
                   AND enrollment.organization_id = material.organization_id
                   AND enrollment.student_membership_id = m.id
               ))
             )
         )`,
      [materialId, organizationId, userId],
    );
    const file = access.rows[0];
    if (!file) throw new ApiError(404, "Published material not found");

    const path = storedPath(file.stored_filename);
    const download = req.query.download === "1" ||
      (file.kind === "document" && !["application/pdf", "text/plain"].includes(file.mime_type));
    const filename = basename(file.original_filename.replace(/[\\/]/g, "/"))
      .replace(/[\r\n"]/g, "_");
    const asciiFilename = filename.replace(/[^\x20-\x7e]/g, "_");
    res.setHeader("Content-Type", file.mime_type);
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Accept-Ranges", "bytes");
    // Allow the browser to buffer video; override the middleware's no-store
    res.setHeader("Cache-Control", file.kind === "video" ? "private, no-cache" : "no-store");
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors 'self' ${process.env.FRONTEND_URL ?? "http://localhost:3000"}`,
    );
    res.removeHeader("X-Frame-Options");
    res.sendFile(path, { acceptRanges: true }, (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

async function insertMaterials(
  client: Pick<PoolClient, "query">,
  chapter: ChapterRow,
  files: Express.Multer.File[],
) {
  const materials = [];
  for (const file of files) {
    const extension = extname(file.originalname).toLowerCase();
    const kind = allowedTypes[extension]?.kind;
    if (!kind || !allowedTypes[extension].mimeTypes.includes(file.mimetype)) {
      throw new ApiError(400, "Choose supported document or video files");
    }
    const result = await client.query(
      `INSERT INTO institute_chapter_materials (
         organization_id, batch_id, chapter_id, kind, original_filename,
         stored_filename, mime_type, file_size
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, kind, original_filename, mime_type, file_size`,
      [
        chapter.organization_id,
        chapter.batch_id,
        chapter.id,
        kind,
        basename(file.originalname),
        file.filename,
        file.mimetype,
        file.size,
      ],
    );
    materials.push(result.rows[0]);
  }
  return materials;
}

const noteSchema = z.object({
  noteBody: z.string().trim().min(1).max(20_000),
  position: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

const videoLinkSchema = z.object({
  videoUrl: z.string().trim().url().max(2048),
  title: z.string().trim().max(200).default(""),
  position: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

router.post(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials/note",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const input = noteSchema.parse(req.body);
      const material = await mutateBatch(req, batchId, async (client) => {
        const chapter = await client.query<ChapterRow>(
          `SELECT id, batch_id, organization_id, title, description, position, status
           FROM institute_chapters
           WHERE id = $1 AND batch_id = $2 AND organization_id = $3
           FOR UPDATE`,
          [chapterId, batchId, instituteId(req)],
        );
        if (!chapter.rows[0]) throw new ApiError(404, "Chapter not found");
        const result = await client.query(
          `INSERT INTO institute_chapter_materials
             (organization_id, batch_id, chapter_id, kind, original_filename, note_body, position)
           VALUES ($1, $2, $3, 'note', 'Note', $4, $5)
           RETURNING id, kind, original_filename, note_body, position`,
          [chapter.rows[0].organization_id, chapter.rows[0].batch_id, chapter.rows[0].id, input.noteBody, input.position],
        );
        return result.rows[0];
      });
      res.status(201).json({ success: true, material });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.post(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials/video-link",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const input = videoLinkSchema.parse(req.body);
      const label = input.title || new URL(input.videoUrl).hostname;
      const material = await mutateBatch(req, batchId, async (client) => {
        const chapter = await client.query<ChapterRow>(
          `SELECT id, batch_id, organization_id, title, description, position, status
           FROM institute_chapters
           WHERE id = $1 AND batch_id = $2 AND organization_id = $3
           FOR UPDATE`,
          [chapterId, batchId, instituteId(req)],
        );
        if (!chapter.rows[0]) throw new ApiError(404, "Chapter not found");
        const result = await client.query(
          `INSERT INTO institute_chapter_materials
             (organization_id, batch_id, chapter_id, kind, original_filename, video_url, position)
           VALUES ($1, $2, $3, 'video_link', $4, $5, $6)
           RETURNING id, kind, original_filename, video_url, position`,
          [chapter.rows[0].organization_id, chapter.rows[0].batch_id, chapter.rows[0].id, label, input.videoUrl, input.position],
        );
        return result.rows[0];
      });
      res.status(201).json({ success: true, material });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.delete(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials/:materialId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const materialId = uuid.parse(req.params.materialId);
      await mutateBatch(req, batchId, async (client) => {
        const result = await client.query<{ stored_filename: string | null }>(
          `DELETE FROM institute_chapter_materials
           WHERE id = $1 AND chapter_id = $2 AND batch_id = $3 AND organization_id = $4
           RETURNING stored_filename`,
          [materialId, chapterId, batchId, instituteId(req)],
        );
        if (!result.rowCount) throw new ApiError(404, "Material not found");
        const filename = result.rows[0]?.stored_filename;
        if (filename) {
          try { const { unlink: rm } = await import("node:fs/promises"); await rm(storedPath(filename)); } catch { /* ignore */ }
        }
      });
      res.json({ success: true });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.delete(
  "/:organizationId/batches/:batchId/chapters/:chapterId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      await mutateBatch(req, batchId, async (client) => {
        const materials = await client.query<{ stored_filename: string | null }>(
          `SELECT stored_filename FROM institute_chapter_materials
           WHERE chapter_id = $1 AND batch_id = $2 AND organization_id = $3`,
          [chapterId, batchId, instituteId(req)],
        );
        const deleted = await client.query(
          `DELETE FROM institute_chapters
           WHERE id = $1 AND batch_id = $2 AND organization_id = $3`,
          [chapterId, batchId, instituteId(req)],
        );
        if (!deleted.rowCount) throw new ApiError(404, "Chapter not found");
        for (const row of materials.rows) {
          if (row.stored_filename) {
            try { const { unlink: rm } = await import("node:fs/promises"); await rm(storedPath(row.stored_filename)); } catch { /* ignore */ }
          }
        }
      });
      res.json({ success: true });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

const reorderMaterialsSchema = z.object({
  materialIds: z.array(uuid).max(500),
}).strict().refine((v) => new Set(v.materialIds).size === v.materialIds.length, "Duplicate material IDs");

router.patch(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials/reorder",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const input = reorderMaterialsSchema.parse(req.body);
      await mutateBatch(req, batchId, async (client) => {
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM institute_chapter_materials
           WHERE chapter_id = $1 AND batch_id = $2 AND organization_id = $3
           ORDER BY id FOR UPDATE`,
          [chapterId, batchId, instituteId(req)],
        );
        if (existing.rowCount !== input.materialIds.length ||
          existing.rows.some((r) => !input.materialIds.includes(r.id))) {
          throw new ApiError(400, "Reorder must include every material in this chapter exactly once");
        }
        for (const [position, materialId] of input.materialIds.entries()) {
          await client.query(
            `UPDATE institute_chapter_materials SET position = $1, updated_at = now()
             WHERE id = $2 AND chapter_id = $3 AND batch_id = $4 AND organization_id = $5`,
            [position, materialId, chapterId, batchId, instituteId(req)],
          );
        }
      });
      res.json({ success: true });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

const renameMaterialSchema = z.object({
  title: z.string().trim().min(1).max(200),
}).strict();

router.patch(
  "/:organizationId/batches/:batchId/chapters/:chapterId/materials/:materialId",
  async (req, res, next) => {
    try {
      const batchId = uuid.parse(req.params.batchId);
      const chapterId = uuid.parse(req.params.chapterId);
      const materialId = uuid.parse(req.params.materialId);
      const input = renameMaterialSchema.parse(req.body);
      const material = await mutateBatch(req, batchId, async (client) => {
        const result = await client.query(
          `UPDATE institute_chapter_materials
           SET original_filename = $1, updated_at = now()
           WHERE id = $2 AND chapter_id = $3 AND batch_id = $4 AND organization_id = $5
           RETURNING id, kind, original_filename, note_body, video_url, position`,
          [input.title, materialId, chapterId, batchId, instituteId(req)],
        );
        if (!result.rowCount) throw new ApiError(404, "Material not found");
        return result.rows[0];
      });
      res.json({ success: true, material });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

export default router;
