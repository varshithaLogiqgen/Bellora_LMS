BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  title text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  passing_score numeric(5, 2) NOT NULL DEFAULT 70
    CHECK (passing_score BETWEEN 1 AND 100),
  attempt_limit integer NOT NULL DEFAULT 1
    CHECK (attempt_limit BETWEEN 1 AND 50),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_quizzes_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_quizzes_id_batch_org_unique
    UNIQUE (id, batch_id, organization_id)
);

CREATE INDEX IF NOT EXISTS institute_quizzes_batch_status_idx
  ON public.institute_quizzes (organization_id, batch_id, status, created_at);

CREATE TABLE IF NOT EXISTS public.institute_quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  prompt text NOT NULL DEFAULT '',
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  CONSTRAINT institute_quiz_questions_quiz_fk
    FOREIGN KEY (quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quizzes(id, batch_id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_quiz_questions_id_quiz_scope_unique
    UNIQUE (id, quiz_id, batch_id, organization_id)
);

CREATE TABLE IF NOT EXISTS public.institute_quiz_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL,
  quiz_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  option_text text NOT NULL DEFAULT '',
  is_correct boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  CONSTRAINT institute_quiz_options_question_fk
    FOREIGN KEY (question_id, quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quiz_questions(id, quiz_id, batch_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_quiz_options_id_question_scope_unique
    UNIQUE (id, question_id, quiz_id, batch_id, organization_id)
);

CREATE INDEX IF NOT EXISTS institute_quiz_options_question_idx
  ON public.institute_quiz_options (question_id, position);

CREATE TABLE IF NOT EXISTS public.institute_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  quiz_id uuid NOT NULL,
  student_membership_id uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  request_key uuid NOT NULL,
  score numeric(5, 2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  passed boolean NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_quiz_attempts_quiz_fk
    FOREIGN KEY (quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quizzes(id, batch_id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_quiz_attempts_enrollment_fk
    FOREIGN KEY (batch_id, student_membership_id)
    REFERENCES public.institute_batch_enrollments(batch_id, student_membership_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_quiz_attempts_id_scope_unique
    UNIQUE (id, quiz_id, batch_id, organization_id),
  CONSTRAINT institute_quiz_attempts_number_unique
    UNIQUE (quiz_id, student_membership_id, attempt_number),
  CONSTRAINT institute_quiz_attempts_request_unique
    UNIQUE (quiz_id, student_membership_id, request_key)
);

CREATE INDEX IF NOT EXISTS institute_quiz_attempts_student_idx
  ON public.institute_quiz_attempts (quiz_id, student_membership_id, attempt_number);

CREATE TABLE IF NOT EXISTS public.institute_quiz_attempt_answers (
  attempt_id uuid NOT NULL,
  quiz_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  question_id uuid NOT NULL,
  option_id uuid NOT NULL,
  CONSTRAINT institute_quiz_attempt_answers_pk
    PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT institute_quiz_attempt_answers_attempt_fk
    FOREIGN KEY (attempt_id, quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quiz_attempts(id, quiz_id, batch_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_quiz_attempt_answers_question_fk
    FOREIGN KEY (question_id, quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quiz_questions(id, quiz_id, batch_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_quiz_attempt_answers_option_fk
    FOREIGN KEY (option_id, question_id, quiz_id, batch_id, organization_id)
    REFERENCES public.institute_quiz_options
      (id, question_id, quiz_id, batch_id, organization_id)
    ON DELETE CASCADE
);

COMMIT;
