BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  title text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  deadline timestamptz,
  maximum_score numeric(8, 2) NOT NULL DEFAULT 100
    CHECK (maximum_score > 0),
  submission_format text NOT NULL DEFAULT 'either'
    CHECK (submission_format IN ('written', 'file', 'either')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_assignments_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_assignments_id_batch_org_unique
    UNIQUE (id, batch_id, organization_id),
  CONSTRAINT institute_assignments_published_check
    CHECK (
      status = 'draft'
      OR (
        char_length(trim(title)) > 0
        AND char_length(trim(instructions)) > 0
        AND deadline IS NOT NULL
      )
    )
);

CREATE INDEX IF NOT EXISTS institute_assignments_batch_status_deadline_idx
  ON public.institute_assignments (batch_id, status, deadline);

CREATE TABLE IF NOT EXISTS public.institute_assignment_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  student_membership_id uuid NOT NULL,
  written_answer text NOT NULL DEFAULT '',
  stored_filename text,
  original_filename text,
  mime_type text,
  file_size bigint,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  score numeric(8, 2),
  feedback text NOT NULL DEFAULT '',
  graded_by_user_id uuid REFERENCES public.users(id),
  graded_at timestamptz,
  released_at timestamptz,
  CONSTRAINT institute_assignment_submissions_assignment_fk
    FOREIGN KEY (assignment_id, batch_id, organization_id)
    REFERENCES public.institute_assignments(id, batch_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_assignment_submissions_enrollment_fk
    FOREIGN KEY (batch_id, student_membership_id)
    REFERENCES public.institute_batch_enrollments(batch_id, student_membership_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_assignment_submissions_once
    UNIQUE (assignment_id, student_membership_id),
  CONSTRAINT institute_assignment_submissions_file_check
    CHECK (
      (stored_filename IS NULL AND original_filename IS NULL AND mime_type IS NULL AND file_size IS NULL)
      OR
      (stored_filename IS NOT NULL AND original_filename IS NOT NULL
        AND mime_type IS NOT NULL AND file_size > 0)
    ),
  CONSTRAINT institute_assignment_submissions_grade_check
    CHECK (
      (score IS NULL AND graded_by_user_id IS NULL AND graded_at IS NULL AND released_at IS NULL)
      OR
      (score IS NOT NULL AND graded_by_user_id IS NOT NULL AND graded_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS institute_assignment_submissions_student_idx
  ON public.institute_assignment_submissions (student_membership_id, submitted_at DESC);

COMMIT;
