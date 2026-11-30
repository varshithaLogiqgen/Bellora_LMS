// Login to get a session, then call the library endpoint
const orgId = "9dea6e1e-4023-4cbe-9d43-2712b3a13a8e";

// Step 1: Login
const loginResp = await fetch("http://localhost:4000/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json", "Origin": "http://localhost:3000" },
  body: JSON.stringify({ email: "indra@gmail.com", password: "password" }),
});
const loginData = await loginResp.json();
console.log("Login status:", loginResp.status, loginData.message ?? "OK");

if (!loginResp.ok) {
  // Try to find the admin's email from the DB
  console.log("Login failed. Checking DB for admin email...");
  const pg = await import("pg");
  const pool = new pg.Pool({ connectionString: "postgresql://postgres:varshi@localhost:5432/bellora_lms" });
  const r = await pool.query(`
    SELECT u.email, u.full_name, m.role
    FROM users u JOIN memberships m ON m.user_id = u.id
    WHERE m.organization_type = 'company' AND m.status = 'active'
    ORDER BY CASE m.role WHEN 'company_admin' THEN 0 ELSE 1 END
    LIMIT 5
  `);
  console.log("Company members:", r.rows);
  await pool.end();
  process.exit(1);
}

const cookie = loginResp.headers.get("set-cookie");
if (!cookie) { console.log("No session cookie"); process.exit(1); }
console.log("Got session cookie");

// Step 2: Call the library endpoint
const libResp = await fetch(
  `http://localhost:4000/api/auth/contributions/library?organizationId=${orgId}&search=&kind=all&category=&bookmarked=false&page=1&limit=12`,
  { headers: { Cookie: cookie, Origin: "http://localhost:3000" } }
);
const libData = await libResp.json();
console.log("\nLibrary status:", libResp.status);
if (!libResp.ok) {
  console.log("Library error:", libData.message);
} else {
  console.log("Library OK! Resources:", libData.resources?.length, "Total:", libData.total);
}
