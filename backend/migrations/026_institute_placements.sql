-- Migration 026: Jobs & Placements module for institute workspaces
-- Run in pgAdmin: open Query Tool connected to your Bellora database, paste entire file, Execute.

BEGIN;

-- ── Opportunities (internal drives, external jobs/internships) ────────────────

CREATE TABLE public.institute_placements (
  id                        uuid        NOT NULL DEFAULT gen_random_uuid(),
  organization_id           uuid        NOT NULL,
  opportunity_type          text        NOT NULL,
  status                    text        NOT NULL DEFAULT 'draft',

  -- Company / role
  company_name              text        NOT NULL,
  job_title                 text        NOT NULL,
  description               text        NOT NULL DEFAULT '',
  responsibilities          text,
  required_qualifications   text,
  required_skills           text[]      NOT NULL DEFAULT '{}',
  experience_requirements   text,
  salary_package            text,
  location                  text,
  work_mode                 text,
  employment_type           text,

  -- Audience
  audience_type             text        NOT NULL DEFAULT 'all',
  additional_eligibility    text,

  -- Deadline (registration deadline for internal; application deadline for external)
  deadline_at               timestamptz,

  -- Internal drive specific
  drive_date_at             timestamptz,
  venue                     text,
  selection_rounds          text,
  coordinator_contact       text,

  -- External opportunity specific
  external_url              text,
  internship_duration       text,

  -- Metadata
  created_by_membership_id  uuid        NOT NULL,
  published_at              timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ip_pkey PRIMARY KEY (id),
  CONSTRAINT ip_org_fk FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id),
  CONSTRAINT ip_creator_fk FOREIGN KEY (created_by_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),
  CONSTRAINT ip_type_check CHECK (opportunity_type IN ('internal_drive', 'job', 'internship')),
  CONSTRAINT ip_status_check CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  CONSTRAINT ip_audience_check CHECK (audience_type IN ('all', 'selected_batches')),
  CONSTRAINT ip_work_mode_check CHECK (
    work_mode IS NULL OR work_mode IN ('onsite', 'remote', 'hybrid')
  ),
  CONSTRAINT ip_employment_type_check CHECK (
    employment_type IS NULL OR
    employment_type IN ('full_time', 'part_time', 'contract', 'freelance', 'other')
  )
);

-- ── Target batches for audience = 'selected_batches' ─────────────────────────

CREATE TABLE public.institute_placement_batches (
  placement_id    uuid NOT NULL,
  batch_id        uuid NOT NULL,
  organization_id uuid NOT NULL,

  CONSTRAINT ipb_pkey PRIMARY KEY (placement_id, batch_id),
  CONSTRAINT ipb_placement_fk FOREIGN KEY (placement_id)
    REFERENCES public.institute_placements (id) ON DELETE CASCADE,
  CONSTRAINT ipb_batch_fk FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches (id, organization_id)
);

-- ── Internal drive registrations ──────────────────────────────────────────────

CREATE TABLE public.institute_placement_registrations (
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  placement_id          uuid        NOT NULL,
  organization_id       uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,
  status                text        NOT NULL DEFAULT 'registered',
  registered_at         timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipr_pkey PRIMARY KEY (id),
  CONSTRAINT ipr_unique UNIQUE (placement_id, student_membership_id),
  CONSTRAINT ipr_placement_fk FOREIGN KEY (placement_id)
    REFERENCES public.institute_placements (id),
  CONSTRAINT ipr_student_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id),
  CONSTRAINT ipr_status_check CHECK (
    status IN ('registered', 'shortlisted', 'interview_scheduled', 'selected', 'not_selected')
  )
);

-- ── Registration status history ───────────────────────────────────────────────

CREATE TABLE public.institute_placement_reg_history (
  id                        uuid        NOT NULL DEFAULT gen_random_uuid(),
  registration_id           uuid        NOT NULL,
  organization_id           uuid        NOT NULL,
  from_status               text,
  to_status                 text        NOT NULL,
  changed_by_membership_id  uuid        NOT NULL,
  reason                    text,
  changed_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT iprh_pkey PRIMARY KEY (id),
  CONSTRAINT iprh_reg_fk FOREIGN KEY (registration_id)
    REFERENCES public.institute_placement_registrations (id),
  CONSTRAINT iprh_changer_fk FOREIGN KEY (changed_by_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

-- ── Student saved opportunities ───────────────────────────────────────────────

CREATE TABLE public.institute_placement_saved (
  placement_id          uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,
  organization_id       uuid        NOT NULL,
  saved_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ips_pkey PRIMARY KEY (placement_id, student_membership_id),
  CONSTRAINT ips_placement_fk FOREIGN KEY (placement_id)
    REFERENCES public.institute_placements (id),
  CONSTRAINT ips_student_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

-- ── External application activity (student-reported) ─────────────────────────

CREATE TABLE public.institute_placement_external_activity (
  placement_id          uuid        NOT NULL,
  student_membership_id uuid        NOT NULL,
  organization_id       uuid        NOT NULL,
  applied_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ipea_pkey PRIMARY KEY (placement_id, student_membership_id),
  CONSTRAINT ipea_placement_fk FOREIGN KEY (placement_id)
    REFERENCES public.institute_placements (id),
  CONSTRAINT ipea_student_fk FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships (id, organization_id)
);

-- ── Performance indexes ───────────────────────────────────────────────────────

CREATE INDEX ip_org_status_idx ON public.institute_placements (organization_id, status);
CREATE INDEX ip_org_type_status_idx ON public.institute_placements (organization_id, opportunity_type, status);
CREATE INDEX ip_deadline_idx ON public.institute_placements (deadline_at) WHERE status = 'published';
CREATE INDEX ipr_placement_idx ON public.institute_placement_registrations (placement_id);
CREATE INDEX ipr_student_idx ON public.institute_placement_registrations (student_membership_id);
CREATE INDEX iprh_reg_idx ON public.institute_placement_reg_history (registration_id);
CREATE INDEX ipb_batch_idx ON public.institute_placement_batches (batch_id);

COMMIT;
