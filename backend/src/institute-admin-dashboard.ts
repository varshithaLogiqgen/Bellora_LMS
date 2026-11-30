import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();
const uuid = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
  } else {
    next(error);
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

    const actor = await pool.query<{ role: string }>(
      `SELECT m.role
       FROM memberships m
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=m.organization_id AND o.type='institute' AND o.status='active'
       WHERE m.user_id=$1 AND m.organization_id=$2
         AND m.organization_type='institute' AND m.status='active'`,
      [req.session.userId, organizationId],
    );
    if (actor.rows[0]?.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }

    const [students, teachers, courses, batches, activeBatches, attention, enrollments, batchReport] =
      await Promise.all([
        pool.query<{ total: string; new_in_30d: string }>(
          `SELECT COUNT(*) AS total,
             COUNT(*) FILTER (WHERE m.created_at >= now() - interval '30 days') AS new_in_30d
           FROM memberships m
           JOIN users u ON u.id=m.user_id AND u.status='active'
           WHERE m.organization_id=$1 AND m.role='student' AND m.status='active'`,
          [organizationId],
        ),
        pool.query<{ total: string; new_in_30d: string }>(
          `SELECT COUNT(*) AS total,
             COUNT(*) FILTER (WHERE m.created_at >= now() - interval '30 days') AS new_in_30d
           FROM memberships m
           JOIN users u ON u.id=m.user_id AND u.status='active'
           WHERE m.organization_id=$1 AND m.role='teacher' AND m.status='active'`,
          [organizationId],
        ),
        pool.query<{ total: string; new_in_30d: string }>(
          `SELECT COUNT(*) AS total,
             COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days') AS new_in_30d
           FROM institute_courses
           WHERE organization_id=$1 AND status='published'`,
          [organizationId],
        ),
        pool.query<{ total: string; new_in_30d: string }>(
          `SELECT COUNT(*) AS total,
             COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days') AS new_in_30d
           FROM institute_batches
           WHERE organization_id=$1 AND enrollment_open=true`,
          [organizationId],
        ),
        pool.query<{
          id: string;
          name: string;
          course_name: string;
          teacher_name: string | null;
          student_count: number;
        }>(
          `SELECT b.id, b.name, c.title AS course_name,
             (SELECT u2.full_name
              FROM institute_batch_teachers bt
              JOIN memberships m2
                ON m2.id=bt.teacher_membership_id AND m2.organization_id=b.organization_id
              JOIN users u2 ON u2.id=m2.user_id AND u2.status='active'
              WHERE bt.batch_id=b.id
              ORDER BY bt.assigned_at
              LIMIT 1) AS teacher_name,
             (SELECT COUNT(*)::int
              FROM institute_batch_enrollments
              WHERE batch_id=b.id AND organization_id=b.organization_id) AS student_count
           FROM institute_batches b
           JOIN institute_courses c
             ON c.id=b.course_id AND c.organization_id=b.organization_id
           WHERE b.organization_id=$1 AND b.enrollment_open=true
           ORDER BY b.start_date DESC, lower(b.name)
           LIMIT 10`,
          [organizationId],
        ),
        pool.query<{ id: string; name: string; course_name: string; student_count: number }>(
          `SELECT b.id, b.name, c.title AS course_name,
             (SELECT COUNT(*)::int
              FROM institute_batch_enrollments
              WHERE batch_id=b.id AND organization_id=b.organization_id) AS student_count
           FROM institute_batches b
           JOIN institute_courses c
             ON c.id=b.course_id AND c.organization_id=b.organization_id
           WHERE b.organization_id=$1 AND b.enrollment_open=true
             AND NOT EXISTS (
               SELECT 1 FROM institute_batch_teachers WHERE batch_id=b.id
             )
           ORDER BY b.start_date, lower(b.name)
           LIMIT 5`,
          [organizationId],
        ),
        pool.query<{ student_name: string; course_name: string; enrolled_at: string }>(
          `SELECT u.full_name AS student_name, c.title AS course_name, e.enrolled_at
           FROM institute_batch_enrollments e
           JOIN institute_batches b ON b.id=e.batch_id AND b.organization_id=e.organization_id
           JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
           JOIN memberships m ON m.id=e.student_membership_id AND m.organization_id=e.organization_id
           JOIN users u ON u.id=m.user_id
           WHERE e.organization_id=$1
           ORDER BY e.enrolled_at DESC
           LIMIT 5`,
          [organizationId],
        ),
        pool.query<{
          id: string;
          name: string;
          course_name: string;
          enrollment_count: number;
          completion_count: number;
        }>(
          `SELECT b.id, b.name, c.title AS course_name,
             COUNT(e.student_membership_id)::int AS enrollment_count,
             COUNT(e.completed_at)::int AS completion_count
           FROM institute_batches b
           JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
           LEFT JOIN institute_batch_enrollments e
             ON e.batch_id=b.id AND e.organization_id=b.organization_id
           WHERE b.organization_id=$1
           GROUP BY b.id, b.name, c.title, b.start_date
           ORDER BY b.start_date DESC, lower(b.name)
           LIMIT 20`,
          [organizationId],
        ),
      ]);

    function growth(total: number, newIn30d: number): number {
      const before = total - newIn30d;
      if (before <= 0) return newIn30d > 0 ? 100 : 0;
      return Math.round((newIn30d / before) * 100);
    }

    const [st, te, co, ba] = [
      students.rows[0],
      teachers.rows[0],
      courses.rows[0],
      batches.rows[0],
    ];

    res.json({
      success: true,
      stats: {
        activeStudents: {
          total: parseInt(st.total),
          growth: growth(parseInt(st.total), parseInt(st.new_in_30d)),
        },
        teachers: {
          total: parseInt(te.total),
          growth: growth(parseInt(te.total), parseInt(te.new_in_30d)),
        },
        courses: {
          total: parseInt(co.total),
          growth: growth(parseInt(co.total), parseInt(co.new_in_30d)),
        },
        activeBatches: {
          total: parseInt(ba.total),
          growth: growth(parseInt(ba.total), parseInt(ba.new_in_30d)),
        },
      },
      activeBatches: activeBatches.rows,
      needsAttention: attention.rows,
      recentEnrollments: enrollments.rows,
      batchReport: batchReport.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/reports", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const days = z.coerce.number().int().min(1).max(3650).catch(30).parse(req.query.days);

    const actor = await pool.query<{ role: string }>(
      `SELECT m.role FROM memberships m
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=m.organization_id AND o.type='institute' AND o.status='active'
       WHERE m.user_id=$1 AND m.organization_id=$2
         AND m.organization_type='institute' AND m.status='active'`,
      [req.session.userId, organizationId],
    );
    if (actor.rows[0]?.role !== "institute_admin") {
      throw new ApiError(403, "Active Institute Admin access is required");
    }

    const since = `now() - interval '${days} days'`;

    const [enrollQ, completedQ, overdueQ, certsQ, timelineQ, batchQ, coursesQ, batchesQ] =
      await Promise.all([
        // Total enrollments in period
        pool.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total
           FROM institute_batch_enrollments
           WHERE organization_id=$1 AND enrolled_at >= ${since}`,
          [organizationId],
        ),
        // Completions in period
        pool.query<{ total: number; enrolled: number }>(
          `SELECT
             COUNT(*) FILTER (WHERE completed_at IS NOT NULL)::int AS total,
             COUNT(*)::int AS enrolled
           FROM institute_batch_enrollments
           WHERE organization_id=$1`,
          [organizationId],
        ),
        // Overdue: assignments past deadline with missing submissions
        pool.query<{ total: number }>(
          `SELECT SUM(GREATEST(enr.student_count - COALESCE(sub.submission_count, 0), 0))::int AS total
           FROM institute_assignments a
           JOIN institute_batches b ON b.id=a.batch_id AND b.organization_id=$1
           JOIN (
             SELECT batch_id, COUNT(*)::int AS student_count
             FROM institute_batch_enrollments
             WHERE organization_id=$1
             GROUP BY batch_id
           ) enr ON enr.batch_id=a.batch_id
           LEFT JOIN (
             SELECT assignment_id, COUNT(*)::int AS submission_count
             FROM institute_assignment_submissions
             GROUP BY assignment_id
           ) sub ON sub.assignment_id=a.id
           WHERE a.status='published' AND a.deadline < now()`,
          [organizationId],
        ),
        // Certificates issued (all time)
        pool.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total
           FROM institute_batch_enrollments
           WHERE organization_id=$1 AND completed_at IS NOT NULL`,
          [organizationId],
        ),
        // Enrollments per day over selected period
        pool.query<{ day: string; count: number }>(
          `SELECT TO_CHAR(DATE(enrolled_at), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
           FROM institute_batch_enrollments
           WHERE organization_id=$1 AND enrolled_at >= ${since}
           GROUP BY DATE(enrolled_at)
           ORDER BY day`,
          [organizationId],
        ),
        // Batch performance with overdue count
        pool.query<{
          id: string; name: string; course_name: string; course_id: string;
          enrollment_count: number; completion_count: number; overdue_count: number;
        }>(
          `SELECT b.id, b.name, c.title AS course_name, c.id AS course_id,
             COUNT(e.student_membership_id)::int AS enrollment_count,
             COUNT(e.completed_at)::int AS completion_count,
             (
               SELECT SUM(GREATEST(enr2.sc - COALESCE(sub2.sc, 0), 0))::int
               FROM institute_assignments a2
               JOIN (
                 SELECT batch_id, COUNT(*)::int AS sc
                 FROM institute_batch_enrollments
                 WHERE organization_id=$1
                 GROUP BY batch_id
               ) enr2 ON enr2.batch_id=a2.batch_id
               LEFT JOIN (
                 SELECT assignment_id, COUNT(*)::int AS sc
                 FROM institute_assignment_submissions
                 GROUP BY assignment_id
               ) sub2 ON sub2.assignment_id=a2.id
               WHERE a2.batch_id=b.id AND a2.status='published' AND a2.deadline < now()
             ) AS overdue_count
           FROM institute_batches b
           JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
           LEFT JOIN institute_batch_enrollments e
             ON e.batch_id=b.id AND e.organization_id=b.organization_id
           WHERE b.organization_id=$1
           GROUP BY b.id, b.name, c.title, c.id, b.start_date
           ORDER BY b.start_date DESC, lower(b.name)`,
          [organizationId],
        ),
        // All courses (for filter dropdown)
        pool.query<{ id: string; title: string }>(
          `SELECT id, title FROM institute_courses
           WHERE organization_id=$1 AND status='published'
           ORDER BY lower(title)`,
          [organizationId],
        ),
        // All batches (for filter dropdown)
        pool.query<{ id: string; name: string; course_id: string }>(
          `SELECT id, name, course_id FROM institute_batches
           WHERE organization_id=$1
           ORDER BY lower(name)`,
          [organizationId],
        ),
      ]);

    const enrolled = enrollQ.rows[0]?.total ?? 0;
    const { total: completedTotal, enrolled: allEnrolled } = completedQ.rows[0] ?? { total: 0, enrolled: 0 };
    const completionRate = allEnrolled > 0 ? Math.round((completedTotal / allEnrolled) * 100) : 0;
    const overdueCount = overdueQ.rows[0]?.total ?? 0;
    const certsIssued = certsQ.rows[0]?.total ?? 0;

    // Fill timeline gaps so the chart has a point for every day
    const timelineMap = new Map(timelineQ.rows.map((r) => [r.day, r.count]));
    const timeline: { day: string; count: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      timeline.push({ day: key, count: timelineMap.get(key) ?? 0 });
    }

    const batchRows = batchQ.rows.map((r) => ({
      ...r,
      overdue_count: r.overdue_count ?? 0,
    }));

    res.json({
      success: true,
      days,
      stats: {
        enrollments: enrolled,
        completionRate,
        overdueAssignments: overdueCount,
        certificatesIssued: certsIssued,
      },
      enrollmentsOverTime: timeline,
      batchReport: batchRows,
      courses: coursesQ.rows,
      batches: batchesQ.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

export default router;
