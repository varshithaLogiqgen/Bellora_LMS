-- Run ONLY when public.platform_activity_log does not exist.
CREATE TABLE platform_activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (
    action IN ('org_created', 'org_suspended', 'org_reactivated', 'invitation_replaced')
  ),
  organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
  organization_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX platform_activity_log_created_idx
  ON platform_activity_log (created_at DESC);
