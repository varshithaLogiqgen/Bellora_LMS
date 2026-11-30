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

router.get("/:organizationId/dashboard", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);

    // Verify active student membership
    const actor = await pool.query<{ id: string; role: string }>(
      `SELECT m.id, m.role
       FROM memberships m
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=m.organization_id AND o.type='institute' AND o.status='active'
       WHERE m.user_id=$1 AND m.organization_id=$2
         AND m.organization_type='institute' AND m.status='active'`,
      [req.session.userId, organizationId],
    );
    if (actor.rows[0]?.role !== "student") {
      throw new ApiError(403, "Active Institute Student access is required");
    }
    const studentMembershipId = actor.rows[0].id;

    // Enrolled batches with progress and completion state
    const enrollments = await pool.query<{
      batch_id: string;
      batch_name: string;
      course_title: string;
      start_date: string;
      end_date: string;
      enrolled_at: string;
      completed_at: string | null;
      completion_configured: boolean;
      completion_complete: boolean;
      materials_total: number;
      materials_completed: number;
    }>(
      `SELECT
         e.batch_id,
         b.name AS batch_name,
         c.title AS course_title,
         b.start_date,
         b.end_date,
         e.enrolled_at,
         e.completed_at,
         (e.completion_rules_snapshot IS NOT NULL
          AND jsonb_array_length(e.completion_rules_snapshot) > 0) AS completion_configured,
         (e.completed_at IS NOT NULL) AS completion_complete,
         (SELECT COUNT(*)::int
          FROM institute_chapter_materials
          WHERE batch_id=e.batch_id AND organization_id=e.organization_id) AS materials_total,
         (SELECT COUNT(*)::int
          FROM institute_material_progress
          WHERE batch_id=e.batch_id AND organization_id=e.organization_id
            AND student_membership_id=e.student_membership_id
            AND completed=true) AS materials_completed
       FROM institute_batch_enrollments e
       JOIN institute_batches b ON b.id=e.batch_id AND b.organization_id=e.organization_id
       JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
       WHERE e.organization_id=$1 AND e.student_membership_id=$2
       ORDER BY b.start_date DESC, lower(c.title)`,
      [organizationId, studentMembershipId],
    );

    // Upcoming unsubmitted published assignments across all enrolled batches
    const upcoming = await pool.query<{
      id: string;
      batch_id: string;
      batch_name: string;
      title: string;
      deadline: string;
    }>(
      `SELECT a.id, a.batch_id, b.name AS batch_name, a.title, a.deadline
       FROM institute_assignments a
       JOIN institute_batches b ON b.id=a.batch_id AND b.organization_id=a.organization_id
       WHERE a.organization_id=$1
         AND a.status='published'
         AND a.deadline IS NOT NULL
         AND a.deadline > now()
         AND EXISTS (
           SELECT 1 FROM institute_batch_enrollments
           WHERE batch_id=a.batch_id AND organization_id=a.organization_id
             AND student_membership_id=$2
         )
         AND NOT EXISTS (
           SELECT 1 FROM institute_assignment_submissions
           WHERE assignment_id=a.id AND batch_id=a.batch_id
             AND organization_id=a.organization_id
             AND student_membership_id=$2
         )
       ORDER BY a.deadline ASC
       LIMIT 10`,
      [organizationId, studentMembershipId],
    );

    res.json({
      success: true,
      enrollments: enrollments.rows,
      upcomingAssignments: upcoming.rows,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      res.status(error.status).json({ success: false, message: error.message });
    } else {
      next(error);
    }
  }
});

router.get("/:organizationId/profile", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);

    const actor = await pool.query<{ id: string; role: string }>(
      `SELECT m.id, m.role
       FROM memberships m
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=m.organization_id AND o.type='institute' AND o.status='active'
       WHERE m.user_id=$1 AND m.organization_id=$2
         AND m.organization_type='institute' AND m.status='active'`,
      [req.session.userId, organizationId],
    );
    if (actor.rows[0]?.role !== "student") {
      throw new ApiError(403, "Active Institute Student access is required");
    }
    const studentMembershipId = actor.rows[0].id;

    const batches = await pool.query<{ batch_name: string }>(
      `SELECT b.name AS batch_name
       FROM institute_batch_enrollments e
       JOIN institute_batches b ON b.id=e.batch_id AND b.organization_id=e.organization_id
       WHERE e.organization_id=$1 AND e.student_membership_id=$2
       ORDER BY e.enrolled_at DESC
       LIMIT 1`,
      [organizationId, studentMembershipId],
    );

    const idSuffix = parseInt(studentMembershipId.replace(/-/g, "").slice(-6), 16) % 10000;
    const studentId = `ST-${String(idSuffix).padStart(4, "0")}`;

    res.json({
      success: true,
      studentId,
      currentBatch: batches.rows[0]?.batch_name ?? null,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      res.status(error.status).json({ success: false, message: error.message });
    } else {
      next(error);
    }
  }
});

export default router;
