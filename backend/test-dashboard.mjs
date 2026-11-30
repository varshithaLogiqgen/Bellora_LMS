import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: "postgresql://postgres:varshi@localhost:5432/bellora_lms" });

const orgId = "9dea6e1e-4023-4cbe-9d43-2712b3a13a8e";
const userId = "442376c3-4de5-41b8-a0a2-9aa6176b0ea1";
const membershipId = "e04fff4c-a7cb-4215-b17f-8db3d0a122c7";
const role = "admin";

try {
  // Test the EXACT dashboard counts query
  console.log("Testing dashboard counts query...");
  const r = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM memberships member JOIN users account ON account.id = member.user_id
       WHERE member.organization_id = $1 AND member.organization_type = 'company' AND member.role = 'employee'
         AND member.status = 'active' AND account.status = 'active'
         AND ($2 = 'admin' OR ($2 = 'manager' AND member.manager_membership_id = $3) OR ($2 = 'employee' AND member.id = $3))
      ) AS employees,
      (SELECT count(*)::int FROM memberships member JOIN users account ON account.id = member.user_id
       WHERE member.organization_id = $1 AND member.organization_type = 'company' AND member.role = 'manager'
         AND member.status = 'active' AND account.status = 'active' AND $2 = 'admin'
      ) AS managers,
      count(*)::int AS assigned,
      count(*) FILTER (WHERE a.status = 'completed')::int AS completed,
      count(*) FILTER (WHERE a.status <> 'completed' AND a.due_at IS NOT NULL AND a.due_at < now())::int AS overdue,
      (SELECT count(*)::int FROM contributions c WHERE c.organization_id = $1 AND c.status IN ('submitted', 'in_review')
         AND (($2 = 'admin') OR ($2 = 'manager' AND c.reviewer_membership_id = $3 AND c.user_id <> $4))
      ) AS pending_approvals
    FROM learning_assignments a
    JOIN contribution_versions version ON version.organization_id = a.organization_id AND version.contribution_id = a.contribution_id AND version.version_number = a.contribution_version_number
    JOIN contributions source ON source.id = a.contribution_id AND source.organization_id = a.organization_id AND source.archived_at IS NULL
    JOIN memberships employee ON employee.id = a.employee_membership_id AND employee.organization_id = a.organization_id
    JOIN users employee_user ON employee_user.id = employee.user_id
    WHERE a.organization_id = $1 AND employee.organization_type = 'company' AND employee.role = 'employee'
      AND employee.status = 'active' AND employee_user.status = 'active'
      AND ($2 = 'admin' OR ($2 = 'manager' AND employee.manager_membership_id = $3) OR ($2 = 'employee' AND a.employee_membership_id = $3))
  `, [orgId, role, membershipId, userId]);
  console.log("OK:", JSON.stringify(r.rows[0]));

  // Test the actual HTTP endpoint
  console.log("\nTesting HTTP endpoint...");
  const resp = await fetch(`http://localhost:4000/api/auth/learning-assignments/${orgId}/dashboard?role=admin`, {
    headers: { "Cookie": "" }  // No session - expect 401
  });
  console.log("HTTP status (no session):", resp.status);

} catch(e) {
  console.error("FAIL:", e.message);
} finally {
  await pool.end();
}
