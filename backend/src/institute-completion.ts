import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import {
  evaluateAndIssueCompletion,
  type CompletionRule,
} from "./institute-completion-service.js";

const router = Router();
const uuid = z.string().uuid();
const ruleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("chapter"), id: uuid }).strict(),
  z.object({ type: z.literal("assignment"), id: uuid, minimumScore: z.number().min(0).max(1_000_000) }).strict(),
  z.object({ type: z.literal("assessment"), id: uuid }).strict(),
]);
const rulesSchema = z.array(ruleSchema).min(1).max(100).refine(
  (rules) => new Set(rules.map((rule) => `${rule.type}:${rule.id}`)).size === rules.length,
  "Completion requirements must not contain duplicates",
);

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  next();
});

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function orgId(req: Request) {
  return String(req.params.organizationId);
}

function sendError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
  } else if (error instanceof z.ZodError) {
    res.status(400).json({ success: false, message: error.issues[0]?.message ?? "Invalid request" });
  } else {
    next(error);
  }
}

async function membership(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
) {
  const result = await client.query<{ id: string; role: string }>(
    `SELECT m.id,m.role
     FROM memberships m
     JOIN users u ON u.id=m.user_id AND u.status='active'
     JOIN organizations o ON o.id=m.organization_id
       AND o.type='institute' AND o.status='active'
     WHERE m.user_id=$1 AND m.organization_id=$2
       AND m.organization_type='institute' AND m.status='active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active Institute membership is required");
  return result.rows[0];
}

async function studentEnrollment(
  client: Pick<PoolClient, "query">,
  userId: string,
  organizationId: string,
  batchId: string,
) {
  const member = await membership(client, userId, organizationId);
  if (member.role !== "student") throw new ApiError(403, "Active Institute Student access is required");
  const enrollment = await client.query(
    `SELECT 1 FROM institute_batch_enrollments e
     JOIN institute_batches b ON b.id=e.batch_id AND b.organization_id=e.organization_id
     WHERE e.organization_id=$1 AND e.batch_id=$2 AND e.student_membership_id=$3`,
    [organizationId, batchId, member.id],
  );
  if (!enrollment.rowCount) throw new ApiError(403, "Active Student enrollment in this batch is required");
  return member;
}

router.get("/:organizationId/batches/:batchId/requirements", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(orgId(req));
    const batchId = uuid.parse(req.params.batchId);
    const actor = await membership(pool, req.session.userId!, organizationId);
    if (actor.role !== "institute_admin") throw new ApiError(403, "Active Institute Admin access is required");
    const batch = await pool.query<{ completion_rules: CompletionRule[] }>(
      `SELECT completion_rules FROM institute_batches
       WHERE id=$1 AND organization_id=$2`,
      [batchId, organizationId],
    );
    if (!batch.rows[0]) throw new ApiError(404, "Batch not found in this institute");
    const [chapters, assignments, assessments] = await Promise.all([
      pool.query(`SELECT id,title FROM institute_chapters
        WHERE batch_id=$1 AND organization_id=$2 AND status='published'
        ORDER BY position,title`, [batchId, organizationId]),
      pool.query(`SELECT id,title FROM institute_assignments
        WHERE batch_id=$1 AND organization_id=$2 AND status='published'
        ORDER BY title`, [batchId, organizationId]),
      pool.query(`SELECT id,title FROM institute_quizzes
        WHERE batch_id=$1 AND organization_id=$2 AND status='published'
        ORDER BY title`, [batchId, organizationId]),
    ]);
    res.json({
      success: true,
      rules: batch.rows[0].completion_rules,
      chapters: chapters.rows,
      assignments: assignments.rows,
      assessments: assessments.rows,
    });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.put("/:organizationId/batches/:batchId/requirements", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const organizationId = uuid.parse(orgId(req));
    const batchId = uuid.parse(req.params.batchId);
    const rules = rulesSchema.parse(req.body.rules) as CompletionRule[];
    await client.query("BEGIN");
    const actor = await membership(client, req.session.userId!, organizationId);
    if (actor.role !== "institute_admin") throw new ApiError(403, "Active Institute Admin access is required");
    const batch = await client.query(
      `SELECT id FROM institute_batches
       WHERE id=$1 AND organization_id=$2 FOR UPDATE`,
      [batchId, organizationId],
    );
    if (!batch.rowCount) throw new ApiError(404, "Batch not found in this institute");

    for (const rule of rules) {
      let exists;
      if (rule.type === "chapter") {
        exists = await client.query(
          `SELECT 1 FROM institute_chapters c
           WHERE c.id=$1 AND c.batch_id=$2 AND c.organization_id=$3
             AND c.status='published'
             AND EXISTS (SELECT 1 FROM institute_chapter_materials m
               WHERE m.chapter_id=c.id AND m.batch_id=c.batch_id
                 AND m.organization_id=c.organization_id)`,
          [rule.id, batchId, organizationId],
        );
      } else if (rule.type === "assignment") {
        exists = await client.query(
          `SELECT 1 FROM institute_assignments
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3 AND status='published'`,
          [rule.id, batchId, organizationId],
        );
      } else {
        exists = await client.query(
          `SELECT 1 FROM institute_quizzes
           WHERE id=$1 AND batch_id=$2 AND organization_id=$3 AND status='published'`,
          [rule.id, batchId, organizationId],
        );
      }
      if (!exists.rowCount) throw new ApiError(400, `A selected ${rule.type} is not published in this batch`);
    }

    await client.query(
      `UPDATE institute_batches SET completion_rules=$1::jsonb
       WHERE id=$2 AND organization_id=$3`,
      [JSON.stringify(rules), batchId, organizationId],
    );
    await client.query(
      `UPDATE institute_batch_enrollments e
       SET completion_rules_snapshot=b.completion_rules
       FROM institute_batches b
       WHERE e.batch_id=b.id AND e.organization_id=b.organization_id
         AND e.batch_id=$1 AND e.organization_id=$2
         AND e.completion_rules_snapshot IS NULL`,
      [batchId, organizationId],
    );
    await client.query("COMMIT");
    res.json({ success: true, rules });
  } catch (error) {
    await client.query("ROLLBACK");
    sendError(error, res, next);
  } finally {
    client.release();
  }
});

router.get("/:organizationId/batches/:batchId/completion", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const organizationId = uuid.parse(orgId(req));
    const batchId = uuid.parse(req.params.batchId);
    await client.query("BEGIN");
    const student = await studentEnrollment(client, req.session.userId!, organizationId, batchId);
    const evaluation = await evaluateAndIssueCompletion(client, organizationId, batchId, student.id);
    await client.query("COMMIT");
    res.json({ success: true, ...evaluation });
  } catch (error) {
    await client.query("ROLLBACK");
    sendError(error, res, next);
  } finally {
    client.release();
  }
});

router.get("/:organizationId/certificates", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(orgId(req));
    const student = await membership(pool, req.session.userId!, organizationId);
    if (student.role !== "student") throw new ApiError(403, "Active Institute Student access is required");
    const result = await pool.query(
      `SELECT cert.id,cert.batch_id,cert.student_name,cert.institute_name,
         cert.course_name,cert.batch_name,cert.completed_at,cert.issued_at
       FROM institute_completion_certificates cert
       JOIN institute_batch_enrollments e ON e.organization_id=cert.organization_id
         AND e.batch_id=cert.batch_id AND e.student_membership_id=cert.student_membership_id
       WHERE cert.organization_id=$1 AND cert.student_membership_id=$2
       ORDER BY cert.issued_at DESC`,
      [organizationId, student.id],
    );
    res.json({ success: true, certificates: result.rows });
  } catch (error) {
    sendError(error, res, next);
  }
});

router.get("/:organizationId/certificates/:certificateId/download", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(orgId(req));
    const certificateId = uuid.parse(req.params.certificateId);
    const student = await membership(pool, req.session.userId!, organizationId);
    if (student.role !== "student") throw new ApiError(403, "Active Institute Student access is required");
    const result = await pool.query<{
      id: string; student_name: string; institute_name: string; course_name: string;
      batch_name: string; completed_at: string;
    }>(
      `SELECT cert.id,cert.student_name,cert.institute_name,cert.course_name,
         cert.batch_name,cert.completed_at
       FROM institute_completion_certificates cert
       JOIN institute_batch_enrollments e ON e.organization_id=cert.organization_id
         AND e.batch_id=cert.batch_id AND e.student_membership_id=cert.student_membership_id
       WHERE cert.id=$1 AND cert.organization_id=$2
         AND cert.student_membership_id=$3`,
      [certificateId, organizationId, student.id],
    );
    const certificate = result.rows[0];
    if (!certificate) throw new ApiError(404, "Certificate not found");
    const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
    })[character]!);
    const completed = new Date(certificate.completed_at).toLocaleDateString("en-US", {
      year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="850" viewBox="0 0 1200 850"><rect width="100%" height="100%" fill="#f8fafc"/><rect x="35" y="35" width="1130" height="780" rx="18" fill="white" stroke="#0369a1" stroke-width="5"/><text x="600" y="170" text-anchor="middle" font-family="Arial" font-size="30" fill="#0369a1">BELLORA INSTITUTE LMS</text><text x="600" y="280" text-anchor="middle" font-family="Georgia" font-size="54" fill="#0f172a">Certificate of Completion</text><text x="600" y="360" text-anchor="middle" font-family="Arial" font-size="22" fill="#475569">This certifies that</text><text x="600" y="430" text-anchor="middle" font-family="Georgia" font-size="42" fill="#0f172a">${escape(certificate.student_name)}</text><text x="600" y="490" text-anchor="middle" font-family="Arial" font-size="22" fill="#475569">has completed</text><text x="600" y="550" text-anchor="middle" font-family="Arial" font-size="30" fill="#0f172a">${escape(certificate.course_name)}</text><text x="600" y="600" text-anchor="middle" font-family="Arial" font-size="21" fill="#334155">${escape(certificate.institute_name)} · ${escape(certificate.batch_name)}</text><text x="600" y="680" text-anchor="middle" font-family="Arial" font-size="18" fill="#475569">Completed ${escape(completed)}</text><text x="600" y="750" text-anchor="middle" font-family="Arial" font-size="14" fill="#64748b">Certificate ID: ${escape(certificate.id)}</text></svg>`;
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="bellora-certificate-${certificate.id}.svg"`);
    res.send(svg);
  } catch (error) {
    sendError(error, res, next);
  }
});

export default router;
