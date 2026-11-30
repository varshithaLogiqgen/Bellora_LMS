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
const courseIdSchema = z.string().uuid();
const teacherIdsSchema = z.array(z.string().uuid()).max(100).optional().default([]).refine(
  (vals) => new Set(vals).size === vals.length,
  "Teacher assignments must not contain duplicates",
);
const createSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(10000).optional().default(""),
  prerequisites: z.string().trim().max(5000).optional().default(""),
  completionRequirements: z.string().trim().max(5000).optional().default(""),
  status: z.enum(["draft", "published"]).optional().default("draft"),
  teacherMembershipIds: teacherIdsSchema,
}).strict();
const updateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(10000).optional(),
  prerequisites: z.string().trim().max(5000).optional(),
  completionRequirements: z.string().trim().max(5000).optional(),
  status: z.enum(["draft", "published"]).optional(),
  teacherMembershipIds: z.array(z.string().uuid()).max(100).optional(),
}).strict().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one course change",
);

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
  const result = await client.query<{ role: string }>(
    `SELECT m.role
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

async function validateTeachers(
  client: Pick<PoolClient, "query">,
  organizationId: string,
  teacherMembershipIds: string[],
) {
  if (teacherMembershipIds.length === 0) return;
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
    [teacherMembershipIds, organizationId],
  );
  if (teachers.rowCount !== teacherMembershipIds.length) {
    throw new ApiError(400, "Select only active Teachers who belong to this institute.");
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

    const membership = await getMembership(
      client,
      req.session.userId,
      instituteId(req),
    );
    if (membership.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }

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

router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({
      success: false,
      message: "Please sign in",
    });
    return;
  }

  const parsed = z.string().uuid().safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid institute ID",
    });
    return;
  }

  try {
    const membership = await getMembership(
      pool,
      req.session.userId,
      parsed.data,
    );
    if (
      !["institute_admin", "teacher", "student"].includes(
        membership.role,
      )
    ) {
      throw new ApiError(403, "Active Institute membership is required");
    }
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/teacher-options", async (req, res, next) => {
  try {
    const membership = await getMembership(pool, req.session.userId!, instituteId(req));
    if (membership.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }
    const teachers = await pool.query(
      `SELECT m.id AS membership_id, u.id AS user_id, u.full_name, u.email
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'institute'
         AND m.role = 'teacher'
         AND m.status = 'active'
         AND u.status = 'active'
       ORDER BY lower(u.full_name)`,
      [instituteId(req)],
    );
    res.json({ success: true, teachers: teachers.rows });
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
    const includeDrafts = membership.role === "institute_admin";
    const courses = await pool.query(
      `SELECT
         c.id,
         c.organization_id,
         c.title,
         c.description,
         c.prerequisites,
         c.completion_requirements,
         c.status,
         c.created_at,
         c.updated_at,
         (SELECT COUNT(*)::int
          FROM institute_batches b
          WHERE b.course_id = c.id AND b.organization_id = c.organization_id) AS total_batches_count,
         (SELECT COUNT(*)::int
          FROM institute_batches b
          WHERE b.course_id = c.id AND b.organization_id = c.organization_id
            AND b.enrollment_open = true) AS active_batches_count,
         COALESCE(
           (SELECT json_agg(json_build_object(
               'membership_id', m.id,
               'user_id', u.id,
               'full_name', u.full_name,
               'email', u.email
             ) ORDER BY lower(u.full_name))
            FROM institute_course_teachers ct
            JOIN memberships m ON m.id = ct.teacher_membership_id
              AND m.organization_id = c.organization_id
              AND m.status = 'active'
            JOIN users u ON u.id = m.user_id AND u.status = 'active'
            WHERE ct.course_id = c.id AND ct.organization_id = c.organization_id),
           '[]'::json
         ) AS teachers
       FROM institute_courses c
       WHERE c.organization_id = $1
         AND ($2::boolean OR c.status = 'published')
       ORDER BY lower(c.title), c.created_at`,
      [instituteId(req), includeDrafts],
    );

    res.json({
      success: true,
      courses: courses.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post("/:organizationId", async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a course title and valid course requirements.",
    });
    return;
  }

  try {
    const course = await mutate(req, async (client) => {
      if (
        parsed.data.status === "published" &&
        (!parsed.data.title.trim() ||
          !parsed.data.description.trim() ||
          !parsed.data.prerequisites.trim() ||
          !parsed.data.completionRequirements.trim())
      ) {
        throw new ApiError(
          400,
          "Add a title, description, prerequisites, and completion requirements before publishing.",
        );
      }

      await validateTeachers(client, instituteId(req), parsed.data.teacherMembershipIds);

      const result = await client.query(
        `INSERT INTO institute_courses (
           organization_id,
           title,
           description,
           prerequisites,
           completion_requirements,
           status,
           created_by_user_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, organization_id, title, description, prerequisites,
                   completion_requirements, status, created_at, updated_at`,
        [
          instituteId(req),
          parsed.data.title,
          parsed.data.description,
          parsed.data.prerequisites,
          parsed.data.completionRequirements,
          parsed.data.status,
          req.session.userId,
        ],
      );
      const courseRow = result.rows[0];

      for (const teacherMembershipId of parsed.data.teacherMembershipIds) {
        await client.query(
          `INSERT INTO institute_course_teachers (course_id, organization_id, teacher_membership_id)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [courseRow.id, instituteId(req), teacherMembershipId],
        );
      }

      return courseRow;
    });

    res.status(201).json({
      success: true,
      message: course.status === "published" ? "Course published successfully." : "Course saved as draft.",
      course,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch(
  "/:organizationId/:courseId",
  async (req, res, next) => {
    const parsed = updateSchema.safeParse(req.body);
    const parsedCourseId = courseIdSchema.safeParse(req.params.courseId);
    if (!parsed.success || !parsedCourseId.success) {
      res.status(400).json({
        success: false,
        message: "Enter valid course changes.",
      });
      return;
    }

    try {
      const course = await mutate(req, async (client) => {
        const currentResult = await client.query(
          `SELECT id, organization_id, title, description, prerequisites,
                  completion_requirements, status
           FROM institute_courses
           WHERE id = $1 AND organization_id = $2
           FOR UPDATE`,
          [parsedCourseId.data, instituteId(req)],
        );
        const current = currentResult.rows[0];
        if (!current) {
          throw new ApiError(404, "Course not found in this institute");
        }

        const next = {
          title: parsed.data.title ?? current.title,
          description: parsed.data.description ?? current.description,
          prerequisites:
            parsed.data.prerequisites ?? current.prerequisites,
          completionRequirements:
            parsed.data.completionRequirements ??
            current.completion_requirements,
          status: parsed.data.status ?? current.status,
        };

        if (
          next.status === "published" &&
          (!next.title.trim() ||
            !next.description.trim() ||
            !next.prerequisites.trim() ||
            !next.completionRequirements.trim())
        ) {
          throw new ApiError(
            400,
            "Add a title, description, prerequisites, and completion requirements before publishing.",
          );
        }

        const result = await client.query(
          `UPDATE institute_courses
           SET title = $1,
               description = $2,
               prerequisites = $3,
               completion_requirements = $4,
               status = $5,
               updated_at = now()
           WHERE id = $6 AND organization_id = $7
           RETURNING id, organization_id, title, description, prerequisites,
                     completion_requirements, status, created_at, updated_at`,
          [
            next.title,
            next.description,
            next.prerequisites,
            next.completionRequirements,
            next.status,
            parsedCourseId.data,
            instituteId(req),
          ],
        );

        if (parsed.data.teacherMembershipIds !== undefined) {
          await validateTeachers(client, instituteId(req), parsed.data.teacherMembershipIds);
          await client.query(
            `DELETE FROM institute_course_teachers WHERE course_id = $1 AND organization_id = $2`,
            [parsedCourseId.data, instituteId(req)],
          );
          for (const tid of parsed.data.teacherMembershipIds) {
            await client.query(
              `INSERT INTO institute_course_teachers (course_id, organization_id, teacher_membership_id)
               VALUES ($1, $2, $3)`,
              [parsedCourseId.data, instituteId(req), tid],
            );
          }
        }

        return result.rows[0];
      });

      res.json({
        success: true,
        message:
          course.status === "published"
            ? "Course published successfully."
            : "Course updated successfully.",
        course,
      });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

router.get("/:organizationId/:courseId/content-review", async (req, res, next) => {
  const parsedCourseId = courseIdSchema.safeParse(req.params.courseId);
  if (!parsedCourseId.success) {
    res.status(400).json({ success: false, message: "Invalid course ID." });
    return;
  }
  try {
    const membership = await getMembership(pool, req.session.userId!, instituteId(req));
    if (membership.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }
    const result = await pool.query(
      `SELECT
         b.id AS batch_id,
         b.name AS batch_name,
         b.start_date,
         b.end_date,
         b.enrollment_open,
         COALESCE(chapter_counts.total_chapters, 0)::int AS total_chapters,
         COALESCE(chapter_counts.published_chapters, 0)::int AS published_chapters,
         COALESCE(chapter_counts.total_materials, 0)::int AS total_materials,
         COALESCE(
           (SELECT json_agg(json_build_object(
             'id', c.id,
             'title', c.title,
             'status', c.status,
             'position', c.position,
             'material_count', (SELECT COUNT(*) FROM institute_chapter_materials m WHERE m.chapter_id = c.id AND m.batch_id = c.batch_id AND m.organization_id = c.organization_id)
           ) ORDER BY c.position, c.id)
           FROM institute_chapters c WHERE c.batch_id = b.id AND c.organization_id = b.organization_id),
           '[]'::json
         ) AS chapters
       FROM institute_batches b
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS total_chapters,
           COUNT(*) FILTER (WHERE c2.status = 'published')::int AS published_chapters,
           COALESCE(SUM((SELECT COUNT(*) FROM institute_chapter_materials m WHERE m.chapter_id = c2.id AND m.batch_id = c2.batch_id AND m.organization_id = c2.organization_id)), 0)::int AS total_materials
         FROM institute_chapters c2 WHERE c2.batch_id = b.id AND c2.organization_id = b.organization_id
       ) chapter_counts ON true
       WHERE b.course_id = $1 AND b.organization_id = $2
       ORDER BY b.start_date DESC`,
      [parsedCourseId.data, instituteId(req)],
    );
    res.json({ success: true, batches: result.rows });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.delete(
  "/:organizationId/:courseId",
  async (req, res, next) => {
    const parsedCourseId = courseIdSchema.safeParse(req.params.courseId);
    if (!parsedCourseId.success) {
      res.status(400).json({ success: false, message: "Invalid course ID." });
      return;
    }

    try {
      await mutate(req, async (client) => {
        const existing = await client.query(
          `SELECT id FROM institute_courses WHERE id = $1 AND organization_id = $2`,
          [parsedCourseId.data, instituteId(req)],
        );
        if (!existing.rows[0]) {
          throw new ApiError(404, "Course not found in this institute.");
        }

        const batchCount = await client.query(
          `SELECT COUNT(*)::int AS n FROM institute_batches WHERE course_id = $1 AND organization_id = $2`,
          [parsedCourseId.data, instituteId(req)],
        );
        if (batchCount.rows[0].n > 0) {
          throw new ApiError(409, "Cannot delete a course that has batches. Remove all batches first.");
        }

        await client.query(
          `DELETE FROM institute_courses WHERE id = $1 AND organization_id = $2`,
          [parsedCourseId.data, instituteId(req)],
        );
      });

      res.json({ success: true, message: "Course deleted." });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

export default router;
