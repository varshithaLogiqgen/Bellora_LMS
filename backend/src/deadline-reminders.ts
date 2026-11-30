import { pool } from "./db.js";

const CHECK_INTERVAL_MS = 60_000;

export function startDeadlineReminders(): void {
  async function checkDeadlines(): Promise<void> {
    try {
      await pool.query(`
        INSERT INTO public.notifications (
          organization_id,
          recipient_user_id,
          kind,
          subject_id,
          title,
          message
        )
        SELECT
          a.organization_id,
          employee.user_id,
          'deadline_reminder',
          a.id,
          'Learning assignment due soon',
          '"' || c.title || '" is due within 48 hours. Open My learning to see the deadline.'
        FROM public.learning_assignments a
        JOIN public.memberships employee
          ON employee.id = a.employee_membership_id
         AND employee.organization_id = a.organization_id
        JOIN public.users u ON u.id = employee.user_id
        JOIN public.organizations o ON o.id = a.organization_id
        JOIN public.contributions c
          ON c.id = a.contribution_id
         AND c.organization_id = a.organization_id
        WHERE a.status IN ('not_started', 'in_progress')
          AND a.due_at > now()
          AND a.due_at <= now() + interval '48 hours'
          AND employee.organization_type = 'company'
          AND employee.role = 'employee'
          AND employee.status = 'active'
          AND u.status = 'active'
          AND o.type = 'company'
          AND o.status = 'active'
          AND c.status = 'published'
          AND c.stored_filename IS NOT NULL
        ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING
      `);

      // Institute: 24-hour reminder for unsubmitted published assignments
      await pool.query(`
        INSERT INTO public.notifications (
          organization_id,
          recipient_user_id,
          kind,
          subject_id,
          title,
          message
        )
        SELECT
          a.organization_id,
          u.id,
          'institute_deadline_reminder',
          a.id,
          'Assignment due soon: ' || a.title,
          '"' || a.title || '" is due within 24 hours. Open My courses to submit before the deadline.'
        FROM public.institute_assignments a
        JOIN public.institute_batch_enrollments e
          ON e.batch_id = a.batch_id AND e.organization_id = a.organization_id
        JOIN public.memberships m
          ON m.id = e.student_membership_id
         AND m.organization_id = e.organization_id
         AND m.organization_type = 'institute'
         AND m.role = 'student'
         AND m.status = 'active'
        JOIN public.users u ON u.id = m.user_id AND u.status = 'active'
        JOIN public.organizations o
          ON o.id = a.organization_id AND o.type = 'institute' AND o.status = 'active'
        WHERE a.status = 'published'
          AND a.deadline IS NOT NULL
          AND a.deadline > now()
          AND a.deadline <= now() + interval '24 hours'
          AND NOT EXISTS (
            SELECT 1 FROM public.institute_assignment_submissions s
            WHERE s.assignment_id = a.id
              AND s.batch_id = a.batch_id
              AND s.organization_id = a.organization_id
              AND s.student_membership_id = e.student_membership_id
          )
        ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING
      `);
    } catch (error) {
      console.error("Could not generate deadline reminders:", error);
    } finally {
      setTimeout(() => void checkDeadlines(), CHECK_INTERVAL_MS).unref();
    }
  }

  void checkDeadlines();
}
