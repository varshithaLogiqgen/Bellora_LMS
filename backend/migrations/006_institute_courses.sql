BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  organization_type text NOT NULL DEFAULT 'institute'
    CHECK (organization_type = 'institute'),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '',
  prerequisites text NOT NULL DEFAULT '',
  completion_requirements text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_courses_organization_fk
    FOREIGN KEY (organization_id, organization_type)
    REFERENCES public.organizations(id, type) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_courses_catalog_idx
  ON public.institute_courses (organization_id, status, lower(title));

COMMIT;
