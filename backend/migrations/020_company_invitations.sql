-- Run ONLY when public.company_invitations does not exist.
CREATE TABLE company_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  role text NOT NULL CHECK (role IN ('company_admin', 'manager', 'employee')),
  department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  manager_membership_id uuid REFERENCES memberships(id) ON DELETE SET NULL,
  invited_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  accepted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (consumed_at IS NULL OR accepted_by_user_id IS NOT NULL)
);

CREATE INDEX company_invitations_org_idx
  ON company_invitations (organization_id, role, consumed_at, expires_at);

CREATE INDEX company_invitations_token_idx
  ON company_invitations (token_hash)
  WHERE consumed_at IS NULL;
