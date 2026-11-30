BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_mentoring_sessions (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid        NOT NULL,
  student_membership_id  uuid        NOT NULL,
  teacher_membership_id  uuid        NOT NULL,
  batch_id               uuid,
  course_id              uuid,
  topic                  text        NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 300),
  notes                  text        CHECK (notes IS NULL OR char_length(notes) <= 2000),
  requested_time         timestamptz NOT NULL,
  proposed_time          timestamptz,
  confirmed_time         timestamptz,
  duration_minutes       int         NOT NULL DEFAULT 15,
  zoom_join_url          text,
  status                 text        NOT NULL DEFAULT 'pending'
    CONSTRAINT ims_status_chk CHECK (status IN ('pending','new_time_proposed','confirmed','declined','cancelled','completed')),
  decline_note           text        CHECK (decline_note IS NULL OR char_length(decline_note) <= 1000),
  cancel_note            text        CHECK (cancel_note IS NULL OR char_length(cancel_note) <= 1000),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ims_org_fk
    FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),

  CONSTRAINT ims_student_fk
    FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),

  CONSTRAINT ims_teacher_fk
    FOREIGN KEY (teacher_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

CREATE INDEX IF NOT EXISTS ims_student_idx
  ON public.institute_mentoring_sessions (organization_id, student_membership_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ims_teacher_idx
  ON public.institute_mentoring_sessions (organization_id, teacher_membership_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ims_confirmed_time_idx
  ON public.institute_mentoring_sessions (organization_id, confirmed_time)
  WHERE status = 'confirmed';

COMMIT;
