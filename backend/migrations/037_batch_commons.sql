BEGIN;

-- ── Posts ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.batch_commons_posts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  batch_id              uuid NOT NULL,
  author_membership_id  uuid NOT NULL,
  category              text NOT NULL CHECK (category IN ('ask_the_batch','build_together')),
  title                 text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 300),
  body                  text NOT NULL DEFAULT '',
  is_locked             boolean NOT NULL DEFAULT false,
  is_hidden             boolean NOT NULL DEFAULT false,
  is_removed            boolean NOT NULL DEFAULT false,
  challenge_id          uuid,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bcp_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bcp_author_fk
    FOREIGN KEY (author_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS bcp_batch_idx
  ON public.batch_commons_posts (organization_id, batch_id, created_at DESC);

-- ── Replies ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.batch_commons_replies (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  batch_id              uuid NOT NULL,
  post_id               uuid NOT NULL REFERENCES public.batch_commons_posts(id) ON DELETE CASCADE,
  author_membership_id  uuid NOT NULL,
  body                  text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 5000),
  is_highlighted        boolean NOT NULL DEFAULT false,
  is_hidden             boolean NOT NULL DEFAULT false,
  is_removed            boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bcr_author_fk
    FOREIGN KEY (author_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS bcr_post_idx
  ON public.batch_commons_replies (post_id, created_at);

-- ── Reports ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.batch_commons_reports (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  batch_id              uuid NOT NULL,
  post_id               uuid,
  reply_id              uuid,
  reporter_membership_id uuid NOT NULL,
  reason                text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 500),
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewed','dismissed')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bcreport_reporter_fk
    FOREIGN KEY (reporter_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bcreport_target_check
    CHECK (post_id IS NOT NULL OR reply_id IS NOT NULL)
);

-- ── Moderation log ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.batch_commons_mod_log (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  batch_id              uuid NOT NULL,
  moderator_membership_id uuid NOT NULL,
  action                text NOT NULL CHECK (action IN ('hide','unhide','remove','lock','unlock','highlight','unhighlight','flag')),
  post_id               uuid,
  reply_id              uuid,
  reason                text NOT NULL DEFAULT '',
  created_at            timestamptz NOT NULL DEFAULT now()
);

-- ── Challenges (teacher turns a thread into a challenge) ──────────────────────
CREATE TABLE IF NOT EXISTS public.batch_commons_challenges (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  batch_id              uuid NOT NULL,
  source_post_id        uuid NOT NULL REFERENCES public.batch_commons_posts(id) ON DELETE CASCADE,
  created_by_membership_id uuid NOT NULL,
  title                 text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 300),
  description           text NOT NULL DEFAULT '',
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bcc_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE
);

-- Back-link: post.challenge_id -> challenges.id
ALTER TABLE public.batch_commons_posts
  ADD CONSTRAINT bcp_challenge_fk
  FOREIGN KEY (challenge_id) REFERENCES public.batch_commons_challenges(id) ON DELETE SET NULL;

COMMIT;
