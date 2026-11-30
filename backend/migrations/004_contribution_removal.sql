BEGIN;

DO $$
BEGIN
  IF to_regclass('public.contributions') IS NULL THEN
    RAISE EXCEPTION 'Apply 001_contributions.sql and 002_contribution_metadata_publishing.sql first.';
  END IF;
END $$;

ALTER TABLE public.contributions
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.contributions
  DROP CONSTRAINT IF EXISTS contributions_workflow_status_check,
  ADD CONSTRAINT contributions_workflow_status_check
    CHECK (status IN (
      'draft', 'submitted', 'in_review', 'changes_requested',
      'rejected', 'published', 'withdrawn'
    ));

CREATE UNIQUE INDEX IF NOT EXISTS contributions_id_organization_unique
  ON public.contributions (id, organization_id);

CREATE TABLE IF NOT EXISTS public.contribution_removal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contribution_id uuid NOT NULL,
  requester_user_id uuid NOT NULL REFERENCES public.users(id),
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_user_id uuid REFERENCES public.users(id),
  review_feedback text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CONSTRAINT contribution_removal_request_review_check CHECK (
    (status = 'pending' AND reviewed_by_user_id IS NULL AND reviewed_at IS NULL)
    OR (status <> 'pending' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CONSTRAINT contribution_removal_request_company_fk
    FOREIGN KEY (contribution_id, organization_id)
    REFERENCES public.contributions (id, organization_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS contribution_removal_one_pending_request
  ON public.contribution_removal_requests (contribution_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS contribution_removal_requests_company_idx
  ON public.contribution_removal_requests (organization_id, status, requested_at DESC);

CREATE TABLE IF NOT EXISTS public.contribution_removal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contribution_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  request_id uuid REFERENCES public.contribution_removal_requests(id),
  action text NOT NULL CHECK (action IN ('withdrawn', 'requested', 'request_rejected', 'removed')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contribution_removal_event_company_fk
    FOREIGN KEY (contribution_id, organization_id)
    REFERENCES public.contributions (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS contribution_removal_events_contribution_idx
  ON public.contribution_removal_events (organization_id, contribution_id, created_at);

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_email text NOT NULL,
  subject text NOT NULL,
  text_body text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_outbox_pending_idx
  ON public.email_outbox (available_at, created_at)
  WHERE status IN ('pending', 'sending');

COMMIT;
