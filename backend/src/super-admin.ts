import "dotenv/config";
import { Router, type Request, type Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { pool } from "./db.js";

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

const router = Router();

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function requirePlatformAdmin(
  req: Request,
  res: Response,
): Promise<string | null> {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return null;
  }

  const result = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM platform_admins WHERE user_id = $1 AND revoked_at IS NULL`,
    [req.session.userId],
  );

  if (!result.rows[0]) {
    res.status(403).json({ success: false, message: "Platform admin access required" });
    return null;
  }

  return req.session.userId;
}

async function logActivity(
  actorUserId: string,
  action: string,
  organizationId: string,
  organizationName: string,
) {
  try {
    await pool.query(
      `INSERT INTO platform_activity_log (actor_user_id, action, organization_id, organization_name)
       VALUES ($1, $2, $3, $4)`,
      [actorUserId, action, organizationId, organizationName],
    );
  } catch {
    // Non-fatal: activity log failures don't break the main operation
  }
}

// GET /api/super-admin/me
router.get("/me", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const user = await pool.query<{ id: string; full_name: string; email: string }>(
      `SELECT id, full_name, email FROM users WHERE id = $1 AND status = 'active'`,
      [userId],
    );

    if (!user.rows[0]) {
      res.status(401).json({ success: false, message: "Please sign in" });
      return;
    }

    res.json({ success: true, user: user.rows[0] });
  } catch (error) {
    next(error);
  }
});

// GET /api/super-admin/overview
router.get("/overview", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const [statsResult, recentOrgsResult, pendingInvResult, recentActivityResult] =
      await Promise.all([
        pool.query<{
          companies: string;
          institutes: string;
          active: string;
          suspended: string;
        }>(
          `SELECT
             COUNT(*) FILTER (WHERE type = 'company')    AS companies,
             COUNT(*) FILTER (WHERE type = 'institute')  AS institutes,
             COUNT(*) FILTER (WHERE status = 'active')   AS active,
             COUNT(*) FILTER (WHERE status = 'suspended') AS suspended
           FROM organizations`,
        ),
        pool.query<{
          id: string;
          name: string;
          type: string;
          status: string;
          created_at: string;
          invitation_email: string | null;
          invitation_expires_at: string | null;
          invitation_consumed_at: string | null;
        }>(
          `SELECT
             o.id, o.name, o.type, o.status, o.created_at,
             pi.email     AS invitation_email,
             pi.expires_at AS invitation_expires_at,
             pi.consumed_at AS invitation_consumed_at
           FROM organizations o
           LEFT JOIN LATERAL (
             SELECT email, expires_at, consumed_at
             FROM platform_invitations
             WHERE organization_id = o.id
             ORDER BY created_at DESC
             LIMIT 1
           ) pi ON true
           ORDER BY o.created_at DESC
           LIMIT 5`,
        ),
        pool.query<{
          organization_name: string;
          organization_type: string;
          invitation_expires_at: string;
          invitation_consumed_at: string | null;
        }>(
          `SELECT
             o.name AS organization_name,
             o.type AS organization_type,
             pi.expires_at AS invitation_expires_at,
             pi.consumed_at AS invitation_consumed_at
           FROM platform_invitations pi
           JOIN organizations o ON o.id = pi.organization_id
           WHERE pi.consumed_at IS NULL
           ORDER BY pi.created_at DESC
           LIMIT 5`,
        ),
        pool.query<{
          id: string;
          action: string;
          organization_name: string;
          created_at: string;
        }>(
          `SELECT id, action, organization_name, created_at
           FROM platform_activity_log
           ORDER BY created_at DESC
           LIMIT 5`,
        ),
      ]);

    const stats = statsResult.rows[0];
    res.json({
      success: true,
      stats: {
        companies: parseInt(stats.companies, 10),
        institutes: parseInt(stats.institutes, 10),
        active: parseInt(stats.active, 10),
        suspended: parseInt(stats.suspended, 10),
      },
      recentOrganizations: recentOrgsResult.rows,
      pendingInvitations: pendingInvResult.rows,
      recentActivity: recentActivityResult.rows,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/super-admin/organizations
router.get("/organizations", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const typeFilter = z.enum(["company", "institute"]).optional().safeParse(req.query.type);
    const statusFilter = z.enum(["active", "suspended"]).optional().safeParse(req.query.status);
    const search = z.string().max(200).optional().safeParse(req.query.search);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (typeFilter.success && typeFilter.data) {
      params.push(typeFilter.data);
      conditions.push(`o.type = $${params.length}`);
    }
    if (statusFilter.success && statusFilter.data) {
      params.push(statusFilter.data);
      conditions.push(`o.status = $${params.length}`);
    }
    if (search.success && search.data?.trim()) {
      params.push(`%${search.data.trim()}%`);
      conditions.push(`o.name ILIKE $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const result = await pool.query(
      `SELECT
         o.id, o.name, o.type, o.status, o.created_at,
         o.suspended_at,
         pi.id          AS invitation_id,
         pi.email       AS invitation_email,
         pi.role        AS invitation_role,
         pi.expires_at  AS invitation_expires_at,
         pi.consumed_at AS invitation_consumed_at
       FROM organizations o
       LEFT JOIN LATERAL (
         SELECT id, email, role, expires_at, consumed_at
         FROM platform_invitations
         WHERE organization_id = o.id
         ORDER BY created_at DESC
         LIMIT 1
       ) pi ON true
       ${where}
       ORDER BY o.created_at DESC`,
      params,
    );

    res.json({ success: true, organizations: result.rows });
  } catch (error) {
    next(error);
  }
});

// GET /api/super-admin/invitations
router.get("/invitations", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const result = await pool.query<{
      id: string;
      organization_id: string;
      organization_name: string;
      organization_type: string;
      email: string;
      role: string;
      expires_at: string;
      consumed_at: string | null;
      created_at: string;
    }>(
      `SELECT
         pi.id, pi.organization_id, o.name AS organization_name,
         o.type AS organization_type,
         pi.email, pi.role, pi.expires_at, pi.consumed_at, pi.created_at
       FROM platform_invitations pi
       JOIN organizations o ON o.id = pi.organization_id
       ORDER BY pi.created_at DESC`,
    );

    res.json({ success: true, invitations: result.rows });
  } catch (error) {
    next(error);
  }
});

// GET /api/super-admin/activity
router.get("/activity", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const result = await pool.query<{
      id: string;
      action: string;
      organization_id: string | null;
      organization_name: string;
      actor_name: string;
      created_at: string;
    }>(
      `SELECT
         al.id, al.action, al.organization_id, al.organization_name,
         u.full_name AS actor_name,
         al.created_at
       FROM platform_activity_log al
       JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC`,
    );

    res.json({ success: true, activity: result.rows });
  } catch (error) {
    next(error);
  }
});

const createOrgSchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(["company", "institute"]),
  adminEmail: z.string().trim().email().max(254),
}).strict();

// POST /api/super-admin/organizations
router.post("/organizations", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const parsed = createOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Organization name, type, and a valid admin email are required.",
      });
      return;
    }

    const { name, type, adminEmail } = parsed.data;
    const role = type === "company" ? "company_admin" : "institute_admin";
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const client = await pool.connect();
    let organizationId = "";
    let invitationId = "";

    try {
      await client.query("BEGIN");

      const org = await client.query<{ id: string }>(
        `INSERT INTO organizations (name, type) VALUES ($1, $2) RETURNING id`,
        [name, type],
      );
      organizationId = org.rows[0].id;

      const inv = await client.query<{ id: string }>(
        `INSERT INTO platform_invitations
           (organization_id, email, role, invited_by_user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [organizationId, adminEmail.toLowerCase(), role, userId, tokenHash(token), expiresAt],
      );
      invitationId = inv.rows[0].id;

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    await logActivity(userId, "org_created", organizationId, name);

    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
    const inviteLink = new URL(
      `/invite/accept?token=${encodeURIComponent(token)}&type=platform`,
      frontendUrl,
    ).toString();

    res.status(201).json({ success: true, organizationId, invitationId, inviteLink });
  } catch (error) {
    next(error);
  }
});

// POST /api/super-admin/organizations/:id/suspend
router.post("/organizations/:id/suspend", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const orgId = z.string().uuid().safeParse(req.params.id);
    if (!orgId.success) {
      res.status(400).json({ success: false, message: "Invalid organization ID" });
      return;
    }

    const result = await pool.query<{ id: string; name: string }>(
      `UPDATE organizations
       SET status = 'suspended',
           suspended_at = now(),
           suspended_by_user_id = $2,
           reactivated_at = NULL,
           reactivated_by_user_id = NULL
       WHERE id = $1 AND status = 'active'
       RETURNING id, name`,
      [orgId.data, userId],
    );

    if (!result.rowCount) {
      res.status(404).json({ success: false, message: "Organization not found or already suspended." });
      return;
    }

    await logActivity(userId, "org_suspended", result.rows[0].id, result.rows[0].name);
    res.json({ success: true, message: "Organization suspended." });
  } catch (error) {
    next(error);
  }
});

// POST /api/super-admin/organizations/:id/reactivate
router.post("/organizations/:id/reactivate", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const orgId = z.string().uuid().safeParse(req.params.id);
    if (!orgId.success) {
      res.status(400).json({ success: false, message: "Invalid organization ID" });
      return;
    }

    const result = await pool.query<{ id: string; name: string }>(
      `UPDATE organizations
       SET status = 'active',
           reactivated_at = now(),
           reactivated_by_user_id = $2
       WHERE id = $1 AND status = 'suspended'
       RETURNING id, name`,
      [orgId.data, userId],
    );

    if (!result.rowCount) {
      res.status(404).json({ success: false, message: "Organization not found or not suspended." });
      return;
    }

    await logActivity(userId, "org_reactivated", result.rows[0].id, result.rows[0].name);
    res.json({ success: true, message: "Organization reactivated." });
  } catch (error) {
    next(error);
  }
});

// POST /api/super-admin/organizations/:id/invitation/regenerate
router.post("/organizations/:id/invitation/regenerate", async (req, res, next) => {
  try {
    const userId = await requirePlatformAdmin(req, res);
    if (!userId) return;

    const orgId = z.string().uuid().safeParse(req.params.id);
    if (!orgId.success) {
      res.status(400).json({ success: false, message: "Invalid organization ID" });
      return;
    }

    const client = await pool.connect();
    let newToken = "";
    let orgName = "";

    try {
      await client.query("BEGIN");

      const org = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM organizations WHERE id = $1 FOR UPDATE`,
        [orgId.data],
      );
      if (!org.rows[0]) {
        await client.query("ROLLBACK");
        res.status(404).json({ success: false, message: "Organization not found." });
        return;
      }
      orgName = org.rows[0].name;

      const existing = await client.query<{ id: string; email: string; role: string }>(
        `SELECT id, email, role
         FROM platform_invitations
         WHERE organization_id = $1 AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [orgId.data],
      );

      if (!existing.rows[0]) {
        await client.query("ROLLBACK");
        res.status(404).json({ success: false, message: "No pending invitation found for this organization." });
        return;
      }

      await client.query(
        `UPDATE platform_invitations SET expires_at = now() - interval '1 second' WHERE id = $1`,
        [existing.rows[0].id],
      );

      newToken = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await client.query(
        `INSERT INTO platform_invitations
           (organization_id, email, role, invited_by_user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orgId.data, existing.rows[0].email, existing.rows[0].role, userId, tokenHash(newToken), expiresAt],
      );

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    await logActivity(userId, "invitation_replaced", orgId.data, orgName);

    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
    const inviteLink = new URL(
      `/invite/accept?token=${encodeURIComponent(newToken)}&type=platform`,
      frontendUrl,
    ).toString();

    res.json({ success: true, inviteLink });
  } catch (error) {
    next(error);
  }
});

export default router;
