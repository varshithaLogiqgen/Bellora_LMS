-- Migration 027: Jobs & Placements API sync infrastructure
-- Extends institute_placements with import tracking columns,
-- and adds per-org sync configuration and sync run history tables.
--
-- Run in pgAdmin: open Query Tool connected to your Bellora database, paste entire file, Execute.

BEGIN;

-- ── Extend institute_placements with import-tracking columns ─────────────────

ALTER TABLE public.institute_placements
  ADD COLUMN import_source          text,
  ADD COLUMN import_external_id     text,
  ADD COLUMN import_source_url      text,
  ADD COLUMN import_first_seen_at   timestamptz,
  ADD COLUMN import_last_synced_at  timestamptz,
  ADD COLUMN import_provider_updated_at timestamptz,
  ADD COLUMN import_review_status   text,
  ADD COLUMN import_admin_notes     text;

-- NULL import_source = manual Admin-created listing (never touched by sync)
-- Non-NULL import_source = API-imported listing

ALTER TABLE public.institute_placements
  ADD CONSTRAINT ip_import_review_check CHECK (
    import_review_status IS NULL
    OR import_review_status IN ('pending_review', 'approved', 'hidden')
  );

-- Idempotency: same provider listing can only exist once per org
CREATE UNIQUE INDEX ip_import_unique_idx
  ON public.institute_placements (organization_id, import_source, import_external_id)
  WHERE import_source IS NOT NULL;

-- ── Per-org sync configuration ────────────────────────────────────────────────

CREATE TABLE public.institute_placement_sync_config (
  id                      uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id         uuid        NOT NULL,
  provider                text,                        -- e.g. 'jsearch'; NULL = not configured
  enabled                 boolean     NOT NULL DEFAULT false,
  auto_publish            boolean     NOT NULL DEFAULT false,
  keywords                text[]      NOT NULL DEFAULT '{}',
  locations               text[]      NOT NULL DEFAULT '{}',
  experience_levels       text[]      NOT NULL DEFAULT '{}',
  sync_types              text[]      NOT NULL DEFAULT ARRAY['job','internship'],
  sync_interval_minutes   int         NOT NULL DEFAULT 60,
  last_sync_started_at    timestamptz,
  last_sync_succeeded_at  timestamptz,
  next_sync_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipsc_pkey PRIMARY KEY (id),
  CONSTRAINT ipsc_org_unique UNIQUE (organization_id),
  CONSTRAINT ipsc_org_fk FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),
  CONSTRAINT ipsc_provider_check CHECK (
    provider IS NULL OR provider IN ('jsearch')
  ),
  CONSTRAINT ipsc_interval_check CHECK (sync_interval_minutes >= 15)
);

-- ── Sync run history ──────────────────────────────────────────────────────────

CREATE TABLE public.institute_placement_sync_runs (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL,
  provider        text,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  status          text        NOT NULL DEFAULT 'running',
  triggered_by    text        NOT NULL DEFAULT 'scheduler',
  fetched         int         NOT NULL DEFAULT 0,
  imported        int         NOT NULL DEFAULT 0,
  updated_count   int         NOT NULL DEFAULT 0,
  skipped         int         NOT NULL DEFAULT 0,
  failed_count    int         NOT NULL DEFAULT 0,
  error_message   text,

  CONSTRAINT ipsr_pkey PRIMARY KEY (id),
  CONSTRAINT ipsr_org_fk FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),
  CONSTRAINT ipsr_status_check CHECK (
    status IN ('running', 'success', 'failed', 'skipped')
  ),
  CONSTRAINT ipsr_triggered_check CHECK (
    triggered_by IN ('scheduler', 'admin')
  )
);

-- Index for fast lookup of recent runs per org
CREATE INDEX ipsr_org_started_idx
  ON public.institute_placement_sync_runs (organization_id, started_at DESC);

-- Index for finding all API-imported listings per org
CREATE INDEX ip_import_source_idx
  ON public.institute_placements (organization_id, import_source, import_review_status)
  WHERE import_source IS NOT NULL;

COMMIT;
