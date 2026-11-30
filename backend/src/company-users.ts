import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { rateLimit } from "express-rate-limit";
import { createHash, randomBytes } from "node:crypto";
import {
  developmentAccountLinksEnabled,
  hashPassword,
  passwordSchema,
} from "./password.js";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();

const roleSchema = z.enum([
  "company_admin",
  "manager",
  "employee",
]);

const createSchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  role: roleSchema,
  departmentId: z.string().uuid().nullable().optional(),
  managerMembershipId: z.string().uuid().nullable().optional(),
}).strict();
const inviteSchema = z.object({
  email: z.string().trim().email().max(254),
  role: roleSchema,
  departmentId: z.string().uuid().nullable().optional(),
  managerMembershipId: z.string().uuid().nullable().optional(),
}).strict();
const invitationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

const updateSchema = z.object({
  role: roleSchema.optional(),
  status: z.enum(["active", "suspended"]).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  managerMembershipId: z.string().uuid().nullable().optional(),
}).strict().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one change",
);

const departmentSchema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function companyId(req: Request): string {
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

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  ) {
    res.status(409).json({
      success: false,
      message:
        "This email, company role, or department already exists. Refresh and check the existing records.",
    });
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
    throw new ApiError(
      403,
      "Active Company Admin access is required",
    );
  }
}

// All people-management writes lock the company first.
// This serializes changes and protects the last active Admin.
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
         AND type = 'company'
         AND status = 'active'
       FOR UPDATE`,
      [companyId(req)],
    );

    if (!organization.rowCount) {
      throw new ApiError(403, "Company is unavailable");
    }

    if (!req.session.userId) {
      throw new ApiError(401, "Please sign in");
    }

    // Check again after obtaining the lock:
    // another Admin might have changed this user's access.
    await requireAdmin(
      client,
      req.session.userId,
      companyId(req),
    );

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

async function validateAssignments(
  client: PoolClient,
  organizationId: string,
  role: string,
  departmentId: string | null,
  managerId: string | null,
  targetUserId?: string,
) {
  if (departmentId) {
    const department = await client.query(
      `SELECT id FROM departments
       WHERE id = $1 AND organization_id = $2`,
      [departmentId, organizationId],
    );

    if (!department.rowCount) {
      throw new ApiError(
        400,
        "Select a department belonging to this company",
      );
    }
  }

  if (!managerId) return;

  if (role !== "employee") {
    throw new ApiError(
      400,
      "Manager assignment is available for Employees",
    );
  }

  const manager = await client.query(
    `SELECT m.user_id
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.id = $1
       AND m.organization_id = $2
       AND m.organization_type = 'company'
       AND m.role = 'manager'
       AND m.status = 'active'
       AND u.status = 'active'`,
    [managerId, organizationId],
  );

  if (!manager.rowCount) {
    throw new ApiError(
      400,
      "Select an active Manager from this company",
    );
  }

  if (
    targetUserId &&
    manager.rows[0].user_id === targetUserId
  ) {
    throw new ApiError(
      400,
      "A person cannot be their own Manager",
    );
  }
}

async function audit(
  client: PoolClient,
  req: Request,
  action: string,
  targetId: string | null,
  details: unknown,
) {
  await client.query(
    `INSERT INTO company_people_audit
       (
         organization_id,
         actor_user_id,
         target_membership_id,
         action,
         details
       )
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      companyId(req),
      req.session.userId,
      targetId,
      action,
      JSON.stringify(details),
    ],
  );
}

// This router must remain mounted inside your existing
// authenticated router so it receives session protection.
router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({
      success: false,
      message: "Please sign in",
    });
    return;
  }

  const parsed = z.string().uuid().safeParse(
    req.params.organizationId,
  );

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid company ID",
    });
    return;
  }

  try {
    await requireAdmin(
      pool,
      req.session.userId,
      parsed.data,
    );
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

// List people and the choices needed by the management form.
router.get("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = companyId(req);

    const members = await pool.query(
      `SELECT
         m.id AS membership_id,
         m.user_id,
         u.full_name,
         u.email,
         m.role,
         m.status,
         u.status AS account_status,
         m.department_id,
         d.name AS department_name,
         m.manager_membership_id,
         manager_user.full_name AS manager_name
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN departments d
         ON d.id = m.department_id
        AND d.organization_id = m.organization_id
       LEFT JOIN memberships manager_membership
         ON manager_membership.id = m.manager_membership_id
        AND manager_membership.organization_id = m.organization_id
       LEFT JOIN users manager_user
         ON manager_user.id = manager_membership.user_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'company'
       ORDER BY lower(u.full_name), m.role`,
      [organizationId],
    );

    const departments = await pool.query(
      `SELECT id, name
       FROM departments
       WHERE organization_id = $1
       ORDER BY lower(name)`,
      [organizationId],
    );

    const managers = await pool.query(
      `SELECT
         m.id AS membership_id,
         m.user_id,
         u.full_name
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'company'
         AND m.role = 'manager'
         AND m.status = 'active'
         AND u.status = 'active'
       ORDER BY lower(u.full_name)`,
      [organizationId],
    );

    const invitations = await pool.query(
      `SELECT id, email, role, expires_at, created_at
       FROM company_invitations
       WHERE organization_id = $1
         AND consumed_at IS NULL
         AND expires_at > now()
       ORDER BY created_at DESC`,
      [organizationId],
    );

    res.json({
      success: true,
      members: members.rows,
      departments: departments.rows,
      managers: managers.rows,
      invitations: invitations.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post(
  "/:organizationId/invitations",
  invitationLimiter,
  async (req, res, next) => {
    const parsed = inviteSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Enter a valid email, role, and company assignments",
      });
      return;
    }

    if (!developmentAccountLinksEnabled()) {
      res.status(503).json({
        success: false,
        message: "Invitation email delivery is not configured. Configure a production email provider before inviting people.",
      });
      return;
    }

    try {
      const input = parsed.data;
      const email = input.email.toLowerCase();
      const departmentId = input.departmentId ?? null;
      const managerId = input.managerMembershipId ?? null;
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");

      const invitation = await mutate(req, async (client) => {
        await validateAssignments(
          client,
          companyId(req),
          input.role,
          departmentId,
          managerId,
        );

        const duplicate = await client.query(
          `SELECT 1
           FROM company_invitations
           WHERE organization_id = $1
             AND email = $2
             AND role = $3
             AND consumed_at IS NULL
             AND expires_at > now()
           LIMIT 1`,
          [companyId(req), email, input.role],
        );
        if (duplicate.rowCount) {
          throw new ApiError(409, "A pending invitation already exists for this email and role.");
        }

        const existingMembership = await client.query(
          `SELECT 1
           FROM users account
           JOIN memberships member ON member.user_id = account.id
           WHERE lower(account.email) = $1
             AND member.organization_id = $2
             AND member.organization_type = 'company'
             AND member.role = $3
           LIMIT 1`,
          [email, companyId(req), input.role],
        );
        if (existingMembership.rowCount) {
          throw new ApiError(409, "This account already has a membership with the selected company role.");
        }

        const result = await client.query(
          `INSERT INTO company_invitations (
             organization_id, email, role, department_id,
             manager_membership_id, invited_by_user_id, token_hash, expires_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '7 days')
           RETURNING id, email, role, expires_at`,
          [
            companyId(req),
            email,
            input.role,
            departmentId,
            managerId,
            req.session.userId,
            tokenHash,
          ],
        );

        await audit(client, req, "invitation_created", null, {
          invitationId: result.rows[0].id,
          email,
          role: input.role,
        });

        return result.rows[0];
      });

      const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
      const inviteLink = new URL(
        `/invite/accept?token=${encodeURIComponent(token)}`,
        frontendUrl,
      ).toString();
      console.info(`[development-only] invitation for ${email}: ${inviteLink}`);
      res.status(201).json({
        success: true,
        message: "Invitation created. Share this link with the intended recipient; it expires in 7 days and can be used once.",
        invitation,
        developmentLink: inviteLink,
      });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

// Create a company department.
router.post(
  "/:organizationId/departments",
  async (req, res, next) => {
    const parsed = departmentSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Enter a department name of 1–100 characters",
      });
      return;
    }

    try {
      const department = await mutate(req, async (client) => {
        const result = await client.query(
          `INSERT INTO departments (organization_id, name)
           VALUES ($1, $2)
           RETURNING id, name`,
          [companyId(req), parsed.data.name],
        );

        await audit(
          client,
          req,
          "department_created",
          null,
          result.rows[0],
        );

        return result.rows[0];
      });

      res.status(201).json({
        success: true,
        message: "Department created",
        department,
      });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

// Create an Admin, Manager, or Employee.
router.post("/:organizationId", async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message:
        "Enter a name, valid email, role, and password of at least 12 characters",
    });
    return;
  }

  try {
    const input = parsed.data;
    const email = input.email.toLowerCase();
    const departmentId = input.departmentId ?? null;
    const managerId = input.managerMembershipId ?? null;

    const passwordHash = await hashPassword(input.password);

    const membership = await mutate(req, async (client) => {
      await validateAssignments(
        client,
        companyId(req),
        input.role,
        departmentId,
        managerId,
      );

      const existing = await client.query(
        "SELECT id FROM users WHERE lower(email) = $1",
        [email],
      );

      if (existing.rowCount) {
        throw new ApiError(
          409,
          "This email already has an account. Creating a new person requires a different email.",
        );
      }

      const user = await client.query(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [input.fullName, email, passwordHash],
      );

      const result = await client.query(
        `INSERT INTO memberships
           (
             user_id,
             organization_id,
             organization_type,
             role,
             department_id,
             manager_membership_id
           )
         VALUES ($1, $2, 'company', $3, $4, $5)
         RETURNING id`,
        [
          user.rows[0].id,
          companyId(req),
          input.role,
          departmentId,
          managerId,
        ],
      );

      await audit(
        client,
        req,
        "member_created",
        result.rows[0].id,
        {
          role: input.role,
          departmentId,
          managerMembershipId: managerId,
        },
      );

      return result.rows[0];
    });

    res.status(201).json({
      success: true,
      message: "Person created successfully",
      membership_id: membership.id,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

// Change role, status, department, or assigned Manager.
router.patch(
  "/:organizationId/:membershipId",
  async (req, res, next) => {
    const parsed = updateSchema.safeParse(req.body);
    const membershipId = z.string().uuid().safeParse(
      req.params.membershipId,
    );

    if (!parsed.success || !membershipId.success) {
      res.status(400).json({
        success: false,
        message: "Invalid membership or changes",
      });
      return;
    }

    try {
      await mutate(req, async (client) => {
        const result = await client.query(
          `SELECT
             m.id,
             m.user_id,
             m.role,
             m.status,
             m.department_id,
             m.manager_membership_id,
             u.status AS account_status
           FROM memberships m
           JOIN users u ON u.id = m.user_id
           WHERE m.id = $1
             AND m.organization_id = $2
             AND m.organization_type = 'company'
           FOR UPDATE OF m`,
          [membershipId.data, companyId(req)],
        );

        if (!result.rowCount) {
          throw new ApiError(404, "Company membership not found");
        }

        const current = result.rows[0];
        const changes = parsed.data;

        const role = changes.role ?? current.role;
        const status = changes.status ?? current.status;

        const departmentId =
          changes.departmentId !== undefined
            ? changes.departmentId
            : current.department_id;

        // Employees can have an assigned Manager.
        // Promotion clears their previous Manager assignment.
        const managerId =
          role !== "employee"
            ? null
            : changes.managerMembershipId !== undefined
              ? changes.managerMembershipId
              : current.manager_membership_id;

        if (
          role !== "employee" &&
          changes.managerMembershipId != null
        ) {
          throw new ApiError(
            400,
            "Only Employees can have an assigned Manager",
          );
        }

        const removesActiveAdmin =
          current.role === "company_admin" &&
          current.status === "active" &&
          current.account_status === "active" &&
          (role !== "company_admin" || status !== "active");

        if (removesActiveAdmin) {
          const otherAdmins = await client.query(
            `SELECT 1
             FROM memberships m
             JOIN users u ON u.id = m.user_id
             WHERE m.organization_id = $1
               AND m.organization_type = 'company'
               AND m.role = 'company_admin'
               AND m.status = 'active'
               AND u.status = 'active'
               AND m.user_id <> $2
             LIMIT 1`,
            [companyId(req), current.user_id],
          );

          if (!otherAdmins.rowCount) {
            throw new ApiError(
              409,
              "The last active Company Admin cannot be suspended or demoted. Create another active Admin first.",
            );
          }
        }

        if (
          current.role === "manager" &&
          (role !== "manager" || status !== "active")
        ) {
          const reports = await client.query(
            `SELECT 1
             FROM memberships
             WHERE organization_id = $1
               AND manager_membership_id = $2
             LIMIT 1`,
            [companyId(req), membershipId.data],
          );

          if (reports.rowCount) {
            throw new ApiError(
              409,
              "Reassign or remove this Manager's employee assignments before changing their role or suspending them.",
            );
          }
        }

        await validateAssignments(
          client,
          companyId(req),
          role,
          departmentId,
          managerId,
          current.user_id,
        );

        await client.query(
          `UPDATE memberships
           SET role = $1,
               status = $2,
               department_id = $3,
               manager_membership_id = $4
           WHERE id = $5
             AND organization_id = $6`,
          [
            role,
            status,
            departmentId,
            managerId,
            membershipId.data,
            companyId(req),
          ],
        );

        await audit(
          client,
          req,
          "member_updated",
          membershipId.data,
          {
            before: {
              role: current.role,
              status: current.status,
              departmentId: current.department_id,
              managerMembershipId:
                current.manager_membership_id,
            },
            after: {
              role,
              status,
              departmentId,
              managerMembershipId: managerId,
            },
          },
        );
      });

      res.json({
        success: true,
        message: "Company membership updated",
      });
    } catch (error) {
      sendError(error, res, next);
    }
  },
);

export default router;