"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

type EnrolledCourse = { batch_id: string; batch_name: string; course_id: string; course_title: string };

type Assessment = {
  id: string;
  title: string;
  instructions: string;
  deadline: string | null;
  maximum_score: number;
  submission_format: string;
  status: string;
  // from API
  submission_id: string | null;
  submitted_at: string | null;
  submission_status: string; // "Not submitted" | "Submitted" | "Graded"
  submission_url: string | null;
  score: number | null;
  feedback: string | null;
};

export default function StudentAssessmentsPage() {
  const [orgId, setOrgId] = useState("");
  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourse[]>([]);
  const [assessmentsByBatch, setAssessmentsByBatch] = useState<Record<string, Assessment[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [urls, setUrls] = useState<Record<string, string>>({});
  const [submittingMap, setSubmittingMap] = useState<Record<string, boolean>>({});
  const [submitError, setSubmitError] = useState<Record<string, string>>({});

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API}/me`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        const inst = data.memberships?.find(
          (m: { organization_type: string; role: string }) =>
            m.organization_type === "institute" && m.role === "student"
        );
        if (!inst) return;
        const oid = inst.organization_id as string;
        setOrgId(oid);

        const er = await fetch(`${API}/institute-enrollments/${oid}/my-courses`, { credentials: "include" });
        const ed = await er.json();
        const courses: EnrolledCourse[] = ed.courses ?? [];
        setEnrolledCourses(courses);

        const results = await Promise.allSettled(
          courses.map(async c => {
            const r = await fetch(`${API}/institute-assignments/${oid}/batches/${c.batch_id}/assignments`, { credentials: "include" });
            const d = await r.json();
            const filtered = (d.assignments ?? []).filter(
              (a: Assessment) => a.submission_format === "url" && a.status === "published"
            );
            return { batchId: c.batch_id, assessments: filtered };
          })
        );

        const byBatch: Record<string, Assessment[]> = {};
        for (const r of results) {
          if (r.status === "fulfilled") byBatch[r.value.batchId] = r.value.assessments;
        }
        setAssessmentsByBatch(byBatch);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function submitAssessment(batchId: string, assessmentId: string) {
    const url = urls[assessmentId]?.trim();
    if (!url) return;
    setSubmittingMap(prev => ({ ...prev, [assessmentId]: true }));
    setSubmitError(prev => ({ ...prev, [assessmentId]: "" }));
    try {
      const res = await fetch(
        `${API}/institute-assignments/${orgId}/batches/${batchId}/assignments/${assessmentId}/submissions`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submissionUrl: url }),
        }
      );
      if (res.ok) {
        setAssessmentsByBatch(prev => ({
          ...prev,
          [batchId]: (prev[batchId] ?? []).map(a =>
            a.id === assessmentId
              ? {
                  ...a,
                  submission_id: "pending",
                  submission_url: url,
                  submitted_at: new Date().toISOString(),
                  submission_status: "Submitted",
                  score: null,
                  feedback: null,
                }
              : a
          ),
        }));
      } else {
        const d = await res.json().catch(() => ({}));
        setSubmitError(prev => ({ ...prev, [assessmentId]: d.message ?? "Submission failed. Please try again." }));
      }
    } catch {
      setSubmitError(prev => ({ ...prev, [assessmentId]: "Submission failed. Please try again." }));
    }
    setSubmittingMap(prev => ({ ...prev, [assessmentId]: false }));
  }

  function isOverdue(deadline: string | null) {
    if (!deadline) return false;
    return new Date(deadline).getTime() < Date.now();
  }

  const totalAssessments = Object.values(assessmentsByBatch).reduce((s, a) => s + a.length, 0);

  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>My Assessments</h1>
          <p>Project-based assessments from your enrolled batches.</p>
        </div>
      </div>

      {error && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 16px", marginBottom: 16, fontSize: 14, color: "#b91c1c" }}>
          {error}
        </div>
      )}

      {loading && <p style={{ color: "#53647f", fontSize: 14, padding: "24px 0" }}>Loading assessments…</p>}

      {!loading && totalAssessments === 0 && (
        <div style={{ textAlign: "center", padding: "56px 24px", color: "#9ca3af", fontSize: 15 }}>
          No assessments yet. Check back after your teacher publishes some.
        </div>
      )}

      {enrolledCourses.map(course => {
        const assessments = assessmentsByBatch[course.batch_id] ?? [];
        if (assessments.length === 0) return null;
        return (
          <div key={course.batch_id} style={{ marginBottom: 28 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f1f3d" }}>{course.batch_name}</h3>
              <span style={{ fontSize: 12, color: "#1D4ED8", background: "#e8f1ff", padding: "2px 9px", borderRadius: 10, fontWeight: 500 }}>
                {course.course_title}
              </span>
              <span style={{ fontSize: 12, color: "#53647f", marginLeft: "auto" }}>
                {assessments.length} assessment{assessments.length !== 1 ? "s" : ""}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {assessments.map(a => {
                const submitted = !!a.submission_id;
                const overdue = isOverdue(a.deadline);
                const canSubmit = !submitted && !overdue;

                return (
                  <div key={a.id} style={{ background: "#fff", border: "1px solid #e1eaf4", borderRadius: 12, padding: "20px 22px" }}>
                    {/* Header row */}
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h4 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700, color: "#0f1f3d" }}>
                          {a.title || "Untitled"}
                        </h4>
                        {a.instructions && (
                          <p style={{ margin: 0, fontSize: 13, color: "#53647f", lineHeight: 1.5 }}>{a.instructions}</p>
                        )}
                      </div>
                      <div style={{ flexShrink: 0 }}>
                        {submitted ? (
                          <span style={{
                            fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 20,
                            background: a.submission_status === "Graded" ? "#dcfce7" : "#dbeafe",
                            color: a.submission_status === "Graded" ? "#166534" : "#1e40af",
                          }}>
                            {a.submission_status}
                          </span>
                        ) : overdue ? (
                          <span style={{ fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 20, background: "#fee2e2", color: "#b91c1c" }}>
                            Overdue
                          </span>
                        ) : (
                          <span style={{ fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 20, background: "#fef9c3", color: "#854d0e" }}>
                            Pending
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Meta */}
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 14, fontSize: 12, color: "#7a93b0" }}>
                      {a.deadline && (
                        <span style={{ color: overdue ? "#b91c1c" : "#7a93b0" }}>
                          Due: {new Date(a.deadline).toLocaleString()}
                        </span>
                      )}
                      <span>Max score: {a.maximum_score}</span>
                    </div>

                    {/* Submitted info */}
                    {submitted && (
                      <div style={{ background: "#FFFFFF", border: "1px solid #e1eaf4", borderRadius: 9, padding: "12px 16px", marginBottom: 10 }}>
                        <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 600, color: "#53647f" }}>Your submission</p>
                        {a.submission_url && (
                          <a href={a.submission_url} target="_blank" rel="noopener noreferrer"
                            style={{ fontSize: 13, color: "#1D4ED8", wordBreak: "break-all", display: "block", marginBottom: a.score !== null ? 8 : 0 }}>
                            {a.submission_url}
                          </a>
                        )}
                        {a.score !== null && (
                          <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#166534" }}>
                            Score: {a.score} / {a.maximum_score}
                            {a.feedback && (
                              <span style={{ fontWeight: 400, color: "#53647f", marginLeft: 10, fontSize: 13 }}>
                                "{a.feedback}"
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Submit form */}
                    {canSubmit && (
                      <div>
                        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                          <input
                            type="url"
                            placeholder="Paste your submission URL here…"
                            value={urls[a.id] ?? ""}
                            onChange={e => setUrls(prev => ({ ...prev, [a.id]: e.target.value }))}
                            style={{
                              flex: 1, minWidth: 200,
                              border: "1.5px solid #d9e4f0", borderRadius: 9,
                              padding: "9px 14px", fontSize: 13, outline: "none",
                            }}
                          />
                          <button
                            className={styles.primaryButton}
                            disabled={submittingMap[a.id] || !urls[a.id]?.trim()}
                            onClick={() => void submitAssessment(course.batch_id, a.id)}
                          >
                            {submittingMap[a.id] ? "Submitting…" : "Submit"}
                          </button>
                        </div>
                        {submitError[a.id] && (
                          <p style={{ fontSize: 13, color: "#b91c1c", marginTop: 6, marginBottom: 0 }}>
                            {submitError[a.id]}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
