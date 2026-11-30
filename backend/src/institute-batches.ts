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
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  },
  "Enter a valid calendar date",
);
const assignmentSchema = z.array(z.string().uuid()).max(100).refine(
  (values) => new Set(values).size === values.length,
  "Teacher assignments must not contain duplicates",
);
const createSchema = z.object({
  name: z.string().trim().min(1).max(160),
  courseId: z.string().uuid(),
  startDate: dateSchema,
  endDate: dateSchema,
  enrollmentOpen: z.boolean().default(false),
  teacherMembershipIds: assignmentSchema,
}).strict();
const updateSchema = createSchema;

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function instituteId(req: Request): string {
  return String(req.params.organizationId);
}

function sendError(
  error: unknown,
  res: Response,
  next: NextFunction,
) {
  if (error instanceof ApiError) {
    res.status(error.status).json({
      success: false,
      message: error.message,
    });
    return;
  }

  next(error);
}

async function getMembership(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
) {
  const result = await client.query<{ id: string; role: string }>(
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

  if (!result.rows[0]) {
    throw new ApiError(403, "Active Institute membership is required");
  }

  return result.rows[0];
}

async function requireAdmin(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
) {
  const membership = await getMembership(client, userId, organizationId);
  if (membership.role !== "institute_admin") {
    throw new ApiError(403, "Active Institute Admin access is required");
  }
}

async function mutate<T>(
  req: Request,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const organization = await client.query(
      `SELECT id
       FROM organizations
       WHERE id = $1
         AND type = 'institute'
         AND status = 'active'
       FOR UPDATE`,
      [instituteId(req)],
    );
    if (!organization.rowCount) {
      throw new ApiError(403, "Institute is unavailable");
    }

    if (!req.session.userId) {
      throw new ApiError(401, "Please sign in");
    }

    await requireAdmin(client, req.session.userId, instituteId(req));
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

async function validateBatch(
  client: Pick<PoolClient, "query">,
  organizationId: string,
  input: z.infer<typeof createSchema>,
) {
  if (input.endDate < input.startDate) {
    throw new ApiError(400, "The end date cannot be earlier than the start date.");
  }

  const course = await client.query(
    `SELECT 1
     FROM institute_courses
     WHERE id = $1
       AND organization_id = $2`,
    [input.courseId, organizationId],
  );
  if (!course.rowCount) {
    throw new ApiError(400, "Select a course belonging to this institute.");
  }

  if (input.teacherMembershipIds.length === 0) return;

  const teachers = await client.query<{ id: string }>(
    `SELECT m.id
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.id = ANY($1::uuid[])
       AND m.organization_id = $2
       AND m.organization_type = 'institute'
       AND m.role = 'teacher'
       AND m.status = 'active'
       AND u.status = 'active'`,
    [input.teacherMembershipIds, organizationId],
  );
  if (teachers.rowCount !== input.teacherMembershipIds.length) {
    throw new ApiError(
      400,
      "Select only active Teachers who belong to this institute.",
    );
  }
}

async function listBatches(
  client: Pick<PoolClient, "query">,
  organizationId: string,
  userId: string,
  role: string,
) {
  const result = await client.query(
    `SELECT
       b.id,
       b.organization_id,
       b.name,
       b.course_id,
       c.title AS course_title,
       b.start_date,
       b.end_date,
       b.enrollment_open,
       b.created_at,
       b.updated_at,
       COALESCE(
         (
           SELECT json_agg(
             json_build_object(
               'membership_id', tm.id,
               'user_id', tu.id,
               'full_name', tu.full_name,
               'email', tu.email
             )
             ORDER BY lower(tu.full_name)
           )
           FROM (
             SELECT DISTINCT tm2.id, tm2.user_id
             FROM institute_batch_teachers bt2
             JOIN memberships tm2
               ON tm2.id = bt2.teacher_membership_id
              AND tm2.organization_id = bt2.organization_id
              AND tm2.organization_type = 'institute'
              AND tm2.role = 'teacher'
              AND tm2.status = 'active'
             WHERE bt2.batch_id = b.id
               AND bt2.organization_id = b.organization_id
             UNION
             SELECT DISTINCT tm2.id, tm2.user_id
             FROM institute_course_teachers ct2
             JOIN memberships tm2
               ON tm2.id = ct2.teacher_membership_id
              AND tm2.organization_id = ct2.organization_id
              AND tm2.organization_type = 'institute'
              AND tm2.role = 'teacher'
              AND tm2.status = 'active'
             WHERE ct2.course_id = b.course_id
               AND ct2.organization_id = b.organization_id
           ) combined
           JOIN memberships tm ON tm.id = combined.id
           JOIN users tu ON tu.id = combined.user_id AND tu.status = 'active'
         ),
         '[]'::json
       ) AS teachers,
       COALESCE(
         (
           SELECT json_agg(
             json_build_object(
               'membership_id', student_membership.id,
               'user_id', student_user.id,
               'full_name', student_user.full_name,
               'email', student_user.email
             )
             ORDER BY lower(student_user.full_name)
           )
           FROM institute_batch_enrollments enrollment
           JOIN memberships student_membership
             ON student_membership.id = enrollment.student_membership_id
            AND student_membership.organization_id = enrollment.organization_id
            AND student_membership.organization_type = 'institute'
            AND student_membership.role = 'student'
            AND student_membership.status = 'active'
           JOIN users student_user
             ON student_user.id = student_membership.user_id
            AND student_user.status = 'active'
           WHERE enrollment.batch_id = b.id
             AND enrollment.organization_id = b.organization_id
         ),
         '[]'::json
       ) AS students
     FROM institute_batches b
     JOIN institute_courses c
       ON c.id = b.course_id
      AND c.organization_id = b.organization_id
     WHERE b.organization_id = $1
       AND (
         $3 = 'institute_admin'
         OR EXISTS (
           SELECT 1
           FROM institute_batch_teachers own_bt
           JOIN memberships own_m
             ON own_m.id = own_bt.teacher_membership_id
            AND own_m.user_id = $2
            AND own_m.organization_id = $1
            AND own_m.organization_type = 'institute'
            AND own_m.role = 'teacher'
            AND own_m.status = 'active'
           WHERE own_bt.batch_id = b.id
             AND own_bt.organization_id = $1
         )
         OR EXISTS (
           SELECT 1
           FROM institute_course_teachers own_ct
           JOIN memberships own_m
             ON own_m.id = own_ct.teacher_membership_id
            AND own_m.user_id = $2
            AND own_m.organization_id = $1
            AND own_m.organization_type = 'institute'
            AND own_m.role = 'teacher'
            AND own_m.status = 'active'
           WHERE own_ct.course_id = b.course_id
             AND own_ct.organization_id = $1
         )
       )
     ORDER BY b.start_date, lower(b.name)`,
    [organizationId, userId, role],
  );

  return result.rows;
}

router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }

  const parsed = z.string().uuid().safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid institute ID" });
    return;
  }

  try {
    const membership = await getMembership(
      pool,
      req.session.userId,
      parsed.data,
    );
    if (!["institute_admin", "teacher"].includes(membership.role)) {
      throw new ApiError(
        403,
        "Active Institute Admin or Teacher access is required",
      );
    }
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/options", async (req, res, next) => {
  try {
    const membership = await getMembership(
      pool,
      req.session.userId!,
      instituteId(req),
    );
    if (membership.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }

    const [courses, teachers, students] = await Promise.all([
      pool.query(
        `SELECT id, title
         FROM institute_courses
         WHERE organization_id = $1
         ORDER BY lower(title)`,
        [instituteId(req)],
      ),
      pool.query(
        `SELECT m.id AS membership_id, u.id AS user_id,
                u.full_name, u.email
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1
           AND m.organization_type = 'institute'
           AND m.role = 'teacher'
           AND m.status = 'active'
           AND u.status = 'active'
         ORDER BY lower(u.full_name)`,
        [instituteId(req)],
      ),
      pool.query(
        `SELECT m.id AS membership_id, u.id AS user_id,
                u.full_name, u.email
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1
           AND m.organization_type = 'institute'
           AND m.role = 'student'
           AND m.status = 'active'
           AND u.status = 'active'
         ORDER BY lower(u.full_name)`,
        [instituteId(req)],
      ),
    ]);

    res.json({
      success: true,
      courses: courses.rows,
      teachers: teachers.rows,
      students: students.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId", async (req, res, next) => {
  try {
    const membership = await getMembership(
      pool,
      req.session.userId!,
      instituteId(req),
    );
    const batches = await listBatches(
      pool,
      instituteId(req),
      req.session.userId!,
      membership.role,
    );
    res.json({ success: true, batches });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post("/:organizationId", async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid batch name, course, date range, and Teacher assignments.",
    });
    return;
  }

  try {
    const batch = await mutate(req, async (client) => {
      await validateBatch(client, instituteId(req), parsed.data);
      const created = await client.query<{ id: string }>(
        `INSERT INTO institute_batches (
           organization_id, course_id, name, start_date, end_date,
             enrollment_open, created_by_user_id
         )
           VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          instituteId(req),
          parsed.data.courseId,
          parsed.data.name,
          parsed.data.startDate,
          parsed.data.endDate,
          parsed.data.enrollmentOpen,
          req.session.userId,
        ],
      );

      for (const teacherMembershipId of parsed.data.teacherMembershipIds) {
        await client.query(
          `INSERT INTO institute_batch_teachers
             (batch_id, organization_id, teacher_membership_id)
           VALUES ($1, $2, $3)`,
          [created.rows[0].id, instituteId(req), teacherMembershipId],
        );
      }

      // Auto-assign course-level teachers to this batch (if not already assigned)
      await client.query(
        `INSERT INTO institute_batch_teachers (batch_id, organization_id, teacher_membership_id)
         SELECT $1, $2, ct.teacher_membership_id
         FROM institute_course_teachers ct
         WHERE ct.course_id = $3
           AND ct.organization_id = $2
           AND ct.teacher_membership_id NOT IN (
             SELECT teacher_membership_id FROM institute_batch_teachers
             WHERE batch_id = $1 AND organization_id = $2
           )
         ON CONFLICT DO NOTHING`,
        [created.rows[0].id, instituteId(req), parsed.data.courseId],
      );

      return created.rows[0];
    });

    res.status(201).json({
      success: true,
      message: "Batch created successfully.",
      batch,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch(
  "/:organizationId/:batchId",
  async (req, res, next) => {
    const parsed = updateSchema.safeParse(req.body);
    const batchId = z.string().uuid().safeParse(req.params.batchId);
    if (!parsed.success || !batchId.success) {
      res.status(400).json({
        success: false,
        message: "Enter valid batch changes.",
      });
      return;
    }

    try {
      await mutate(req, async (client) => {
        await validateBatch(client, instituteId(req), parsed.data);
        const existing = await client.query(
          `SELECT id
           FROM institute_batches
           WHERE id = $1 AND organization_id = $2
           FOR UPDATE`,
          [batchId.data, instituteId(req)],
        );
        if (!existing.rowCount) {
          throw new ApiError(404, "Batch not found in this institute.");
        }

        await client.query(
          `UPDATE institute_batches
           SET name = $1,
               course_id = $2,
               start_date = $3,
               end_date = $4,
               enrollment_open = $5,
               updated_at = now()
           WHERE id = $6 AND organization_id = $7`,
          [
            parsed.data.name,
            parsed.data.courseId,
            parsed.data.startDate,
            parsed.data.endDate,
            parsed.data.enrollmentOpen,
            batchId.data,
            instituteId(req),
          ],
        );

        await client.query(
          `DELETE FROM institute_batch_teachers
           WHERE batch_id = $1 AND organization_id = $2`,
          [batchId.data, instituteId(req)],
        );

        for (const teacherMembershipId of parsed.data.teacherMembershipIds) {
          await client.query(
            `INSERT INTO institute_batch_teachers
               (batch_id, organization_id, teacher_membership_id)
             VALUES ($1, $2, $3)`,
            [batchId.data, instituteId(req), teacherMembershipId],
          );
        }
      });

      res.json({
        success: true,
        message: "Batch updated successfully.",
      });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.delete(
  "/:organizationId/:batchId",
  async (req, res, next) => {
    const parsedBatchId = z.string().uuid().safeParse(req.params.batchId);
    if (!parsedBatchId.success) {
      res.status(400).json({ success: false, message: "Invalid batch ID." });
      return;
    }

    try {
      await mutate(req, async (client) => {
        const existing = await client.query(
          `SELECT id FROM institute_batches WHERE id = $1 AND organization_id = $2`,
          [parsedBatchId.data, instituteId(req)],
        );
        if (!existing.rows[0]) {
          throw new ApiError(404, "Batch not found in this institute.");
        }

        await client.query(`DELETE FROM institute_batches WHERE id = $1 AND organization_id = $2`, [parsedBatchId.data, instituteId(req)]);
      });

      res.json({ success: true, message: "Batch deleted." });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

export default router;
