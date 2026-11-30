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

    const actor = await pool.query<{ id: string; role: string }>(
      `SELECT m.id, m.role
       FROM memberships m
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=m.organization_id AND o.type='institute' AND o.status='active'
       WHERE m.user_id=$1 AND m.organization_id=$2
         AND m.organization_type='institute' AND m.status='active'`,
      [req.session.userId, organizationId],
    );
    if (actor.rows[0]?.role !== "teacher") {
      throw new ApiError(403, "Active Institute Teacher access is required");
    }
    const teacherMembershipId = actor.rows[0].id;

    const [batchesQ, gradingQ, quizzesQ, chaptersQ] = await Promise.all([
      // Batches assigned to this teacher
      pool.query<{
        id: string; name: string; course_name: string; course_id: string;
        start_date: string; end_date: string; enrollment_open: boolean;
        student_count: number; materials_total: number;
        materials_completed: number; submissions_pending: number;
      }>(
        `SELECT
           b.id, b.name, c.title AS course_name, c.id AS course_id,
           b.start_date, b.end_date, b.enrollment_open,
           (SELECT COUNT(*)::int FROM institute_batch_enrollments
            WHERE batch_id=b.id AND organization_id=b.organization_id) AS student_count,
           (SELECT COUNT(*)::int FROM institute_chapter_materials
            WHERE batch_id=b.id AND organization_id=b.organization_id) AS materials_total,
           (SELECT COUNT(*)::int FROM institute_material_progress
            WHERE batch_id=b.id AND organization_id=b.organization_id AND completed=true) AS materials_completed,
           (SELECT COUNT(*)::int
            FROM institute_assignment_submissions sub
            JOIN institute_assignments a
              ON a.id=sub.assignment_id AND a.batch_id=sub.batch_id AND a.organization_id=sub.organization_id
            WHERE sub.batch_id=b.id AND sub.organization_id=b.organization_id
              AND sub.score IS NULL) AS submissions_pending
         FROM institute_batches b
         JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
         WHERE b.organization_id=$1
           AND EXISTS (
             SELECT 1 FROM institute_batch_teachers t
             WHERE t.batch_id=b.id AND t.organization_id=b.organization_id
               AND t.teacher_membership_id=$2
           )
         ORDER BY b.enrollment_open DESC, b.start_date DESC, lower(b.name)`,
        [organizationId, teacherMembershipId],
      ),

      // Grading queue: assignments with ungraded submissions
      pool.query<{
        assignment_id: string; title: string; batch_name: string; ungraded_count: number;
      }>(
        `SELECT a.id AS assignment_id, a.title, b.name AS batch_name,
           COUNT(sub.id)::int AS ungraded_count
         FROM institute_assignments a
         JOIN institute_batches b ON b.id=a.batch_id AND b.organization_id=a.organization_id
         JOIN institute_assignment_submissions sub
           ON sub.assignment_id=a.id AND sub.batch_id=a.batch_id
           AND sub.organization_id=a.organization_id AND sub.score IS NULL
         WHERE a.organization_id=$1 AND a.status='published'
           AND EXISTS (
             SELECT 1 FROM institute_batch_teachers t
             WHERE t.batch_id=a.batch_id AND t.organization_id=a.organization_id
               AND t.teacher_membership_id=$2
           )
         GROUP BY a.id, a.title, b.name
         ORDER BY COUNT(sub.id) DESC
         LIMIT 10`,
        [organizationId, teacherMembershipId],
      ),

      // Published quizzes for teacher's batches
      pool.query<{
        id: string; title: string; batch_name: string; course_name: string; created_at: string;
      }>(
        `SELECT q.id, q.title, b.name AS batch_name, c.title AS course_name, q.created_at
         FROM institute_quizzes q
         JOIN institute_batches b ON b.id=q.batch_id AND b.organization_id=q.organization_id
         JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
         WHERE q.organization_id=$1 AND q.status='published'
           AND EXISTS (
             SELECT 1 FROM institute_batch_teachers t
             WHERE t.batch_id=q.batch_id AND t.organization_id=q.organization_id
               AND t.teacher_membership_id=$2
           )
         ORDER BY q.created_at DESC
         LIMIT 10`,
        [organizationId, teacherMembershipId],
      ),

      // Course chapters with materials for teacher's batches
      pool.query<{
        id: string; title: string; position: number; batch_id: string;
        batch_name: string; course_name: string;
        materials: { id: string; kind: string; original_filename: string; file_size: number }[] | null;
      }>(
        `SELECT ch.id, ch.title, ch.position, b.id AS batch_id,
           b.name AS batch_name, c.title AS course_name,
           (
             SELECT json_agg(json_build_object(
               'id', m.id, 'kind', m.kind,
               'original_filename', m.original_filename,
               'file_size', m.file_size
             ) ORDER BY m.created_at)
             FROM institute_chapter_materials m
             WHERE m.chapter_id=ch.id AND m.organization_id=ch.organization_id
           ) AS materials
         FROM institute_chapters ch
         JOIN institute_batches b ON b.id=ch.batch_id AND b.organization_id=ch.organization_id
         JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
         WHERE ch.organization_id=$1 AND ch.status='published'
           AND EXISTS (
             SELECT 1 FROM institute_batch_teachers t
             WHERE t.batch_id=ch.batch_id AND t.organization_id=ch.organization_id
               AND t.teacher_membership_id=$2
           )
         ORDER BY ch.batch_id, ch.position
         LIMIT 20`,
        [organizationId, teacherMembershipId],
      ),
    ]);

    res.json({
      success: true,
      batches: batchesQ.rows,
      gradingQueue: gradingQ.rows,
      upcomingQuizzes: quizzesQ.rows,
      courseChapters: chaptersQ.rows.map((r) => ({
        ...r,
        materials: r.materials ?? [],
      })),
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
