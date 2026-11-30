/**
 * Bootstrap a Bellora Super Admin.
 *
 * Usage — set these in backend/.env, then run:  npm run bootstrap:super-admin
 *
 *   BOOTSTRAP_SUPER_ADMIN_EMAIL=you@example.com
 *   BOOTSTRAP_SUPER_ADMIN_NAME=Your Name        (required only for a new account)
 *   BOOTSTRAP_SUPER_ADMIN_PASSWORD=strongpassword (required only for a new account)
 *
 * If the email already has a Bellora account, only the platform_admins grant is added.
 * If not, a new user account is created first, then the grant is applied.
 */
import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { z } from "zod";
import { pool } from "../db.js";

async function main() {
  const email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const fullName = process.env.BOOTSTRAP_SUPER_ADMIN_NAME?.trim();
  const password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;

  if (!email) {
    throw new Error("Set BOOTSTRAP_SUPER_ADMIN_EMAIL in .env.");
  }

  if (!z.string().email().safeParse(email).success) {
    throw new Error("BOOTSTRAP_SUPER_ADMIN_EMAIL is not a valid email address.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query<{ id: string; full_name: string; status: string }>(
      `SELECT id, full_name, status
       FROM users
       WHERE lower(email) = $1
       FOR UPDATE`,
      [email],
    );

    let userId: string;
    let displayName: string;

    if (existing.rows[0]) {
      if (existing.rows[0].status !== "active") {
        throw new Error(`The account for ${email} exists but is not active.`);
      }
      userId = existing.rows[0].id;
      displayName = existing.rows[0].full_name;
    } else {
      if (!fullName || !password) {
        throw new Error(
          `No account found for ${email}.\n` +
          "Set BOOTSTRAP_SUPER_ADMIN_NAME and BOOTSTRAP_SUPER_ADMIN_PASSWORD to create one.",
        );
      }
      if (password.length < 12) {
        throw new Error("BOOTSTRAP_SUPER_ADMIN_PASSWORD must be at least 12 characters.");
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
      displayName = fullName;
    }

    const alreadyAdmin = await client.query(
      `SELECT 1 FROM platform_admins WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );

    if (alreadyAdmin.rowCount) {
      console.log(`${displayName} (${email}) already has Super Admin access.`);
      await client.query("ROLLBACK");
      return;
    }

    await client.query(
      `INSERT INTO platform_admins (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE SET revoked_at = NULL`,
      [userId],
    );

    await client.query("COMMIT");

    console.log("Super Admin created successfully.");
    console.log("Name :", displayName);
    console.log("Email:", email);
    console.log();
    console.log("Sign in at /login?mode=platform with these credentials.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Super Admin bootstrap failed.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
