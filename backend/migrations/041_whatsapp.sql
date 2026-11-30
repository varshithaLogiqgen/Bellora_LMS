-- Migration 041: WhatsApp delivery — phone numbers, opt-in, send log
-- Run in pgAdmin after 040_institute_goal_progress.sql.

BEGIN;

-- ── Phone number on users (E.164 format) ────────────────────────────────────

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone text;

ALTER TABLE public.users
  ADD CONSTRAINT users_phone_e164_check
    CHECK (phone IS NULL OR phone ~ '^\+[1-9]\d{6,14}$');

-- ── Per-organisation WhatsApp opt-in on memberships ─────────────────────────

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS whatsapp_opted_in boolean NOT NULL DEFAULT false;

-- ── WhatsApp send log (one entry per notification, prevents duplicates) ─────

CREATE TABLE IF NOT EXISTS public.whatsapp_send_log (
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  notification_id   uuid        NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  recipient_user_id uuid        NOT NULL,
  organization_id   uuid        NOT NULL,
  template_name     text        NOT NULL,
  phone             text        NOT NULL,
  status            text        NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'sent', 'failed')),
  wa_message_id     text,
  error_message     text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  sent_at           timestamptz,
  PRIMARY KEY (id),
  CONSTRAINT wsl_notification_unique UNIQUE (notification_id)
);

CREATE INDEX IF NOT EXISTS wsl_status_idx
  ON public.whatsapp_send_log (status, created_at);

COMMIT;
