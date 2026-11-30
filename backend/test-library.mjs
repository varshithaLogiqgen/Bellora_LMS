import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: "postgresql://postgres:varshi@localhost:5432/bellora_lms" });

try {
  // Get a real company_admin user to test with
  const user = await pool.query(`
    SELECT u.id as user_id, m.id as membership_id, m.organization_id, m.role, m.manager_membership_id
    FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.organization_type = 'company' AND m.status = 'active' AND u.status = 'active'
    LIMIT 3
  `);
  console.log("=== MEMBERSHIPS ===");
  for (const r of user.rows) console.log(JSON.stringify(r));

  if (!user.rows[0]) { console.log("No company memberships found"); process.exit(0); }

  const viewer = user.rows[0];
  const userId = viewer.user_id;
  const orgId = viewer.organization_id;

  // Test visibility clause
  const visClause = "TRUE"; // admin
  const baseParams = [orgId, "", "all", "", false, userId];

  console.log("\n=== TEST COUNT QUERY (admin, 6 params) ===");
  try {
    const r = await pool.query(`
      SELECT count(*) AS total
      FROM contributions c
      JOIN organizations o ON o.id = c.organization_id
      LEFT JOIN contribution_bookmarks bookmark
        ON bookmark.contribution_id = c.id
       AND bookmark.organization_id = c.organization_id
       AND bookmark.user_id = $6
      WHERE c.organization_id = $1
        AND c.status = 'published'
        AND c.archived_at IS NULL
        AND c.stored_filename IS NOT NULL
        AND o.type = 'company'
        AND o.status = 'active'
        AND ($2 = '' OR strpos(lower(concat_ws(' ', c.title, c.description, c.category, array_to_string(c.tags, ' '))), lower($2)) > 0)
        AND ($3 = 'all' OR c.kind = $3)
        AND ($4 = '' OR c.category = $4)
        AND ($5::boolean = false OR bookmark.user_id IS NOT NULL)
        AND ${visClause}
    `, baseParams);
    console.log("Count OK:", r.rows[0].total);
  } catch(e) { console.log("Count FAIL:", e.message); }

  console.log("\n=== TEST CATEGORIES QUERY (admin, 1 param) ===");
  try {
    const r = await pool.query(`
      SELECT DISTINCT c.category
      FROM contributions c
      JOIN organizations o ON o.id = c.organization_id
      WHERE c.organization_id = $1
        AND c.status = 'published'
        AND c.archived_at IS NULL
        AND c.stored_filename IS NOT NULL
        AND o.type = 'company'
        AND o.status = 'active'
        AND ${visClause}
      ORDER BY c.category
    `, [orgId]);
    console.log("Categories OK:", r.rows);
  } catch(e) { console.log("Categories FAIL:", e.message); }

  console.log("\n=== TEST RESOURCES QUERY (admin, 8 params) ===");
  const canRemoveClause = "TRUE";
  try {
    const r = await pool.query(`
      SELECT c.id, c.title, (${canRemoveClause}) AS can_remove
      FROM contributions c
      JOIN organizations o ON o.id = c.organization_id
      LEFT JOIN contribution_bookmarks bookmark
        ON bookmark.contribution_id = c.id
       AND bookmark.organization_id = c.organization_id
       AND bookmark.user_id = $6
      JOIN users author ON author.id = c.user_id
      WHERE c.organization_id = $1
        AND c.status = 'published'
        AND c.archived_at IS NULL
        AND c.stored_filename IS NOT NULL
        AND o.type = 'company'
        AND o.status = 'active'
        AND ($2 = '' OR strpos(lower(concat_ws(' ', c.title, c.description, c.category, array_to_string(c.tags, ' '))), lower($2)) > 0)
        AND ($3 = 'all' OR c.kind = $3)
        AND ($4 = '' OR c.category = $4)
        AND ($5::boolean = false OR bookmark.user_id IS NOT NULL)
        AND ${visClause}
      ORDER BY c.published_at DESC, c.id DESC
      LIMIT $7 OFFSET $8
    `, [...baseParams, 12, 0]);
    console.log("Resources OK, count:", r.rows.length);
  } catch(e) { console.log("Resources FAIL:", e.message); }

} catch(e) {
  console.error("Error:", e.message);
} finally {
  await pool.end();
}
