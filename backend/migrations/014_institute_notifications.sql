BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  teacher_membership_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_announcements_batch_fk
    FOREIGN KEY (organization_id, batch_id)
    REFERENCES public.institute_batches (organization_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_announcements_batch_idx
  ON public.institute_announcements (organization_id, batch_id, created_at DESC);

COMMIT;
