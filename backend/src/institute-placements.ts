import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import pg from "pg";
import { pool } from "./db.js";

type PoolClient = pg.PoolClient;

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function sendError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ApiError) res.status(err.status).json({ success: false, message: err.message });
  else next(err);
}

function requireAuth(req: Request): string {
  const userId = req.session?.userId;
  if (!userId) throw new ApiError(401, "Please sign in");
  return userId;
}

const uuidSchema = z.string().uuid();

function parseOrgId(req: Request): string {
  const r = uuidSchema.safeParse(req.params.organizationId);
  if (!r.success) throw new ApiError(400, "Invalid organization ID");
  return r.data;
}

function parseId(val: string | undefined, label: string): string {
  const r = uuidSchema.safeParse(val);
  if (!r.success) throw new ApiError(400, `Invalid ${label}`);
  return r.data;
}

async function getMembership(userId: string, orgId: string) {
  const r = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role FROM memberships m
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.status = 'active'`,
    [userId, orgId],
  );
  return r.rows[0] ?? null;
}

async function requireAdmin(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "institute_admin") throw new ApiError(403, "Institute Admin access required");
  return m.id;
}

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "student") throw new ApiError(403, "Active Institute Student access required");
  return m.id;
}

function validateExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  let url: URL;
  try { url = new URL(trimmed); } catch {
    throw new ApiError(400, "External URL must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(400, "External URL must use http or https");
  }
  return trimmed;
}

// ── Zod schemas ───────────────────────────────────────────────────────────────

const opportunityWriteSchema = z.object({
  opportunity_type: z.enum(["internal_drive", "job", "internship"]),
  company_name: z.string().trim().min(1).max(200),
  job_title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(10000).default(""),
  responsibilities: z.string().trim().max(5000).optional().nullable(),
  required_qualifications: z.string().trim().max(5000).optional().nullable(),
  required_skills: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  experience_requirements: z.string().trim().max(1000).optional().nullable(),
  salary_package: z.string().trim().max(200).optional().nullable(),
  location: z.string().trim().max(300).optional().nullable(),
  work_mode: z.enum(["onsite", "remote", "hybrid"]).optional().nullable(),
  employment_type: z.enum(["full_time", "part_time", "contract", "freelance", "other"]).optional().nullable(),
  audience_type: z.enum(["all", "selected_batches"]).default("all"),
  additional_eligibility: z.string().trim().max(2000).optional().nullable(),
  deadline_at: z.string().datetime({ offset: true }).optional().nullable(),
  drive_date_at: z.string().datetime({ offset: true }).optional().nullable(),
  venue: z.string().trim().max(1000).optional().nullable(),
  selection_rounds: z.string().trim().max(2000).optional().nullable(),
  coordinator_contact: z.string().trim().max(500).optional().nullable(),
  external_url: z.string().trim().max(2000).optional().nullable(),
  internship_duration: z.string().trim().max(200).optional().nullable(),
  target_batch_ids: z.array(z.string().uuid()).max(50).default([]),
});

const statusUpdateSchema = z.object({
  status: z.enum(["shortlisted", "interview_scheduled", "selected", "not_selected"]),
  reason: z.string().trim().max(500).optional().nullable(),
});

// ── Shared: get student audience check ───────────────────────────────────────

async function isStudentInAudience(
  placementId: string,
  membershipId: string,
  orgId: string,
): Promise<boolean> {
  const r = await pool.query<{ audience_type: string }>(
    `SELECT audience_type FROM institute_placements
     WHERE id = $1 AND organization_id = $2 AND status = 'published'`,
    [placementId, orgId],
  );
  if (!r.rows[0]) return false;
  if (r.rows[0].audience_type === "all") return true;

  const batchCheck = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM institute_placement_batches ipb
       JOIN institute_batch_enrollments ie ON ie.batch_id = ipb.batch_id
         AND ie.organization_id = ipb.organization_id
       WHERE ipb.placement_id = $1 AND ie.student_membership_id = $2
     ) AS exists`,
    [placementId, membershipId],
  );
  return batchCheck.rows[0]?.exists ?? false;
}

// ── Notifications helper ──────────────────────────────────────────────────────

async function notifyAudience(
  client: PoolClient,
  placementId: string,
  orgId: string,
  audienceType: string,
  targetBatchIds: string[],
  kind: string,
  title: string,
  message: string,
): Promise<void> {
  if (audienceType === "all") {
    await client.query(
      `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
       SELECT m.organization_id, m.user_id, $1, $2::uuid, $3, $4
       FROM memberships m
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE m.organization_id = $5 AND m.role = 'student'
         AND m.organization_type = 'institute' AND m.status = 'active'
       ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
      [kind, placementId, title, message, orgId],
    );
  } else {
    for (const batchId of targetBatchIds) {
      await client.query(
        `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
         SELECT ie.organization_id, u.id, $1, $2::uuid, $3, $4
         FROM institute_batch_enrollments ie
         JOIN memberships m ON m.id = ie.student_membership_id
           AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'
         JOIN users u ON u.id = m.user_id AND u.status = 'active'
         WHERE ie.organization_id = $5 AND ie.batch_id = $6
         ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
        [kind, placementId, title, message, orgId, batchId],
      );
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// List all opportunities (admin sees all statuses)
router.get("/:organizationId/admin/opportunities", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;
    const statusFilter = String(req.query.status ?? "all");
    const typeFilter = String(req.query.type ?? "all");

    const conditions: string[] = ["ip.organization_id = $1"];
    const params: unknown[] = [orgId];
    let p = 2;

    if (statusFilter !== "all") {
      conditions.push(`ip.status = $${p++}`);
      params.push(statusFilter);
    }
    if (typeFilter !== "all") {
      conditions.push(`ip.opportunity_type = $${p++}`);
      params.push(typeFilter);
    }

    const where = conditions.join(" AND ");

    const [rows, countRow] = await Promise.all([
      pool.query<{
        id: string; opportunity_type: string; status: string;
        company_name: string; job_title: string; audience_type: string;
        deadline_at: string | null; published_at: string | null;
        created_at: string; registration_count: string;
      }>(
        `SELECT ip.id, ip.opportunity_type, ip.status, ip.company_name, ip.job_title,
                ip.audience_type, ip.deadline_at, ip.published_at, ip.created_at,
                (SELECT COUNT(*) FROM institute_placement_registrations ipr
                 WHERE ipr.placement_id = ip.id) AS registration_count
         FROM institute_placements ip
         WHERE ${where}
         ORDER BY ip.created_at DESC
         LIMIT $${p} OFFSET $${p + 1}`,
        [...params, limit, offset],
      ),
      pool.query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM institute_placements ip WHERE ${where}`,
        params,
      ),
    ]);

    const total = parseInt(countRow.rows[0].total, 10);
    res.json({ opportunities: rows.rows, total, pages: Math.ceil(total / limit) });
  } catch (err) { sendError(err, res, next); }
});

// Create opportunity
router.post("/:organizationId/admin/opportunities", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireAdmin(userId, orgId);

    const parsed = opportunityWriteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.errors[0]?.message ?? "Validation error" });
      return;
    }
    const d = parsed.data;

    if (d.external_url) validateExternalUrl(d.external_url);
    if (d.audience_type === "selected_batches" && d.target_batch_ids.length === 0) {
      res.status(400).json({ success: false, message: "Select at least one batch for targeted audience" });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const r = await client.query<{ id: string }>(
        `INSERT INTO institute_placements
           (organization_id, opportunity_type, company_name, job_title, description,
            responsibilities, required_qualifications, required_skills, experience_requirements,
            salary_package, location, work_mode, employment_type, audience_type,
            additional_eligibility, deadline_at, drive_date_at, venue, selection_rounds,
            coordinator_contact, external_url, internship_duration, created_by_membership_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
         RETURNING id`,
        [
          orgId, d.opportunity_type, d.company_name, d.job_title, d.description,
          d.responsibilities ?? null, d.required_qualifications ?? null, d.required_skills,
          d.experience_requirements ?? null, d.salary_package ?? null, d.location ?? null,
          d.work_mode ?? null, d.employment_type ?? null, d.audience_type,
          d.additional_eligibility ?? null, d.deadline_at ?? null,
          d.drive_date_at ?? null, d.venue ?? null, d.selection_rounds ?? null,
          d.coordinator_contact ?? null, d.external_url ?? null,
          d.internship_duration ?? null, membershipId,
        ],
      );

      const placementId = r.rows[0].id;

      if (d.audience_type === "selected_batches" && d.target_batch_ids.length > 0) {
        for (const batchId of d.target_batch_ids) {
          await client.query(
            `INSERT INTO institute_placement_batches (placement_id, batch_id, organization_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [placementId, batchId, orgId],
          );
        }
      }

      await client.query("COMMIT");
      res.status(201).json({ success: true, id: placementId });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// Get single opportunity (admin)
router.get("/:organizationId/admin/opportunities/:placementId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const [oppRow, batchRows] = await Promise.all([
      pool.query(
        `SELECT ip.*, u.full_name AS creator_name
         FROM institute_placements ip
         JOIN memberships m ON m.id = ip.created_by_membership_id
         JOIN users u ON u.id = m.user_id
         WHERE ip.id = $1 AND ip.organization_id = $2`,
        [placementId, orgId],
      ),
      pool.query<{ batch_id: string; batch_name: string; course_name: string }>(
        `SELECT ipb.batch_id, ib.name AS batch_name, ic.title AS course_name
         FROM institute_placement_batches ipb
         JOIN institute_batches ib ON ib.id = ipb.batch_id
         JOIN institute_courses ic ON ic.id = ib.course_id
         WHERE ipb.placement_id = $1`,
        [placementId],
      ),
    ]);

    if (!oppRow.rows[0]) {
      res.status(404).json({ success: false, message: "Opportunity not found" });
      return;
    }

    res.json({ opportunity: oppRow.rows[0], target_batches: batchRows.rows });
  } catch (err) { sendError(err, res, next); }
});

// Update opportunity (draft or closed state)
router.patch("/:organizationId/admin/opportunities/:placementId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const existing = await pool.query<{ status: string }>(
      `SELECT status FROM institute_placements WHERE id = $1 AND organization_id = $2`,
      [placementId, orgId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Opportunity not found");
    if (existing.rows[0].status === "archived") throw new ApiError(400, "Archived opportunities cannot be edited");

    const parsed = opportunityWriteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.errors[0]?.message ?? "Validation error" });
      return;
    }
    const d = parsed.data;

    if (d.external_url) validateExternalUrl(d.external_url);
    if (d.audience_type === "selected_batches" && d.target_batch_ids.length === 0) {
      res.status(400).json({ success: false, message: "Select at least one batch for targeted audience" });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await client.query(
        `UPDATE institute_placements SET
           company_name=$1, job_title=$2, description=$3, responsibilities=$4,
           required_qualifications=$5, required_skills=$6, experience_requirements=$7,
           salary_package=$8, location=$9, work_mode=$10, employment_type=$11,
           audience_type=$12, additional_eligibility=$13, deadline_at=$14,
           drive_date_at=$15, venue=$16, selection_rounds=$17, coordinator_contact=$18,
           external_url=$19, internship_duration=$20, updated_at=now()
         WHERE id=$21 AND organization_id=$22`,
        [
          d.company_name, d.job_title, d.description, d.responsibilities ?? null,
          d.required_qualifications ?? null, d.required_skills, d.experience_requirements ?? null,
          d.salary_package ?? null, d.location ?? null, d.work_mode ?? null,
          d.employment_type ?? null, d.audience_type, d.additional_eligibility ?? null,
          d.deadline_at ?? null, d.drive_date_at ?? null, d.venue ?? null,
          d.selection_rounds ?? null, d.coordinator_contact ?? null,
          d.external_url ?? null, d.internship_duration ?? null,
          placementId, orgId,
        ],
      );

      await client.query(`DELETE FROM institute_placement_batches WHERE placement_id = $1`, [placementId]);

      if (d.audience_type === "selected_batches" && d.target_batch_ids.length > 0) {
        for (const batchId of d.target_batch_ids) {
          await client.query(
            `INSERT INTO institute_placement_batches (placement_id, batch_id, organization_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [placementId, batchId, orgId],
          );
        }
      }

      // Notify registrants if internal drive schedule changed
      const wasPublished = existing.rows[0].status === "published";
      if (wasPublished && d.opportunity_type === "internal_drive") {
        const changed = await client.query<{ drive_date_at: string | null; venue: string | null }>(
          `SELECT drive_date_at, venue FROM institute_placements WHERE id = $1`,
          [placementId],
        );
        if (changed.rows[0]) {
          await client.query(
            `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
             SELECT ipr.organization_id, m.user_id, 'institute_placement_schedule_change', $1::uuid,
                    'Drive schedule updated', 'The schedule or venue for a placement drive you registered for has been updated. Please check the latest details.'
             FROM institute_placement_registrations ipr
             JOIN memberships m ON m.id = ipr.student_membership_id AND m.status = 'active'
             JOIN users u ON u.id = m.user_id AND u.status = 'active'
             WHERE ipr.placement_id = $1
             ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
            [placementId],
          );
        }
      }

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { client.release(); }

    void membershipId;
  } catch (err) { sendError(err, res, next); }
});

// Publish opportunity
router.post("/:organizationId/admin/opportunities/:placementId/publish", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const existing = await pool.query<{
      status: string; opportunity_type: string; external_url: string | null;
      deadline_at: string | null; audience_type: string;
    }>(
      `SELECT status, opportunity_type, external_url, deadline_at, audience_type
       FROM institute_placements WHERE id = $1 AND organization_id = $2`,
      [placementId, orgId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Opportunity not found");
    const opp = existing.rows[0];
    if (opp.status === "published") throw new ApiError(400, "Already published");
    if (opp.status === "archived") throw new ApiError(400, "Archived opportunities cannot be published");
    if ((opp.opportunity_type === "job" || opp.opportunity_type === "internship") && !opp.external_url) {
      throw new ApiError(400, "External URL is required before publishing Jobs and Internships");
    }
    if (opp.deadline_at && new Date(opp.deadline_at) < new Date()) {
      throw new ApiError(400, "Registration deadline is in the past. Update it before publishing");
    }

    const batchRows = await pool.query<{ batch_id: string }>(
      `SELECT batch_id FROM institute_placement_batches WHERE placement_id = $1`,
      [placementId],
    );

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await client.query(
        `UPDATE institute_placements SET status = 'published', published_at = now(), updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [placementId, orgId],
      );

      const targetBatchIds = batchRows.rows.map((r) => r.batch_id);
      const companyRow = await client.query<{ company_name: string; job_title: string }>(
        `SELECT company_name, job_title FROM institute_placements WHERE id = $1`,
        [placementId],
      );
      const { company_name, job_title } = companyRow.rows[0];

      await notifyAudience(
        client, placementId, orgId, opp.audience_type, targetBatchIds,
        "institute_placement_published",
        `New opportunity: ${job_title} at ${company_name}`,
        `A new opportunity has been posted. Check the Jobs & Placements section for details.`,
      );

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// Close opportunity
router.post("/:organizationId/admin/opportunities/:placementId/close", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const r = await pool.query<{ status: string }>(
      `UPDATE institute_placements SET status = 'closed', updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND status IN ('draft','published')
       RETURNING status`,
      [placementId, orgId],
    );
    if (!r.rows[0]) throw new ApiError(404, "Opportunity not found or cannot be closed");
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// Archive opportunity
router.post("/:organizationId/admin/opportunities/:placementId/archive", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const r = await pool.query<{ status: string }>(
      `UPDATE institute_placements SET status = 'archived', updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND status != 'archived'
       RETURNING status`,
      [placementId, orgId],
    );
    if (!r.rows[0]) throw new ApiError(404, "Opportunity not found");
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// List registrations for an internal drive
router.get("/:organizationId/admin/opportunities/:placementId/registrations", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 25;
    const offset = (page - 1) * limit;

    const [rows, countRow] = await Promise.all([
      pool.query(
        `SELECT ipr.id, ipr.status, ipr.registered_at, ipr.updated_at,
                u.full_name AS student_name, u.email AS student_email,
                ipr.student_membership_id
         FROM institute_placement_registrations ipr
         JOIN memberships m ON m.id = ipr.student_membership_id
         JOIN users u ON u.id = m.user_id
         WHERE ipr.placement_id = $1 AND ipr.organization_id = $2
         ORDER BY ipr.registered_at ASC
         LIMIT $3 OFFSET $4`,
        [placementId, orgId, limit, offset],
      ),
      pool.query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM institute_placement_registrations
         WHERE placement_id = $1 AND organization_id = $2`,
        [placementId, orgId],
      ),
    ]);

    const total = parseInt(countRow.rows[0].total, 10);
    res.json({ registrations: rows.rows, total, pages: Math.ceil(total / limit) });
  } catch (err) { sendError(err, res, next); }
});

// Update a registration's status
router.patch("/:organizationId/admin/registrations/:registrationId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const adminMembershipId = await requireAdmin(userId, orgId);
    const registrationId = parseId(req.params.registrationId, "registration ID");

    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.errors[0]?.message ?? "Validation error" });
      return;
    }
    const { status: newStatus, reason } = parsed.data;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query<{
        status: string; placement_id: string; student_membership_id: string;
        organization_id: string; job_title: string; company_name: string;
      }>(
        `SELECT ipr.status, ipr.placement_id, ipr.student_membership_id, ipr.organization_id,
                ip.job_title, ip.company_name
         FROM institute_placement_registrations ipr
         JOIN institute_placements ip ON ip.id = ipr.placement_id
         WHERE ipr.id = $1 AND ipr.organization_id = $2 FOR UPDATE`,
        [registrationId, orgId],
      );
      if (!existing.rows[0]) throw new ApiError(404, "Registration not found");

      const reg = existing.rows[0];
      const fromStatus = reg.status;

      await client.query(
        `UPDATE institute_placement_registrations
         SET status = $1, updated_at = now() WHERE id = $2`,
        [newStatus, registrationId],
      );

      await client.query(
        `INSERT INTO institute_placement_reg_history
           (registration_id, organization_id, from_status, to_status, changed_by_membership_id, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [registrationId, orgId, fromStatus, newStatus, adminMembershipId, reason ?? null],
      );

      const statusLabels: Record<string, string> = {
        shortlisted: "Shortlisted",
        interview_scheduled: "Interview Scheduled",
        selected: "Selected",
        not_selected: "Not Selected",
      };
      const statusLabel = statusLabels[newStatus] ?? newStatus;

      await client.query(
        `INSERT INTO notifications (organization_id, recipient_user_id, kind, subject_id, title, message)
         SELECT m.organization_id, m.user_id, 'institute_placement_status', $1::uuid,
                'Your placement status has been updated',
                $2
         FROM memberships m WHERE m.id = $3 AND m.status = 'active'
         ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
        [
          reg.placement_id,
          `Your status for ${reg.job_title} at ${reg.company_name} has been updated to: ${statusLabel}.`,
          reg.student_membership_id,
        ],
      );

      await client.query("COMMIT");
      res.json({ success: true, from_status: fromStatus, to_status: newStatus });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { client.release(); }
  } catch (err) { sendError(err, res, next); }
});

// Export registrations as CSV
router.get("/:organizationId/admin/opportunities/:placementId/export", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const oppRow = await pool.query<{ job_title: string; company_name: string }>(
      `SELECT job_title, company_name FROM institute_placements
       WHERE id = $1 AND organization_id = $2`,
      [placementId, orgId],
    );
    if (!oppRow.rows[0]) throw new ApiError(404, "Opportunity not found");

    const rows = await pool.query<{
      student_name: string; student_email: string; status: string;
      registered_at: string; updated_at: string;
    }>(
      `SELECT u.full_name AS student_name, u.email AS student_email,
              ipr.status, ipr.registered_at, ipr.updated_at
       FROM institute_placement_registrations ipr
       JOIN memberships m ON m.id = ipr.student_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE ipr.placement_id = $1 AND ipr.organization_id = $2
       ORDER BY ipr.registered_at ASC`,
      [placementId, orgId],
    );

    const { job_title, company_name } = oppRow.rows[0];
    const filename = `registrations-${company_name.replace(/[^a-z0-9]/gi, "_")}-${job_title.replace(/[^a-z0-9]/gi, "_")}.csv`;
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    const escape = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    res.write("Name,Email,Status,Registered At,Last Updated\n");
    for (const row of rows.rows) {
      res.write(
        [
          escape(row.student_name),
          escape(row.student_email),
          escape(row.status),
          escape(new Date(row.registered_at).toISOString()),
          escape(new Date(row.updated_at).toISOString()),
        ].join(",") + "\n",
      );
    }
    res.end();
  } catch (err) { sendError(err, res, next); }
});

// Get available batches for targeting
router.get("/:organizationId/admin/batches", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const rows = await pool.query(
      `SELECT ib.id, ib.name, ic.title AS course_name
       FROM institute_batches ib
       JOIN institute_courses ic ON ic.id = ib.course_id
       WHERE ib.organization_id = $1
       ORDER BY ic.title ASC, ib.name ASC`,
      [orgId],
    );
    res.json({ batches: rows.rows });
  } catch (err) { sendError(err, res, next); }
});

// Get registration history for a registration
router.get("/:organizationId/admin/registrations/:registrationId/history", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const registrationId = parseId(req.params.registrationId, "registration ID");

    const rows = await pool.query(
      `SELECT h.from_status, h.to_status, h.reason, h.changed_at,
              u.full_name AS changed_by_name
       FROM institute_placement_reg_history h
       JOIN memberships m ON m.id = h.changed_by_membership_id
       JOIN users u ON u.id = m.user_id
       WHERE h.registration_id = $1 AND h.organization_id = $2
       ORDER BY h.changed_at ASC`,
      [registrationId, orgId],
    );
    res.json({ history: rows.rows });
  } catch (err) { sendError(err, res, next); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// STUDENT ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// List published opportunities visible to this student
router.get("/:organizationId/student/opportunities", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const tab = String(req.query.tab ?? "placements");
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const workMode = String(req.query.work_mode ?? "all");
    const sortBy = String(req.query.sort ?? "newest");
    const savedOnly = req.query.saved_only === "true";
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;

    const typeMap: Record<string, string> = {
      placements: "internal_drive",
      jobs: "job",
      internships: "internship",
    };
    const oppType = typeMap[tab] ?? "internal_drive";

    const rows = await pool.query<{
      id: string; opportunity_type: string; company_name: string; job_title: string;
      location: string | null; work_mode: string | null; required_skills: string[];
      deadline_at: string | null; status: string; salary_package: string | null;
      published_at: string | null; is_saved: boolean; is_applied: boolean;
      my_registration_status: string | null;
    }>(
      `SELECT ip.id, ip.opportunity_type, ip.company_name, ip.job_title,
              ip.location, ip.work_mode, ip.required_skills, ip.deadline_at,
              ip.status, ip.salary_package, ip.published_at,
              EXISTS(SELECT 1 FROM institute_placement_saved ips
                     WHERE ips.placement_id = ip.id AND ips.student_membership_id = $2) AS is_saved,
              EXISTS(SELECT 1 FROM institute_placement_external_activity ipea
                     WHERE ipea.placement_id = ip.id AND ipea.student_membership_id = $2) AS is_applied,
              (SELECT ipr.status FROM institute_placement_registrations ipr
               WHERE ipr.placement_id = ip.id AND ipr.student_membership_id = $2) AS my_registration_status
       FROM institute_placements ip
       WHERE ip.organization_id = $1
         AND ip.status = 'published'
         AND ip.opportunity_type = $3
         AND (
           ip.audience_type = 'all'
           OR EXISTS (
             SELECT 1 FROM institute_placement_batches ipb
             JOIN institute_batch_enrollments ie ON ie.batch_id = ipb.batch_id
               AND ie.organization_id = ipb.organization_id
             WHERE ipb.placement_id = ip.id AND ie.student_membership_id = $2
           )
         )
         AND ($4 = '' OR lower(ip.company_name) LIKE $5 OR lower(ip.job_title) LIKE $5)
         AND ($6 = 'all' OR ip.work_mode = $6)
         AND (NOT $7 OR EXISTS(
           SELECT 1 FROM institute_placement_saved ips2
           WHERE ips2.placement_id = ip.id AND ips2.student_membership_id = $2
         ))
       ORDER BY ${sortBy === "deadline" ? "ip.deadline_at ASC NULLS LAST, ip.published_at DESC" : "ip.published_at DESC"}
       LIMIT $8 OFFSET $9`,
      [orgId, membershipId, oppType, search, `%${search}%`, workMode, savedOnly, limit, offset],
    );

    const countRow = await pool.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM institute_placements ip
       WHERE ip.organization_id = $1 AND ip.status = 'published' AND ip.opportunity_type = $3
         AND (ip.audience_type = 'all' OR EXISTS (
           SELECT 1 FROM institute_placement_batches ipb
           JOIN institute_batch_enrollments ie ON ie.batch_id = ipb.batch_id
             AND ie.organization_id = ipb.organization_id
           WHERE ipb.placement_id = ip.id AND ie.student_membership_id = $2
         ))
         AND ($4 = '' OR lower(ip.company_name) LIKE $5 OR lower(ip.job_title) LIKE $5)
         AND ($6 = 'all' OR ip.work_mode = $6)
         AND (NOT $7 OR EXISTS(
           SELECT 1 FROM institute_placement_saved ips2
           WHERE ips2.placement_id = ip.id AND ips2.student_membership_id = $2
         ))`,
      [orgId, membershipId, oppType, search, `%${search}%`, workMode, savedOnly],
    );

    const total = parseInt(countRow.rows[0].total, 10);
    res.json({ opportunities: rows.rows, total, pages: Math.ceil(total / limit) });
  } catch (err) { sendError(err, res, next); }
});

// Get single opportunity (student)
router.get("/:organizationId/student/opportunities/:placementId", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const inAudience = await isStudentInAudience(placementId, membershipId, orgId);
    if (!inAudience) throw new ApiError(404, "Opportunity not found");

    const [oppRow, savedRow, appliedRow, regRow] = await Promise.all([
      pool.query(
        `SELECT id, opportunity_type, company_name, job_title, description,
                responsibilities, required_qualifications, required_skills,
                experience_requirements, salary_package, location, work_mode,
                employment_type, audience_type, additional_eligibility,
                deadline_at, drive_date_at, venue, selection_rounds,
                coordinator_contact, external_url, internship_duration,
                status, published_at
         FROM institute_placements WHERE id = $1 AND organization_id = $2`,
        [placementId, orgId],
      ),
      pool.query<{ saved_at: string }>(
        `SELECT saved_at FROM institute_placement_saved
         WHERE placement_id = $1 AND student_membership_id = $2`,
        [placementId, membershipId],
      ),
      pool.query<{ applied_at: string }>(
        `SELECT applied_at FROM institute_placement_external_activity
         WHERE placement_id = $1 AND student_membership_id = $2`,
        [placementId, membershipId],
      ),
      pool.query<{ id: string; status: string; registered_at: string }>(
        `SELECT id, status, registered_at FROM institute_placement_registrations
         WHERE placement_id = $1 AND student_membership_id = $2`,
        [placementId, membershipId],
      ),
    ]);

    if (!oppRow.rows[0]) throw new ApiError(404, "Opportunity not found");

    res.json({
      opportunity: oppRow.rows[0],
      is_saved: !!savedRow.rows[0],
      is_applied: !!appliedRow.rows[0],
      my_registration: regRow.rows[0] ?? null,
    });
  } catch (err) { sendError(err, res, next); }
});

// Register for internal drive
router.post("/:organizationId/student/opportunities/:placementId/register", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const inAudience = await isStudentInAudience(placementId, membershipId, orgId);
    if (!inAudience) throw new ApiError(404, "Opportunity not found");

    const opp = await pool.query<{
      opportunity_type: string; status: string; deadline_at: string | null;
    }>(
      `SELECT opportunity_type, status, deadline_at
       FROM institute_placements WHERE id = $1 AND organization_id = $2`,
      [placementId, orgId],
    );
    if (!opp.rows[0]) throw new ApiError(404, "Opportunity not found");
    if (opp.rows[0].opportunity_type !== "internal_drive") {
      throw new ApiError(400, "Registration is only available for Institute Placement Drives");
    }
    if (opp.rows[0].status !== "published") {
      throw new ApiError(400, "This drive is no longer accepting registrations");
    }
    if (opp.rows[0].deadline_at && new Date(opp.rows[0].deadline_at) < new Date()) {
      throw new ApiError(400, "The registration deadline for this drive has passed");
    }

    const r = await pool.query<{ id: string; status: string; registered_at: string }>(
      `INSERT INTO institute_placement_registrations
         (placement_id, organization_id, student_membership_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (placement_id, student_membership_id) DO NOTHING
       RETURNING id, status, registered_at`,
      [placementId, orgId, membershipId],
    );

    if (!r.rows[0]) {
      throw new ApiError(409, "You are already registered for this drive");
    }

    res.status(201).json({ success: true, registration: r.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// Get own registration (and history)
router.get("/:organizationId/student/opportunities/:placementId/my-registration", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const [regRow, historyRows] = await Promise.all([
      pool.query<{ id: string; status: string; registered_at: string; updated_at: string }>(
        `SELECT id, status, registered_at, updated_at
         FROM institute_placement_registrations
         WHERE placement_id = $1 AND student_membership_id = $2`,
        [placementId, membershipId],
      ),
      pool.query(
        `SELECT h.from_status, h.to_status, h.changed_at, h.reason
         FROM institute_placement_reg_history h
         JOIN institute_placement_registrations ipr ON ipr.id = h.registration_id
         WHERE ipr.placement_id = $1 AND ipr.student_membership_id = $2
         ORDER BY h.changed_at ASC`,
        [placementId, membershipId],
      ),
    ]);

    if (!regRow.rows[0]) {
      res.status(404).json({ success: false, message: "No registration found" });
      return;
    }

    res.json({ registration: regRow.rows[0], history: historyRows.rows });
  } catch (err) { sendError(err, res, next); }
});

// Save opportunity
router.post("/:organizationId/student/opportunities/:placementId/save", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const inAudience = await isStudentInAudience(placementId, membershipId, orgId);
    if (!inAudience) throw new ApiError(404, "Opportunity not found");

    await pool.query(
      `INSERT INTO institute_placement_saved (placement_id, student_membership_id, organization_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [placementId, membershipId, orgId],
    );
    res.json({ success: true, saved: true });
  } catch (err) { sendError(err, res, next); }
});

// Unsave opportunity
router.delete("/:organizationId/student/opportunities/:placementId/save", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    await pool.query(
      `DELETE FROM institute_placement_saved
       WHERE placement_id = $1 AND student_membership_id = $2`,
      [placementId, membershipId],
    );
    res.json({ success: true, saved: false });
  } catch (err) { sendError(err, res, next); }
});

// Mark as applied (external only)
router.post("/:organizationId/student/opportunities/:placementId/mark-applied", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const inAudience = await isStudentInAudience(placementId, membershipId, orgId);
    if (!inAudience) throw new ApiError(404, "Opportunity not found");

    const opp = await pool.query<{ opportunity_type: string }>(
      `SELECT opportunity_type FROM institute_placements WHERE id = $1`,
      [placementId],
    );
    if (opp.rows[0]?.opportunity_type === "internal_drive") {
      throw new ApiError(400, "Use the registration flow for Institute Placement Drives");
    }

    await pool.query(
      `INSERT INTO institute_placement_external_activity
         (placement_id, student_membership_id, organization_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [placementId, membershipId, orgId],
    );
    res.json({ success: true, applied: true });
  } catch (err) { sendError(err, res, next); }
});

// Undo mark as applied
router.delete("/:organizationId/student/opportunities/:placementId/mark-applied", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    await pool.query(
      `DELETE FROM institute_placement_external_activity
       WHERE placement_id = $1 AND student_membership_id = $2`,
      [placementId, membershipId],
    );
    res.json({ success: true, applied: false });
  } catch (err) { sendError(err, res, next); }
});

// My activity (registrations + external applications)
router.get("/:organizationId/student/my-activity", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    const membershipId = await requireStudent(userId, orgId);

    const [regRows, extRows] = await Promise.all([
      pool.query(
        `SELECT ipr.id AS registration_id, ipr.status, ipr.registered_at,
                ip.company_name, ip.job_title, ip.drive_date_at, ip.deadline_at,
                ip.status AS drive_status, ip.id AS placement_id
         FROM institute_placement_registrations ipr
         JOIN institute_placements ip ON ip.id = ipr.placement_id
         WHERE ipr.student_membership_id = $1 AND ipr.organization_id = $2
         ORDER BY ipr.registered_at DESC`,
        [membershipId, orgId],
      ),
      pool.query(
        `SELECT ipea.applied_at, ip.company_name, ip.job_title, ip.opportunity_type,
                ip.deadline_at, ip.status AS listing_status, ip.id AS placement_id
         FROM institute_placement_external_activity ipea
         JOIN institute_placements ip ON ip.id = ipea.placement_id
         WHERE ipea.student_membership_id = $1 AND ipea.organization_id = $2
         ORDER BY ipea.applied_at DESC`,
        [membershipId, orgId],
      ),
    ]);

    res.json({ registrations: regRows.rows, external_activity: extRows.rows });
  } catch (err) { sendError(err, res, next); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// IMPORT CONFIG + REVIEW QUEUE ROUTES (admin only)
// ═══════════════════════════════════════════════════════════════════════════════

import { triggerOrgSync } from "./institute-placements-sync.js";

// GET import config
router.get("/:organizationId/admin/import-config", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const r = await pool.query(
      `SELECT provider, enabled, auto_publish, keywords, locations, experience_levels,
              sync_types, sync_interval_minutes, last_sync_started_at,
              last_sync_succeeded_at, next_sync_at
       FROM public.institute_placement_sync_config
       WHERE organization_id = $1`,
      [orgId],
    );

    res.json({ config: r.rows[0] ?? null });
  } catch (err) { sendError(err, res, next); }
});

// PUT import config (upsert)
router.put("/:organizationId/admin/import-config", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const schema = z.object({
      provider: z.string().nullable().optional(),
      enabled: z.boolean().optional(),
      auto_publish: z.boolean().optional(),
      keywords: z.array(z.string()).optional(),
      locations: z.array(z.string()).optional(),
      experience_levels: z.array(z.string()).optional(),
      sync_types: z.array(z.string()).optional(),
      sync_interval_minutes: z.number().int().min(15).optional(),
    }).strict();

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);
    const d = parsed.data;

    await pool.query(
      `INSERT INTO public.institute_placement_sync_config
         (organization_id, provider, enabled, auto_publish, keywords, locations,
          experience_levels, sync_types, sync_interval_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (organization_id) DO UPDATE SET
         provider              = COALESCE($2, institute_placement_sync_config.provider),
         enabled               = COALESCE($3, institute_placement_sync_config.enabled),
         auto_publish          = COALESCE($4, institute_placement_sync_config.auto_publish),
         keywords              = COALESCE($5, institute_placement_sync_config.keywords),
         locations             = COALESCE($6, institute_placement_sync_config.locations),
         experience_levels     = COALESCE($7, institute_placement_sync_config.experience_levels),
         sync_types            = COALESCE($8, institute_placement_sync_config.sync_types),
         sync_interval_minutes = COALESCE($9, institute_placement_sync_config.sync_interval_minutes),
         updated_at            = now()`,
      [
        orgId,
        d.provider ?? null,
        d.enabled ?? null,
        d.auto_publish ?? null,
        d.keywords ?? null,
        d.locations ?? null,
        d.experience_levels ?? null,
        d.sync_types ?? null,
        d.sync_interval_minutes ?? null,
      ],
    );

    const updated = await pool.query(
      `SELECT provider, enabled, auto_publish, keywords, locations, experience_levels,
              sync_types, sync_interval_minutes, last_sync_started_at,
              last_sync_succeeded_at, next_sync_at
       FROM public.institute_placement_sync_config
       WHERE organization_id = $1`,
      [orgId],
    );
    res.json({ config: updated.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// POST sync-now (manual trigger)
router.post("/:organizationId/admin/import-config/sync-now", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const { runId } = await triggerOrgSync(orgId, "admin");
    res.json({ success: true, runId });
  } catch (err) { sendError(err, res, next); }
});

// GET sync history
router.get("/:organizationId/admin/import-config/sync-history", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;

    const [rows, countRow] = await Promise.all([
      pool.query(
        `SELECT id, provider, started_at, finished_at, status, triggered_by,
                fetched, imported, updated_count, skipped, failed_count, error_message
         FROM public.institute_placement_sync_runs
         WHERE organization_id = $1
         ORDER BY started_at DESC
         LIMIT $2 OFFSET $3`,
        [orgId, limit, offset],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM public.institute_placement_sync_runs
         WHERE organization_id = $1`,
        [orgId],
      ),
    ]);

    res.json({ runs: rows.rows, total: countRow.rows[0].total, page });
  } catch (err) { sendError(err, res, next); }
});

// GET pending review queue
router.get("/:organizationId/admin/import-review", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);

    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = 25;
    const offset = (page - 1) * limit;

    const [rows, countRow] = await Promise.all([
      pool.query(
        `SELECT id, opportunity_type, status, company_name, job_title, description,
                location, work_mode, employment_type, required_skills, external_url,
                import_source, import_external_id, import_source_url,
                import_first_seen_at, import_last_synced_at, import_review_status,
                import_admin_notes, created_at
         FROM public.institute_placements
         WHERE organization_id = $1
           AND import_source IS NOT NULL
           AND import_review_status = 'pending_review'
         ORDER BY import_first_seen_at DESC
         LIMIT $2 OFFSET $3`,
        [orgId, limit, offset],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM public.institute_placements
         WHERE organization_id = $1
           AND import_source IS NOT NULL
           AND import_review_status = 'pending_review'`,
        [orgId],
      ),
    ]);

    res.json({ listings: rows.rows, total: countRow.rows[0].total, page });
  } catch (err) { sendError(err, res, next); }
});

// PATCH approve an imported listing
router.patch("/:organizationId/admin/import-review/:placementId/approve", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const schema = z.object({ admin_notes: z.string().optional() }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);

    const r = await pool.query(
      `UPDATE public.institute_placements
       SET import_review_status = 'approved',
           import_admin_notes   = COALESCE($1, import_admin_notes),
           status               = 'published',
           published_at         = COALESCE(published_at, now()),
           updated_at           = now()
       WHERE id = $2 AND organization_id = $3
         AND import_source IS NOT NULL
         AND import_review_status = 'pending_review'
       RETURNING id`,
      [parsed.data.admin_notes ?? null, placementId, orgId],
    );
    if (!r.rows[0]) throw new ApiError(404, "Listing not found or not pending review");
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// PATCH hide an imported listing (never resurfaces from sync)
router.patch("/:organizationId/admin/import-review/:placementId/hide", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId = parseOrgId(req);
    await requireAdmin(userId, orgId);
    const placementId = parseId(req.params.placementId, "placement ID");

    const schema = z.object({ admin_notes: z.string().optional() }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);

    const r = await pool.query(
      `UPDATE public.institute_placements
       SET import_review_status = 'hidden',
           import_admin_notes   = COALESCE($1, import_admin_notes),
           updated_at           = now()
       WHERE id = $2 AND organization_id = $3
         AND import_source IS NOT NULL
       RETURNING id`,
      [parsed.data.admin_notes ?? null, placementId, orgId],
    );
    if (!r.rows[0]) throw new ApiError(404, "Listing not found");
    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

export default router;
