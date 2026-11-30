-- Migration 040: Goal Tracker — verified progress, AI coach history, reminders
-- Run in pgAdmin after 039_institute_goals.sql.

BEGIN;

-- ── Link tasks to verifiable Bellora records ─────────────────────────────────

ALTER TABLE public.institute_goal_tasks
  ADD COLUMN IF NOT EXISTS linked_type text,
  ADD COLUMN IF NOT EXISTS linked_id   uuid;

ALTER TABLE public.institute_goal_tasks
  ADD CONSTRAINT igt_linked_type_check
    CHECK (linked_type IS NULL OR linked_type IN (
      'material', 'assignment', 'quiz'
    ));

CREATE INDEX IF NOT EXISTS igt_linked_idx
  ON public.institute_goal_tasks (linked_type, linked_id)
  WHERE linked_type IS NOT NULL;

-- ── AI Coach conversation history (private per goal) ─────────────────────────

CREATE TABLE IF NOT EXISTS public.institute_goal_coach_messages (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  goal_id    uuid        NOT NULL REFERENCES public.institute_goals(id) ON DELETE CASCADE,
  role       text        NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS igcm_goal_idx
  ON public.institute_goal_coach_messages (goal_id, created_at);

-- ── Reminder dismiss / snooze ────────────────────────────────────────────────

ALTER TABLE public.institute_goals
  ADD COLUMN IF NOT EXISTS reminder_dismissed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_snoozed_until timestamptz;

COMMIT;
