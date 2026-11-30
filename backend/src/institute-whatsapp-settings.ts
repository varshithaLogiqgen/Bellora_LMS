import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import { isWhatsAppConfigured } from "./whatsapp.js";

const router = Router();

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  next(error);
}

async function requireMembership(
  userId: string,
  organizationId: string,
): Promise<{ id: string; role: string }> {
  const r = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute'
       AND m.status = 'active' AND u.status = 'active'
       AND o.type = 'institute' AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!r.rows[0]) throw new ApiError(403, "Active institute membership required");
  return r.rows[0];
}

// ── Auth guard ──────────────────────────────────────────────────────────────

router.use("/:organizationId", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const parsed = z.string().uuid().safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid organization ID" });
    return;
  }
  next();
});

// GET /:orgId/whatsapp — current phone, opt-in status, and feature availability
router.get("/:organizationId/whatsapp", async (req, res, next) => {
  try {
    const userId = req.session.userId!;
    const orgId = req.params.organizationId;
    await requireMembership(userId, orgId);

    const r = await pool.query<{ phone: string | null; whatsapp_opted_in: boolean }>(
      `SELECT u.phone, m.whatsapp_opted_in
       FROM users u
       JOIN memberships m ON m.user_id = u.id
         AND m.organization_id = $2
         AND m.organization_type = 'institute'
         AND m.status = 'active'
       WHERE u.id = $1`,
      [userId, orgId],
    );
    if (!r.rows[0]) throw new ApiError(404, "Membership not found");

    res.json({
      success: true,
      phone: r.rows[0].phone,
      whatsapp_opted_in: r.rows[0].whatsapp_opted_in,
      whatsapp_available: isWhatsAppConfigured(),
    });
  } catch (err) { sendError(err, res, next); }
});

// PATCH /:orgId/whatsapp — update phone and/or opt-in
const updateSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/, "Phone must be in E.164 format (e.g. +919876543210)").optional(),
  whatsapp_opted_in: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Provide phone or whatsapp_opted_in");

router.patch("/:organizationId/whatsapp", async (req, res, next) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
    return;
  }
  try {
    const userId = req.session.userId!;
    const orgId = req.params.organizationId;
    await requireMembership(userId, orgId);

    if (parsed.data.phone !== undefined) {
      await pool.query(
        `UPDATE users SET phone = $1 WHERE id = $2`,
        [parsed.data.phone, userId],
      );
    }

    if (parsed.data.whatsapp_opted_in !== undefined) {
      await pool.query(
        `UPDATE memberships SET whatsapp_opted_in = $1
         WHERE user_id = $2 AND organization_id = $3
           AND organization_type = 'institute' AND status = 'active'`,
        [parsed.data.whatsapp_opted_in, userId, orgId],
      );
    }

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// DELETE /:orgId/whatsapp — opt out and clear phone
router.delete("/:organizationId/whatsapp", async (req, res, next) => {
  try {
    const userId = req.session.userId!;
    const orgId = req.params.organizationId;
    await requireMembership(userId, orgId);

    await pool.query(
      `UPDATE memberships SET whatsapp_opted_in = false
       WHERE user_id = $1 AND organization_id = $2
         AND organization_type = 'institute' AND status = 'active'`,
      [userId, orgId],
    );

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

async function requireAdmin(userId: string, organizationId: string): Promise<void> {
  const m = await requireMembership(userId, organizationId);
  if (m.role !== "institute_admin") throw new ApiError(403, "Institute Admin access required");
}

// GET /:orgId/whatsapp/admin/members — list all members with phone/opt-in status
router.get("/:organizationId/whatsapp/admin/members", async (req, res, next) => {
  try {
    const orgId = req.params.organizationId;
    await requireAdmin(req.session.userId!, orgId);

    const r = await pool.query(
      `SELECT m.id AS membership_id, m.role, m.whatsapp_opted_in,
              u.id AS user_id, u.full_name, u.email, u.phone
       FROM memberships m
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE m.organization_id = $1
         AND m.organization_type = 'institute'
         AND m.status = 'active'
       ORDER BY u.full_name`,
      [orgId],
    );
    res.json({ success: true, members: r.rows });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/whatsapp/admin/bulk-update — set phone and/or opt-in for multiple members
const bulkSchema = z.object({
  members: z.array(z.object({
    user_id: z.string().uuid(),
    phone: z.string().regex(/^\+[1-9]\d{6,14}$/, "E.164 format required").optional(),
    whatsapp_opted_in: z.boolean().optional(),
  })).min(1).max(500),
}).strict();

router.post("/:organizationId/whatsapp/admin/bulk-update", async (req, res, next) => {
  const parsed = bulkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
    return;
  }
  try {
    const orgId = req.params.organizationId;
    await requireAdmin(req.session.userId!, orgId);

    let updated = 0;
    for (const entry of parsed.data.members) {
      if (entry.phone !== undefined) {
        await pool.query(`UPDATE users SET phone = $1 WHERE id = $2`, [entry.phone, entry.user_id]);
      }
      if (entry.whatsapp_opted_in !== undefined) {
        const r = await pool.query(
          `UPDATE memberships SET whatsapp_opted_in = $1
           WHERE user_id = $2 AND organization_id = $3
             AND organization_type = 'institute' AND status = 'active'`,
          [entry.whatsapp_opted_in, entry.user_id, orgId],
        );
        updated += r.rowCount ?? 0;
      }
    }
    res.json({ success: true, updated });
  } catch (err) { sendError(err, res, next); }
});

// POST /:orgId/whatsapp/admin/enable-all — opt-in all members who have a phone number
router.post("/:organizationId/whatsapp/admin/enable-all", async (req, res, next) => {
  try {
    const orgId = req.params.organizationId;
    await requireAdmin(req.session.userId!, orgId);

    const roleFilter = z.enum(["all", "student", "teacher", "coordinator"]).optional()
      .parse(req.body?.role) ?? "all";

    const r = await pool.query(
      `UPDATE memberships m SET whatsapp_opted_in = true
       FROM users u
       WHERE u.id = m.user_id AND u.phone IS NOT NULL
         AND m.organization_id = $1
         AND m.organization_type = 'institute'
         AND m.status = 'active' AND u.status = 'active'
         AND ($2 = 'all' OR m.role = $2)
         AND m.whatsapp_opted_in = false`,
      [orgId, roleFilter],
    );
    res.json({ success: true, opted_in: r.rowCount ?? 0 });
  } catch (err) { sendError(err, res, next); }
});

export default router;
