BEGIN;

DO $$
BEGIN
  IF to_regclass('public.contributions') IS NULL THEN
    RAISE EXCEPTION 'Run 001_contributions.sql in bellora_lms first, then run this migration.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'memberships'
      AND column_name = 'manager_membership_id'
  ) THEN
    RAISE EXCEPTION 'Apply the Task 1 manager-assignment migration first.';
  END IF;
END $$;

ALTER TABLE public.contributions
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS reviewer_membership_id uuid,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS file_uploaded_at timestamptz;

-- The supplied 001 migration used unnamed status-related CHECKs.
-- Replace those CHECKs without touching filename/size/title constraints.
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.contributions'::regclass
      AND contype = 'c'
      AND (
        SELECT attnum FROM pg_attribute
        WHERE attrelid = 'public.contributions'::regclass
          AND attname = 'status'
      ) = ANY(conkey)
  LOOP
    EXECUTE format('ALTER TABLE public.contributions DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

-- Historical approved records were already approved, so retain that meaning.
UPDATE public.contributions
SET status = 'published',
    published_at = COALESCE(published_at, updated_at, created_at)
WHERE status = 'approved';

-- Historical first-upload time was not recorded separately.
-- Use creation time for legacy files; new uploads use their actual upload time.
UPDATE public.contributions
SET file_uploaded_at = created_at
WHERE stored_filename IS NOT NULL AND file_uploaded_at IS NULL;

ALTER TABLE public.contributions
  ADD CONSTRAINT contributions_workflow_status_check
    CHECK (status IN ('draft', 'submitted', 'in_review', 'changes_requested', 'rejected', 'published')),
  ADD CONSTRAINT contributions_submission_time_check
    CHECK (status NOT IN ('submitted', 'in_review', 'changes_requested', 'rejected') OR submitted_at IS NOT NULL),
  ADD CONSTRAINT contributions_workflow_file_check
    CHECK (status = 'draft' OR stored_filename IS NOT NULL),
  ADD CONSTRAINT contributions_publication_time_check
    CHECK (status <> 'published' OR published_at IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS memberships_id_company_contributions_unique
  ON public.memberships (id, organization_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.contributions'::regclass
      AND conname = 'contributions_reviewer_company_fk') THEN
    ALTER TABLE public.contributions
      ADD CONSTRAINT contributions_reviewer_company_fk
      FOREIGN KEY (reviewer_membership_id, organization_id)
      REFERENCES public.memberships (id, organization_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.contributions'::regclass
      AND conname = 'contributions_category_check') THEN
    ALTER TABLE public.contributions ADD CONSTRAINT contributions_category_check
      CHECK (char_length(trim(category)) BETWEEN 1 AND 80);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.contributions'::regclass
      AND conname = 'contributions_tags_count_check') THEN
    ALTER TABLE public.contributions ADD CONSTRAINT contributions_tags_count_check
      CHECK (cardinality(tags) <= 10);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS contributions_review_queue_idx
  ON public.contributions (organization_id, reviewer_membership_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS contributions_published_idx
  ON public.contributions (organization_id, published_at DESC)
  WHERE status = 'published';

-- Route legacy pending Employee submissions when a valid Manager exists.
WITH effective_memberships AS (
  SELECT DISTINCT ON (m.organization_id, m.user_id)
    m.organization_id, m.user_id, m.role, m.manager_membership_id
  FROM public.memberships m
  JOIN public.users author ON author.id = m.user_id AND author.status = 'active'
  WHERE m.organization_type = 'company' AND m.status = 'active'
  ORDER BY m.organization_id, m.user_id,
    CASE m.role WHEN 'company_admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,
    m.created_at, m.id
)
UPDATE public.contributions c
SET reviewer_membership_id = manager.id
FROM effective_memberships author,
     public.memberships manager,
     public.users manager_user
WHERE c.user_id = author.user_id AND c.organization_id = author.organization_id
  AND author.role = 'employee'
  AND manager.id = author.manager_membership_id
  AND manager.organization_id = c.organization_id
  AND manager.organization_type = 'company' AND manager.role = 'manager'
  AND manager.status = 'active'
  AND manager_user.id = manager.user_id AND manager_user.status = 'active'
  AND manager.user_id <> c.user_id
  AND c.status IN ('submitted', 'in_review') AND c.reviewer_membership_id IS NULL;

-- Old unassigned submissions cannot be reviewed. Return them to drafts so
-- authors can resubmit after assignment, or explicitly publish if authorized.
-- Keep their original submission timestamp, metadata, and files.
UPDATE public.contributions
SET status = 'draft'
WHERE status IN ('submitted', 'in_review') AND reviewer_membership_id IS NULL;

COMMIT;
