BEGIN;

-- ── 1. Add 'coordinator' to the memberships role check constraint ─────────────
ALTER TABLE public.memberships
  DROP CONSTRAINT IF EXISTS memberships_check;

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_check
  CHECK (
    (organization_type = 'company'
      AND role IN ('employee', 'manager', 'company_admin'))
    OR
    (organization_type = 'institute'
      AND role IN ('institute_admin', 'teacher', 'student', 'coordinator'))
  );

-- ── 2. Coordinator-to-batch assignments ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.institute_batch_coordinators (
  batch_id               uuid NOT NULL,
  organization_id        uuid NOT NULL,
  coordinator_membership_id uuid NOT NULL,
  assigned_by_user_id    uuid REFERENCES public.users(id),
  assigned_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, coordinator_membership_id),
  CONSTRAINT institute_batch_coordinators_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_batch_coordinators_membership_fk
    FOREIGN KEY (coordinator_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_batch_coordinators_membership_idx
  ON public.institute_batch_coordinators (coordinator_membership_id, batch_id);

-- ── 3. Class sessions ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.institute_class_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id             uuid NOT NULL,
  organization_id      uuid NOT NULL,
  title                text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  scheduled_at         timestamptz NOT NULL,
  created_by_user_id   uuid REFERENCES public.users(id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_class_sessions_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_class_sessions_id_organization_unique
    UNIQUE (id, organization_id)
);

CREATE INDEX IF NOT EXISTS institute_class_sessions_batch_idx
  ON public.institute_class_sessions (batch_id, scheduled_at DESC);

-- ── 4. Attendance records (one per student per session) ───────────────────────
CREATE TABLE IF NOT EXISTS public.institute_attendance_records (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id             uuid NOT NULL,
  organization_id        uuid NOT NULL,
  student_membership_id  uuid NOT NULL,
  status                 text NOT NULL DEFAULT 'not_marked'
    CHECK (status IN ('present', 'late', 'absent', 'excused', 'not_marked')),
  saved_by_user_id       uuid REFERENCES public.users(id),
  saved_at               timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_membership_id),
  CONSTRAINT institute_attendance_records_session_fk
    FOREIGN KEY (session_id, organization_id)
    REFERENCES public.institute_class_sessions(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_attendance_records_student_fk
    FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_attendance_records_session_idx
  ON public.institute_attendance_records (session_id);

CREATE INDEX IF NOT EXISTS institute_attendance_records_student_idx
  ON public.institute_attendance_records (student_membership_id, session_id);

-- ── 5. Attendance corrections (audit trail) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.institute_attendance_corrections (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id      uuid NOT NULL REFERENCES public.institute_attendance_records(id) ON DELETE CASCADE,
  old_status     text NOT NULL,
  new_status     text NOT NULL,
  reason         text NOT NULL CHECK (char_length(trim(reason)) >= 1),
  actor_user_id  uuid NOT NULL REFERENCES public.users(id),
  actor_name     text,
  corrected_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS institute_attendance_corrections_record_idx
  ON public.institute_attendance_corrections (record_id, corrected_at DESC);

-- ── 6. Coordinator follow-up notes ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.institute_coordinator_notes (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid NOT NULL,
  batch_id                 uuid NOT NULL,
  student_membership_id    uuid NOT NULL,
  created_by_membership_id uuid NOT NULL,
  content                  text NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 2000),
  note_status              text NOT NULL DEFAULT 'open'
    CHECK (note_status IN ('open', 'resolved')),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_coordinator_notes_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_coordinator_notes_student_fk
    FOREIGN KEY (student_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_coordinator_notes_author_fk
    FOREIGN KEY (created_by_membership_id, organization_id)
    REFERENCES public.memberships(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_coordinator_notes_batch_student_idx
  ON public.institute_coordinator_notes (batch_id, student_membership_id);

-- ── 7. Student login days (streak tracking) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_login_days (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id   uuid NOT NULL REFERENCES public.memberships(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  login_date      date NOT NULL,
  first_login_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (membership_id, login_date)
);

CREATE INDEX IF NOT EXISTS student_login_days_membership_idx
  ON public.student_login_days (membership_id, login_date DESC);

COMMIT;
