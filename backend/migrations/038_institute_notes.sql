BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_notes (
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  membership_id    uuid        NOT NULL,
  organization_id  uuid        NOT NULL,
  title            text        NOT NULL DEFAULT '',
  body             text        NOT NULL DEFAULT '',
  is_archived      boolean     NOT NULL DEFAULT false,
  drive_file_id    text,
  drive_file_url   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  CONSTRAINT institute_notes_membership_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_notes_owner_idx
  ON public.institute_notes (membership_id, organization_id, is_archived, updated_at DESC);

COMMIT;
