BEGIN;

ALTER TABLE public.institute_interview_sessions
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'text'
    CONSTRAINT iis_mode_chk CHECK (mode IN ('text', 'voice'));

COMMIT;
