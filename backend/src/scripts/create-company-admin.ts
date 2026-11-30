import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { pool } from "../db.js";

async function main() {
  const companyName = process.env.BOOTSTRAP_COMPANY_NAME?.trim();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!companyName || !fullName || !email || !password) {
    throw new Error("Fill in all four BOOTSTRAP values in .env.");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid admin email address.");
  }

  if (
    password.length < 12 ||
    password === "REPLACE_WITH_A_STRONG_PASSWORD"
  ) {
    throw new Error("Choose a password with at least 12 characters.");
  }

  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  const passwordHash = `scrypt:${salt}:${hash}`;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id FROM users WHERE lower(email) = $1",
      [email],
    );

    if (existing.rowCount !== 0) {
      throw new Error("This email already exists. No changes were made.");
    }

    const organization = await client.query(
      `INSERT INTO organizations (name, type)
       VALUES ($1, 'company')
       RETURNING id`,
      [companyName],
    );

    const user = await client.query(
      `INSERT INTO users (full_name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [fullName, email, passwordHash],
    );

    await client.query(
      `INSERT INTO memberships
         (user_id, organization_id, organization_type, role)
       VALUES ($1, $2, 'company', 'company_admin')`,
      [user.rows[0].id, organization.rows[0].id],
    );

    await client.query("COMMIT");

    console.log("Company Admin created successfully.");
    console.log("Company:", companyName);
    console.log("Email:", email);
    console.log("Role: company_admin");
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
      error instanceof Error ? error.message : "Account creation failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });