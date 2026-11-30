-- Migration 039: Goal Tracker for institute students
-- Run in pgAdmin: open Query Tool connected to your Bellora database, paste entire file, Execute.

BEGIN;

-- ── Goals ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.institute_goals (
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  membership_id    uuid        NOT NULL,
  organization_id  uuid        NOT NULL,

  outcome          text        NOT NULL,
  deadline         date        NOT NULL,
  level            text        NOT NULL DEFAULT 'beginner',
  study_time       text        NOT NULL DEFAULT '',
  success_criteria text        NOT NULL DEFAULT '',

  status           text        NOT NULL DEFAULT 'active',
  paused_at        timestamptz,
  completed_at     timestamptz,

  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (id),
  CONSTRAINT ig_membership_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT ig_level_check CHECK (level IN ('beginner', 'intermediate', 'advanced')),
  CONSTRAINT ig_status_check CHECK (status IN ('active', 'paused', 'completed'))
);

-- Enforce one active (non-completed) goal per student per institute
CREATE UNIQUE INDEX IF NOT EXISTS ig_one_active_idx
  ON public.institute_goals (membership_id, organization_id)
  WHERE status IN ('active', 'paused');

CREATE INDEX IF NOT EXISTS ig_owner_idx
  ON public.institute_goals (membership_id, organization_id, status, updated_at DESC);

-- ── Milestones ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.institute_goal_milestones (
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  goal_id       uuid        NOT NULL REFERENCES public.institute_goals(id) ON DELETE CASCADE,
  title         text        NOT NULL,
  due_date      date,
  sort_order    int         NOT NULL DEFAULT 0,
  completed     boolean     NOT NULL DEFAULT false,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS igm_goal_idx
  ON public.institute_goal_milestones (goal_id, sort_order);

-- ── Tasks ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.institute_goal_tasks (
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  goal_id           uuid        NOT NULL REFERENCES public.institute_goals(id) ON DELETE CASCADE,
  milestone_id      uuid        REFERENCES public.institute_goal_milestones(id) ON DELETE SET NULL,
  title             text        NOT NULL,
  estimate_minutes  int,
  due_date          date,
  activity_link     text,
  sort_order        int         NOT NULL DEFAULT 0,
  completed         boolean     NOT NULL DEFAULT false,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS igt_goal_idx
  ON public.institute_goal_tasks (goal_id, sort_order);

CREATE INDEX IF NOT EXISTS igt_milestone_idx
  ON public.institute_goal_tasks (milestone_id)
  WHERE milestone_id IS NOT NULL;

COMMIT;
