import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import OpenAI from "openai";
import rateLimit from "express-rate-limit";

const OPENAI_API_KEY  = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL    = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL
  ?? (OPENAI_API_KEY.startsWith("sk-or-") ? "https://openrouter.ai/api/v1" : undefined);

function getOpenAIClient(): OpenAI {
  if (!OPENAI_API_KEY) throw new ApiError(503, "AI is not configured. Add OPENAI_API_KEY to backend/.env and restart.");
  return new OpenAI({ apiKey: OPENAI_API_KEY, ...(OPENAI_BASE_URL ? { baseURL: OPENAI_BASE_URL } : {}) });
}

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.session?.userId ?? req.ip ?? "anon",
  message: { success: false, message: "Too many AI requests. Please wait a few minutes and try again." },
});

declare module "express-session" {
  interface SessionData { userId: string; }
}

const router = Router();
const uuidSchema = z.string().uuid();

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

function parseOrgId(req: Request): string {
  const r = uuidSchema.safeParse(req.params.organizationId);
  if (!r.success) throw new ApiError(400, "Invalid organization ID");
  return r.data;
}

function parseId(val: string | string[], label: string): string {
  const r = uuidSchema.safeParse(Array.isArray(val) ? val[0] : val);
  if (!r.success) throw new ApiError(400, `Invalid ${label}`);
  return r.data;
}

async function getMembership(userId: string, orgId: string): Promise<{ id: string; role: string } | null> {
  const r = await pool.query<{ id: string; role: string }>(
    `SELECT m.id, m.role FROM memberships m
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
    [userId, orgId],
  );
  return r.rows[0] ?? null;
}

async function requireStudent(userId: string, orgId: string): Promise<string> {
  const m = await getMembership(userId, orgId);
  if (!m || m.role !== "student") throw new ApiError(403, "Active Institute Student access required");
  return m.id;
}

function isValidUrl(raw: string): boolean {
  try { new URL(raw); return true; } catch { return false; }
}

// ── Projects ──────────────────────────────────────────────────────────────────

// GET /:organizationId/projects?topic=&difficulty=&search=
router.get("/:organizationId/projects", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);

    const { topic, difficulty, search } = req.query as Record<string, string | undefined>;

    const conditions: string[] = [];
    const params: unknown[] = [membId, orgId];

    if (topic && topic !== "all") {
      params.push(topic);
      conditions.push(`$${params.length} = ANY(p.topics)`);
    }
    if (difficulty && difficulty !== "all") {
      params.push(difficulty);
      conditions.push(`p.difficulty = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(p.title ILIKE $${params.length} OR p.description ILIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

    const result = await pool.query(
      `SELECT p.id, p.slug, p.title, p.topics, p.difficulty, p.estimated_hours, p.description,
              pp.status AS my_status, pp.repo_url AS my_repo_url, pp.demo_url AS my_demo_url,
              pp.student_description AS my_description, pp.updated_at AS my_updated_at
       FROM institute_career_projects p
       LEFT JOIN institute_career_project_progress pp
         ON pp.project_id = p.id AND pp.student_membership_id = $1 AND pp.organization_id = $2
       ${where}
       ORDER BY p.difficulty, p.title`,
      params,
    );

    res.json({ success: true, projects: result.rows });
  } catch (err) { sendError(err, res, next); }
});

// GET /:organizationId/projects/:projectId
router.get("/:organizationId/projects/:projectId", async (req, res, next) => {
  try {
    const userId    = requireAuth(req);
    const orgId     = parseOrgId(req);
    const membId    = await requireStudent(userId, orgId);
    const projectId = parseId(req.params.projectId, "project ID");

    const result = await pool.query(
      `SELECT p.*, pp.status AS my_status, pp.repo_url AS my_repo_url,
              pp.demo_url AS my_demo_url, pp.student_description AS my_description,
              pp.updated_at AS my_updated_at,
              rm.id AS roadmap_id, rm.title AS roadmap_title, rm.slug AS roadmap_slug
       FROM institute_career_projects p
       LEFT JOIN institute_career_project_progress pp
         ON pp.project_id = p.id AND pp.student_membership_id = $2 AND pp.organization_id = $3
       LEFT JOIN institute_career_roadmaps rm ON rm.slug = p.linked_roadmap_slug
       WHERE p.id = $1`,
      [projectId, membId, orgId],
    );

    if (!result.rows[0]) throw new ApiError(404, "Project not found");
    res.json({ success: true, project: result.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// PUT /:organizationId/projects/:projectId/progress
const progressSchema = z.object({
  status:              z.enum(["saved", "in_progress", "completed"]),
  repo_url:            z.string().max(500).optional().nullable(),
  demo_url:            z.string().max(500).optional().nullable(),
  student_description: z.string().max(2000).optional().nullable(),
});

router.put("/:organizationId/projects/:projectId/progress", async (req, res, next) => {
  try {
    const userId    = requireAuth(req);
    const orgId     = parseOrgId(req);
    const membId    = await requireStudent(userId, orgId);
    const projectId = parseId(req.params.projectId, "project ID");

    const parsed = progressSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");

    const { status, repo_url, demo_url, student_description } = parsed.data;

    if (repo_url && !isValidUrl(repo_url)) throw new ApiError(400, "repo_url must be a valid URL");
    if (demo_url && !isValidUrl(demo_url)) throw new ApiError(400, "demo_url must be a valid URL");

    // Verify project exists
    const proj = await pool.query("SELECT id FROM institute_career_projects WHERE id = $1", [projectId]);
    if (!proj.rows[0]) throw new ApiError(404, "Project not found");

    const result = await pool.query(
      `INSERT INTO institute_career_project_progress
         (organization_id, student_membership_id, project_id, status, repo_url, demo_url, student_description, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (student_membership_id, project_id)
       DO UPDATE SET status = $4, repo_url = $5, demo_url = $6,
                     student_description = $7, updated_at = now()
       RETURNING *`,
      [orgId, membId, projectId, status, repo_url ?? null, demo_url ?? null, student_description ?? null],
    );

    res.json({ success: true, progress: result.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// DELETE /:organizationId/projects/:projectId/progress  (un-save)
router.delete("/:organizationId/projects/:projectId/progress", async (req, res, next) => {
  try {
    const userId    = requireAuth(req);
    const orgId     = parseOrgId(req);
    const membId    = await requireStudent(userId, orgId);
    const projectId = parseId(req.params.projectId, "project ID");

    await pool.query(
      `DELETE FROM institute_career_project_progress
       WHERE student_membership_id = $1 AND project_id = $2 AND organization_id = $3`,
      [membId, projectId, orgId],
    );

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── Roadmaps ──────────────────────────────────────────────────────────────────

// GET /:organizationId/roadmaps
router.get("/:organizationId/roadmaps", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);

    const result = await pool.query(
      `SELECT rm.id, rm.slug, rm.title, rm.description, rm.topic,
              rm.capstone_project_slug,
              cp.title AS capstone_project_title,
              COUNT(s.id)::int AS total_steps,
              COUNT(rp.id) FILTER (WHERE rp.status = 'completed')::int AS completed_steps,
              COUNT(rp.id) FILTER (WHERE rp.status = 'skipped')::int AS skipped_steps
       FROM institute_career_roadmaps rm
       LEFT JOIN institute_career_roadmap_steps s ON s.roadmap_id = rm.id
       LEFT JOIN institute_career_roadmap_progress rp
         ON rp.step_id = s.id AND rp.student_membership_id = $1 AND rp.organization_id = $2
       LEFT JOIN institute_career_projects cp ON cp.slug = rm.capstone_project_slug
       GROUP BY rm.id, cp.title
       ORDER BY rm.topic`,
      [membId, orgId],
    );

    res.json({ success: true, roadmaps: result.rows });
  } catch (err) { sendError(err, res, next); }
});

// GET /:organizationId/roadmaps/:roadmapId
router.get("/:organizationId/roadmaps/:roadmapId", async (req, res, next) => {
  try {
    const userId    = requireAuth(req);
    const orgId     = parseOrgId(req);
    const membId    = await requireStudent(userId, orgId);
    const roadmapId = parseId(req.params.roadmapId, "roadmap ID");

    const rmResult = await pool.query(
      `SELECT rm.*, cp.id AS capstone_project_id, cp.title AS capstone_project_title
       FROM institute_career_roadmaps rm
       LEFT JOIN institute_career_projects cp ON cp.slug = rm.capstone_project_slug
       WHERE rm.id = $1`,
      [roadmapId],
    );
    if (!rmResult.rows[0]) throw new ApiError(404, "Roadmap not found");

    const stepsResult = await pool.query(
      `SELECT s.id, s.position, s.title, s.objective, s.resource_url, s.resource_label,
              s.exercise, s.completion_check, s.interview_prep_topic,
              rp.status AS my_status
       FROM institute_career_roadmap_steps s
       LEFT JOIN institute_career_roadmap_progress rp
         ON rp.step_id = s.id AND rp.student_membership_id = $2 AND rp.organization_id = $3
       WHERE s.roadmap_id = $1
       ORDER BY s.position`,
      [roadmapId, membId, orgId],
    );

    res.json({
      success: true,
      roadmap: { ...rmResult.rows[0], steps: stepsResult.rows },
    });
  } catch (err) { sendError(err, res, next); }
});

// PUT /:organizationId/roadmaps/steps/:stepId/progress
const stepProgressSchema = z.object({
  status: z.enum(["completed", "skipped", "clear"]),
});

router.put("/:organizationId/roadmaps/steps/:stepId/progress", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);
    const stepId = parseId(req.params.stepId, "step ID");

    const parsed = stepProgressSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");

    const { status } = parsed.data;

    // Verify step exists
    const step = await pool.query("SELECT id FROM institute_career_roadmap_steps WHERE id = $1", [stepId]);
    if (!step.rows[0]) throw new ApiError(404, "Step not found");

    if (status === "clear") {
      await pool.query(
        `DELETE FROM institute_career_roadmap_progress
         WHERE student_membership_id = $1 AND step_id = $2 AND organization_id = $3`,
        [membId, stepId, orgId],
      );
    } else {
      await pool.query(
        `INSERT INTO institute_career_roadmap_progress
           (organization_id, student_membership_id, step_id, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (student_membership_id, step_id)
         DO UPDATE SET status = $4`,
        [orgId, membId, stepId, status],
      );
    }

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// ── Resume Drafts ─────────────────────────────────────────────────────────────

const draftSchema = z.object({
  name:     z.string().min(1).max(100).optional(),
  template: z.enum(["fresher", "technical"]).optional(),
  data:     z.record(z.string(), z.unknown()).optional(),
});

// GET /:organizationId/resume-drafts
router.get("/:organizationId/resume-drafts", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);

    const result = await pool.query(
      `SELECT id, name, template, updated_at
       FROM institute_career_resume_drafts
       WHERE student_membership_id = $1 AND organization_id = $2
       ORDER BY updated_at DESC`,
      [membId, orgId],
    );

    res.json({ success: true, drafts: result.rows });
  } catch (err) { sendError(err, res, next); }
});

// POST /:organizationId/resume-drafts
router.post("/:organizationId/resume-drafts", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);

    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");

    const name     = parsed.data.name ?? "My Resume";
    const template = parsed.data.template ?? "fresher";
    const data     = parsed.data.data ?? {};

    const result = await pool.query(
      `INSERT INTO institute_career_resume_drafts (organization_id, student_membership_id, name, template, data)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [orgId, membId, name, template, JSON.stringify(data)],
    );

    res.status(201).json({ success: true, draft: result.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// GET /:organizationId/resume-drafts/:draftId
router.get("/:organizationId/resume-drafts/:draftId", async (req, res, next) => {
  try {
    const userId  = requireAuth(req);
    const orgId   = parseOrgId(req);
    const membId  = await requireStudent(userId, orgId);
    const draftId = parseId(req.params.draftId, "draft ID");

    const result = await pool.query(
      `SELECT * FROM institute_career_resume_drafts
       WHERE id = $1 AND student_membership_id = $2 AND organization_id = $3`,
      [draftId, membId, orgId],
    );
    if (!result.rows[0]) throw new ApiError(404, "Draft not found");

    res.json({ success: true, draft: result.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// PUT /:organizationId/resume-drafts/:draftId
router.put("/:organizationId/resume-drafts/:draftId", async (req, res, next) => {
  try {
    const userId  = requireAuth(req);
    const orgId   = parseOrgId(req);
    const membId  = await requireStudent(userId, orgId);
    const draftId = parseId(req.params.draftId, "draft ID");

    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");

    const existing = await pool.query(
      `SELECT id FROM institute_career_resume_drafts
       WHERE id = $1 AND student_membership_id = $2 AND organization_id = $3`,
      [draftId, membId, orgId],
    );
    if (!existing.rows[0]) throw new ApiError(404, "Draft not found");

    const setParts: string[] = ["updated_at = now()"];
    const params: unknown[]  = [draftId];

    if (parsed.data.name !== undefined) {
      params.push(parsed.data.name);
      setParts.push(`name = $${params.length}`);
    }
    if (parsed.data.template !== undefined) {
      params.push(parsed.data.template);
      setParts.push(`template = $${params.length}`);
    }
    if (parsed.data.data !== undefined) {
      params.push(JSON.stringify(parsed.data.data));
      setParts.push(`data = $${params.length}`);
    }

    const result = await pool.query(
      `UPDATE institute_career_resume_drafts SET ${setParts.join(", ")} WHERE id = $1 RETURNING *`,
      params,
    );

    res.json({ success: true, draft: result.rows[0] });
  } catch (err) { sendError(err, res, next); }
});

// DELETE /:organizationId/resume-drafts/:draftId
router.delete("/:organizationId/resume-drafts/:draftId", async (req, res, next) => {
  try {
    const userId  = requireAuth(req);
    const orgId   = parseOrgId(req);
    const membId  = await requireStudent(userId, orgId);
    const draftId = parseId(req.params.draftId, "draft ID");

    const result = await pool.query(
      `DELETE FROM institute_career_resume_drafts
       WHERE id = $1 AND student_membership_id = $2 AND organization_id = $3
       RETURNING id`,
      [draftId, membId, orgId],
    );
    if (!result.rows[0]) throw new ApiError(404, "Draft not found");

    res.json({ success: true });
  } catch (err) { sendError(err, res, next); }
});

// GET /:organizationId/completed-projects  (for resume import)
router.get("/:organizationId/completed-projects", async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    const membId = await requireStudent(userId, orgId);

    const result = await pool.query(
      `SELECT p.id, p.title, p.suggested_tools, pp.repo_url, pp.demo_url, pp.student_description
       FROM institute_career_project_progress pp
       JOIN institute_career_projects p ON p.id = pp.project_id
       WHERE pp.student_membership_id = $1 AND pp.organization_id = $2 AND pp.status = 'completed'
       ORDER BY pp.updated_at DESC`,
      [membId, orgId],
    );

    res.json({ success: true, projects: result.rows });
  } catch (err) { sendError(err, res, next); }
});

// ── AI Roadmap Generator ──────────────────────────────────────────────────────

const aiRoadmapSchema = z.object({ technology: z.string().min(1).max(100) });

// POST /:organizationId/roadmaps/ai-generate
router.post("/:organizationId/roadmaps/ai-generate", aiLimiter, async (req, res, next) => {
  try {
    const userId = requireAuth(req);
    const orgId  = parseOrgId(req);
    await requireStudent(userId, orgId);

    const parsed = aiRoadmapSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "Invalid request: " + parsed.error.message);

    const { technology } = parsed.data;
    const client = getOpenAIClient();

    const systemPrompt = `You are a senior software engineering mentor who creates detailed, visual learning roadmaps.
Return ONLY valid JSON — no markdown, no code fences, no explanation.
The JSON must match this exact schema:
{
  "title": "string — roadmap title e.g. 'React Developer Roadmap'",
  "description": "string — 1–2 sentence overview",
  "total_weeks": number,
  "stages": [
    {
      "title": "string",
      "emoji": "string — one emoji representing this stage",
      "color": "string — hex color e.g. #3B82F6",
      "weeks": "string e.g. 'Weeks 1–3'",
      "steps": [
        {
          "title": "string — step name",
          "objective": "string — what the student will be able to do",
          "duration": "string e.g. '3–5 days'",
          "resources": [
            {
              "label": "string — display label",
              "url": "string — real URL",
              "type": "youtube | docs | article | course"
            }
          ],
          "exercise": "string — hands-on task to cement learning"
        }
      ]
    }
  ]
}
Use 4–6 stages. Each stage should have 2–4 steps.
Stage colors should progress meaningfully: Foundation=#3B82F6, Core=#7C3AED, Advanced=#D97706, Projects=#059669, Expert=#DC2626, Mastery=#0891B2.
For YouTube resources, use real search URLs: https://www.youtube.com/results?search_query=TOPIC+tutorial
For documentation, link to the official docs.`;

    const userPrompt = `Create a comprehensive learning roadmap for: ${technology}
Include beginner to advanced progression. Focus on practical, job-ready skills.
Every step must have at least 2 resources (one YouTube tutorial link, one documentation/article link).`;

    const completion = await client.chat.completions.create({
      model: OPENAI_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.7,
      max_tokens: 4000,
    });

    const rawContent = completion.choices[0]?.message?.content ?? "";

    let roadmap: unknown;
    try {
      const cleaned = rawContent.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      roadmap = JSON.parse(cleaned);
    } catch {
      throw new ApiError(500, "AI returned invalid JSON. Please try again.");
    }

    res.json({ success: true, roadmap });
  } catch (err) { sendError(err, res, next); }
});

export default router;
