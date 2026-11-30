BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_course_teachers (
  course_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  teacher_membership_id uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, teacher_membership_id),
  CONSTRAINT institute_course_teachers_course_fk
    FOREIGN KEY (course_id, organization_id)
    REFERENCES public.institute_courses(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_course_teachers_membership_fk
    FOREIGN KEY (teacher_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_course_teachers_membership_idx
  ON public.institute_course_teachers (teacher_membership_id, course_id);

COMMIT;
