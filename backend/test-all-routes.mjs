import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: "postgresql://postgres:varshi@localhost:5432/bellora_lms" });

const orgId = "9dea6e1e-4023-4cbe-9d43-2712b3a13a8e";
const userId = "442376c3-4de5-41b8-a0a2-9aa6176b0ea1";   // company_admin
const membershipId = "e04fff4c-a7cb-4215-b17f-8db3d0a122c7"; // admin membership

async function test(name, fn) {
  try { await fn(); console.log(`OK  ${name}`); }
  catch(e) { console.log(`ERR ${name}: ${e.message}`); }
}

// Test 1: company-users GET /:orgId
await test("company-users GET", async () => {
  await pool.query(`
    SELECT u.id, u.email, u.full_name, u.status,
      m.id as membership_id, m.role, m.status as m_status,
      m.department_id, m.manager_membership_id,
      d.name as department_name,
      mgr_u.full_name as manager_name,
      (SELECT count(*) FROM company_invitations ci WHERE ci.organization_id = $1 AND ci.consumed_at IS NULL AND ci.expires_at > now()) as pending_invites
    FROM memberships m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN departments d ON d.id = m.department_id
    LEFT JOIN memberships mgr_m ON mgr_m.id = m.manager_membership_id
    LEFT JOIN users mgr_u ON mgr_u.id = mgr_m.user_id
    WHERE m.organization_id = $1 AND m.organization_type = 'company'
    LIMIT 1
  `, [orgId]);
});

// Test 2: learning-assignments dashboard
await test("learning-assignments dashboard (admin)", async () => {
  await pool.query(`
    SELECT
      (SELECT count(*)::int FROM memberships member JOIN users account ON account.id = member.user_id
       WHERE member.organization_id = $1 AND member.organization_type = 'company' AND member.role = 'employee' AND member.status = 'active' AND account.status = 'active' AND $2 = 'admin') AS employees,
      (SELECT count(*)::int FROM memberships member JOIN users account ON account.id = member.user_id
       WHERE member.organization_id = $1 AND member.organization_type = 'company' AND member.role = 'manager' AND member.status = 'active' AND account.status = 'active' AND $2 = 'admin') AS managers,
      count(*)::int AS assigned,
      count(*) FILTER (WHERE a.status = 'completed')::int AS completed,
      count(*) FILTER (WHERE a.status <> 'completed' AND a.due_at IS NOT NULL AND a.due_at < now())::int AS overdue,
      (SELECT count(*)::int FROM contributions c WHERE c.organization_id = $1 AND c.status IN ('submitted', 'in_review') AND ($2 = 'admin')) AS pending_approvals
    FROM learning_assignments a
    JOIN contribution_versions version ON version.organization_id = a.organization_id AND version.contribution_id = a.contribution_id AND version.version_number = a.contribution_version_number
    JOIN contributions source ON source.id = a.contribution_id AND source.organization_id = a.organization_id AND source.archived_at IS NULL
    JOIN memberships employee ON employee.id = a.employee_membership_id AND employee.organization_id = a.organization_id
    JOIN users employee_user ON employee_user.id = employee.user_id
    WHERE a.organization_id = $1 AND employee.organization_type = 'company' AND employee.role = 'employee' AND employee.status = 'active' AND employee_user.status = 'active' AND $2 = 'admin'
  `, [orgId, 'admin', membershipId, userId]);
});

// Test 3: company-reports GET /:orgId
await test("company-reports GET", async () => {
  await pool.query(`SELECT count(*) FROM learning_assignments WHERE organization_id = $1`, [orgId]);
});

// Test 4: contributions workspaces
await test("contributions workspaces", async () => {
  const result = await pool.query(`
    SELECT DISTINCT ON (m.organization_id) m.organization_id AS id, o.name, m.role, m.manager_membership_id
    FROM memberships m JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_id = $1 AND m.organization_type = 'company' AND m.role IN ('company_admin', 'manager', 'employee')
    AND m.status = 'active' AND o.status = 'active' AND o.type = 'company'
    ORDER BY m.organization_id, CASE m.role WHEN 'company_admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, m.created_at, m.id
  `, [userId]);
  console.log("   workspaces:", result.rows.map(r => `${r.name} (${r.role})`).join(", "));
});

// Test 5: contributions GET (contributions list for admin)
await test("contributions GET (admin)", async () => {
  await pool.query(`
    SELECT c.id, c.status, c.user_id, c.title
    FROM contributions c
    WHERE c.organization_id = $1 AND c.archived_at IS NULL
    ORDER BY c.created_at DESC LIMIT 5
  `, [orgId]);
});

await pool.end();
