BEGIN;

ALTER TABLE public.institute_batches
  ADD COLUMN IF NOT EXISTS enrollment_open boolean NOT NULL DEFAULT false;

ALTER TABLE public.institute_batches
  ALTER COLUMN enrollment_open SET DEFAULT false;

CREATE TABLE IF NOT EXISTS public.institute_batch_enrollments (
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  student_membership_id uuid NOT NULL,
  enrolled_by_user_id uuid NOT NULL REFERENCES public.users(id),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, student_membership_id),
  CONSTRAINT institute_batch_enrollments_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_batch_enrollments_membership_fk
    FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_batch_enrollments_student_idx
  ON public.institute_batch_enrollments (student_membership_id, enrolled_at DESC);

COMMIT;
