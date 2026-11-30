-- Migration 030: Placement Exams
-- MCQ exams with fullscreen enforcement, autosave, and auto-submit.
-- Run in pgAdmin Query Tool.

BEGIN;

-- ── Exams ─────────────────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_exams (
  id                        uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id           uuid        NOT NULL,
  created_by_membership_id  uuid        NOT NULL,
  published_by_membership_id uuid,

  title                     text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  description               text        CHECK (description IS NULL OR char_length(description) <= 2000),

  duration_minutes          int         NOT NULL CHECK (duration_minutes BETWEEN 5 AND 300),
  marks_per_question        int         NOT NULL DEFAULT 1 CHECK (marks_per_question BETWEEN 1 AND 10),
  pass_mark                 int         CHECK (pass_mark IS NULL OR pass_mark >= 0),
  question_count            int         NOT NULL DEFAULT 0,

  status                    text        NOT NULL DEFAULT 'draft'
                              CHECK (status IN ('draft', 'published', 'archived')),

  published_at              timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipe_pkey       PRIMARY KEY (id),
  CONSTRAINT ipe_org_fk     FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id) ON DELETE CASCADE,
  CONSTRAINT ipe_creator_fk FOREIGN KEY (created_by_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

CREATE INDEX ipe_org_status_idx ON public.institute_placement_exams (organization_id, status, created_at DESC);

-- ── Target batches ────────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_exam_batches (
  exam_id         uuid NOT NULL,
  batch_id        uuid NOT NULL,
  organization_id uuid NOT NULL,

  CONSTRAINT ipeb_pkey          PRIMARY KEY (exam_id, batch_id),
  CONSTRAINT ipeb_exam_fk       FOREIGN KEY (exam_id)
    REFERENCES public.institute_placement_exams (id) ON DELETE CASCADE
);

CREATE INDEX ipeb_exam_idx ON public.institute_placement_exam_batches (exam_id);

-- ── Questions (MCQ) ───────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_exam_questions (
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  exam_id         uuid NOT NULL,
  position        int  NOT NULL,

  question_text   text NOT NULL CHECK (char_length(question_text) BETWEEN 1 AND 2000),
  option_a        text NOT NULL CHECK (char_length(option_a) BETWEEN 1 AND 500),
  option_b        text NOT NULL CHECK (char_length(option_b) BETWEEN 1 AND 500),
  option_c        text NOT NULL CHECK (char_length(option_c) BETWEEN 1 AND 500),
  option_d        text NOT NULL CHECK (char_length(option_d) BETWEEN 1 AND 500),
  correct_option  char(1) NOT NULL CHECK (correct_option IN ('a','b','c','d')),
  marks           int     NOT NULL DEFAULT 1 CHECK (marks BETWEEN 1 AND 10),

  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipeq_pkey          PRIMARY KEY (id),
  CONSTRAINT ipeq_exam_fk       FOREIGN KEY (exam_id)
    REFERENCES public.institute_placement_exams (id) ON DELETE CASCADE,
  CONSTRAINT ipeq_position_uniq UNIQUE (exam_id, position)
);

CREATE INDEX ipeq_exam_pos_idx ON public.institute_placement_exam_questions (exam_id, position);

-- ── Attempts ─────────────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_exam_attempts (
  id                        uuid        NOT NULL DEFAULT gen_random_uuid(),
  exam_id                   uuid        NOT NULL,
  organization_id           uuid        NOT NULL,
  student_membership_id     uuid        NOT NULL,

  started_at                timestamptz NOT NULL DEFAULT now(),
  deadline                  timestamptz NOT NULL,
  submitted_at              timestamptz,

  status                    text        NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active', 'submitted')),
  submission_reason         text
                              CHECK (submission_reason IS NULL OR submission_reason IN ('manual','timer','fullscreen_auto')),

  score                     int,
  total_marks               int,

  fullscreen_exit_count     int         NOT NULL DEFAULT 0 CHECK (fullscreen_exit_count BETWEEN 0 AND 3),
  last_exit_idempotency_key text,

  created_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipe_att_pkey      PRIMARY KEY (id),
  CONSTRAINT ipe_att_exam_fk   FOREIGN KEY (exam_id)
    REFERENCES public.institute_placement_exams (id),
  CONSTRAINT ipe_att_org_fk    FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),
  CONSTRAINT ipe_att_member_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),
  -- One attempt per student per exam (ipe_att_ prefix avoids collision with ipea_ used by institute_placement_external_activity)
  CONSTRAINT ipe_att_one_uniq  UNIQUE (exam_id, student_membership_id)
);

CREATE INDEX ipe_att_exam_idx   ON public.institute_placement_exam_attempts (exam_id, status);
CREATE INDEX ipe_att_member_idx ON public.institute_placement_exam_attempts (student_membership_id, organization_id, status);
CREATE INDEX ipe_att_active_idx ON public.institute_placement_exam_attempts (status, deadline) WHERE status = 'active';

-- ── Saved answers ─────────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_exam_answers (
  attempt_id      uuid    NOT NULL,
  question_id     uuid    NOT NULL,
  selected_option char(1) NOT NULL CHECK (selected_option IN ('a','b','c','d')),
  saved_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipeans_pkey        PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT ipeans_attempt_fk  FOREIGN KEY (attempt_id)
    REFERENCES public.institute_placement_exam_attempts (id) ON DELETE CASCADE,
  CONSTRAINT ipeans_question_fk FOREIGN KEY (question_id)
    REFERENCES public.institute_placement_exam_questions (id) ON DELETE CASCADE
);

COMMIT;
