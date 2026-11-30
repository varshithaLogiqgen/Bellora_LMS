-- Migration 028: Institute Announcements (full draft/publish/audience workflow)
-- Replaces the old batch-scoped prototype; run in pgAdmin Query Tool.
-- The old institute_announcements table (if it exists) is dropped and recreated.

BEGIN;

DROP TABLE IF EXISTS public.institute_announcement_reads   CASCADE;
DROP TABLE IF EXISTS public.institute_announcement_batches CASCADE;
DROP TABLE IF EXISTS public.institute_announcements        CASCADE;

-- ── Main announcements table ──────────────────────────────────────────────────

CREATE TABLE public.institute_announcements (
  id                        uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id           uuid        NOT NULL,
  author_membership_id      uuid        NOT NULL,

  title                     text        NOT NULL,
  message                   text        NOT NULL,
  audience_type             text        NOT NULL,          -- 'all' | 'selected_batches'
  is_important              boolean     NOT NULL DEFAULT false,
  status                    text        NOT NULL DEFAULT 'draft',  -- 'draft' | 'published' | 'removed'

  published_at              timestamptz,
  removed_at                timestamptz,
  removed_by_membership_id  uuid,

  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ia_pkey PRIMARY KEY (id),
  CONSTRAINT ia_org_fk FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),
  CONSTRAINT ia_author_fk FOREIGN KEY (author_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),
  CONSTRAINT ia_remover_fk FOREIGN KEY (removed_by_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),
  CONSTRAINT ia_audience_check CHECK (audience_type IN ('all', 'selected_batches')),
  CONSTRAINT ia_status_check   CHECK (status IN ('draft', 'published', 'removed'))
);

CREATE INDEX ia_org_status_idx  ON public.institute_announcements (organization_id, status);
CREATE INDEX ia_org_author_idx  ON public.institute_announcements (organization_id, author_membership_id);
CREATE INDEX ia_published_idx   ON public.institute_announcements (organization_id, published_at DESC)
  WHERE status = 'published';

-- ── Selected-batch targeting ───────────────────────────────────────────────────

CREATE TABLE public.institute_announcement_batches (
  announcement_id  uuid NOT NULL,
  batch_id         uuid NOT NULL,
  organization_id  uuid NOT NULL,

  CONSTRAINT iab_pkey PRIMARY KEY (announcement_id, batch_id),
  CONSTRAINT iab_announcement_fk FOREIGN KEY (announcement_id)
    REFERENCES public.institute_announcements (id) ON DELETE CASCADE
);

CREATE INDEX iab_announcement_idx ON public.institute_announcement_batches (announcement_id);

-- ── Per-student read state ────────────────────────────────────────────────────

CREATE TABLE public.institute_announcement_reads (
  announcement_id       uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,
  organization_id       uuid        NOT NULL,
  read_at               timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT iar_pkey PRIMARY KEY (announcement_id, student_membership_id),
  CONSTRAINT iar_announcement_fk FOREIGN KEY (announcement_id)
    REFERENCES public.institute_announcements (id) ON DELETE CASCADE,
  CONSTRAINT iar_membership_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

CREATE INDEX iar_student_idx ON public.institute_announcement_reads (student_membership_id, organization_id);

COMMIT;
