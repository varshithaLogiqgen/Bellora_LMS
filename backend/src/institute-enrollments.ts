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
const enrollmentSchema = z.object({
  studentMembershipId: z.string().uuid().optional(),
}).strict();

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
    if (!["institute_admin", "student"].includes(membership.role)) {
      throw new ApiError(
        403,
        "Active Institute Admin or Student access is required",
      );
    }
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/catalog", async (req, res, next) => {
  try {
    const membership = await getMembership(
      pool,
      req.session.userId!,
      instituteId(req),
    );
    if (membership.role !== "student") {
      throw new ApiError(403, "Active Institute Student access is required");
    }

    const result = await pool.query(
      `SELECT
         c.id,
         c.organization_id,
         c.title,
         c.description,
         c.prerequisites,
         c.completion_requirements,
         c.status,
         COALESCE(
           json_agg(
             json_build_object(
               'id', b.id,
               'name', b.name,
               'start_date', b.start_date,
               'end_date', b.end_date,
               'enrollment_open', b.enrollment_open,
               'enrolled', (e.student_membership_id IS NOT NULL)
             )
             ORDER BY b.start_date, lower(b.name)
           ) FILTER (WHERE b.id IS NOT NULL),
           '[]'::json
         ) AS batches
       FROM institute_courses c
       LEFT JOIN institute_batches b
         ON b.course_id = c.id
        AND b.organization_id = c.organization_id
        AND b.enrollment_open
       LEFT JOIN institute_batch_enrollments e
         ON e.batch_id = b.id
        AND e.organization_id = b.organization_id
        AND e.student_membership_id = $2
       WHERE c.organization_id = $1
         AND c.status = 'published'
       GROUP BY c.id
       ORDER BY lower(c.title), c.created_at`,
      [instituteId(req), membership.id],
    );

    res.json({ success: true, courses: result.rows });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/my-courses", async (req, res, next) => {
  try {
    const membership = await getMembership(
      pool,
      req.session.userId!,
      instituteId(req),
    );
    if (membership.role !== "student") {
      throw new ApiError(403, "Active Institute Student access is required");
    }

    const result = await pool.query(
      `SELECT
         e.batch_id,
         e.enrolled_at,
         b.name AS batch_name,
         b.start_date,
         b.end_date,
         c.id AS course_id,
         c.title AS course_title,
         c.description,
         c.prerequisites,
         c.completion_requirements
       FROM institute_batch_enrollments e
       JOIN institute_batches b
         ON b.id = e.batch_id
        AND b.organization_id = e.organization_id
       JOIN institute_courses c
         ON c.id = b.course_id
        AND c.organization_id = b.organization_id
       JOIN memberships m
         ON m.id = e.student_membership_id
        AND m.organization_id = e.organization_id
        AND m.organization_type = 'institute'
        AND m.role = 'student'
        AND m.status = 'active'
       JOIN users u
         ON u.id = m.user_id
        AND u.status = 'active'
       WHERE e.organization_id = $1
         AND e.student_membership_id = $2
       ORDER BY b.start_date, lower(c.title), lower(b.name)`,
      [instituteId(req), membership.id],
    );

    res.json({ success: true, courses: result.rows });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post(
  "/:organizationId/:batchId/enrollments",
  async (req, res, next) => {
    const parsedBody = enrollmentSchema.safeParse(req.body);
    const parsedBatchId = z.string().uuid().safeParse(req.params.batchId);
    if (!parsedBody.success || !parsedBatchId.success) {
      res.status(400).json({
        success: false,
        message: "Enter a valid student membership and batch.",
      });
      return;
    }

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

      const actor = await getMembership(
        client,
        req.session.userId!,
        instituteId(req),
      );
      if (!["institute_admin", "student"].includes(actor.role)) {
        throw new ApiError(
          403,
          "Active Institute Admin or Student access is required",
        );
      }

      const batch = await client.query<{
        enrollment_open: boolean;
        course_status: string;
        completion_rules: unknown;
      }>(
        `SELECT b.enrollment_open, c.status AS course_status,
           b.completion_rules
         FROM institute_batches b
         JOIN institute_courses c
           ON c.id = b.course_id
          AND c.organization_id = b.organization_id
         WHERE b.id = $1
           AND b.organization_id = $2
         FOR UPDATE OF b`,
        [parsedBatchId.data, instituteId(req)],
      );
      if (!batch.rows[0]) {
        throw new ApiError(404, "Batch not found in this institute.");
      }
      if (batch.rows[0].course_status !== "published") {
        throw new ApiError(409, "Students can enroll only in published courses.");
      }
      if (!batch.rows[0].enrollment_open) {
        throw new ApiError(409, "Enrollment is closed for this batch.");
      }

      let studentMembershipId: string;
      if (actor.role === "student") {
        if (parsedBody.data.studentMembershipId) {
          throw new ApiError(403, "Students can enroll only themselves.");
        }
        studentMembershipId = actor.id;
      } else {
        if (!parsedBody.data.studentMembershipId) {
          throw new ApiError(
            400,
            "Select an active Student in this institute.",
          );
        }
        studentMembershipId = parsedBody.data.studentMembershipId;
      }

      const student = await client.query(
        `SELECT 1
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.id = $1
           AND m.organization_id = $2
           AND m.organization_type = 'institute'
           AND m.role = 'student'
           AND m.status = 'active'
           AND u.status = 'active'`,
        [studentMembershipId, instituteId(req)],
      );
      if (!student.rowCount) {
        throw new ApiError(
          400,
          "Select an active Student who belongs to this institute.",
        );
      }

      const enrollment = await client.query(
        `INSERT INTO institute_batch_enrollments (
           batch_id,
           organization_id,
           student_membership_id,
           enrolled_by_user_id,
           completion_rules_snapshot
         )
         VALUES ($1, $2, $3, $4, NULLIF($5::jsonb, '[]'::jsonb))
         ON CONFLICT (batch_id, student_membership_id) DO NOTHING
         RETURNING batch_id`,
        [
          parsedBatchId.data,
          instituteId(req),
          studentMembershipId,
          req.session.userId,
          JSON.stringify(batch.rows[0].completion_rules),
        ],
      );
      if (!enrollment.rowCount) {
        throw new ApiError(409, "This Student is already enrolled in this batch.");
      }

      await client.query("COMMIT");
      res.status(201).json({
        success: true,
        message: "Student enrolled successfully.",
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
