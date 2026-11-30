"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

type EnrolledCourse = { batch_id: string; batch_name: string; course_id: string; course_title: string };
type QuizOption = { id: string; text: string };
type QuizQuestion = { id: string; prompt: string; options: QuizOption[] };
type PastAttempt = { id: string; attempt_number: number; score: number; passed: boolean; submitted_at: string };
type Quiz = {
  id: string;
  title: string;
  instructions: string;
  passing_score: number;
  attempt_limit: number | null;
  status: string;
  questions: QuizQuestion[];
  attempts: PastAttempt[];
  attempts_taken: number;
  student_passed: boolean;
};

type ActiveQuiz = {
  batchId: string;
  quiz: Quiz;
  answers: Record<string, string>;
  submitting: boolean;
  result: { score: number; passed: boolean; correct_count: number; total: number; attemptsRemaining: number } | null;
};

export default function StudentAssignmentsPage() {
  const [orgId, setOrgId] = useState("");
  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourse[]>([]);
  const [quizzesByBatch, setQuizzesByBatch] = useState<Record<string, Quiz[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuiz | null>(null);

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

        // The list endpoint returns full quiz data including questions/options for students
        const results = await Promise.allSettled(
          courses.map(async c => {
            const r = await fetch(`${API}/institute-quizzes/${oid}/batches/${c.batch_id}/quizzes`, { credentials: "include" });
            const d = await r.json();
            return {
              batchId: c.batch_id,
              quizzes: (d.quizzes ?? []).filter((q: Quiz) => q.status === "published"),
            };
          })
        );

        const byBatch: Record<string, Quiz[]> = {};
        for (const r of results) {
          if (r.status === "fulfilled") byBatch[r.value.batchId] = r.value.quizzes;
        }
        setQuizzesByBatch(byBatch);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  function openQuiz(batchId: string, quiz: Quiz) {
    setActiveQuiz({ batchId, quiz, answers: {}, submitting: false, result: null });
  }

  function setAnswer(questionId: string, optionId: string) {
    if (!activeQuiz || activeQuiz.result) return;
    setActiveQuiz(prev => prev ? { ...prev, answers: { ...prev.answers, [questionId]: optionId } } : prev);
  }

  async function submitQuiz() {
    if (!activeQuiz || activeQuiz.result) return;
    const { batchId, quiz, answers } = activeQuiz;
    setActiveQuiz(prev => prev ? { ...prev, submitting: true } : prev);
    try {
      const res = await fetch(`${API}/institute-quizzes/${orgId}/batches/${batchId}/quizzes/${quiz.id}/attempts`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestKey: crypto.randomUUID(),
          answers: quiz.questions.map(q => ({
            questionId: q.id,
            optionId: answers[q.id] ?? "",
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setActiveQuiz(prev => prev ? { ...prev, submitting: false } : prev);
        setError(d.message ?? "Failed to submit.");
        return;
      }
      const attempt = d.attempt;
      const total = quiz.questions.length;
      const score = attempt.score ?? 0;
      setActiveQuiz(prev => prev ? {
        ...prev,
        submitting: false,
        result: {
          score,
          passed: attempt.passed ?? false,
          correct_count: Math.round((score / 100) * total),
          total,
          attemptsRemaining: d.attemptsRemaining ?? 0,
        },
      } : prev);
      // Update the cached quiz list to reflect new attempt
      setQuizzesByBatch(prev => ({
        ...prev,
        [batchId]: (prev[batchId] ?? []).map(q =>
          q.id === quiz.id
            ? {
                ...q,
                attempts_taken: q.attempts_taken + 1,
                student_passed: q.student_passed || (attempt.passed ?? false),
                attempts: [
                  { id: attempt.id, attempt_number: attempt.attempt_number, score, passed: attempt.passed ?? false, submitted_at: attempt.submitted_at },
                  ...q.attempts,
                ],
              }
            : q
        ),
      }));
    } catch {
      setActiveQuiz(prev => prev ? { ...prev, submitting: false } : prev);
      setError("Failed to submit. Please try again.");
    }
  }

  const totalQuizzes = Object.values(quizzesByBatch).reduce((s, q) => s + q.length, 0);

  // ── Active quiz view ──
  if (activeQuiz) {
    const { quiz, answers, submitting, result } = activeQuiz;
    const answered = Object.keys(answers).length;
    const allAnswered = answered === quiz.questions.length;

    return (
      <>
        <div className={styles.pageHeading}>
          <div>
            <h1>{quiz.title || "Assignment"}</h1>
            {quiz.instructions && <p>{quiz.instructions}</p>}
          </div>
          {!result && (
            <button className={styles.outlineButton} onClick={() => setActiveQuiz(null)}>← Back</button>
          )}
        </div>

        {error && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 16px", marginBottom: 16, fontSize: 14, color: "#b91c1c" }}>
            {error}
          </div>
        )}

        {result ? (
          <div style={{ background: "#fff", border: "1px solid #e1eaf4", borderRadius: 14, padding: 32, maxWidth: 540, textAlign: "center" }}>
            <div style={{ marginBottom: 12, display: "flex", justifyContent: "center" }}>
              {result.passed ? (
                <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#15985F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/><circle cx="12" cy="12" r="10"/></svg>
              ) : (
                <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
              )}
            </div>
            <h2 style={{ fontSize: 22, fontWeight: 700, color: "#0f1f3d", margin: "0 0 8px" }}>
              {result.passed ? "You passed!" : "Keep practising"}
            </h2>
            <p style={{ color: "#53647f", margin: "0 0 20px", fontSize: 14 }}>
              {result.correct_count} of {result.total} correct · {result.score}% score
            </p>
            <div style={{
              display: "inline-block", padding: "10px 24px", borderRadius: 20,
              fontSize: 14, fontWeight: 600,
              background: result.passed ? "#dcfce7" : "#fee2e2",
              color: result.passed ? "#166534" : "#b91c1c",
            }}>
              {result.passed ? "Passed ✓" : `Required ${quiz.passing_score}%`}
            </div>
            {result.attemptsRemaining > 0 && !result.passed && (
              <p style={{ marginTop: 12, fontSize: 13, color: "#7a93b0" }}>
                {result.attemptsRemaining} attempt{result.attemptsRemaining !== 1 ? "s" : ""} remaining
              </p>
            )}
            <div style={{ marginTop: 24 }}>
              <button className={styles.outlineButton} onClick={() => setActiveQuiz(null)}>Back to assignments</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 700 }}>
            <p style={{ fontSize: 13, color: "#53647f", margin: 0 }}>
              {answered} of {quiz.questions.length} answered · Passing score: {quiz.passing_score}%
            </p>

            {quiz.questions.map((q, qi) => (
              <div key={q.id} style={{ background: "#fff", border: "1.5px solid #e1eaf4", borderRadius: 12, padding: "20px 22px" }}>
                <p style={{ margin: "0 0 14px", fontWeight: 600, fontSize: 14, color: "#0f1f3d" }}>
                  <span style={{ color: "#1D4ED8", marginRight: 8 }}>Q{qi + 1}</span>{q.prompt}
                </p>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {q.options.map(opt => {
                    const selected = answers[q.id] === opt.id;
                    return (
                      <label key={opt.id} style={{
                        display: "flex", alignItems: "center", gap: 12, padding: "10px 14px",
                        border: `1.5px solid ${selected ? "#1D4ED8" : "#e1eaf4"}`,
                        borderRadius: 9, cursor: "pointer",
                        background: selected ? "#f0f7ff" : "#fff",
                        transition: "all 0.1s",
                      }}>
                        <input type="radio" name={`q-${q.id}`} checked={selected}
                          onChange={() => setAnswer(q.id, opt.id)}
                          style={{ accentColor: "#1D4ED8", flexShrink: 0 }} />
                        <span style={{ fontSize: 14, color: "#15233c" }}>{opt.text}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <button
                className={styles.primaryButton}
                disabled={submitting || !allAnswered}
                onClick={() => void submitQuiz()}
              >
                {submitting ? "Submitting…" : "Submit assignment"}
              </button>
              {!allAnswered && (
                <span style={{ fontSize: 13, color: "#8fa5be" }}>
                  Answer all {quiz.questions.length} questions to submit
                </span>
              )}
            </div>
          </div>
        )}
      </>
    );
  }

  // ── List view ──
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>My Assignments</h1>
          <p>MCQ-based assignments from your enrolled batches.</p>
        </div>
      </div>

      {error && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 16px", marginBottom: 16, fontSize: 14, color: "#b91c1c" }}>
          {error}
        </div>
      )}

      {loading && <p style={{ color: "#53647f", fontSize: 14, padding: "24px 0" }}>Loading assignments…</p>}

      {!loading && totalQuizzes === 0 && (
        <div style={{ textAlign: "center", padding: "56px 24px", color: "#9ca3af", fontSize: 15 }}>
          No assignments yet. Check back after your teacher publishes some.
        </div>
      )}

      {enrolledCourses.map(course => {
        const quizzes = quizzesByBatch[course.batch_id] ?? [];
        if (quizzes.length === 0) return null;
        return (
          <div key={course.batch_id} style={{ marginBottom: 28 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f1f3d" }}>{course.batch_name}</h3>
              <span style={{ fontSize: 12, color: "#1D4ED8", background: "#e8f1ff", padding: "2px 9px", borderRadius: 10, fontWeight: 500 }}>
                {course.course_title}
              </span>
              <span style={{ fontSize: 12, color: "#53647f", marginLeft: "auto" }}>
                {quizzes.length} assignment{quizzes.length !== 1 ? "s" : ""}
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))", gap: 14 }}>
              {quizzes.map(quiz => {
                const canAttempt = !quiz.student_passed && (quiz.attempt_limit === null || quiz.attempts_taken < quiz.attempt_limit);
                const latestAttempt = quiz.attempts?.[0];
                return (
                  <div key={quiz.id} style={{ background: "#fff", border: "1px solid #e1eaf4", borderRadius: 12, padding: "18px 20px" }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                      <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f1f3d" }}>{quiz.title || "Untitled"}</h4>
                      {quiz.student_passed && (
                        <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: "#dcfce7", color: "#166534", flexShrink: 0 }}>Passed</span>
                      )}
                    </div>
                    {quiz.instructions && (
                      <p style={{
                        margin: "0 0 10px", fontSize: 13, color: "#53647f",
                        display: "-webkit-box", WebkitBoxOrient: "vertical",
                        WebkitLineClamp: 2, overflow: "hidden",
                      }}>
                        {quiz.instructions}
                      </p>
                    )}
                    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12, fontSize: 12, color: "#7a93b0" }}>
                      <span>Passing: {quiz.passing_score}%</span>
                      <span>Attempts: {quiz.attempts_taken}{quiz.attempt_limit !== null ? `/${quiz.attempt_limit}` : " (unlimited)"}</span>
                    </div>
                    {latestAttempt && (
                      <p style={{ margin: "0 0 10px", fontSize: 12, color: "#7a93b0" }}>
                        Last attempt: {latestAttempt.score}%{latestAttempt.passed ? " ✓" : ""}
                      </p>
                    )}
                    <button
                      className={canAttempt ? styles.primaryButton : styles.outlineButton}
                      style={{ width: "100%", opacity: canAttempt ? 1 : 0.6 }}
                      disabled={!canAttempt}
                      onClick={() => canAttempt && openQuiz(course.batch_id, quiz)}
                    >
                      {quiz.student_passed ? "Completed" : quiz.attempts_taken > 0 ? "Try again" : "Start assignment"}
                    </button>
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
