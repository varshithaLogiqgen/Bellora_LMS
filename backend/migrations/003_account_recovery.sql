BEGIN;

CREATE TABLE IF NOT EXISTS public.company_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email)),
  role text NOT NULL CHECK (role IN ('company_admin', 'manager', 'employee')),
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  manager_membership_id uuid REFERENCES public.memberships(id) ON DELETE SET NULL,
  invited_by_user_id uuid NOT NULL REFERENCES public.users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  accepted_by_user_id uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_invitations_manager_role_check
    CHECK (role = 'employee' OR manager_membership_id IS NULL)
);

CREATE INDEX IF NOT EXISTS company_invitations_pending_idx
  ON public.company_invitations (organization_id, expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.account_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_recovery_tokens_user_idx
  ON public.account_recovery_tokens (user_id, expires_at)
  WHERE consumed_at IS NULL;

COMMIT;
