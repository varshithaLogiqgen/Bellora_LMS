import { Router } from "express";
import { z } from "zod";
import { pool } from "./db.js";
import OpenAI from "openai";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL
  ?? (OPENAI_API_KEY.startsWith("sk-or-") ? "https://openrouter.ai/api/v1" : undefined);

function getAIClient(): OpenAI | null {
  if (!OPENAI_API_KEY) return null;
  return new OpenAI({ apiKey: OPENAI_API_KEY, ...(OPENAI_BASE_URL ? { baseURL: OPENAI_BASE_URL } : {}) });
}

const router = Router();
const uuid = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  next();
});

async function getStudentMembership(userId: string, organizationId: string) {
  const result = await pool.query<{ id: string }>(
    `SELECT m.id
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active institute student access is required");
  return result.rows[0];
}

async function verifyGoalOwner(goalId: string, membershipId: string, orgId: string) {
  const result = await pool.query<{ id: string; status: string }>(
    `SELECT id, status FROM institute_goals
     WHERE id = $1 AND membership_id = $2 AND organization_id = $3`,
    [goalId, membershipId, orgId],
  );
  if (!result.rows[0]) throw new ApiError(404, "Goal not found");
  return result.rows[0];
}

// ── Schemas ──────────────────────────────────────────────────────────────────

const goalSchema = z.object({
  outcome: z.string().min(1).max(500),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  level: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
  study_time: z.string().max(100).default(""),
  success_criteria: z.string().max(2000).default(""),
});

const milestoneSchema = z.object({
  title: z.string().min(1).max(300),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  sort_order: z.number().int().min(0).default(0),
});

const taskSchema = z.object({
  title: z.string().min(1).max(300),
  milestone_id: z.string().uuid().nullable().optional(),
  estimate_minutes: z.number().int().min(0).nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  activity_link: z.string().max(1000).nullable().optional(),
  linked_type: z.enum(["material", "assignment", "quiz"]).nullable().optional(),
  linked_id: z.string().uuid().nullable().optional(),
  sort_order: z.number().int().min(0).default(0),
});

// ── Goals CRUD ───────────────────────────────────────────────────────────────

// GET /:orgId/goals — list student's goals (active first, then completed)
router.get("/:orgId/goals", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);

    const result = await pool.query(
      `SELECT id, outcome, deadline, level, study_time, success_criteria,
              status, paused_at, completed_at, created_at, updated_at
       FROM institute_goals
       WHERE membership_id = $1 AND organization_id = $2
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
                updated_at DESC
       LIMIT 50`,
      [membershipId, orgId],
    );
    res.json({ success: true, goals: result.rows });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// GET /:orgId/goals/dashboard-summary — compact summary for embedding
router.get("/:orgId/goals/dashboard-summary", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);

    const goalResult = await pool.query(
      `SELECT id, outcome, deadline, level, status, study_time, completed_at,
              reminder_dismissed_at, reminder_snoozed_until
       FROM institute_goals
       WHERE membership_id = $1 AND organization_id = $2
         AND status IN ('active', 'paused')
       LIMIT 1`,
      [membershipId, orgId],
    );

    if (!goalResult.rows[0]) {
      res.json({ success: true, goal: null });
      return;
    }

    const goal = goalResult.rows[0];

    const stats = await pool.query<{ total: string; done: string; overdue: string }>(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE completed)::int AS done,
         COUNT(*) FILTER (WHERE NOT completed AND due_date < CURRENT_DATE)::int AS overdue
       FROM institute_goal_tasks WHERE goal_id = $1`,
      [goal.id],
    );

    const nextTask = await pool.query<{ id: string; title: string; estimate_minutes: number | null; activity_link: string | null }>(
      `SELECT id, title, estimate_minutes, activity_link
       FROM institute_goal_tasks
       WHERE goal_id = $1 AND NOT completed
       ORDER BY sort_order, created_at LIMIT 1`,
      [goal.id],
    );

    const recentVerified = await pool.query<{ title: string; linked_type: string; completed_at: string }>(
      `SELECT title, linked_type, completed_at
       FROM institute_goal_tasks
       WHERE goal_id = $1 AND completed AND linked_type IS NOT NULL
       ORDER BY completed_at DESC LIMIT 3`,
      [goal.id],
    );

    res.json({
      success: true,
      goal,
      stats: stats.rows[0],
      nextTask: nextTask.rows[0] ?? null,
      recentVerified: recentVerified.rows,
    });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// GET /:orgId/goals/:goalId — single goal with milestones and tasks
router.get("/:orgId/goals/:goalId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);

    const goalResult = await pool.query(
      `SELECT id, outcome, deadline, level, study_time, success_criteria,
              status, paused_at, completed_at, created_at, updated_at,
              reminder_dismissed_at, reminder_snoozed_until
       FROM institute_goals
       WHERE id = $1 AND membership_id = $2 AND organization_id = $3`,
      [goalId, membershipId, orgId],
    );
    if (!goalResult.rows[0]) { res.status(404).json({ success: false, message: "Goal not found" }); return; }

    const [milestones, tasks] = await Promise.all([
      pool.query(
        `SELECT id, title, due_date, sort_order, completed, completed_at
         FROM institute_goal_milestones WHERE goal_id = $1 ORDER BY sort_order, created_at`,
        [goalId],
      ),
      pool.query(
        `SELECT id, title, milestone_id, estimate_minutes, due_date, activity_link,
                linked_type, linked_id, sort_order, completed, completed_at
         FROM institute_goal_tasks WHERE goal_id = $1 ORDER BY sort_order, created_at`,
        [goalId],
      ),
    ]);

    res.json({
      success: true,
      goal: goalResult.rows[0],
      milestones: milestones.rows,
      tasks: tasks.rows,
    });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals — create (enforces one active goal via DB unique index)
router.post("/:orgId/goals", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    const data = goalSchema.parse(req.body);

    const result = await pool.query<{ id: string; created_at: string }>(
      `INSERT INTO institute_goals (membership_id, organization_id, outcome, deadline, level, study_time, success_criteria)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, created_at`,
      [membershipId, orgId, data.outcome, data.deadline, data.level, data.study_time, data.success_criteria],
    );
    res.status(201).json({ success: true, goal: result.rows[0] });
  } catch (err: any) {
    if (err?.code === "23505" && err?.constraint?.includes("ig_one_active")) {
      res.status(409).json({ success: false, message: "You already have an active goal. Complete or delete it first." });
      return;
    }
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// PUT /:orgId/goals/:goalId — update goal fields
router.put("/:orgId/goals/:goalId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = goalSchema.parse(req.body);

    const result = await pool.query<{ updated_at: string }>(
      `UPDATE institute_goals
       SET outcome = $1, deadline = $2, level = $3, study_time = $4, success_criteria = $5, updated_at = now()
       WHERE id = $6 AND membership_id = $7 AND organization_id = $8
       RETURNING updated_at`,
      [data.outcome, data.deadline, data.level, data.study_time, data.success_criteria, goalId, membershipId, orgId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Goal not found" }); return; }
    res.json({ success: true, updated_at: result.rows[0].updated_at });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals/:goalId/pause — pause active goal
router.post("/:orgId/goals/:goalId/pause", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    const goal = await verifyGoalOwner(goalId, membershipId, orgId);

    if (goal.status !== "active") {
      res.status(400).json({ success: false, message: "Only an active goal can be paused" });
      return;
    }

    await pool.query(
      `UPDATE institute_goals SET status = 'paused', paused_at = now(), updated_at = now()
       WHERE id = $1`,
      [goalId],
    );
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals/:goalId/resume — resume paused goal
router.post("/:orgId/goals/:goalId/resume", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    const goal = await verifyGoalOwner(goalId, membershipId, orgId);

    if (goal.status !== "paused") {
      res.status(400).json({ success: false, message: "Only a paused goal can be resumed" });
      return;
    }

    await pool.query(
      `UPDATE institute_goals SET status = 'active', paused_at = NULL, updated_at = now()
       WHERE id = $1`,
      [goalId],
    );
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals/:goalId/complete — explicitly complete the goal
router.post("/:orgId/goals/:goalId/complete", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    const goal = await verifyGoalOwner(goalId, membershipId, orgId);

    if (goal.status === "completed") {
      res.status(400).json({ success: false, message: "Goal is already completed" });
      return;
    }

    await pool.query(
      `UPDATE institute_goals SET status = 'completed', completed_at = now(), paused_at = NULL, updated_at = now()
       WHERE id = $1`,
      [goalId],
    );
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// DELETE /:orgId/goals/:goalId
router.delete("/:orgId/goals/:goalId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);

    const result = await pool.query(
      `DELETE FROM institute_goals WHERE id = $1 AND membership_id = $2 AND organization_id = $3`,
      [goalId, membershipId, orgId],
    );
    if (!result.rowCount) { res.status(404).json({ success: false, message: "Goal not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// ── Milestones CRUD ──────────────────────────────────────────────────────────

// POST /:orgId/goals/:goalId/milestones
router.post("/:orgId/goals/:goalId/milestones", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = milestoneSchema.parse(req.body);

    const result = await pool.query<{ id: string }>(
      `INSERT INTO institute_goal_milestones (goal_id, title, due_date, sort_order)
       VALUES ($1, $2, $3, $4)
       RETURNING id, title, due_date, sort_order, completed, completed_at`,
      [goalId, data.title, data.due_date ?? null, data.sort_order],
    );
    res.status(201).json({ success: true, milestone: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// PUT /:orgId/goals/:goalId/milestones/:milestoneId
router.put("/:orgId/goals/:goalId/milestones/:milestoneId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const milestoneId = uuid.parse(req.params.milestoneId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = milestoneSchema.parse(req.body);

    const result = await pool.query(
      `UPDATE institute_goal_milestones
       SET title = $1, due_date = $2, sort_order = $3, updated_at = now()
       WHERE id = $4 AND goal_id = $5
       RETURNING id, title, due_date, sort_order, completed, completed_at`,
      [data.title, data.due_date ?? null, data.sort_order, milestoneId, goalId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Milestone not found" }); return; }
    res.json({ success: true, milestone: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals/:goalId/milestones/:milestoneId/toggle — toggle completion
router.post("/:orgId/goals/:goalId/milestones/:milestoneId/toggle", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const milestoneId = uuid.parse(req.params.milestoneId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const result = await pool.query(
      `UPDATE institute_goal_milestones
       SET completed = NOT completed,
           completed_at = CASE WHEN NOT completed THEN now() ELSE NULL END,
           updated_at = now()
       WHERE id = $1 AND goal_id = $2
       RETURNING id, completed, completed_at`,
      [milestoneId, goalId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Milestone not found" }); return; }
    res.json({ success: true, milestone: result.rows[0] });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// DELETE /:orgId/goals/:goalId/milestones/:milestoneId
router.delete("/:orgId/goals/:goalId/milestones/:milestoneId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const milestoneId = uuid.parse(req.params.milestoneId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const result = await pool.query(
      `DELETE FROM institute_goal_milestones WHERE id = $1 AND goal_id = $2`,
      [milestoneId, goalId],
    );
    if (!result.rowCount) { res.status(404).json({ success: false, message: "Milestone not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// ── Tasks CRUD ───────────────────────────────────────────────────────────────

// POST /:orgId/goals/:goalId/tasks
router.post("/:orgId/goals/:goalId/tasks", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = taskSchema.parse(req.body);

    const result = await pool.query(
      `INSERT INTO institute_goal_tasks (goal_id, milestone_id, title, estimate_minutes, due_date, activity_link, linked_type, linked_id, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, title, milestone_id, estimate_minutes, due_date, activity_link, linked_type, linked_id, sort_order, completed, completed_at`,
      [goalId, data.milestone_id ?? null, data.title, data.estimate_minutes ?? null, data.due_date ?? null, data.activity_link ?? null, data.linked_type ?? null, data.linked_id ?? null, data.sort_order],
    );
    res.status(201).json({ success: true, task: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// PUT /:orgId/goals/:goalId/tasks/:taskId
router.put("/:orgId/goals/:goalId/tasks/:taskId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const taskId = uuid.parse(req.params.taskId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = taskSchema.parse(req.body);

    const result = await pool.query(
      `UPDATE institute_goal_tasks
       SET title = $1, milestone_id = $2, estimate_minutes = $3, due_date = $4, activity_link = $5, linked_type = $6, linked_id = $7, sort_order = $8, updated_at = now()
       WHERE id = $9 AND goal_id = $10
       RETURNING id, title, milestone_id, estimate_minutes, due_date, activity_link, linked_type, linked_id, sort_order, completed, completed_at`,
      [data.title, data.milestone_id ?? null, data.estimate_minutes ?? null, data.due_date ?? null, data.activity_link ?? null, data.linked_type ?? null, data.linked_id ?? null, data.sort_order, taskId, goalId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Task not found" }); return; }
    res.json({ success: true, task: result.rows[0] });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// POST /:orgId/goals/:goalId/tasks/:taskId/toggle — toggle completion (Self-reported)
router.post("/:orgId/goals/:goalId/tasks/:taskId/toggle", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const taskId = uuid.parse(req.params.taskId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const result = await pool.query(
      `UPDATE institute_goal_tasks
       SET completed = NOT completed,
           completed_at = CASE WHEN NOT completed THEN now() ELSE NULL END,
           updated_at = now()
       WHERE id = $1 AND goal_id = $2
       RETURNING id, completed, completed_at`,
      [taskId, goalId],
    );
    if (!result.rows[0]) { res.status(404).json({ success: false, message: "Task not found" }); return; }
    res.json({ success: true, task: result.rows[0] });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// DELETE /:orgId/goals/:goalId/tasks/:taskId
router.delete("/:orgId/goals/:goalId/tasks/:taskId", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const taskId = uuid.parse(req.params.taskId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const result = await pool.query(
      `DELETE FROM institute_goal_tasks WHERE id = $1 AND goal_id = $2`,
      [taskId, goalId],
    );
    if (!result.rowCount) { res.status(404).json({ success: false, message: "Task not found" }); return; }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// ── Verified progress: check linked Bellora records ─────────────────────────

router.get("/:orgId/goals/:goalId/progress", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const linkedTasks = await pool.query<{
      id: string; linked_type: string; linked_id: string; completed: boolean;
    }>(
      `SELECT id, linked_type, linked_id, completed
       FROM institute_goal_tasks
       WHERE goal_id = $1 AND linked_type IS NOT NULL AND linked_id IS NOT NULL`,
      [goalId],
    );

    const verified: { task_id: string; verified: boolean; label: string }[] = [];

    for (const t of linkedTasks.rows) {
      let done = false;
      let label = "";
      if (t.linked_type === "material") {
        const r = await pool.query(
          `SELECT completed FROM institute_material_progress
           WHERE material_id = $1 AND student_membership_id = $2 AND completed = true`,
          [t.linked_id, membershipId],
        );
        done = (r.rows[0]?.completed === true);
        label = "Lesson completed";
      } else if (t.linked_type === "assignment") {
        const r = await pool.query(
          `SELECT id FROM institute_assignment_submissions
           WHERE assignment_id = $1 AND student_membership_id = $2`,
          [t.linked_id, membershipId],
        );
        done = r.rows.length > 0;
        label = "Assignment submitted";
      } else if (t.linked_type === "quiz") {
        const r = await pool.query(
          `SELECT passed FROM institute_quiz_attempts
           WHERE quiz_id = $1 AND student_membership_id = $2 AND passed = true
           LIMIT 1`,
          [t.linked_id, membershipId],
        );
        done = r.rows.length > 0;
        label = "Quiz passed";
      }

      if (done && !t.completed) {
        await pool.query(
          `UPDATE institute_goal_tasks
           SET completed = true, completed_at = now(), updated_at = now()
           WHERE id = $1 AND goal_id = $2`,
          [t.id, goalId],
        );
      }
      verified.push({ task_id: t.id, verified: done, label });
    }

    const summary = await pool.query<{ total: string; done: string; today: string; overdue: string }>(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE completed) ::int AS done,
         COUNT(*) FILTER (WHERE completed AND completed_at::date = CURRENT_DATE) ::int AS today,
         COUNT(*) FILTER (WHERE NOT completed AND due_date < CURRENT_DATE) ::int AS overdue
       FROM institute_goal_tasks WHERE goal_id = $1`,
      [goalId],
    );

    const upcoming = await pool.query<{ id: string; title: string; due_date: string; estimate_minutes: number | null }>(
      `SELECT id, title, due_date, estimate_minutes
       FROM institute_goal_tasks
       WHERE goal_id = $1 AND NOT completed AND due_date >= CURRENT_DATE
       ORDER BY due_date, sort_order LIMIT 5`,
      [goalId],
    );

    const history = await pool.query<{ id: string; title: string; completed_at: string; linked_type: string | null }>(
      `SELECT id, title, completed_at, linked_type
       FROM institute_goal_tasks
       WHERE goal_id = $1 AND completed
       ORDER BY completed_at DESC LIMIT 10`,
      [goalId],
    );

    res.json({
      success: true,
      verified,
      summary: summary.rows[0],
      upcoming: upcoming.rows,
      history: history.rows,
    });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// ── Reminder dismiss / snooze ───────────────────────────────────────────────

router.post("/:orgId/goals/:goalId/dismiss-reminder", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    await pool.query(
      `UPDATE institute_goals SET reminder_dismissed_at = now(), updated_at = now() WHERE id = $1`,
      [goalId],
    );
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

const snoozeSchema = z.object({
  hours: z.number().int().min(1).max(168).default(24),
});

router.post("/:orgId/goals/:goalId/snooze-reminder", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);
    const data = snoozeSchema.parse(req.body);

    await pool.query(
      `UPDATE institute_goals SET reminder_snoozed_until = now() + make_interval(hours => $2), updated_at = now() WHERE id = $1`,
      [goalId, data.hours],
    );
    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// ── AI Learning Coach ───────────────────────────────────────────────────────

const coachActionSchema = z.object({
  action: z.enum(["next_task", "quick_practice", "unstuck", "reschedule", "week_review", "custom"]),
  message: z.string().max(2000).optional(),
  apply_changes: z.array(z.object({
    task_id: z.string().uuid(),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })).optional(),
});

router.post("/:orgId/goals/:goalId/coach", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    const goal = await verifyGoalOwner(goalId, membershipId, orgId);
    const data = coachActionSchema.parse(req.body);

    if (goal.status === "completed") {
      res.status(400).json({ success: false, message: "Cannot coach a completed goal" });
      return;
    }

    // Apply approved schedule changes (requires explicit approval)
    if (data.apply_changes && data.apply_changes.length > 0) {
      for (const change of data.apply_changes) {
        await pool.query(
          `UPDATE institute_goal_tasks SET due_date = $1, updated_at = now()
           WHERE id = $2 AND goal_id = $3 AND NOT completed`,
          [change.due_date, change.task_id, goalId],
        );
      }
      res.json({ success: true, applied: data.apply_changes.length });
      return;
    }

    const client = getAIClient();
    if (!client) {
      const fallbackTask = await pool.query<{ title: string; estimate_minutes: number | null }>(
        `SELECT title, estimate_minutes FROM institute_goal_tasks
         WHERE goal_id = $1 AND NOT completed ORDER BY sort_order, created_at LIMIT 1`,
        [goalId],
      );
      const ft = fallbackTask.rows[0];
      res.json({
        success: true,
        reply: ft
          ? `AI is not configured. Your next task: "${ft.title}"${ft.estimate_minutes ? ` (~${ft.estimate_minutes} min)` : ""}.`
          : "AI is not configured. Add OPENAI_API_KEY to backend/.env to enable the Learning Coach.",
        draft: null,
      });
      return;
    }

    // Gather student context
    const [tasksR, milestonesR, historyR, enrollmentsR] = await Promise.all([
      pool.query(
        `SELECT title, due_date, estimate_minutes, completed, completed_at, linked_type, sort_order
         FROM institute_goal_tasks WHERE goal_id = $1 ORDER BY sort_order`,
        [goalId],
      ),
      pool.query(
        `SELECT title, due_date, completed FROM institute_goal_milestones WHERE goal_id = $1 ORDER BY sort_order`,
        [goalId],
      ),
      pool.query(
        `SELECT role, content FROM institute_goal_coach_messages
         WHERE goal_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [goalId],
      ),
      pool.query(
        `SELECT c.title AS course_title, b.name AS batch_name
         FROM institute_batch_enrollments e
         JOIN institute_batches b ON b.id = e.batch_id AND b.organization_id = e.organization_id
         JOIN institute_courses c ON c.id = b.course_id AND c.organization_id = b.organization_id
         WHERE e.organization_id = $1 AND e.student_membership_id = $2`,
        [orgId, membershipId],
      ),
    ]);

    const goalCtx = await pool.query(
      `SELECT outcome, deadline, level, study_time, success_criteria FROM institute_goals WHERE id = $1`,
      [goalId],
    );
    const g = goalCtx.rows[0];

    const context = `Student goal: "${g.outcome}"
Deadline: ${g.deadline}, Level: ${g.level}, Study time: ${g.study_time || "not set"}
Success criteria: ${g.success_criteria || "not set"}
Status: ${goal.status}

Milestones (${milestonesR.rows.length}):
${milestonesR.rows.map((m: any) => `- ${m.completed ? "[done]" : "[todo]"} ${m.title}${m.due_date ? " (due " + m.due_date + ")" : ""}`).join("\n") || "None"}

Tasks (${tasksR.rows.length}):
${tasksR.rows.map((t: any) => `- ${t.completed ? "[done" + (t.linked_type ? " verified:" + t.linked_type : " self-reported") + "]" : "[todo]"} ${t.title}${t.estimate_minutes ? " ~" + t.estimate_minutes + "min" : ""}${t.due_date ? " due:" + t.due_date : ""}`).join("\n") || "None"}

Enrolled courses: ${enrollmentsR.rows.map((e: any) => e.course_title).join(", ") || "None"}
Today: ${new Date().toISOString().slice(0, 10)}`;

    const ACTION_PROMPTS: Record<string, string> = {
      next_task: "Recommend the next task the student should work on. Consider priority, due dates, and what's already done. Be specific and actionable.",
      quick_practice: "Suggest a focused 10-minute practice activity related to the student's goal that they can do right now.",
      unstuck: "The student feels stuck. Help them identify what's blocking them and suggest a concrete next step to get moving again.",
      reschedule: "Review the remaining tasks and suggest a revised schedule. Output proposed date changes as a plan the student can approve. Never change completed tasks.",
      week_review: "Review the student's progress this week. Summarize what was accomplished, what's behind, and suggest focus areas for next week.",
      custom: data.message ?? "Help the student with their goal.",
    };

    const systemPrompt = `You are a learning coach for a student on Bellora LMS. Be concise, encouraging, and practical. Ground suggestions in the student's actual records shown below. If suggesting schedule changes, present them as a draft plan the student must approve—never apply changes automatically. Preserve completed tasks. Respond in 2-4 short paragraphs.`;

    const priorMessages = historyR.rows.reverse().map((m: any) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const userMsg = `${ACTION_PROMPTS[data.action]}\n\n${context}`;

    const completion = await client.chat.completions.create({
      model: OPENAI_MODEL,
      temperature: 0.3,
      max_tokens: 600,
      messages: [
        { role: "system", content: systemPrompt },
        ...priorMessages,
        { role: "user", content: userMsg },
      ],
    });

    const reply = (completion.choices[0]?.message?.content ?? "").trim();

    // Persist conversation
    await pool.query(
      `INSERT INTO institute_goal_coach_messages (goal_id, role, content) VALUES ($1, 'user', $2)`,
      [goalId, data.action === "custom" ? (data.message ?? data.action) : data.action],
    );
    await pool.query(
      `INSERT INTO institute_goal_coach_messages (goal_id, role, content) VALUES ($1, 'assistant', $2)`,
      [goalId, reply],
    );

    // Parse reschedule draft if applicable
    let draft: { task_id: string; title: string; new_date: string }[] | null = null;
    if (data.action === "reschedule") {
      const pending = tasksR.rows.filter((t: any) => !t.completed);
      const taskIds = await pool.query<{ id: string; title: string }>(
        `SELECT id, title FROM institute_goal_tasks WHERE goal_id = $1 AND NOT completed ORDER BY sort_order`,
        [goalId],
      );
      draft = taskIds.rows.map((t) => ({
        task_id: t.id,
        title: t.title,
        new_date: "",
      }));
    }

    res.json({ success: true, reply, draft });
  } catch (err: any) {
    if (err?.status === 401 || err?.code === "invalid_api_key") {
      res.status(502).json({ success: false, message: "AI provider authentication failed. Check OPENAI_API_KEY." });
      return;
    }
    if (err instanceof z.ZodError) { res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" }); return; }
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

// GET /:orgId/goals/:goalId/coach-history
router.get("/:orgId/goals/:goalId/coach-history", async (req, res, next) => {
  try {
    const orgId = uuid.parse(req.params.orgId);
    const goalId = uuid.parse(req.params.goalId);
    const { id: membershipId } = await getStudentMembership(req.session.userId!, orgId);
    await verifyGoalOwner(goalId, membershipId, orgId);

    const result = await pool.query(
      `SELECT id, role, content, created_at
       FROM institute_goal_coach_messages
       WHERE goal_id = $1 ORDER BY created_at LIMIT 50`,
      [goalId],
    );
    res.json({ success: true, messages: result.rows });
  } catch (err) {
    if (err instanceof ApiError) { res.status(err.status).json({ success: false, message: err.message }); return; }
    next(err);
  }
});

export default router;
