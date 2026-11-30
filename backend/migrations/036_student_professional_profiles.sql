BEGIN;

CREATE TABLE IF NOT EXISTS public.student_professional_profiles (
  membership_id    uuid        NOT NULL,
  organization_id  uuid        NOT NULL,
  headline         text        NOT NULL DEFAULT '',
  target_role      text        NOT NULL DEFAULT '',
  about            text        NOT NULL DEFAULT '',
  skills           text[]      NOT NULL DEFAULT '{}',
  github_url       text        NOT NULL DEFAULT '',
  linkedin_url     text        NOT NULL DEFAULT '',
  portfolio_url    text        NOT NULL DEFAULT '',
  extra_links      jsonb       NOT NULL DEFAULT '[]',
  featured_projects jsonb      NOT NULL DEFAULT '[]',
  education        jsonb       NOT NULL DEFAULT '[]',
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, organization_id),
  CONSTRAINT student_professional_profiles_membership_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

COMMIT;
