import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { z } from "zod";
import { pool } from "../db.js";

async function main() {
  const instituteId = process.env.BOOTSTRAP_INSTITUTE_ID?.trim();
  const instituteName = process.env.BOOTSTRAP_INSTITUTE_NAME?.trim();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!email || (!instituteId && !instituteName)) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_EMAIL and either BOOTSTRAP_INSTITUTE_ID or BOOTSTRAP_INSTITUTE_NAME in .env.",
    );
  }

  if (!z.string().email().safeParse(email).success) {
    throw new Error("Enter a valid admin email address.");
  }

  if (
    instituteId &&
    !z.string().uuid().safeParse(instituteId).success
  ) {
    throw new Error("BOOTSTRAP_INSTITUTE_ID must be a valid UUID.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    let organizationId: string;
    if (instituteId) {
      const organization = await client.query<{ id: string }>(
        `SELECT id
         FROM organizations
         WHERE id = $1
           AND type = 'institute'
           AND status = 'active'
         FOR UPDATE`,
        [instituteId],
      );
      if (!organization.rows[0]) {
        throw new Error("The selected active institute was not found.");
      }
      organizationId = organization.rows[0].id;
    } else {
      const organization = await client.query<{ id: string }>(
        `INSERT INTO organizations (name, type)
         VALUES ($1, 'institute')
         RETURNING id`,
        [instituteName],
      );
      organizationId = organization.rows[0].id;
    }

    const activeAdmin = await client.query(
      `SELECT 1
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
         AND m.organization_type = 'institute'
         AND m.role = 'institute_admin'
         AND m.status = 'active'
         AND u.status = 'active'
       LIMIT 1`,
      [organizationId],
    );
    if (activeAdmin.rowCount) {
      throw new Error("This institute already has an active Institute Admin.");
    }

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
        throw new Error("The selected Bellora account is not active.");
      }
      userId = existing.rows[0].id;
    } else {
      if (!fullName || !password) {
        throw new Error(
          "A new account requires BOOTSTRAP_ADMIN_NAME and BOOTSTRAP_ADMIN_PASSWORD.",
        );
      }
      if (
        password.length < 12 ||
        password === "REPLACE_WITH_A_STRONG_PASSWORD"
      ) {
        throw new Error("Choose a password with at least 12 characters.");
      }

      const salt = randomBytes(16).toString("hex");
      const hash = scryptSync(password, salt, 64).toString("hex");
      const created = await client.query<{ id: string }>(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [fullName, email, `scrypt:${salt}:${hash}`],
      );
      userId = created.rows[0].id;
    }

    const existingMembership = await client.query<{ id: string }>(
      `SELECT id
       FROM memberships
       WHERE user_id = $1
         AND organization_id = $2
         AND organization_type = 'institute'
       FOR UPDATE`,
      [userId, organizationId],
    );

    if (existingMembership.rows[0]) {
      await client.query(
        `UPDATE memberships
         SET role = 'institute_admin', status = 'active'
         WHERE id = $1`,
        [existingMembership.rows[0].id],
      );
    } else {
      await client.query(
        `INSERT INTO memberships
           (user_id, organization_id, organization_type, role)
         VALUES ($1, $2, 'institute', 'institute_admin')`,
        [userId, organizationId],
      );
    }

    await client.query("COMMIT");
    console.log("Institute Admin bootstrapped successfully.");
    console.log("Institute ID:", organizationId);
    console.log("Email:", email);
    console.log("Role: institute_admin");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Institute bootstrap failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
