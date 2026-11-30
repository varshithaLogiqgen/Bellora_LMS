BEGIN;

CREATE TABLE IF NOT EXISTS public.teacher_profiles (
  membership_id    uuid        NOT NULL,
  organization_id  uuid        NOT NULL,
  bio              text        NOT NULL DEFAULT '',
  teaching_summary text        NOT NULL DEFAULT '',
  years_experience int,
  qualification    text        NOT NULL DEFAULT '',
  specializations  text[]      NOT NULL DEFAULT '{}',
  certifications   jsonb       NOT NULL DEFAULT '[]',
  linkedin_url     text        NOT NULL DEFAULT '',
  website_url      text        NOT NULL DEFAULT '',
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, organization_id),
  CONSTRAINT teacher_profiles_membership_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

COMMIT;
