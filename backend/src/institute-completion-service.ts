import type { PoolClient } from "pg";

export type CompletionRule = {
  type: "chapter" | "assignment" | "assessment";
  id: string;
  minimumScore?: number;
};

export type CompletionItem = CompletionRule & {
  title: string;
  done: boolean;
};

export type CompletionCertificate = {
  id: string;
  organization_id: string;
  batch_id: string;
  student_membership_id: string;
  student_name: string;
  institute_name: string;
  course_name: string;
  batch_name: string;
  completed_at: string;
  issued_at: string;
};

export type CompletionEvaluation = {
  configured: boolean;
  complete: boolean;
  completedAt: string | null;
  items: CompletionItem[];
  certificate: CompletionCertificate | null;
};

export async function evaluateAndIssueCompletion(
  client: Pick<PoolClient, "query">,
  organizationId: string,
  batchId: string,
  studentMembershipId: string,
): Promise<CompletionEvaluation> {
  const enrollmentResult = await client.query<{
    completion_rules_snapshot: CompletionRule[] | null;
    completed_at: string | null;
  }>(
    `SELECT completion_rules_snapshot,completed_at
     FROM institute_batch_enrollments
     WHERE organization_id=$1 AND batch_id=$2 AND student_membership_id=$3
     FOR UPDATE`,
    [organizationId, batchId, studentMembershipId],
  );
  const enrollment = enrollmentResult.rows[0];
  if (!enrollment) throw new Error("Enrollment is required to evaluate completion");
  const rules = enrollment.completion_rules_snapshot ?? [];
  const items: CompletionItem[] = [];

  for (const rule of rules) {
    if (rule.type === "chapter") {
      const result = await client.query<{ title: string; done: boolean }>(
        `SELECT c.title,
           (
             count(material.id) > 0
             AND bool_and(COALESCE(progress.completed,false))
           ) AS done
         FROM institute_chapters c
         LEFT JOIN institute_chapter_materials material
           ON material.chapter_id=c.id AND material.batch_id=c.batch_id
           AND material.organization_id=c.organization_id
         LEFT JOIN institute_material_progress progress
           ON progress.material_id=material.id AND progress.batch_id=material.batch_id
           AND progress.organization_id=material.organization_id
           AND progress.student_membership_id=$4
         WHERE c.id=$1 AND c.batch_id=$2 AND c.organization_id=$3
           AND c.status='published'
         GROUP BY c.id`,
        [rule.id, batchId, organizationId, studentMembershipId],
      );
      items.push({
        ...rule,
        title: result.rows[0]?.title ?? "Unavailable chapter",
        done: result.rows[0]?.done ?? false,
      });
    } else if (rule.type === "assignment") {
      const result = await client.query<{ title: string; done: boolean }>(
        `SELECT a.title,
           EXISTS (
             SELECT 1 FROM institute_assignment_submissions s
             WHERE s.assignment_id=a.id AND s.batch_id=a.batch_id
               AND s.organization_id=a.organization_id
               AND s.student_membership_id=$4 AND s.released_at IS NOT NULL
               AND s.score >= $5
           ) AS done
         FROM institute_assignments a
         WHERE a.id=$1 AND a.batch_id=$2 AND a.organization_id=$3
           AND a.status='published'`,
        [rule.id, batchId, organizationId, studentMembershipId, rule.minimumScore ?? 0],
      );
      items.push({
        ...rule,
        title: result.rows[0]?.title ?? "Unavailable assignment",
        done: result.rows[0]?.done ?? false,
      });
    } else {
      const result = await client.query<{ title: string; done: boolean }>(
        `SELECT q.title,
           EXISTS (
             SELECT 1 FROM institute_quiz_attempts attempt
             WHERE attempt.quiz_id=q.id AND attempt.batch_id=q.batch_id
               AND attempt.organization_id=q.organization_id
               AND attempt.student_membership_id=$4 AND attempt.passed
           ) AS done
         FROM institute_quizzes q
         WHERE q.id=$1 AND q.batch_id=$2 AND q.organization_id=$3
           AND q.status='published'`,
        [rule.id, batchId, organizationId, studentMembershipId],
      );
      items.push({
        ...rule,
        title: result.rows[0]?.title ?? "Unavailable assessment",
        done: result.rows[0]?.done ?? false,
      });
    }
  }

  const configured = rules.length > 0;
  const complete = configured && items.length === rules.length && items.every((item) => item.done);
  if (complete) {
    await client.query(
      `UPDATE institute_batch_enrollments
       SET completed_at=COALESCE(completed_at,now())
       WHERE organization_id=$1 AND batch_id=$2 AND student_membership_id=$3`,
      [organizationId, batchId, studentMembershipId],
    );
    await client.query(
      `INSERT INTO institute_completion_certificates
       (organization_id,batch_id,student_membership_id,student_name,
        institute_name,course_name,batch_name,completed_at)
       SELECT e.organization_id,e.batch_id,e.student_membership_id,u.full_name,
         o.name,c.title,b.name,e.completed_at
       FROM institute_batch_enrollments e
       JOIN memberships m ON m.id=e.student_membership_id
         AND m.organization_id=e.organization_id
         AND m.organization_type='institute' AND m.role='student' AND m.status='active'
       JOIN users u ON u.id=m.user_id AND u.status='active'
       JOIN organizations o ON o.id=e.organization_id
         AND o.type='institute' AND o.status='active'
       JOIN institute_batches b ON b.id=e.batch_id AND b.organization_id=e.organization_id
       JOIN institute_courses c ON c.id=b.course_id AND c.organization_id=b.organization_id
       WHERE e.organization_id=$1 AND e.batch_id=$2 AND e.student_membership_id=$3
       ON CONFLICT (batch_id,student_membership_id) DO NOTHING`,
      [organizationId, batchId, studentMembershipId],
    );
    // Notify the student their certificate is ready (fires only on first issuance)
    await client.query(
      `INSERT INTO notifications
         (organization_id, recipient_user_id, kind, subject_id, title, message)
       SELECT cert.organization_id, u.id, 'institute_certificate_issued', cert.id,
         'Certificate earned: ' || cert.course_name,
         'You completed ' || cert.course_name || ' in ' || cert.batch_name ||
         '. Open Certificates to download it.'
       FROM institute_completion_certificates cert
       JOIN memberships m ON m.id = cert.student_membership_id
         AND m.organization_id = cert.organization_id
         AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE cert.organization_id = $1 AND cert.batch_id = $2
         AND cert.student_membership_id = $3
       ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
      [organizationId, batchId, studentMembershipId],
    );
  }

  const certificate = await client.query<CompletionCertificate>(
    `SELECT id,organization_id,batch_id,student_membership_id,
       student_name,institute_name,course_name,batch_name,completed_at,issued_at
     FROM institute_completion_certificates
     WHERE organization_id=$1 AND batch_id=$2 AND student_membership_id=$3`,
    [organizationId, batchId, studentMembershipId],
  );
  return {
    configured,
    complete,
    completedAt: certificate.rows[0]?.completed_at ?? enrollment.completed_at,
    items,
    certificate: certificate.rows[0] ?? null,
  };
}
