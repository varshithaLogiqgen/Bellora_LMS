BEGIN;

-- Allow URL-based submission format on assignments
ALTER TABLE public.institute_assignments
  DROP CONSTRAINT IF EXISTS institute_assignments_submission_format_check;

ALTER TABLE public.institute_assignments
  ADD CONSTRAINT institute_assignments_submission_format_check
  CHECK (submission_format IN ('written', 'file', 'either', 'url'));

-- Allow students to submit a URL link on project-type assessments
ALTER TABLE public.institute_assignment_submissions
  ADD COLUMN IF NOT EXISTS submission_url text;

COMMIT;
