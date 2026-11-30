BEGIN;

ALTER TABLE public.institute_batches
  ADD COLUMN IF NOT EXISTS completion_rules jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'institute_batches_completion_rules_array_check'
      AND conrelid = 'public.institute_batches'::regclass
  ) THEN
    ALTER TABLE public.institute_batches
      ADD CONSTRAINT institute_batches_completion_rules_array_check
      CHECK (jsonb_typeof(completion_rules) = 'array');
  END IF;
END
$$;

ALTER TABLE public.institute_batch_enrollments
  ADD COLUMN IF NOT EXISTS completion_rules_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'institute_batch_enrollments_completion_snapshot_array_check'
      AND conrelid = 'public.institute_batch_enrollments'::regclass
  ) THEN
    ALTER TABLE public.institute_batch_enrollments
      ADD CONSTRAINT institute_batch_enrollments_completion_snapshot_array_check
      CHECK (
        completion_rules_snapshot IS NULL
        OR jsonb_typeof(completion_rules_snapshot) = 'array'
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS institute_batch_enrollments_scope_unique
  ON public.institute_batch_enrollments
    (organization_id, batch_id, student_membership_id);

CREATE TABLE IF NOT EXISTS public.institute_completion_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_membership_id uuid NOT NULL,
  student_name text NOT NULL,
  institute_name text NOT NULL,
  course_name text NOT NULL,
  batch_name text NOT NULL,
  completed_at timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_completion_certificates_enrollment_fk
    FOREIGN KEY (organization_id, batch_id, student_membership_id)
    REFERENCES public.institute_batch_enrollments
      (organization_id, batch_id, student_membership_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_completion_certificates_enrollment_unique
    UNIQUE (batch_id, student_membership_id)
);

CREATE INDEX IF NOT EXISTS institute_completion_certificates_student_idx
  ON public.institute_completion_certificates
    (organization_id, student_membership_id, issued_at DESC);

COMMIT;
