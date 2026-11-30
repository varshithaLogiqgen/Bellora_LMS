import { Router } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import type { PoolClient } from "pg";

const router = Router();

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function sendError(error: unknown, res: any, next: any) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  next(error);
}

async function requireAdmin(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
) {
  const result = await client.query(
    `SELECT 1
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1
       AND m.organization_id = $2
       AND m.organization_type = 'company'
       AND m.role = 'company_admin'
       AND m.status = 'active'
       AND u.status = 'active'
       AND o.status = 'active'
       AND o.type = 'company'`,
    [userId, organizationId],
  );
  if (!result.rowCount) {
    throw new ApiError(403, "Active Company Admin access is required");
  }
}

const filterSchema = z.object({
  department: z.string().uuid().optional(),
  assignment: z.string().uuid().optional(),
  range: z.enum(["7d", "30d", "90d", "1y", "all"]).default("30d"),
});

const rangeIntervals: Record<string, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "1y": "1 year",
};

router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }

  const parsed = z.string().uuid().safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid company ID" });
    return;
  }

  try {
    await requireAdmin(pool, req.session.userId, parsed.data);
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

function buildWhere(
  organizationId: string,
  department: string | undefined,
  assignment: string | undefined,
  range: string,
): { clause: string; params: unknown[] } {
  const params: unknown[] = [organizationId];
  const parts: string[] = [
    "la.organization_id = $1",
    "m.organization_type = 'company'",
    "m.status = 'active'",
    "u.status = 'active'",
  ];

  if (department) {
    params.push(department);
    parts.push(`m.department_id = $${params.length}`);
  }

  if (assignment) {
    params.push(assignment);
    parts.push(`la.contribution_id = $${params.length}`);
  }

  if (range !== "all") {
    parts.push(`la.created_at >= now() - interval '${rangeIntervals[range]}'`);
  }

  const clause = "WHERE " + parts.join("\n  AND ");
  return { clause, params };
}

router.get("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = req.params.organizationId;
    const parsed = filterSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid filter parameters" });
      return;
    }
    const { department, assignment, range } = parsed.data;
    const { clause, params } = buildWhere(organizationId, department, assignment, range);

    const baseJoins = `
      FROM learning_assignments la
      JOIN memberships m ON m.id = la.employee_membership_id
      JOIN users u ON u.id = m.user_id
      LEFT JOIN departments d
        ON d.id = m.department_id
       AND d.organization_id = m.organization_id
      JOIN contributions c ON c.id = la.contribution_id`;

    const [summary, deptRows, overdueRows, departments, assignments] =
      await Promise.all([
        pool.query(
          `SELECT
             COUNT(*)::int AS total_assigned,
             COUNT(*) FILTER (WHERE la.status = 'completed')::int AS total_completed,
             COUNT(*) FILTER (
               WHERE la.status != 'completed' AND la.due_at IS NOT NULL AND la.due_at < now()
             )::int AS total_overdue
           ${baseJoins}
           ${clause}`,
          params,
        ),

        pool.query(
          `SELECT
             COALESCE(d.name, 'No department') AS department_name,
             d.id AS department_id,
             COUNT(*)::int AS assigned,
             COUNT(*) FILTER (WHERE la.status = 'completed')::int AS completed,
             COUNT(*) FILTER (
               WHERE la.status != 'completed' AND la.due_at IS NOT NULL AND la.due_at < now()
             )::int AS overdue
           ${baseJoins}
           ${clause}
           GROUP BY d.id, d.name
           ORDER BY assigned DESC`,
          params,
        ),

        pool.query(
          `SELECT
             u.full_name AS employee_name,
             COALESCE(d.name, 'No department') AS department_name,
             c.title AS assignment_title,
             la.due_at,
             la.employee_membership_id
           ${baseJoins}
           ${clause}
             AND la.status != 'completed'
             AND la.due_at IS NOT NULL
             AND la.due_at < now()
           ORDER BY la.due_at ASC
           LIMIT 100`,
          params,
        ),

        pool.query(
          `SELECT id, name
           FROM departments
           WHERE organization_id = $1
           ORDER BY lower(name)`,
          [organizationId],
        ),

        pool.query(
          `SELECT DISTINCT c.id, c.title
           FROM learning_assignments la
           JOIN contributions c ON c.id = la.contribution_id
           WHERE la.organization_id = $1
           ORDER BY c.title`,
          [organizationId],
        ),
      ]);

    const { total_assigned, total_completed, total_overdue } = summary.rows[0];
    const completion_rate =
      total_assigned > 0
        ? Math.round((total_completed / total_assigned) * 100)
        : 0;

    res.json({
      success: true,
      summary: { total_assigned, total_completed, completion_rate, total_overdue },
      departments: deptRows.rows.map((d) => ({
        ...d,
        completion_rate:
          d.assigned > 0 ? Math.round((d.completed / d.assigned) * 100) : 0,
      })),
      overdue: overdueRows.rows,
      filters: {
        departments: departments.rows,
        assignments: assignments.rows,
      },
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/export", async (req, res, next) => {
  try {
    const organizationId = req.params.organizationId;
    const parsed = filterSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid filter parameters" });
      return;
    }
    const { department, assignment, range } = parsed.data;
    const { clause, params } = buildWhere(organizationId, department, assignment, range);

    const rows = await pool.query(
      `SELECT
         u.full_name AS "Employee",
         u.email AS "Email",
         COALESCE(d.name, '') AS "Department",
         c.title AS "Assignment",
         la.status AS "Status",
         la.progress_percent AS "Progress %",
         TO_CHAR(la.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "Due Date",
         TO_CHAR(la.completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "Completed Date",
         CASE
           WHEN la.status != 'completed' AND la.due_at IS NOT NULL AND la.due_at < now()
           THEN 'Yes' ELSE 'No'
         END AS "Overdue"
       FROM learning_assignments la
       JOIN memberships m ON m.id = la.employee_membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN departments d
         ON d.id = m.department_id
        AND d.organization_id = m.organization_id
       JOIN contributions c ON c.id = la.contribution_id
       ${clause}
       ORDER BY u.full_name, c.title`,
      params,
    );

    const headers = [
      "Employee", "Email", "Department", "Assignment",
      "Status", "Progress %", "Due Date", "Completed Date", "Overdue",
    ];

    function csvCell(val: unknown): string {
      const s = val == null ? "" : String(val);
      return s.includes(",") || s.includes('"') || s.includes("\n")
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    }

    const lines = [
      headers.join(","),
      ...rows.rows.map((row) => headers.map((h) => csvCell(row[h])).join(",")),
    ];

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="learning-report.csv"',
    );
    res.send(lines.join("\r\n"));
  } catch (error) {
    sendError(error, res, next);
  }
});

export default router;
