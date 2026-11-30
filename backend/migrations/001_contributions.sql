-- Run ONLY when public.contributions does not exist.
CREATE TABLE contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  kind text NOT NULL CHECK (kind IN ('document', 'video')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'in_review', 'approved', 'rejected')),
  original_filename text,
  stored_filename text,
  mime_type text,
  file_size bigint CHECK (file_size IS NULL OR file_size > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  CHECK (status = 'draft' OR submitted_at IS NOT NULL),
  CHECK (status = 'draft' OR stored_filename IS NOT NULL),
  CHECK (
    (stored_filename IS NULL AND original_filename IS NULL AND mime_type IS NULL AND file_size IS NULL)
    OR
    (stored_filename IS NOT NULL AND original_filename IS NOT NULL AND mime_type IS NOT NULL AND file_size IS NOT NULL)
  )
);
CREATE INDEX contributions_owner_idx
  ON contributions (user_id, organization_id, updated_at DESC);
