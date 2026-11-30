BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS institute_chapter_materials_id_batch_org_unique
  ON public.institute_chapter_materials (id, batch_id, organization_id);

CREATE TABLE IF NOT EXISTS public.institute_material_progress (
  batch_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  student_membership_id uuid NOT NULL,
  material_id uuid NOT NULL,
  position_seconds numeric(10, 2) NOT NULL DEFAULT 0
    CHECK (position_seconds >= 0),
  completed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, student_membership_id, material_id),
  CONSTRAINT institute_material_progress_enrollment_fk
    FOREIGN KEY (batch_id, student_membership_id)
    REFERENCES public.institute_batch_enrollments(batch_id, student_membership_id)
    ON DELETE CASCADE,
  CONSTRAINT institute_material_progress_material_fk
    FOREIGN KEY (material_id, batch_id, organization_id)
    REFERENCES public.institute_chapter_materials(id, batch_id, organization_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_material_progress_student_batch_idx
  ON public.institute_material_progress (student_membership_id, batch_id, updated_at DESC);

COMMIT;
