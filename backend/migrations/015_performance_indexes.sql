-- Speed up the /me endpoint and all workspace auth checks.
-- Every page load queries memberships by user_id + organization_type + status.
-- The existing unique index is on (organization_id, user_id) which doesn't help here.

CREATE INDEX IF NOT EXISTS memberships_user_type_status_idx
  ON public.memberships (user_id, organization_type, status);

-- Speed up organization lookups (every mutate() call does this)
CREATE INDEX IF NOT EXISTS organizations_type_status_idx
  ON public.organizations (type, status)
  WHERE status = 'active';

-- Speed up notification queries (kind prefix filter)
CREATE INDEX IF NOT EXISTS notifications_kind_user_idx
  ON public.notifications (recipient_user_id, kind, created_at DESC);
