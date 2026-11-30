BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE organization_type = 'institute'
      AND role NOT IN ('institute_admin', 'teacher', 'student')
  ) THEN
    RAISE EXCEPTION
      'Existing Institute roles must be mapped to institute_admin, teacher, or student before applying this migration.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE organization_type = 'institute'
    GROUP BY organization_id, user_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate Institute memberships must be resolved before applying this migration.';
  END IF;
END $$;

ALTER TABLE public.memberships
  DROP CONSTRAINT IF EXISTS memberships_institute_role_check,
  DROP CONSTRAINT IF EXISTS memberships_check;

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_check
  CHECK (
    (organization_type = 'company'
      AND role IN ('employee', 'manager', 'company_admin'))
    OR
    (organization_type = 'institute'
      AND role IN ('institute_admin', 'teacher', 'student'))
  );

CREATE UNIQUE INDEX IF NOT EXISTS memberships_institute_person_unique
  ON public.memberships (organization_id, user_id)
  WHERE organization_type = 'institute';

COMMIT;
