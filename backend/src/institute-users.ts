import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import { hashPassword, passwordSchema } from "./password.js";

const router = Router();
const roleSchema = z.enum([
  "institute_admin",
  "teacher",
  "student",
  "coordinator",
]);

const createSchema = z.object({
  fullName: z.string().trim().min(1).max(150).optional(),
  email: z.string().trim().email().max(254),
  password: passwordSchema.optional(),
  role: roleSchema,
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

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  ) {
    res.status(409).json({
      success: false,
      message: "This account is already a member of this institute.",
    });
    return;
  }

  next(error);
}

async function requireInstituteAdmin(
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
       AND m.organization_type = 'institute'
       AND m.role = 'institute_admin'
       AND m.status = 'active'
       AND u.status = 'active'
       AND o.type = 'institute'
       AND o.status = 'active'`,
    [userId, organizationId],
  );

  if (!result.rowCount) {
    throw new ApiError(403, "Active Institute Admin access is required");
  }
}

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
         AND type = 'institute'
         AND status = 'active'
       FOR UPDATE`,
      [instituteId(req)],
    );

    if (!organization.rowCount) {
      throw new ApiError(403, "Institute is unavailable");
    }

    if (!req.session.userId) {
      throw new ApiError(401, "Please sign in");
    }

    await requireInstituteAdmin(
      client,
      req.session.userId,
      instituteId(req),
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

router.use("/:organizationId", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({
      success: false,
      message: "Please sign in",
    });
    return;
  }

  const parsed = z.string().uuid().safeParse(req.params.organizationId);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid institute ID",
    });
    return;
  }

  try {
    await requireInstituteAdmin(
      pool,
      req.session.userId,
      parsed.data,
    );
    next();
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         m.id AS membership_id,
         m.user_id,
         u.full_name,
         u.email,
         m.role,
         m.status,
         u.status AS account_status
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'institute'
       ORDER BY lower(u.full_name), m.role`,
      [instituteId(req)],
    );

    res.json({
      success: true,
      members: result.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.post("/:organizationId", async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid email and Institute role. New accounts also require a name and password.",
    });
    return;
  }

  try {
    const input = parsed.data;
    const email = input.email.toLowerCase();
    const passwordHash = input.password
      ? await hashPassword(input.password)
      : null;

    const membership = await mutate(req, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        [email],
      );

      const existing = await client.query<{
        id: string;
        status: string;
      }>(
        `SELECT id, status
         FROM users
         WHERE lower(email) = $1
         FOR UPDATE`,
        [email],
      );

      let userId: string;
      if (existing.rows[0]) {
        if (existing.rows[0].status !== "active") {
          throw new ApiError(409, "This Bellora account is not active.");
        }
        userId = existing.rows[0].id;
      } else {
        if (!input.fullName || !passwordHash) {
          throw new ApiError(
            400,
            "A name and password are required to create a new Bellora account.",
          );
        }

        const user = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [input.fullName, email, passwordHash],
        );
        userId = user.rows[0].id;
      }

      const duplicate = await client.query(
        `SELECT 1
         FROM memberships
         WHERE user_id = $1
           AND organization_id = $2
           AND organization_type = 'institute'
         LIMIT 1`,
        [userId, instituteId(req)],
      );
      if (duplicate.rowCount) {
        throw new ApiError(409, "This account is already a member of this institute.");
      }

      const result = await client.query<{ id: string }>(
        `INSERT INTO memberships
           (user_id, organization_id, organization_type, role, status)
         VALUES ($1, $2, 'institute', $3, 'active')
         RETURNING id`,
        [userId, instituteId(req), input.role],
      );

      return result.rows[0];
    });

    res.status(201).json({
      success: true,
      message: "Institute member added successfully.",
      membership_id: membership.id,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch("/:organizationId/:membershipId", async (req, res, next) => {
  const membershipId = z.string().uuid().safeParse(req.params.membershipId);
  if (!membershipId.success) {
    res.status(400).json({ success: false, message: "Invalid membership ID" });
    return;
  }
  const body = z.object({ fullName: z.string().trim().min(1).max(150) }).safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ success: false, message: "fullName is required (1–150 characters)" });
    return;
  }

  try {
    await mutate(req, async (client) => {
      const result = await client.query(
        `UPDATE users
         SET full_name = $1
         WHERE id = (
           SELECT user_id FROM memberships
           WHERE id = $2 AND organization_id = $3 AND organization_type = 'institute'
         )`,
        [body.data.fullName, membershipId.data, instituteId(req)],
      );
      if (!result.rowCount) {
        throw new ApiError(404, "Membership not found");
      }
    });
    res.json({ success: true });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.patch("/:organizationId/:membershipId/status", async (req, res, next) => {
  const membershipId = z.string().uuid().safeParse(req.params.membershipId);
  if (!membershipId.success) {
    res.status(400).json({ success: false, message: "Invalid membership ID" });
    return;
  }
  const body = z.object({ status: z.enum(["active", "inactive"]) }).safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ success: false, message: "status must be 'active' or 'inactive'" });
    return;
  }

  try {
    await mutate(req, async (client) => {
      const result = await client.query(
        `UPDATE memberships
         SET status = $1
         WHERE id = $2
           AND organization_id = $3
           AND organization_type = 'institute'`,
        [body.data.status, membershipId.data, instituteId(req)],
      );
      if (!result.rowCount) {
        throw new ApiError(404, "Membership not found");
      }
    });
    res.json({ success: true });
  } catch (error) {
    sendError(error, res, next);
  }
});

export default router;
