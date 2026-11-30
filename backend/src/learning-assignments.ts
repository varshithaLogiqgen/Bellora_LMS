import { Router, type Request, type RequestHandler, type Response } from "express";
import type { PoolClient } from "pg";
import { basename, resolve } from "node:path";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();
const uuid = z.string().uuid();

const createSchema = z.object({
    contributionId: uuid,
    audience: z.enum(["individual", "departments", "all"]).default("individual"),
    employeeMembershipId: uuid.optional(),
    departmentIds: z.array(uuid).default([]),
    instructions: z.string().trim().max(2000).default(""),
    mandatory: z.boolean().default(true),
    dueAt: z.string().datetime({ offset: true }).nullable().default(null),
}).strict().superRefine((input, ctx) => {
    const valid =
        (input.audience === "individual" &&
            Boolean(input.employeeMembershipId) &&
            input.departmentIds.length === 0) ||
        (input.audience === "departments" &&
            !input.employeeMembershipId &&
            input.departmentIds.length > 0) ||
        (input.audience === "all" &&
            !input.employeeMembershipId &&
            input.departmentIds.length === 0);

    if (!valid) {
        ctx.addIssue({
            code: "custom",
            path: ["audience"],
            message: "Select Employees or departments for the chosen audience",
        });
    }
});

const pagingSchema = z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

const progressSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("start") }).strict(),
    z.object({ action: z.literal("complete_document") }).strict(),
    z.object({
        action: z.literal("video"),
        positionSeconds: z.number().finite().min(0),
        durationSeconds: z.number().finite().positive(),
        ended: z.boolean().default(false),
    }).strict(),
]);

type Membership = {
    id: string;
    role: "company_admin" | "manager" | "employee";
};

type Context = {
    client: PoolClient;
    organizationId: string;
    userId: string;
    memberships: Membership[];
};

class ApiError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

function companyRoute(
    action: (req: Request, context: Context) => Promise<unknown>,
    status = 200,
): RequestHandler {
    return async (req, res, next) => {
        res.setHeader("Cache-Control", "no-store");

        const userId = req.session?.userId;
        if (!userId) {
            res.status(401).json({ success: false, message: "Please sign in" });
            return;
        }

        let client: PoolClient | undefined;

        try {
            const organizationId = uuid.parse(req.params.organizationId);
            client = await pool.connect();
            await client.query("BEGIN");

            // Use the same company lock as People Management and Contributions.
            const lock = req.method === "GET" || req.method === "HEAD"
                ? "FOR SHARE"
                : "FOR UPDATE";

            const company = await client.query(
                `SELECT id
         FROM organizations
         WHERE id = $1 AND type = 'company' AND status = 'active'
         ${lock}`,
                [organizationId],
            );

            if (!company.rowCount) {
                throw new ApiError(403, "Active company membership is required");
            }

            const result = await client.query<Membership>(
                `SELECT m.id, m.role
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1
           AND m.user_id = $2
           AND m.organization_type = 'company'
           AND m.role IN ('company_admin', 'manager', 'employee')
           AND m.status = 'active'
           AND u.status = 'active'`,
                [organizationId, userId],
            );

            if (!result.rowCount) {
                throw new ApiError(403, "Active company membership is required");
            }

            const data = await action(req, {
                client,
                organizationId,
                userId,
                memberships: result.rows,
            });

            await client.query("COMMIT");
            res.status(status).json(data);
        } catch (error) {
            if (client) {
                try {
                    await client.query("ROLLBACK");
                } catch (rollbackError) {
                    client.release(true);
                    client = undefined;
                    next(rollbackError);
                    return;
                }
            }

            if (!sendError(res, error)) next(error);
        } finally {
            client?.release();
        }
    };
}

function sendError(res: Response, error: unknown): boolean {
    if (error instanceof ApiError) {
        res.status(error.status).json({ success: false, message: error.message });
        return true;
    }

    if (error instanceof z.ZodError) {
        const issue = error.issues[0];
        const field = issue?.path.join(".");
        res.status(400).json({
            success: false,
            message: field ? `Invalid value for ${field}` : "Invalid request",
        });
        return true;
    }

    return false;
}

function requireAssigner(context: Context): Membership {
    const assigner = context.memberships.find((m) => m.role === "company_admin")
        ?? context.memberships.find((m) => m.role === "manager");

    if (!assigner) {
        throw new ApiError(403, "Company Admin or Manager access is required");
    }

    return assigner;
}

function requireEmployee(context: Context): Membership {
    const employee = context.memberships.find((m) => m.role === "employee");

    if (!employee) {
        throw new ApiError(403, "Employee access is required");
    }

    return employee;
}

// Parameters: company ID, whether the assigner is an Admin, assigner membership ID.
const eligibleEmployees = `
  FROM memberships e
  JOIN users employee ON employee.id = e.user_id
  WHERE e.organization_id = $1
    AND e.organization_type = 'company'
    AND e.role = 'employee'
    AND e.status = 'active'
    AND employee.status = 'active'
    AND ($2::boolean OR e.manager_membership_id = $3)
`;

const assignmentSelect = `
  SELECT
    a.*,
    v.title AS resource_title,
    v.kind AS resource_kind,
    v.mime_type,
    v.original_filename,
    employee.full_name AS employee_name,
    COALESCE(source.archived_at IS NOT NULL, true) AS content_removed,
    (
      a.status <> 'completed'
      AND a.due_at IS NOT NULL
      AND a.due_at < now()
    ) AS overdue
  FROM learning_assignments a
  JOIN contribution_versions v
    ON v.organization_id = a.organization_id
   AND v.contribution_id = a.contribution_id
   AND v.version_number = a.contribution_version_number
  LEFT JOIN contributions source
    ON source.id = a.contribution_id
   AND source.organization_id = a.organization_id
  JOIN memberships e
    ON e.id = a.employee_membership_id
   AND e.organization_id = a.organization_id
  JOIN users employee ON employee.id = e.user_id
  WHERE a.organization_id = $1
    AND e.organization_type = 'company'
    AND e.role = 'employee'
    AND e.status = 'active'
    AND employee.status = 'active'
`;;

router.get("/:organizationId/audience", companyRoute(async (_req, context) => {
    const assigner = requireAssigner(context);

    const result = await context.client.query<{
        department_id: string | null;
        department_name: string | null;
        employee_count: number;
    }>(
        `SELECT
       eligible.department_id,
       d.name AS department_name,
       count(*)::int AS employee_count
     FROM (
       SELECT e.department_id
       ${eligibleEmployees}
     ) AS eligible
     LEFT JOIN departments d
       ON d.id = eligible.department_id
      AND d.organization_id = $1
     GROUP BY eligible.department_id, d.name
     ORDER BY lower(d.name) NULLS LAST, eligible.department_id`,
        [context.organizationId, assigner.role === "company_admin", assigner.id],
    );

    return {
        success: true,
        totalEmployees: result.rows.reduce(
            (sum, row) => sum + row.employee_count,
            0,
        ),
        departments: result.rows
            .filter((row) => row.department_id !== null)
            .map((row) => ({
                id: row.department_id,
                name: row.department_name,
                employee_count: row.employee_count,
            })),
    };
}));

router.get("/:organizationId/dashboard", companyRoute(async (req, context) => {
    const requestedRole = z.enum(["admin", "manager", "employee"]).parse(req.query.role);
    const membershipRole = requestedRole === "admin" ? "company_admin" : requestedRole;
    const viewer = context.memberships.find((membership) => membership.role === membershipRole);

    if (!viewer) throw new ApiError(403, "Active company membership is required");

    const role = requestedRole;
    const membershipId = viewer.id;

    const counts = await context.client.query<{
        employees: number;
        managers: number;
        assigned: number;
        completed: number;
        overdue: number;
        pending_approvals: number;
    }>(
        `SELECT
           (
             SELECT count(*)::int
             FROM memberships member
             JOIN users account ON account.id = member.user_id
             WHERE member.organization_id = $1
               AND member.organization_type = 'company'
               AND member.role = 'employee'
               AND member.status = 'active'
               AND account.status = 'active'
               AND (
                 $2 = 'admin'
                 OR ($2 = 'manager' AND member.manager_membership_id = $3)
                 OR ($2 = 'employee' AND member.id = $3)
               )
           ) AS employees,
           (
             SELECT count(*)::int
             FROM memberships member
             JOIN users account ON account.id = member.user_id
             WHERE member.organization_id = $1
               AND member.organization_type = 'company'
               AND member.role = 'manager'
               AND member.status = 'active'
               AND account.status = 'active'
               AND $2 = 'admin'
           ) AS managers,
           count(*)::int AS assigned,
           count(*) FILTER (WHERE a.status = 'completed')::int AS completed,
           count(*) FILTER (
             WHERE a.status <> 'completed'
               AND a.due_at IS NOT NULL
               AND a.due_at < now()
           )::int AS overdue,
           (
             SELECT count(*)::int
             FROM contributions c
             WHERE c.organization_id = $1
               AND c.status IN ('submitted', 'in_review')
               AND (
                 ($2 = 'admin')
                 OR (
                   $2 = 'manager'
                   AND c.reviewer_membership_id = $3
                   AND c.user_id <> $4
                 )
               )
           ) AS pending_approvals
         FROM learning_assignments a
         JOIN contribution_versions version
           ON version.organization_id = a.organization_id
          AND version.contribution_id = a.contribution_id
          AND version.version_number = a.contribution_version_number
         JOIN contributions source
           ON source.id = a.contribution_id
          AND source.organization_id = a.organization_id
          AND source.archived_at IS NULL
         JOIN memberships employee
           ON employee.id = a.employee_membership_id
          AND employee.organization_id = a.organization_id
         JOIN users employee_user ON employee_user.id = employee.user_id
         WHERE a.organization_id = $1
           AND employee.organization_type = 'company'
           AND employee.role = 'employee'
           AND employee.status = 'active'
           AND employee_user.status = 'active'
           AND (
             $2 = 'admin'
             OR ($2 = 'manager' AND employee.manager_membership_id = $3)
             OR ($2 = 'employee' AND a.employee_membership_id = $3)
           )`,
        [context.organizationId, role, membershipId, context.userId],
    );

    const summary = counts.rows[0]!;
    const team = role === "employee"
        ? []
        : (await context.client.query<{
            membership_id: string;
            full_name: string;
            department_name: string | null;
            assigned: number;
            completed: number;
            overdue: number;
            completion_percent: number;
            last_activity_at: string | null;
        }>(
            `SELECT
               employee.id AS membership_id,
               account.full_name,
               department.name AS department_name,
               count(a.id)::int AS assigned,
               count(a.id) FILTER (WHERE a.status = 'completed')::int AS completed,
               count(a.id) FILTER (
                 WHERE a.status <> 'completed'
                   AND a.due_at IS NOT NULL
                   AND a.due_at < now()
               )::int AS overdue,
               COALESCE(
                 round(
                   count(a.id) FILTER (WHERE a.status = 'completed')::numeric * 100
                   / NULLIF(count(a.id), 0)
                 ),
                 0
               )::int AS completion_percent,
               max(COALESCE(a.last_activity_at, a.created_at)) AS last_activity_at
             FROM memberships employee
             JOIN users account ON account.id = employee.user_id
             LEFT JOIN departments department
               ON department.id = employee.department_id
              AND department.organization_id = employee.organization_id
             LEFT JOIN learning_assignments a
               ON a.employee_membership_id = employee.id
              AND a.organization_id = employee.organization_id
              AND EXISTS (
                SELECT 1 FROM contributions source
                WHERE source.id = a.contribution_id
                  AND source.organization_id = a.organization_id
                  AND source.archived_at IS NULL
              )
             WHERE employee.organization_id = $1
               AND employee.organization_type = 'company'
               AND employee.role = 'employee'
               AND employee.status = 'active'
               AND account.status = 'active'
               AND (
                 $2 = 'admin'
                 OR employee.manager_membership_id = $3
               )
             GROUP BY employee.id, account.full_name, department.name
             ORDER BY lower(account.full_name), employee.id`,
            [context.organizationId, role, membershipId],
        )).rows;

    const departments = role === "admin"
        ? (await context.client.query<{
            department_id: string | null;
            department_name: string;
            employees: number;
            assigned: number;
            completed: number;
            completion_percent: number;
        }>(
            `SELECT
               department.id AS department_id,
               department.name AS department_name,
               count(DISTINCT employee.id)::int AS employees,
               count(a.id)::int AS assigned,
               count(a.id) FILTER (WHERE a.status = 'completed')::int AS completed,
               COALESCE(
                 round(
                   count(a.id) FILTER (WHERE a.status = 'completed')::numeric * 100
                   / NULLIF(count(a.id), 0)
                 ),
                 0
               )::int AS completion_percent
             FROM departments department
             JOIN memberships employee
               ON employee.department_id = department.id
              AND employee.organization_id = department.organization_id
              AND employee.organization_type = 'company'
              AND employee.role = 'employee'
              AND employee.status = 'active'
             JOIN users account
               ON account.id = employee.user_id
              AND account.status = 'active'
             LEFT JOIN learning_assignments a
               ON a.employee_membership_id = employee.id
              AND a.organization_id = employee.organization_id
              AND EXISTS (
                SELECT 1 FROM contributions source
                WHERE source.id = a.contribution_id
                  AND source.organization_id = a.organization_id
                  AND source.archived_at IS NULL
              )
             WHERE department.organization_id = $1
             GROUP BY department.id, department.name
             ORDER BY lower(department.name), department.id`,
            [context.organizationId],
        )).rows
        : [];

    const assignments = (await context.client.query<{
        id: string;
        resource_title: string;
        employee_name: string;
        department_name: string | null;
        status: string;
        progress_percent: number;
        due_at: string | null;
        overdue: boolean;
        occurred_at: string;
    }>(
        `SELECT
           a.id,
           version.title AS resource_title,
           employee_user.full_name AS employee_name,
           department.name AS department_name,
           a.status,
           a.progress_percent,
           a.due_at,
           (
             a.status <> 'completed'
             AND a.due_at IS NOT NULL
             AND a.due_at < now()
           ) AS overdue,
           COALESCE(a.last_activity_at, a.created_at) AS occurred_at
         FROM learning_assignments a
         JOIN contribution_versions version
           ON version.organization_id = a.organization_id
          AND version.contribution_id = a.contribution_id
          AND version.version_number = a.contribution_version_number
         JOIN contributions source
           ON source.id = a.contribution_id
          AND source.organization_id = a.organization_id
          AND source.archived_at IS NULL
         JOIN memberships employee
           ON employee.id = a.employee_membership_id
          AND employee.organization_id = a.organization_id
         LEFT JOIN departments department
           ON department.id = employee.department_id
          AND department.organization_id = employee.organization_id
         JOIN users employee_user ON employee_user.id = employee.user_id
         WHERE a.organization_id = $1
           AND employee.organization_type = 'company'
           AND employee.role = 'employee'
           AND employee.status = 'active'
           AND employee_user.status = 'active'
           AND (
             $2 = 'admin'
             OR ($2 = 'manager' AND employee.manager_membership_id = $3)
             OR ($2 = 'employee' AND a.employee_membership_id = $3)
           )
         ORDER BY COALESCE(a.last_activity_at, a.created_at) DESC, a.id
         LIMIT 20`,
        [context.organizationId, role, membershipId],
    )).rows;

    const overdueAssignments = (await context.client.query<{
        id: string;
        resource_title: string;
        employee_name: string;
        due_at: string;
    }>(
        `SELECT a.id, version.title AS resource_title,
                employee_user.full_name AS employee_name, a.due_at
         FROM learning_assignments a
         JOIN contribution_versions version
           ON version.organization_id = a.organization_id
          AND version.contribution_id = a.contribution_id
          AND version.version_number = a.contribution_version_number
         JOIN contributions source
           ON source.id = a.contribution_id
          AND source.organization_id = a.organization_id
          AND source.archived_at IS NULL
         JOIN memberships employee
           ON employee.id = a.employee_membership_id
          AND employee.organization_id = a.organization_id
         JOIN users employee_user ON employee_user.id = employee.user_id
         WHERE a.organization_id = $1
           AND a.status <> 'completed'
           AND a.due_at IS NOT NULL
           AND a.due_at < now()
           AND employee.organization_type = 'company'
           AND employee.role = 'employee'
           AND employee.status = 'active'
           AND employee_user.status = 'active'
           AND (
             $2 = 'admin'
             OR ($2 = 'manager' AND employee.manager_membership_id = $3)
             OR ($2 = 'employee' AND a.employee_membership_id = $3)
           )
         ORDER BY a.due_at, a.id
         LIMIT 10`,
        [context.organizationId, role, membershipId],
    )).rows;

    const activity = (await context.client.query<{
        id: string;
        title: string;
        detail: string;
        actor_name: string;
        occurred_at: string;
    }>(
        `SELECT activity.id, activity.title, activity.detail,
                activity.actor_name, activity.occurred_at
         FROM (
           SELECT
             'assignment-' || a.id::text AS id,
             CASE
               WHEN a.completed_at IS NOT NULL THEN 'Learning completed'
               WHEN a.last_activity_at IS NOT NULL THEN 'Learning progress updated'
               ELSE 'Learning assigned'
             END AS title,
             version.title || CASE WHEN $2 = 'employee' THEN ''
               ELSE ' · ' || employee_user.full_name END AS detail,
             CASE
               WHEN a.completed_at IS NOT NULL OR a.last_activity_at IS NOT NULL
                 THEN employee_user.full_name
               ELSE COALESCE(assigner_user.full_name, 'Company')
             END AS actor_name,
             COALESCE(a.completed_at, a.last_activity_at, a.created_at) AS occurred_at
           FROM learning_assignments a
           JOIN contribution_versions version
             ON version.organization_id = a.organization_id
            AND version.contribution_id = a.contribution_id
            AND version.version_number = a.contribution_version_number
           JOIN contributions source
             ON source.id = a.contribution_id
            AND source.organization_id = a.organization_id
            AND source.archived_at IS NULL
           JOIN memberships employee
             ON employee.id = a.employee_membership_id
            AND employee.organization_id = a.organization_id
           LEFT JOIN memberships assigner
             ON assigner.id = a.assigned_by_membership_id
            AND assigner.organization_id = a.organization_id
           LEFT JOIN users assigner_user ON assigner_user.id = assigner.user_id
           JOIN users employee_user ON employee_user.id = employee.user_id
           WHERE a.organization_id = $1
             AND employee.organization_type = 'company'
             AND employee.role = 'employee'
             AND employee.status = 'active'
             AND employee_user.status = 'active'
             AND (
               $2 = 'admin'
               OR ($2 = 'manager' AND employee.manager_membership_id = $3)
               OR ($2 = 'employee' AND a.employee_membership_id = $3)
             )

           UNION ALL

           SELECT
             'review-' || history.id::text AS id,
             CASE history.action
               WHEN 'submitted' THEN 'Submission sent for review'
               WHEN 'resubmitted' THEN 'Submission resubmitted'
               WHEN 'approved' THEN 'Submission approved'
               WHEN 'changes_requested' THEN 'Changes requested'
               WHEN 'rejected' THEN 'Submission rejected'
               ELSE 'Submission updated'
             END AS title,
             contribution.title AS detail,
             actor.full_name AS actor_name,
             history.created_at AS occurred_at
           FROM contribution_review_history history
           JOIN contributions contribution
             ON contribution.id = history.contribution_id
            AND contribution.organization_id = history.organization_id
           JOIN users actor ON actor.id = history.actor_user_id
           WHERE history.organization_id = $1
             AND (
               $2 = 'admin'
               OR ($2 = 'manager' AND (
                 contribution.reviewer_membership_id = $3
                 OR contribution.user_id = $4
               ))
               OR ($2 = 'employee' AND contribution.user_id = $4)
             )
         ) activity
         ORDER BY activity.occurred_at DESC, activity.id
         LIMIT 12`,
        [context.organizationId, role, membershipId, context.userId],
    )).rows;

    const submissions = role === "employee"
        ? (await context.client.query<{
            id: string;
            title: string;
            status: string;
            submitted_at: string | null;
            updated_at: string;
        }>(
            `SELECT id, title, status, submitted_at, updated_at
             FROM contributions
             WHERE organization_id = $1
               AND user_id = $2
             ORDER BY updated_at DESC, id
             LIMIT 8`,
            [context.organizationId, context.userId],
        )).rows
        : [];

    const approvals = role === "employee"
        ? []
        : (await context.client.query<{
            id: string;
            title: string;
            status: string;
            author_name: string;
            submitted_at: string | null;
        }>(
            `SELECT contribution.id, contribution.title, contribution.status,
                    author.full_name AS author_name, contribution.submitted_at
             FROM contributions contribution
             JOIN users author ON author.id = contribution.user_id
             WHERE contribution.organization_id = $1
               AND contribution.status IN ('submitted', 'in_review')
               AND author.status = 'active'
               AND (
                 $2 = 'admin'
                 OR (
                   $2 = 'manager'
                   AND contribution.reviewer_membership_id = $3
                   AND contribution.user_id <> $4
                 )
               )
             ORDER BY contribution.submitted_at DESC NULLS LAST, contribution.id
             LIMIT 8`,
            [context.organizationId, role, membershipId, context.userId],
        )).rows;

    return {
        success: true,
        role,
        summary: {
            employees: summary.employees,
            managers: summary.managers,
            assigned: summary.assigned,
            completed: summary.completed,
            overdue: summary.overdue,
            pendingApprovals: summary.pending_approvals,
            completionPercent: summary.assigned === 0
                ? 0
                : Math.round((summary.completed / summary.assigned) * 100),
        },
        team,
        departments,
        assignments,
        overdueAssignments,
        activity,
        submissions,
        approvals,
    };
}));

router.get("/:organizationId/employees", companyRoute(async (req, context) => {
    const assigner = requireAssigner(context);
    const { page, limit } = pagingSchema.parse(req.query);

    const result = await context.client.query(
        `SELECT e.id AS membership_id, employee.full_name
     ${eligibleEmployees}
     ORDER BY lower(employee.full_name), e.id
     LIMIT $4 OFFSET $5`,
        [
            context.organizationId,
            assigner.role === "company_admin",
            assigner.id,
            limit + 1,
            (page - 1) * limit,
        ],
    );

    return {
        success: true,
        employees: result.rows.slice(0, limit),
        page,
        hasMore: result.rows.length > limit,
    };
}));

router.get("/:organizationId/mine", companyRoute(async (req, context) => {
    const employee = requireEmployee(context);
    const { page, limit } = pagingSchema.parse(req.query);

    const result = await context.client.query(
        `${assignmentSelect}
       AND a.employee_membership_id = $2
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT $3 OFFSET $4`,
        [context.organizationId, employee.id, limit + 1, (page - 1) * limit],
    );

    return {
        success: true,
        assignments: result.rows.slice(0, limit),
        page,
        hasMore: result.rows.length > limit,
    };
}));

router.get("/:organizationId", companyRoute(async (req, context) => {
    const assigner = requireAssigner(context);
    const { page, limit } = pagingSchema.parse(req.query);

    const result = await context.client.query(
        `${assignmentSelect}
       AND ($2::boolean OR e.manager_membership_id = $3)
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT $4 OFFSET $5`,
        [
            context.organizationId,
            assigner.role === "company_admin",
            assigner.id,
            limit + 1,
            (page - 1) * limit,
        ],
    );

    return {
        success: true,
        assignments: result.rows.slice(0, limit),
        page,
        hasMore: result.rows.length > limit,
    };
}));

router.post("/:organizationId", companyRoute(async (req, context) => {
    const assigner = requireAssigner(context);
    const input = createSchema.parse(req.body);

    if (input.dueAt && Date.parse(input.dueAt) <= Date.now()) {
        throw new ApiError(400, "Choose a deadline in the future");
    }

    const resource = await context.client.query<{ title: string }>(
        `SELECT title
     FROM contributions
     WHERE id = $1
       AND organization_id = $2
       AND status = 'published'
       AND archived_at IS NULL
       AND stored_filename IS NOT NULL`,
        [input.contributionId, context.organizationId],
    );

    const publishedResource = resource.rows[0];

    if (!publishedResource) {
        throw new ApiError(404, "Published resource not found");
    }

    const departmentIds = [...new Set(input.departmentIds)];

    if (input.audience === "departments") {
        const departments = await context.client.query(
            `SELECT id
       FROM departments
       WHERE organization_id = $1
         AND id = ANY($2::uuid[])`,
            [context.organizationId, departmentIds],
        );

        if (departments.rowCount !== departmentIds.length) {
            throw new ApiError(404, "One or more departments were not found");
        }
    }

    const result = await context.client.query<{
        eligible_count: number;
        assigned_count: number;
    }>(
        `WITH recipients AS (
       SELECT e.id, e.user_id
       ${eligibleEmployees}
         AND (
           $4::text = 'all'
           OR ($4 = 'departments' AND e.department_id = ANY($6::uuid[]))
           OR ($4 = 'individual' AND e.id = $5::uuid AND e.user_id <> $11::uuid)
         )
     ),
     inserted AS (
       INSERT INTO learning_assignments (
         organization_id, contribution_id, employee_membership_id,
         assigned_by_membership_id, instructions, mandatory, due_at
       )
       SELECT $1, $7, recipients.id, $3, $8, $9, $10
       FROM recipients
       ON CONFLICT ON CONSTRAINT learning_assignments_resource_employee_unique
       DO NOTHING
       RETURNING id, organization_id, employee_membership_id
     ),
     notified AS (
       INSERT INTO notifications (
         organization_id, recipient_user_id, kind, subject_id, title, message
       )
       SELECT
         inserted.organization_id,
         recipients.user_id,
         'new_assignment',
         inserted.id,
         'New learning assignment',
         $12::text
       FROM inserted
       JOIN recipients ON recipients.id = inserted.employee_membership_id
       ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING
     )
     SELECT
       (SELECT count(*)::int FROM recipients) AS eligible_count,
       (SELECT count(*)::int FROM inserted) AS assigned_count`,
        [
            context.organizationId,
            assigner.role === "company_admin",
            assigner.id,
            input.audience,
            input.employeeMembershipId ?? null,
            departmentIds,
            input.contributionId,
            input.instructions,
            input.mandatory,
            input.dueAt,
            context.userId,
            `You were assigned “${publishedResource.title}”.`,
        ],
    );

    const counts = result.rows[0];

    if (!counts || counts.eligible_count === 0) {
        throw new ApiError(404, "No eligible Employees found for this selection");
    }

    const assigned = counts.assigned_count;
    const alreadyAssigned = counts.eligible_count - assigned;

    return {
        success: true,
        assigned,
        alreadyAssigned,
        message: `${assigned} assigned, ${alreadyAssigned} already assigned.`,
    };
}, 201));
router.get("/:organizationId/:assignmentId/file", async (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");

    const userId = req.session?.userId;
    if (!userId) {
        res.status(401).json({ success: false, message: "Please sign in" });
        return;
    }

    const organizationId = uuid.safeParse(req.params.organizationId);
    const assignmentId = uuid.safeParse(req.params.assignmentId);

    if (!organizationId.success || !assignmentId.success) {
        res.status(400).json({ success: false, message: "Invalid assignment or company ID" });
        return;
    }

    try {
        const result = await pool.query<{
            stored_filename: string;
            original_filename: string;
            mime_type: string;
        }>(
            `SELECT v.stored_filename, v.original_filename, v.mime_type
       FROM public.learning_assignments a
       JOIN public.contribution_versions v
         ON v.organization_id = a.organization_id
        AND v.contribution_id = a.contribution_id
        AND v.version_number = a.contribution_version_number
        JOIN public.contributions source
          ON source.id = a.contribution_id
         AND source.organization_id = a.organization_id
         AND source.archived_at IS NULL
        JOIN public.memberships e
         ON e.id = a.employee_membership_id
        AND e.organization_id = a.organization_id
       JOIN public.users u ON u.id = e.user_id
       JOIN public.organizations o ON o.id = a.organization_id
       WHERE a.organization_id = $1
         AND a.id = $2
         AND e.user_id = $3
         AND e.organization_type = 'company'
         AND e.role = 'employee'
         AND e.status = 'active'
         AND u.status = 'active'
         AND o.type = 'company'
         AND o.status = 'active'`,
            [organizationId.data, assignmentId.data, userId],
        );

        const file = result.rows[0];

        if (
            !file ||
            basename(file.stored_filename) !== file.stored_filename ||
            !/^[a-f0-9-]+\.(csv|doc|docx|pdf|ppt|pptx|txt|xls|xlsx|mov|mp4|webm)$/i.test(
                file.stored_filename,
            )
        ) {
            res.status(404).json({ success: false, message: "Assignment file not found" });
            return;
        }

        const path = resolve(
            process.env.CONTRIBUTION_UPLOAD_DIR ?? "uploads/contributions",
            file.stored_filename,
        );

        const handleFileError = (error: Error | null | undefined) => {
            if (!error) return;

            if (
                !res.headersSent &&
                (error as NodeJS.ErrnoException).code === "ENOENT"
            ) {
                res.status(404).json({ success: false, message: "Assignment file not found" });
                return;
            }

            next(error);
        };

        const inlineTypes = new Set([
            "application/pdf",
            "text/plain",
            "video/mp4",
            "video/webm",
            "video/quicktime",
        ]);

        res.setHeader("X-Content-Type-Options", "nosniff");

        const headers = {
            "Content-Type": file.mime_type,
            "Cache-Control": "private, no-store",
        };

        if (req.query.download === "1" || !inlineTypes.has(file.mime_type)) {
            res.download(path, file.original_filename, { headers }, handleFileError);
            return;
        }

        const frontendOrigin = new URL(
            process.env.FRONTEND_URL ?? "http://localhost:3000",
        ).origin;

        res.removeHeader("X-Frame-Options");
        res.setHeader(
            "Content-Security-Policy",
            `default-src 'none'; frame-ancestors ${frontendOrigin}`,
        );
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

        res.sendFile(
            path,
            {
                acceptRanges: true,
                headers: { ...headers, "Content-Disposition": "inline" },
            },
            handleFileError,
        );
    } catch (error) {
        next(error);
    }
});

router.patch("/:organizationId/:assignmentId/progress", companyRoute(
    async (req, context) => {
        const employee = requireEmployee(context);
        const assignmentId = uuid.parse(req.params.assignmentId);
        const input = progressSchema.parse(req.body);

        const result = await context.client.query(
            `${assignmentSelect}
         AND a.employee_membership_id = $2
         AND a.id = $3
       FOR UPDATE OF a`,
            [context.organizationId, employee.id, assignmentId],
        );

        const current = result.rows[0];

        if (!current) {
            throw new ApiError(404, "Assignment not found");
        }
        if (current.content_removed) {
            throw new ApiError(409, "This learning resource has been removed and can no longer be updated.");
        }

        if (current.status === "completed") {
            return { success: true, assignment: current };
        }

        let percent: number = current.progress_percent;
        let position: number = current.video_position_seconds;
        let duration: number | null = current.video_duration_seconds;

        if (input.action === "complete_document") {
            if (current.resource_kind !== "document") {
                throw new ApiError(400, "This action applies to documents");
            }

            percent = 100;
        }

        if (input.action === "video") {
            if (current.resource_kind !== "video") {
                throw new ApiError(400, "Playback progress applies to videos");
            }

            if (input.positionSeconds > input.durationSeconds + 1) {
                throw new ApiError(400, "Playback position exceeds the video duration");
            }

            duration = input.durationSeconds;
            position = Math.min(input.positionSeconds, duration);
            const atEnd = duration - position <= Math.min(1, duration * 0.02);

            if (input.ended && !atEnd) {
                throw new ApiError(400, "Video completion requires reaching the end");
            }

            const playbackPercent = Math.floor((position / duration) * 100);
            percent = input.ended
                ? 100
                : Math.max(percent, Math.min(99, playbackPercent));
        }

        const updated = await context.client.query(
            `UPDATE learning_assignments
       SET status = CASE WHEN $4::integer = 100 THEN 'completed' ELSE 'in_progress' END,
           progress_percent = $4,
           video_position_seconds = $5,
           video_duration_seconds = $6,
           started_at = COALESCE(started_at, now()),
           completed_at = CASE WHEN $4::integer = 100 THEN now() ELSE NULL END,
           last_activity_at = now(),
           updated_at = now()
       WHERE organization_id = $1
         AND employee_membership_id = $2
         AND id = $3
       RETURNING *`,
            [context.organizationId, employee.id, assignmentId, percent, position, duration],
        );

        const assignment = updated.rows[0];

        return {
            success: true,
            assignment: {
                ...current,
                ...assignment,
                overdue: assignment.status !== "completed"
                    && assignment.due_at !== null
                    && new Date(assignment.due_at).getTime() < Date.now(),
            },
        };
    },
));
const onboardingPathSchema = z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).default(""),
    contributionIds: z.array(uuid).min(1).max(50),
}).strict();

const onboardingAudienceSchema = z.discriminatedUnion("audience", [
    z.object({
        audience: z.literal("individual"),
        employeeMembershipId: uuid,
        dueAt: z.string().datetime({ offset: true }).nullable().default(null),
    }).strict(),
    z.object({
        audience: z.literal("departments"),
        departmentIds: z.array(uuid).min(1),
        dueAt: z.string().datetime({ offset: true }).nullable().default(null),
    }).strict(),
    z.object({
        audience: z.literal("all"),
        dueAt: z.string().datetime({ offset: true }).nullable().default(null),
    }).strict(),
]);

// Create a reusable path. The order of the supplied resource IDs is the step order.
router.post("/:organizationId/onboarding-paths", companyRoute(async (req, context) => {
    const assigner = requireAssigner(context);
    const input = onboardingPathSchema.parse(req.body);
    const { client, organizationId } = context;

    if (new Set(input.contributionIds).size !== input.contributionIds.length) {
        throw new ApiError(400, "Add each resource to the path only once");
    }

    const resources = await client.query(
        `SELECT id
     FROM public.contributions
     WHERE organization_id = $1
       AND id = ANY($2::uuid[])
       AND status = 'published'
       AND archived_at IS NULL
       AND stored_filename IS NOT NULL`,
        [organizationId, input.contributionIds],
    );

    if (resources.rowCount !== input.contributionIds.length) {
        throw new ApiError(400, "Choose published resources from this company");
    }

    const created = await client.query<{ id: string }>(
        `INSERT INTO public.onboarding_paths (
       organization_id, created_by_membership_id, title, description
     )
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
        [organizationId, assigner.id, input.title, input.description],
    );

    const pathId = created.rows[0]!.id;

    await client.query(
        `INSERT INTO public.onboarding_path_steps (
       organization_id, path_id, contribution_id, position
     )
     SELECT $1, $2, step.contribution_id, step.position::integer
     FROM unnest($3::uuid[]) WITH ORDINALITY AS step(contribution_id, position)`,
        [organizationId, pathId, input.contributionIds],
    );

    return { success: true, id: pathId, message: "Onboarding path created." };
}, 201));

// List the company's reusable paths for Admins and Managers.
router.get("/:organizationId/onboarding-paths", companyRoute(async (req, context) => {
    requireAssigner(context);
    const { page, limit } = pagingSchema.parse(req.query);

    const result = await context.client.query(
        `SELECT p.id, p.title, p.description, p.created_at,
            (
              SELECT json_agg(
                json_build_object(
                  'position', s.position,
                  'contribution_id', c.id,
                  'title', c.title,
                  'available', (
                    c.status = 'published'
                    AND c.archived_at IS NULL
                    AND c.stored_filename IS NOT NULL
                  )
                )
                ORDER BY s.position
              )
              FROM public.onboarding_path_steps s
              JOIN public.contributions c
                ON c.id = s.contribution_id
               AND c.organization_id = s.organization_id
              WHERE s.organization_id = p.organization_id
                AND s.path_id = p.id
            ) AS steps
     FROM public.onboarding_paths p
     WHERE p.organization_id = $1
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $2 OFFSET $3`,
        [context.organizationId, limit + 1, (page - 1) * limit],
    );

    return {
        success: true,
        paths: result.rows.slice(0, limit),
        page,
        hasMore: result.rows.length > limit,
    };
}));

// Assign the path and its checklist in one transaction.
router.post(
    "/:organizationId/onboarding-paths/:pathId/assign",
    companyRoute(async (req, context) => {
        const assigner = requireAssigner(context);
        const pathId = uuid.parse(req.params.pathId);
        const input = onboardingAudienceSchema.parse(req.body);
        const { client, organizationId } = context;

        if (input.dueAt && Date.parse(input.dueAt) <= Date.now()) {
            throw new ApiError(400, "Choose a deadline in the future");
        }

        const pathResult = await client.query<{ title: string }>(
            `SELECT title
       FROM public.onboarding_paths
       WHERE organization_id = $1 AND id = $2`,
            [organizationId, pathId],
        );

        const path = pathResult.rows[0];
        if (!path) throw new ApiError(404, "Onboarding path not found");

        const stepResult = await client.query<{
            position: number;
            contribution_id: string;
            available: boolean;
        }>(
            `SELECT s.position, s.contribution_id,
              (
                c.status = 'published'
                AND c.archived_at IS NULL
                AND c.stored_filename IS NOT NULL
              ) AS available
       FROM public.onboarding_path_steps s
       JOIN public.contributions c
         ON c.id = s.contribution_id
        AND c.organization_id = s.organization_id
       WHERE s.organization_id = $1 AND s.path_id = $2
       ORDER BY s.position`,
            [organizationId, pathId],
        );

        if (!stepResult.rows.length || stepResult.rows.some((step) => !step.available)) {
            throw new ApiError(409, "This path contains a resource that cannot be assigned");
        }

        const departmentIds = input.audience === "departments"
            ? [...new Set(input.departmentIds)]
            : [];

        if (departmentIds.length) {
            const departments = await client.query(
                `SELECT id
         FROM public.departments
         WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
                [organizationId, departmentIds],
            );

            if (departments.rowCount !== departmentIds.length) {
                throw new ApiError(404, "One or more departments were not found");
            }
        }

        const recipients = await client.query<{ id: string }>(
            `SELECT e.id
       ${eligibleEmployees}
         AND e.user_id <> $7::uuid
         AND (
           $4::text = 'all'
           OR ($4 = 'individual' AND e.id = $5::uuid)
           OR ($4 = 'departments' AND e.department_id = ANY($6::uuid[]))
         )`,
            [
                organizationId,
                assigner.role === "company_admin",
                assigner.id,
                input.audience,
                input.audience === "individual" ? input.employeeMembershipId : null,
                departmentIds,
                context.userId,
            ],
        );

        if (!recipients.rows.length) {
            throw new ApiError(404, "No eligible Employees found for this selection");
        }

        const enrolled = await client.query<{ employee_membership_id: string }>(
            `INSERT INTO public.onboarding_enrollments (
         organization_id, path_id, employee_membership_id,
         assigned_by_membership_id, path_title
       )
       SELECT $1, $2, recipient.id, $3, $4
       FROM unnest($5::uuid[]) AS recipient(id)
       ON CONFLICT (organization_id, path_id, employee_membership_id) DO NOTHING
       RETURNING employee_membership_id`,
            [organizationId, pathId, assigner.id, path.title, recipients.rows.map((row) => row.id)],
        );

        const employeeIds = enrolled.rows.map((row) => row.employee_membership_id);
        const assigned = employeeIds.length;
        const alreadyAssigned = recipients.rows.length - assigned;

        if (assigned > 0) {
            // Reuse an existing assignment and preserve its deadline, version and progress.
            await client.query(
                `INSERT INTO public.learning_assignments (
           organization_id, contribution_id, employee_membership_id,
           assigned_by_membership_id, mandatory, due_at
         )
         SELECT $1, s.contribution_id, recipient.id, $3, true, $4
         FROM public.onboarding_path_steps s
         CROSS JOIN unnest($5::uuid[]) AS recipient(id)
         WHERE s.organization_id = $1 AND s.path_id = $2
           AND NOT EXISTS (
             SELECT 1
             FROM public.learning_assignments a
             WHERE a.organization_id = s.organization_id
               AND a.contribution_id = s.contribution_id
               AND a.employee_membership_id = recipient.id
           )
         ON CONFLICT ON CONSTRAINT learning_assignments_resource_employee_unique
         DO NOTHING`,
                [organizationId, pathId, assigner.id, input.dueAt, employeeIds],
            );

            await client.query(
                `INSERT INTO public.onboarding_enrollment_steps (
           organization_id, path_id, employee_membership_id, position, contribution_id
         )
         SELECT $1, $2, recipient.id, s.position, s.contribution_id
         FROM public.onboarding_path_steps s
         CROSS JOIN unnest($3::uuid[]) AS recipient(id)
         WHERE s.organization_id = $1 AND s.path_id = $2`,
                [organizationId, pathId, employeeIds],
            );
        }

        return {
            success: true,
            assigned,
            alreadyAssigned,
            message: `${assigned} assigned, ${alreadyAssigned} already assigned.`,
        };
    }, 201),
);

// Employees see their own saved checklist and live assignment progress.
router.get("/:organizationId/onboarding-mine", companyRoute(async (req, context) => {
    const employee = requireEmployee(context);
    const { page, limit } = pagingSchema.parse(req.query);

    const result = await context.client.query(
        `SELECT e.path_id, e.path_title AS title, e.assigned_at,
            checklist.total_steps, checklist.completed_steps, checklist.steps
     FROM public.onboarding_enrollments e
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS total_steps,
              count(*) FILTER (WHERE a.status = 'completed')::int AS completed_steps,
              json_agg(
                json_build_object(
                  'position', s.position,
                  'assignment_id', a.id,
                  'title', v.title,
                  'status', a.status,
                  'progress_percent', a.progress_percent,
'contribution_id', a.contribution_id,
'resource_title', v.title,
'resource_kind', v.kind,
'mime_type', v.mime_type,
'employee_name', '',
'instructions', a.instructions,
'mandatory', a.mandatory,
'due_at', a.due_at,
'overdue', (
  a.status <> 'completed'
  AND a.due_at IS NOT NULL
  AND a.due_at < now()
),
'video_position_seconds', a.video_position_seconds
                )
                ORDER BY s.position
              ) AS steps
       FROM public.onboarding_enrollment_steps s
       JOIN public.learning_assignments a
         ON a.organization_id = s.organization_id
        AND a.contribution_id = s.contribution_id
        AND a.employee_membership_id = s.employee_membership_id
       JOIN public.contribution_versions v
         ON v.organization_id = a.organization_id
        AND v.contribution_id = a.contribution_id
        AND v.version_number = a.contribution_version_number
       WHERE s.organization_id = e.organization_id
         AND s.path_id = e.path_id
         AND s.employee_membership_id = e.employee_membership_id
     ) checklist
     WHERE e.organization_id = $1 AND e.employee_membership_id = $2
     ORDER BY e.assigned_at DESC, e.path_id
     LIMIT $3 OFFSET $4`,
        [context.organizationId, employee.id, limit + 1, (page - 1) * limit],
    );

    return {
        success: true,
        paths: result.rows.slice(0, limit),
        page,
        hasMore: result.rows.length > limit,
    };
}));
const assessmentPublishSchema = z.object({
  contributionId: uuid,
  title: z.string().trim().min(1).max(160),
  passingPercent: z.number().int().min(1).max(100),
  maxAttempts: z.number().int().min(1).max(10),
  questions: z.array(z.object({
    prompt: z.string().trim().min(1).max(1000),
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(6),
    correctOption: z.number().int().min(1).max(6),
  }).strict()).min(1).max(50),
}).strict();

const assessmentAttemptSchema = z.object({
  answers: z.array(z.object({
    questionId: uuid,
    option: z.number().int().min(1).max(6),
  }).strict()).min(1).max(50),
}).strict();

router.post("/:organizationId/assessments", companyRoute(async (req, context) => {
  const assigner = requireAssigner(context);
  const input = assessmentPublishSchema.parse(req.body);
  const { client, organizationId } = context;

  for (const question of input.questions) {
    if (question.correctOption > question.options.length) {
      throw new ApiError(400, "The correct answer must be one of the question options");
    }
  }

  const resource = await client.query(
    `SELECT id
     FROM public.contributions
     WHERE organization_id = $1
       AND id = $2
       AND status = 'published'
       AND archived_at IS NULL
       AND stored_filename IS NOT NULL`,
    [organizationId, input.contributionId],
  );

  if (!resource.rowCount) {
    throw new ApiError(404, "Published resource not found in this company");
  }

  const created = await client.query<{ id: string }>(
    `INSERT INTO public.learning_assessments (
       organization_id, contribution_id, created_by_membership_id,
       title, passing_percent, max_attempts, published_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (organization_id, contribution_id) DO NOTHING
     RETURNING id`,
    [
      organizationId,
      input.contributionId,
      assigner.id,
      input.title,
      input.passingPercent,
      input.maxAttempts,
    ],
  );

  const assessment = created.rows[0];
  if (!assessment) {
    throw new ApiError(409, "This resource already has an assessment");
  }

  await client.query(
    `INSERT INTO public.learning_assessment_questions (
       organization_id, assessment_id, position, prompt, options, correct_option
     )
     SELECT $1, $2, q.position::integer, q.item->>'prompt',
            ARRAY(SELECT jsonb_array_elements_text(q.item->'options')),
            (q.item->>'correctOption')::integer
     FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS q(item, position)`,
    [organizationId, assessment.id, JSON.stringify(input.questions)],
  );

  return {
    success: true,
    id: assessment.id,
    message: "Assessment published.",
  };
}, 201));

// List quizzes attached to this Employee's assignments.
router.get("/:organizationId/assessments/mine", companyRoute(async (req, context) => {
  const employee = requireEmployee(context);
  const { page, limit } = pagingSchema.parse(req.query);

  const result = await context.client.query(
    `SELECT quiz.id, quiz.title, quiz.passing_percent, quiz.max_attempts,
            a.status AS learning_status,
            results.attempts_used, results.best_score, results.passed
     FROM public.learning_assignments a
     JOIN public.learning_assessments quiz
       ON quiz.organization_id = a.organization_id
      AND quiz.contribution_id = a.contribution_id
     JOIN public.contributions source
       ON source.id = a.contribution_id
      AND source.organization_id = a.organization_id
      AND source.archived_at IS NULL
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS attempts_used,
              max(t.score_percent) AS best_score,
              COALESCE(bool_or(t.passed), false) AS passed
       FROM public.learning_assessment_attempts t
       WHERE t.organization_id = a.organization_id
         AND t.assessment_id = quiz.id
         AND t.employee_membership_id = a.employee_membership_id
     ) results
     WHERE a.organization_id = $1
       AND a.employee_membership_id = $2
       AND quiz.published_at IS NOT NULL
     ORDER BY quiz.published_at DESC, quiz.id DESC
     LIMIT $3 OFFSET $4`,
    [context.organizationId, employee.id, limit + 1, (page - 1) * limit],
  );

  return {
    success: true,
    assessments: result.rows.slice(0, limit),
    page,
    hasMore: result.rows.length > limit,
  };
}));

type AssignedAssessment = {
  id: string;
  title: string;
  contribution_id: string;
  passing_percent: number;
  max_attempts: number;
  learning_status: string;
  employee_name: string;
};

async function getAssignedAssessment(
  context: Context,
  employeeMembershipId: string,
  assessmentId: string,
) {
  const result = await context.client.query<AssignedAssessment>(
    `SELECT quiz.id, quiz.title, quiz.contribution_id, quiz.passing_percent,
            quiz.max_attempts, a.status AS learning_status,
            u.full_name AS employee_name
     FROM public.learning_assessments quiz
     JOIN public.learning_assignments a
       ON a.organization_id = quiz.organization_id
      AND a.contribution_id = quiz.contribution_id
     JOIN public.contributions source
       ON source.id = a.contribution_id
      AND source.organization_id = a.organization_id
      AND source.archived_at IS NULL
     JOIN public.memberships m
       ON m.id = a.employee_membership_id
      AND m.organization_id = a.organization_id
     JOIN public.users u ON u.id = m.user_id
     WHERE quiz.organization_id = $1
       AND quiz.id = $2
       AND a.employee_membership_id = $3
       AND quiz.published_at IS NOT NULL`,
    [context.organizationId, assessmentId, employeeMembershipId],
  );

  const quiz = result.rows[0];
  if (!quiz) throw new ApiError(404, "Assigned assessment not found");

  if (quiz.learning_status !== "completed") {
    throw new ApiError(409, "Complete the learning resource before taking its assessment");
  }

  return quiz;
}

// Return the questions and previous results. Keep correct answers on the server.
router.get("/:organizationId/assessments/:assessmentId", companyRoute(async (req, context) => {
  const employee = requireEmployee(context);
  const assessmentId = uuid.parse(req.params.assessmentId);
  const quiz = await getAssignedAssessment(context, employee.id, assessmentId);

  const questions = await context.client.query(
    `SELECT id, position, prompt, options
     FROM public.learning_assessment_questions
     WHERE organization_id = $1 AND assessment_id = $2
     ORDER BY position`,
    [context.organizationId, quiz.id],
  );

  const attempts = await context.client.query(
    `SELECT attempt_number, score_percent, passing_percent, passed, submitted_at
     FROM public.learning_assessment_attempts
     WHERE organization_id = $1
       AND assessment_id = $2
       AND employee_membership_id = $3
     ORDER BY attempt_number DESC`,
    [context.organizationId, quiz.id, employee.id],
  );

  return {
    success: true,
    assessment: {
      id: quiz.id,
      title: quiz.title,
      passing_percent: quiz.passing_percent,
      max_attempts: quiz.max_attempts,
    },
    questions: questions.rows,
    attempts: attempts.rows,
  };
}));

router.post(
  "/:organizationId/assessments/:assessmentId/attempts",
  companyRoute(async (req, context) => {
    const employee = requireEmployee(context);
    const assessmentId = uuid.parse(req.params.assessmentId);
    const input = assessmentAttemptSchema.parse(req.body);
    const { client, organizationId } = context;

    const quiz = await getAssignedAssessment(context, employee.id, assessmentId);

    // companyRoute holds the company write lock for this transaction.
    const prior = await client.query<{ attempts_used: number; passed: boolean }>(
      `SELECT count(*)::int AS attempts_used,
              COALESCE(bool_or(passed), false) AS passed
       FROM public.learning_assessment_attempts
       WHERE organization_id = $1
         AND assessment_id = $2
         AND employee_membership_id = $3`,
      [organizationId, quiz.id, employee.id],
    );

    const history = prior.rows[0]!;
    if (history.passed) throw new ApiError(409, "You have already passed this assessment");

    if (history.attempts_used >= quiz.max_attempts) {
      throw new ApiError(409, "You have used all available attempts");
    }

    const questions = await client.query<{
      id: string;
      option_count: number;
      correct_option: number;
    }>(
      `SELECT id, cardinality(options) AS option_count, correct_option
       FROM public.learning_assessment_questions
       WHERE organization_id = $1 AND assessment_id = $2`,
      [organizationId, quiz.id],
    );

    const answers = new Map(input.answers.map((answer) => [answer.questionId, answer.option]));

    if (
      !questions.rows.length ||
      answers.size !== input.answers.length ||
      answers.size !== questions.rows.length
    ) {
      throw new ApiError(400, "Answer every question once");
    }

    let correct = 0;

    for (const question of questions.rows) {
      const option = answers.get(question.id);

      if (option === undefined || option > question.option_count) {
        throw new ApiError(400, "Choose a valid option for every question");
      }

      if (option === question.correct_option) correct += 1;
    }

    const score = Math.floor((correct * 100) / questions.rows.length);
    const attemptNumber = history.attempts_used + 1;

    const saved = await client.query<{
      id: string;
      attempt_number: number;
      score_percent: number;
      passing_percent: number;
      passed: boolean;
      submitted_at: string;
    }>(
      `INSERT INTO public.learning_assessment_attempts (
         organization_id, assessment_id, contribution_id,
         employee_membership_id, attempt_number, answers,
         score_percent, passing_percent
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
       RETURNING id, attempt_number, score_percent, passing_percent, passed, submitted_at`,
      [
        organizationId,
        quiz.id,
        quiz.contribution_id,
        employee.id,
        attemptNumber,
        JSON.stringify(Object.fromEntries(answers)),
        score,
        quiz.passing_percent,
      ],
    );

    const attempt = saved.rows[0]!;
    let certificateId: string | null = null;

    if (attempt.passed) {
      const certificate = await client.query<{ id: string }>(
        `INSERT INTO public.learning_certificates (
           organization_id, assessment_id, employee_membership_id,
           passing_attempt_id, employee_name, certificate_title
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [organizationId, quiz.id, employee.id, attempt.id, quiz.employee_name, quiz.title],
      );

      certificateId = certificate.rows[0]!.id;
    }

    return {
      success: true,
      attempt,
      attemptsRemaining: quiz.max_attempts - attemptNumber,
      certificateId,
    };
  }, 201),
);

router.get("/:organizationId/certificates/mine", companyRoute(async (_req, context) => {
  const employee = requireEmployee(context);

  const result = await context.client.query(
    `SELECT c.id, c.employee_name, c.certificate_title, c.issued_at,
            a.score_percent
     FROM public.learning_certificates c
     JOIN public.learning_assessment_attempts a
       ON a.id = c.passing_attempt_id
      AND a.organization_id = c.organization_id
      AND a.assessment_id = c.assessment_id
      AND a.employee_membership_id = c.employee_membership_id
     WHERE c.organization_id = $1 AND c.employee_membership_id = $2
     ORDER BY c.issued_at DESC, c.id DESC`,
    [context.organizationId, employee.id],
  );

  return { success: true, certificates: result.rows };
}));
export default router;