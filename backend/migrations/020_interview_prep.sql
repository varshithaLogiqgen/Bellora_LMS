BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_interview_sessions (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,
  topic                 text        NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 300),
  company_name          text        CHECK (company_name IS NULL OR char_length(company_name) BETWEEN 1 AND 200),
  difficulty            text        NOT NULL DEFAULT 'intermediate',
  question_count        int         NOT NULL DEFAULT 5,
  status                text        NOT NULL DEFAULT 'in_progress',
  overall_score         int,
  summary               text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  completed_at          timestamptz,
  CONSTRAINT iis_difficulty_chk CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  CONSTRAINT iis_qcount_chk     CHECK (question_count IN (3, 5, 8)),
  CONSTRAINT iis_status_chk     CHECK (status IN ('in_progress', 'completed')),
  CONSTRAINT iis_score_chk      CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 100)),
  CONSTRAINT iis_org_fk         FOREIGN KEY (organization_id)
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  CONSTRAINT iis_membership_fk  FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS iis_student_org_idx
  ON public.institute_interview_sessions (organization_id, student_membership_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.institute_interview_questions (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid        NOT NULL,
  position      int         NOT NULL,
  question_text text        NOT NULL CHECK (char_length(question_text) BETWEEN 1 AND 2000),
  answer_text   text        CHECK (answer_text IS NULL OR char_length(answer_text) <= 5000),
  skipped       boolean     NOT NULL DEFAULT false,
  score         int,
  feedback      text,
  model_answer  text,
  submitted_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT iiq_session_fk      FOREIGN KEY (session_id)
    REFERENCES public.institute_interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT iiq_position_unique UNIQUE (session_id, position),
  CONSTRAINT iiq_score_chk       CHECK (score IS NULL OR (score >= 0 AND score <= 10))
);

CREATE INDEX IF NOT EXISTS iiq_session_pos_idx
  ON public.institute_interview_questions (session_id, position);

COMMIT;
