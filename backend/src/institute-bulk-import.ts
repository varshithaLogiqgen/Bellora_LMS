import { Router, type Request, type Response, type NextFunction } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import multer from "multer";
import * as XLSX from "xlsx";
import { pool } from "./db.js";
import { hashPassword } from "./password.js";
import crypto from "node:crypto";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function orgId(req: Request): string { return String(req.params.organizationId); }

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) { res.status(error.status).json({ success: false, message: error.message }); return; }
  next(error);
}

async function requireAdmin(userId: string, organizationId: string): Promise<void> {
  const r = await pool.query(
    `SELECT 1 FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'institute_admin'
       AND m.status = 'active' AND u.status = 'active'
       AND o.type = 'institute' AND o.status = 'active'`,
    [userId, organizationId],
  );
  if (!r.rowCount) throw new ApiError(403, "Active Institute Admin access is required");
}

// ── Auth guard ──────────────────────────────────────────────────────────────

router.use("/:organizationId", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) { res.status(401).json({ success: false, message: "Please sign in" }); return; }
  const p = z.string().uuid().safeParse(req.params.organizationId);
  if (!p.success) { res.status(400).json({ success: false, message: "Invalid institute ID" }); return; }
  next();
});

// ── Shared types ────────────────────────────────────────────────────────────

type RowStatus = "ready" | "skipped" | "needs_correction";
type ParsedRow = {
  row_number: number;
  full_name: string;
  email: string;
  role: string;
  batch: string;
  status: RowStatus;
  reason: string;
};

type ImportResult = {
  row_number: number;
  full_name: string;
  email: string;
  role: string;
  batch: string;
  outcome: "added" | "skipped" | "rejected";
  reason: string;
  invite_failed?: boolean;
};

// ── Parse file into raw rows ────────────────────────────────────────────────

function parseFile(buffer: Buffer, mimetype: string): Record<string, string>[] {
  let wb: XLSX.WorkBook;
  if (mimetype === "text/csv" || mimetype === "application/vnd.ms-excel") {
    const text = buffer.toString("utf-8");
    wb = XLSX.read(text, { type: "string" });
  } else {
    wb = XLSX.read(buffer, { type: "buffer" });
  }
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new ApiError(400, "File has no sheets");
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  return rows.map((r) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) out[k.trim().toLowerCase().replace(/\s+/g, "_")] = String(v ?? "").trim();
    return out;
  });
}

// ── Validate rows against DB state ──────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES = new Set(["student", "teacher"]);

async function validateRows(
  rawRows: Record<string, string>[],
  organizationId: string,
): Promise<{ rows: ParsedRow[]; counts: { ready: number; skipped: number; needs_correction: number } }> {
  const batchRes = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM institute_batches WHERE organization_id = $1`,
    [organizationId],
  );
  const batchMap = new Map<string, string>();
  for (const b of batchRes.rows) batchMap.set(b.name.toLowerCase(), b.id);

  const existingRes = await pool.query<{ email: string }>(
    `SELECT lower(u.email) AS email
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.organization_type = 'institute'`,
    [organizationId],
  );
  const existingEmails = new Set(existingRes.rows.map((r) => r.email));

  const seenEmails = new Map<string, number>();
  const rows: ParsedRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    const rowNum = i + 2; // spreadsheet row (1-indexed, header is row 1)
    const fullName = raw.full_name ?? raw.name ?? raw.fullname ?? "";
    const email = (raw.email ?? "").toLowerCase();
    const role = (raw.role ?? "").toLowerCase();
    const batch = raw.batch ?? raw.batch_name ?? "";

    const errors: string[] = [];

    if (!fullName) errors.push("Full Name is required");
    if (!email) errors.push("Email is required");
    else if (!EMAIL_RE.test(email)) errors.push("Invalid email format");
    if (!role) errors.push("Role is required");
    else if (!VALID_ROLES.has(role)) errors.push(`Role must be Student or Teacher, got "${raw.role ?? ""}"`);
    if (batch && !batchMap.has(batch.toLowerCase())) errors.push(`Unknown batch "${batch}"`);

    if (email && seenEmails.has(email)) {
      errors.push(`Duplicate of row ${seenEmails.get(email)}`);
    }

    let status: RowStatus;
    let reason = "";

    if (errors.length) {
      status = "needs_correction";
      reason = errors.join("; ");
    } else if (existingEmails.has(email)) {
      status = "skipped";
      reason = "Already a member of this institute";
    } else {
      status = "ready";
    }

    if (email) seenEmails.set(email, rowNum);
    rows.push({ row_number: rowNum, full_name: fullName, email, role, batch, status, reason });
  }

  const counts = { ready: 0, skipped: 0, needs_correction: 0 };
  for (const r of rows) counts[r.status]++;

  return { rows, counts };
}

// ── POST /:orgId/bulk-import/preview ────────────────────────────────────────

router.post("/:organizationId/bulk-import/preview", upload.single("file"), async (req, res, next) => {
  try {
    await requireAdmin(req.session.userId!, orgId(req));
    if (!req.file) throw new ApiError(400, "Upload a .xlsx or .csv file");

    const allowed = [
      "text/csv",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ];
    if (!allowed.includes(req.file.mimetype)) throw new ApiError(400, "File must be .xlsx or .csv");

    const rawRows = parseFile(req.file.buffer, req.file.mimetype);
    if (!rawRows.length) throw new ApiError(400, "File has no data rows");
    if (rawRows.length > 1000) throw new ApiError(400, "Maximum 1000 rows per import");

    const result = await validateRows(rawRows, orgId(req));
    res.json({ success: true, ...result });
  } catch (err) { sendError(err, res, next); }
});

// ── POST /:orgId/bulk-import/execute ────────────────────────────────────────

router.post("/:organizationId/bulk-import/execute", upload.single("file"), async (req, res, next) => {
  try {
    await requireAdmin(req.session.userId!, orgId(req));
    if (!req.file) throw new ApiError(400, "Upload the file again");

    const rawRows = parseFile(req.file.buffer, req.file.mimetype);
    if (!rawRows.length) throw new ApiError(400, "File has no data rows");
    if (rawRows.length > 1000) throw new ApiError(400, "Maximum 1000 rows per import");

    const batchRes = await pool.query<{ id: string; name: string; completion_rules: unknown }>(
      `SELECT id, name, COALESCE(completion_rules, '[]') AS completion_rules
       FROM institute_batches WHERE organization_id = $1`,
      [orgId(req)],
    );
    const batchMap = new Map<string, { id: string; completion_rules: unknown }>();
    for (const b of batchRes.rows) batchMap.set(b.name.toLowerCase(), { id: b.id, completion_rules: b.completion_rules });

    const results: ImportResult[] = [];

    for (let i = 0; i < rawRows.length; i++) {
      const raw = rawRows[i];
      const rowNum = i + 2;
      const fullName = raw.full_name ?? raw.name ?? raw.fullname ?? "";
      const email = (raw.email ?? "").toLowerCase();
      const role = (raw.role ?? "").toLowerCase();
      const batch = raw.batch ?? raw.batch_name ?? "";

      // Re-validate
      const errors: string[] = [];
      if (!fullName) errors.push("Full Name is required");
      if (!email || !EMAIL_RE.test(email)) errors.push("Invalid email");
      if (!VALID_ROLES.has(role)) errors.push("Invalid role");
      if (batch && !batchMap.has(batch.toLowerCase())) errors.push(`Unknown batch "${batch}"`);

      if (errors.length) {
        results.push({ row_number: rowNum, full_name: fullName, email, role, batch, outcome: "rejected", reason: errors.join("; ") });
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [email]);

        // Check/create user
        const existingUser = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM users WHERE lower(email) = $1 FOR UPDATE`,
          [email],
        );

        let userId: string;
        let isNewAccount = false;

        if (existingUser.rows[0]) {
          if (existingUser.rows[0].status !== "active") {
            await client.query("ROLLBACK");
            results.push({ row_number: rowNum, full_name: fullName, email, role, batch, outcome: "rejected", reason: "Bellora account is not active" });
            client.release();
            continue;
          }
          userId = existingUser.rows[0].id;
        } else {
          const tempPassword = crypto.randomBytes(16).toString("base64url");
          const hash = await hashPassword(tempPassword);
          const ins = await client.query<{ id: string }>(
            `INSERT INTO users (full_name, email, password_hash)
             VALUES ($1, $2, $3)
             ON CONFLICT (lower(email)) DO UPDATE SET full_name = users.full_name
             RETURNING id`,
            [fullName, email, hash],
          );
          userId = ins.rows[0].id;
          isNewAccount = true;
        }

        // Check existing membership
        const existingMembership = await client.query<{ id: string; role: string }>(
          `SELECT id, role FROM memberships
           WHERE user_id = $1 AND organization_id = $2 AND organization_type = 'institute'`,
          [userId, orgId(req)],
        );

        if (existingMembership.rows[0]) {
          await client.query("COMMIT");
          results.push({ row_number: rowNum, full_name: fullName, email, role, batch, outcome: "skipped", reason: "Already a member of this institute" });
          client.release();
          continue;
        }

        // Create membership
        const memRes = await client.query<{ id: string }>(
          `INSERT INTO memberships (user_id, organization_id, organization_type, role, status)
           VALUES ($1, $2, 'institute', $3, 'active')
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [userId, orgId(req), role],
        );

        if (!memRes.rows[0]) {
          await client.query("COMMIT");
          results.push({ row_number: rowNum, full_name: fullName, email, role, batch, outcome: "skipped", reason: "Membership already exists" });
          client.release();
          continue;
        }

        const membershipId = memRes.rows[0].id;

        // Batch enrollment (only for students)
        if (batch && role === "student") {
          const batchInfo = batchMap.get(batch.toLowerCase());
          if (batchInfo) {
            await client.query(
              `INSERT INTO institute_batch_enrollments
                 (batch_id, organization_id, student_membership_id, enrolled_by_user_id, completion_rules_snapshot)
               VALUES ($1, $2, $3, $4, NULLIF($5::jsonb, '[]'::jsonb))
               ON CONFLICT (batch_id, student_membership_id) DO NOTHING`,
              [batchInfo.id, orgId(req), membershipId, req.session.userId, JSON.stringify(batchInfo.completion_rules)],
            );
          }
        }

        await client.query("COMMIT");

        // Queue invitation email (fire-and-forget, after commit)
        let inviteFailed = false;
        try {
          const orgName = await pool.query<{ name: string }>(
            `SELECT name FROM organizations WHERE id = $1`, [orgId(req)],
          );
          const instituteName = orgName.rows[0]?.name ?? "your institute";
          await pool.query(
            `INSERT INTO email_outbox (recipient_email, subject, text_body)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [
              email,
              `You've been added to ${instituteName} on Bellora`,
              `Hi ${fullName},\n\nYou have been added to ${instituteName} as a ${role} on Bellora LMS.\n\n${isNewAccount ? "A temporary account has been created for you. Please sign in and set your password.\n\n" : ""}Sign in at: ${process.env.BELLORA_BASE_URL ?? "http://localhost:3000"}\n\nBest,\nThe Bellora team`,
            ],
          );
        } catch {
          inviteFailed = true;
        }

        results.push({
          row_number: rowNum, full_name: fullName, email, role, batch,
          outcome: "added", reason: inviteFailed ? "Added · Invite failed" : "Added successfully",
          invite_failed: inviteFailed,
        });

        client.release();
      } catch (err) {
        try { await client.query("ROLLBACK"); } catch { /* ignore */ }
        client.release();
        const msg = err instanceof Error ? err.message : "Unknown error";
        results.push({ row_number: rowNum, full_name: fullName, email, role, batch, outcome: "rejected", reason: msg });
      }
    }

    const totals = { added: 0, skipped: 0, rejected: 0 };
    for (const r of results) totals[r.outcome]++;

    res.json({ success: true, results, totals });
  } catch (err) { sendError(err, res, next); }
});

// ── POST /:orgId/bulk-import/resend-invite ──────────────────────────────────

router.post("/:organizationId/bulk-import/resend-invite", async (req, res, next) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, message: "Invalid email" }); return; }

  try {
    await requireAdmin(req.session.userId!, orgId(req));

    const member = await pool.query<{ full_name: string; role: string }>(
      `SELECT u.full_name, m.role
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE lower(u.email) = $1 AND m.organization_id = $2 AND m.organization_type = 'institute'`,
      [parsed.data.email.toLowerCase(), orgId(req)],
    );
    if (!member.rows[0]) throw new ApiError(404, "Member not found");

    const orgName = await pool.query<{ name: string }>(
      `SELECT name FROM organizations WHERE id = $1`, [orgId(req)],
    );
    const instituteName = orgName.rows[0]?.name ?? "your institute";

    await pool.query(
      `INSERT INTO email_outbox (recipient_email, subject, text_body)
       VALUES ($1, $2, $3)`,
      [
        parsed.data.email.toLowerCase(),
        `You've been added to ${instituteName} on Bellora`,
        `Hi ${member.rows[0].full_name},\n\nYou have been added to ${instituteName} as a ${member.rows[0].role} on Bellora LMS.\n\nSign in at: ${process.env.BELLORA_BASE_URL ?? "http://localhost:3000"}\n\nBest,\nThe Bellora team`,
      ],
    );

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── GET /:orgId/bulk-import/template ────────────────────────────────────────

router.get("/:organizationId/bulk-import/template", async (req, res, next) => {
  try {
    await requireAdmin(req.session.userId!, orgId(req));

    const batchRes = await pool.query<{ name: string }>(
      `SELECT name FROM institute_batches WHERE organization_id = $1 ORDER BY name`,
      [orgId(req)],
    );
    const batchNames = batchRes.rows.map((b) => b.name);

    const wb = XLSX.utils.book_new();
    const header = ["Full Name", "Email", "Role", "Batch"];
    const sample = [
      ["Jane Doe", "jane@example.com", "Student", batchNames[0] ?? ""],
      ["John Smith", "john@example.com", "Teacher", ""],
    ];
    const ws = XLSX.utils.aoa_to_sheet([header, ...sample]);
    ws["!cols"] = [{ wch: 24 }, { wch: 30 }, { wch: 12 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, "Users");

    if (batchNames.length) {
      const batchWs = XLSX.utils.aoa_to_sheet([["Available Batches"], ...batchNames.map((n) => [n])]);
      batchWs["!cols"] = [{ wch: 30 }];
      XLSX.utils.book_append_sheet(wb, batchWs, "Batches");
    }

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", "attachment; filename=bellora-import-template.xlsx");
    res.send(buf);
  } catch (err) { sendError(err, res, next); }
});

// ── POST /:orgId/bulk-import/rejected ───────────────────────────────────────

router.post("/:organizationId/bulk-import/rejected", async (req, res, next) => {
  const parsed = z.object({
    rows: z.array(z.object({
      row_number: z.number(),
      full_name: z.string(),
      email: z.string(),
      role: z.string(),
      batch: z.string(),
      reason: z.string(),
    })),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, message: "Invalid data" }); return; }

  try {
    await requireAdmin(req.session.userId!, orgId(req));

    const wb = XLSX.utils.book_new();
    const header = ["Row #", "Full Name", "Email", "Role", "Batch", "Reason"];
    const data = parsed.data.rows.map((r) => [r.row_number, r.full_name, r.email, r.role, r.batch, r.reason]);
    const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
    ws["!cols"] = [{ wch: 8 }, { wch: 24 }, { wch: 30 }, { wch: 12 }, { wch: 20 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws, "Rejected Rows");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", "attachment; filename=bellora-rejected-rows.xlsx");
    res.send(buf);
  } catch (err) { sendError(err, res, next); }
});

export default router;
