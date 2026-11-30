import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: "postgresql://postgres:varshi@localhost:5432/bellora_lms" });

try {
  const tables = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
  console.log("=== TABLES ===");
  console.log(tables.rows.map(x => x.table_name).join("\n"));

  const cols = await pool.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('contributions','memberships','learning_assignments','contribution_versions','company_invitations') ORDER BY table_name, ordinal_position");
  console.log("\n=== COLUMNS ===");
  for (const r of cols.rows) console.log(`${r.table_name}.${r.column_name}`);

  // Test the library query to see exact error
  try {
    await pool.query("SELECT 1 FROM contributions LIMIT 1");
    console.log("\ncontributions table: OK");
  } catch(e) { console.log("\ncontributions table ERROR:", e.message); }

  try {
    await pool.query("SELECT user_id FROM contributions LIMIT 1");
    console.log("contributions.user_id: OK");
  } catch(e) { console.log("contributions.user_id ERROR:", e.message); }

} catch(e) {
  console.error("DB error:", e.message);
} finally {
  await pool.end();
}
