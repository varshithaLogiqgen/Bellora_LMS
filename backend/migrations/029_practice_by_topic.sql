-- Migration 029: Practice by Topic — saved questions
-- Run in pgAdmin Query Tool.

BEGIN;

CREATE TABLE public.institute_practice_saved_questions (
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id       uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,

  -- Where the question came from
  source                text        NOT NULL,  -- 'bank' | 'ai'

  topic                 text        NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 300),
  subtopic              text        CHECK (subtopic IS NULL OR char_length(subtopic) <= 200),
  difficulty            text        NOT NULL,

  question_text         text        NOT NULL CHECK (char_length(question_text) BETWEEN 1 AND 3000),
  answer_text           text        NOT NULL CHECK (char_length(answer_text) BETWEEN 1 AND 5000),
  explanation           text        CHECK (explanation IS NULL OR char_length(explanation) <= 2000),

  -- For bank questions: original bank item id (nullable for AI-generated)
  bank_question_id      text,

  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipsq_pkey      PRIMARY KEY (id),
  CONSTRAINT ipsq_source_chk CHECK (source IN ('bank', 'ai')),
  CONSTRAINT ipsq_diff_chk   CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  CONSTRAINT ipsq_org_fk     FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id) ON DELETE CASCADE,
  CONSTRAINT ipsq_membership_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX ipsq_student_org_idx
  ON public.institute_practice_saved_questions (organization_id, student_membership_id, created_at DESC);

-- Prevent saving the exact same bank question twice
CREATE UNIQUE INDEX ipsq_bank_unique_idx
  ON public.institute_practice_saved_questions (student_membership_id, organization_id, bank_question_id)
  WHERE bank_question_id IS NOT NULL;

COMMIT;
