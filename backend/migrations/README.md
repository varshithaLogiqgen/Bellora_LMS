# Database migrations

Before deploying the contributions feature, apply `001_contributions.sql` to the
PostgreSQL database configured by `DATABASE_URL`. For example, from the
`backend` directory:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\001_contributions.sql
```

Uploaded files are stored under `backend\uploads\contributions` by default.
Set `CONTRIBUTION_UPLOAD_DIR` to an absolute, persistent directory when deploying
the API; this directory must not be exposed as a public static directory.

For Task 11 account recovery and invitations, apply `003_account_recovery.sql`
after the existing company, user, membership, and department tables are present.
From the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\003_account_recovery.sql
```

For Institute people management, apply `005_institute_people.sql` after the
existing organization, user, and membership tables are present. It limits
Institute memberships to `institute_admin`, `teacher`, and `student`, and
prevents duplicate memberships for one user in an institute. The migration
stops without changing data if it finds an unrecognized Institute role or
duplicate Institute memberships. From the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\005_institute_people.sql
```

To create the first Institute Admin locally, set `BOOTSTRAP_ADMIN_EMAIL`.
Either set `BOOTSTRAP_INSTITUTE_NAME` to create a new institute, or set
`BOOTSTRAP_INSTITUTE_ID` to bootstrap an existing active institute. Existing
active Bellora accounts retain their password and other memberships; a new
account also requires `BOOTSTRAP_ADMIN_NAME` and
`BOOTSTRAP_ADMIN_PASSWORD`. Then run from the `backend` directory:

```powershell
npm run bootstrap:institute-admin
```

For Institute course management, apply `006_institute_courses.sql` after
`005_institute_people.sql`. Courses are scoped to Institute organizations,
start as drafts, and store prerequisites and completion requirements as text.
From the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\006_institute_courses.sql
```

For Institute batch management and Teacher assignments, apply
`007_institute_batches.sql` after `006_institute_courses.sql`. Batches and
Teacher assignments are scoped to one Institute; the database also enforces
date order and prevents duplicate assignments. From the `backend` directory,
run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\007_institute_batches.sql
```

For Institute course enrollment, apply `008_institute_enrollments.sql` after
`007_institute_batches.sql`. It adds an Admin-controlled enrollment switch to
each batch and prevents duplicate student enrollments in a batch. New batches
default to closed; existing batch settings are preserved. From the `backend`
directory, run:

```powershell
psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f .\migrations\008_institute_enrollments.sql
```

No email delivery provider is configured in this project. For local testing
only, set `DEV_ACCOUNT_LINKS=true` in the backend environment and use test
accounts. Password-reset links are printed to the backend terminal; invitation
links are printed there and shown to the Company Admin after creating an invite.
No messages are sent externally. Do not enable this mode in production.

For content-removal email notifications, apply `004_contribution_removal.sql`
after `001_contributions.sql` and `002_contribution_metadata_publishing.sql`.
From the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\004_contribution_removal.sql
```

Configure SMTP delivery in the backend environment with `SMTP_HOST`,
`SMTP_PORT`, `SMTP_SECURE`, and `EMAIL_FROM`. If the server requires
authentication, also set `SMTP_USER` and `SMTP_PASSWORD`. The API queues
removal messages transactionally and retries delivery up to five times.
Without SMTP configuration, removal still creates an in-app notification and
the email remains queued; the backend logs that delivery is not configured.

Invitations and password resets still use the development-only link workflow
described above; configuring SMTP does not yet enable those email types.

For Institute notifications and announcements (Task 10), apply
`014_institute_notifications.sql` after `007_institute_batches.sql`. It adds the
`institute_announcements` table (teacher-to-batch posts). Student alerts for
assignment publication, grade release, certificate issuance, and 24-hour deadline
reminders reuse the existing `notifications` table with `institute_*` kinds. From
the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\014_institute_notifications.sql
```

For Institute 1:1 Mentoring, apply `025_institute_mentoring.sql` after
`007_institute_batches.sql`. It creates the `institute_mentoring_sessions` table
which stores session requests, proposed times, confirmed times, Zoom links, and
status. Without this migration, every mentoring endpoint returns 500 and both
the teacher and student mentoring pages show "Could not load sessions." From
the `backend` directory, run:

```powershell
psql "$env:DATABASE_URL" -f .\migrations\025_institute_mentoring.sql
```
