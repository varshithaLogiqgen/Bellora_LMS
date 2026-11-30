BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS institute_courses_id_organization_unique
  ON public.institute_courses (id, organization_id);

CREATE TABLE IF NOT EXISTS public.institute_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  organization_type text NOT NULL DEFAULT 'institute'
    CHECK (organization_type = 'institute'),
  course_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160),
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_batches_dates_check
    CHECK (end_date >= start_date),
  CONSTRAINT institute_batches_organization_fk
    FOREIGN KEY (organization_id, organization_type)
    REFERENCES public.organizations(id, type) ON DELETE CASCADE,
  CONSTRAINT institute_batches_course_fk
    FOREIGN KEY (course_id, organization_id)
    REFERENCES public.institute_courses(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_batches_id_organization_unique
    UNIQUE (id, organization_id)
);

CREATE INDEX IF NOT EXISTS institute_batches_course_idx
  ON public.institute_batches (organization_id, course_id, start_date);

CREATE TABLE IF NOT EXISTS public.institute_batch_teachers (
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  teacher_membership_id uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, teacher_membership_id),
  CONSTRAINT institute_batch_teachers_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_batch_teachers_membership_fk
    FOREIGN KEY (teacher_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_batch_teachers_membership_idx
  ON public.institute_batch_teachers (teacher_membership_id, batch_id);

COMMIT;
