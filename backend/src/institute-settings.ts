import { Router, type Request, type Response, type NextFunction } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function instituteId(req: Request): string {
  return String(req.params.organizationId);
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  next(error);
}

async function requireInstituteAdmin(client: Pick<PoolClient, "query">, userId: string, organizationId: string) {
  const result = await client.query(
    `SELECT 1
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'institute_admin'
       AND m.status = 'active' AND u.status = 'active' AND o.type = 'institute' AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rowCount) throw new ApiError(403, "Active Institute Admin access is required");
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
    await requireInstituteAdmin(pool, req.session.userId, parsed.data);
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT name,
              COALESCE(description, '') AS description,
              COALESCE(contact_email, '') AS contact_email,
              COALESCE(website, '') AS website,
              COALESCE(enrollment_requires_approval, false) AS enrollment_requires_approval
       FROM organizations WHERE id = $1 AND type = 'institute' AND status = 'active'`,
      [instituteId(req)],
    );
    if (!result.rows[0]) {
      res.status(404).json({ success: false, message: "Institute not found" });
      return;
    }
    res.json({ success: true, settings: result.rows[0] });
  } catch (error) {
    sendError(error, res, next);
  }
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  contact_email: z.string().trim().email().max(254).optional().or(z.literal("")),
  website: z.string().trim().url().max(500).optional().or(z.literal("")),
  enrollment_requires_approval: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

router.patch("/:organizationId", async (req, res, next) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid input" });
    return;
  }
  const data = parsed.data;

  try {
    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (data.name !== undefined) { setClauses.push(`name = $${idx++}`); values.push(data.name); }
    if (data.description !== undefined) { setClauses.push(`description = $${idx++}`); values.push(data.description); }
    if (data.contact_email !== undefined) { setClauses.push(`contact_email = $${idx++}`); values.push(data.contact_email); }
    if (data.website !== undefined) { setClauses.push(`website = $${idx++}`); values.push(data.website); }
    if (data.enrollment_requires_approval !== undefined) { setClauses.push(`enrollment_requires_approval = $${idx++}`); values.push(data.enrollment_requires_approval); }

    values.push(instituteId(req));
    const result = await pool.query(
      `UPDATE organizations SET ${setClauses.join(", ")} WHERE id = $${idx} AND type = 'institute' AND status = 'active' RETURNING name`,
      values,
    );
    if (!result.rows[0]) {
      res.status(404).json({ success: false, message: "Institute not found" });
      return;
    }
    res.json({ success: true, name: result.rows[0].name });
  } catch (error) {
    sendError(error, res, next);
  }
});

export default router;
