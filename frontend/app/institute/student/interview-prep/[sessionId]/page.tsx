"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import MicCheck from "./_components/MicCheck";
import VoiceInterviewRoom from "./_components/VoiceInterviewRoom";
import { API_BASE } from "../../../../_lib/api";

const API = `${API_BASE}/auth/institute-interview-prep`;

type Question = {
  id: string;
  position: number;
  question_text: string;
  answer_text: string | null;
  skipped: boolean;
  score: number | null;
  feedback: string | null;
  model_answer: string | null;
  submitted_at: string | null;
};

type Session = {
  id: string;
  topic: string;
  company_name: string | null;
  difficulty: string;
  question_count: number;
  mode: string;
  status: "in_progress" | "completed";
  overall_score: number | null;
  summary: string | null;
  created_at: string;
  completed_at: string | null;
  questions: Question[];
};

function difficultyLabel(d: string) {
  return d.charAt(0).toUpperCase() + d.slice(1);
}

function scoreColor(score: number) {
  if (score >= 70) return "#078349";
  if (score >= 40) return "#b45309";
  return "#b42336";
}

function questionScoreColor(score: number) {
  if (score >= 7) return "#078349";
  if (score >= 4) return "#b45309";
  return "#b42336";
}

export default function InterviewSessionPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();

  const sessionId = params.sessionId as string;
  const orgId = searchParams.get("org") ?? "";

  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Interview state
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  // Report state
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportPending, setReportPending] = useState(false);
  const [reportError, setReportError] = useState("");

  // Voice room state
  const [showVoiceRoom, setShowVoiceRoom] = useState(false);
  const [micCheckDone, setMicCheckDone] = useState(false);

  // Results accordion
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadSession = useCallback(async () => {
    if (!orgId || !sessionId) { setError("Missing session parameters."); setLoading(false); return; }
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}`, {
        credentials: "include",
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok || !data.success) {
        setError(data.message ?? "Could not load this session.");
        setLoading(false);
        return;
      }
      const s: Session = data.session;
      setSession(s);

      if (s.status === "in_progress") {
        // Find the current (unanswered) question
        const current = [...s.questions].reverse().find((q) => !q.answer_text && !q.skipped);
        setCurrentQuestion(current ?? null);
        // Check if all questions are answered but no report yet
        if (!current && s.overall_score === null) {
          setReportPending(true);
        }
        // Auto-enter voice room when session was started in voice mode
        if (s.mode === "voice" && current) {
          setShowVoiceRoom(true);
        }
      }
    } catch {
      setError("Network error loading session.");
    } finally {
      setLoading(false);
    }
  }, [orgId, sessionId]);

  useEffect(() => { void loadSession(); }, [loadSession]);

  useEffect(() => {
    if (currentQuestion && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [currentQuestion?.id]);

  async function submitAnswer(isSkip: boolean) {
    if (!currentQuestion || !orgId) return;
    if (!isSkip && !answer.trim()) { setSubmitError("Please write an answer before submitting."); return; }

    setSubmitting(true);
    setSubmitError("");

    const url = `${API}/${orgId}/sessions/${sessionId}/questions/${currentQuestion.id}/${isSkip ? "skip" : "answer"}`;
    const body = isSkip ? {} : { answerText: answer.trim() };

    try {
      const r = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();

      if (!r.ok) {
        setSubmitError(data.message ?? "Could not submit. Try again.");
        return;
      }

      if (data.reportPending) {
        setReportPending(true);
        setCurrentQuestion(null);
        setAnswer("");
        // Reload session to get updated questions list
        await loadSession();
        return;
      }

      if (data.completed) {
        // Reload session to get the full results
        await loadSession();
        return;
      }

      if (data.nextQuestion) {
        setCurrentQuestion(data.nextQuestion as Question);
        setAnswer("");
        // Reload session to update the questions list
        await loadSession();
        return;
      }

      // Fallback: reload
      await loadSession();
    } catch {
      setSubmitError("Network error. Your answer may not have been saved — please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function generateReport() {
    if (!orgId) return;
    setGeneratingReport(true);
    setReportError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}/report`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await r.json();
      if (!r.ok || !data.success) {
        setReportError(data.message ?? "Could not generate report. Try again.");
        return;
      }
      setReportPending(false);
      await loadSession();
    } catch {
      setReportError("Network error. Try again.");
    } finally {
      setGeneratingReport(false);
    }
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (loading) {
    return (
      <div style={{ padding: "60px 0", textAlign: "center", color: "#6b7f9a", fontSize: 14 }}>
        Loading your interview session…
      </div>
    );
  }

  if (error || !session) {
    return (
      <div style={{ padding: "24px 0" }}>
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 10, padding: "14px 20px", fontSize: 14, marginBottom: 20 }}>
          {error || "Session not found."}
        </div>
        <button
          type="button"
          onClick={() => router.push("/institute/student/interview-prep")}
          style={{ padding: "9px 20px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" }}
        >
          Back to Interview Prep
        </button>
      </div>
    );
  }

  const answeredCount = session.questions.filter((q) => q.answer_text || q.skipped).length;

  // ── Results view ─────────────────────────────────────────────────────────────
  if (session.status === "completed") {
    return (
      <div>
        {/* Back */}
        <button
          type="button"
          onClick={() => router.push("/institute/student/interview-prep?tab=history")}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6b7f9a", background: "none", border: "none", cursor: "pointer", marginBottom: 20, padding: 0 }}
        >
          ← Back to history
        </button>

        {/* Header card */}
        <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", marginBottom: 20, boxShadow: "0 1px 4px #1d427108" }}>
          <div style={{ background: "#1D4ED8", padding: "20px 24px 16px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#fff" }}>{session.topic}</h1>
                {session.company_name && (
                  <p style={{ margin: "4px 0 0", fontSize: 13, color: "rgba(255,255,255,0.8)" }}>
                    Practice context: {session.company_name}
                  </p>
                )}
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 36, fontWeight: 900, color: "#fff", lineHeight: 1 }}>
                  {session.overall_score ?? "—"}
                </div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)" }}>out of 100</div>
              </div>
            </div>
          </div>
          <div style={{ padding: "16px 24px" }}>
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, color: "#6b7f9a", marginBottom: session.summary ? 16 : 0 }}>
              <span>{difficultyLabel(session.difficulty)}</span>
              <span>·</span>
              <span>{session.question_count} questions</span>
              <span>·</span>
              <span>
                {session.completed_at
                  ? new Date(session.completed_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                  : ""}
              </span>
            </div>
            {session.summary && (
              <div style={{ background: "#FFFFFF", borderRadius: 10, padding: "14px 16px", fontSize: 14, color: "#374151", lineHeight: 1.65 }}>
                {session.summary}
              </div>
            )}
          </div>
        </div>

        {/* Score bar */}
        {session.overall_score !== null && (
          <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #e4ebf4", padding: "14px 20px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 13, fontWeight: 600, color: "#374151" }}>
                <span>Overall score</span>
                <span style={{ color: scoreColor(session.overall_score) }}>{session.overall_score}/100</span>
              </div>
              <div style={{ height: 10, background: "#e4ebf4", borderRadius: 100, overflow: "hidden" }}>
                <div style={{ width: `${session.overall_score}%`, height: "100%", background: scoreColor(session.overall_score), borderRadius: 100, transition: "width 0.6s ease" }} />
              </div>
            </div>
          </div>
        )}

        {/* Per-question reviews */}
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, color: "#15233c", marginBottom: 14 }}>Question reviews</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {session.questions.map((q) => {
              const isOpen = expanded.has(q.id);
              return (
                <div key={q.id} style={{ background: "#fff", borderRadius: 12, border: "1px solid #e4ebf4", overflow: "hidden" }}>
                  <button
                    type="button"
                    onClick={() => toggleExpanded(q.id)}
                    style={{ width: "100%", textAlign: "left", padding: "14px 20px", background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 3 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "#9ca3af", letterSpacing: "0.05em" }}>Q{q.position}</span>
                        {q.skipped ? (
                          <span style={{ fontSize: 11, fontWeight: 600, color: "#6b7f9a", background: "#f3f4f6", padding: "2px 8px", borderRadius: 10 }}>Skipped</span>
                        ) : q.score !== null ? (
                          <span style={{ fontSize: 12, fontWeight: 700, color: questionScoreColor(q.score) }}>
                            {q.score}/10
                          </span>
                        ) : null}
                      </div>
                      <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "#15233c", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: isOpen ? "normal" : "nowrap" }}>
                        {q.question_text}
                      </p>
                    </div>
                    <span style={{ fontSize: 18, color: "#9ca3af", flexShrink: 0 }}>{isOpen ? "▲" : "▼"}</span>
                  </button>

                  {isOpen && (
                    <div style={{ borderTop: "1px solid #f0f4f9", padding: "16px 20px" }}>
                      {/* Question */}
                      <div style={{ marginBottom: 14 }}>
                        <p style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 600, color: "#9ca3af", letterSpacing: "0.05em", textTransform: "uppercase" }}>Question</p>
                        <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6 }}>{q.question_text}</p>
                      </div>

                      {/* Answer */}
                      <div style={{ marginBottom: 14 }}>
                        <p style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 600, color: "#9ca3af", letterSpacing: "0.05em", textTransform: "uppercase" }}>Your answer</p>
                        {q.skipped ? (
                          <p style={{ margin: 0, fontSize: 14, color: "#9ca3af", fontStyle: "italic" }}>Skipped</p>
                        ) : (
                          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{q.answer_text}</p>
                        )}
                      </div>

                      {/* Score + Feedback */}
                      {q.score !== null && q.feedback && (
                        <div style={{ background: "#FFFFFF", borderRadius: 10, padding: "14px 16px", marginBottom: 14 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "#9ca3af", letterSpacing: "0.05em", textTransform: "uppercase" }}>Feedback</p>
                            <span style={{ fontSize: 14, fontWeight: 700, color: questionScoreColor(q.score) }}>{q.score}/10</span>
                          </div>
                          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.65 }}>{q.feedback}</p>
                        </div>
                      )}

                      {/* Model answer */}
                      {q.model_answer && (
                        <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "14px 16px" }}>
                          <p style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 700, color: "#166534", letterSpacing: "0.05em", textTransform: "uppercase" }}>Model answer</p>
                          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.65 }}>{q.model_answer}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Practice again */}
        <div style={{ display: "flex", gap: 12 }}>
          <button
            type="button"
            onClick={() => {
              const url = `/institute/student/interview-prep?prefill=${encodeURIComponent(JSON.stringify({ topic: session.topic, company: session.company_name ?? "", difficulty: session.difficulty, qCount: session.question_count }))}`;
              router.push(url);
            }}
            style={{ padding: "10px 22px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Practice again
          </button>
          <button
            type="button"
            onClick={() => router.push("/institute/student/interview-prep")}
            style={{ padding: "10px 22px", background: "#fff", color: "#374151", border: "1px solid #e4ebf4", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Back to Interview Prep
          </button>
        </div>
      </div>
    );
  }

  // ── Report pending view ───────────────────────────────────────────────────────
  if (reportPending || (session.status === "in_progress" && answeredCount >= session.question_count)) {
    return (
      <div>
        <button
          type="button"
          onClick={() => router.push("/institute/student/interview-prep")}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6b7f9a", background: "none", border: "none", cursor: "pointer", marginBottom: 20, padding: 0 }}
        >
          ← Back
        </button>
        <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", padding: "32px 28px", maxWidth: 520, boxShadow: "0 1px 4px #1d427108" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
          <h2 style={{ margin: "0 0 10px", fontSize: 20, fontWeight: 700, color: "#15233c" }}>All questions answered!</h2>
          <p style={{ margin: "0 0 24px", fontSize: 14, color: "#6b7f9a", lineHeight: 1.6 }}>
            You&apos;ve completed all {session.question_count} questions on <strong>{session.topic}</strong>. Click below to generate your feedback report.
          </p>
          {reportError && (
            <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 }}>
              {reportError}
            </div>
          )}
          <button
            type="button"
            onClick={() => void generateReport()}
            disabled={generatingReport}
            style={{ padding: "12px 28px", background: generatingReport ? "#93c5fd" : "#1D4ED8", color: "#fff", border: "none", borderRadius: 10, fontSize: 15, fontWeight: 700, cursor: generatingReport ? "default" : "pointer" }}
          >
            {generatingReport ? "Generating your report…" : "Generate report"}
          </button>
        </div>
      </div>
    );
  }

  // ── Voice interview flow ──────────────────────────────────────────────────────
  if (showVoiceRoom) {
    if (!micCheckDone) {
      return (
        <MicCheck
          onReady={() => setMicCheckDone(true)}
          onSkip={() => { setShowVoiceRoom(false); setMicCheckDone(false); }}
        />
      );
    }
    return (
      <VoiceInterviewRoom
        orgId={orgId}
        sessionId={sessionId}
        topic={session.topic}
        questionCount={session.question_count}
        onSwitchToText={() => { setShowVoiceRoom(false); setMicCheckDone(false); }}
        onComplete={() => {
          setShowVoiceRoom(false);
          setMicCheckDone(false);
          setLoading(true);
          void loadSession();
        }}
      />
    );
  }

  // ── Live interview view ───────────────────────────────────────────────────────
  if (!currentQuestion) {
    return (
      <div style={{ padding: "40px 0", textAlign: "center", color: "#6b7f9a" }}>
        Loading question…
      </div>
    );
  }

  const progress = `Question ${currentQuestion.position} of ${session.question_count}`;
  const progressPct = ((currentQuestion.position - 1) / session.question_count) * 100;

  return (
    <div>
      {/* Voice session banner */}
      {session.mode === "voice" && (
        <div
          style={{
            background: "#F1F6FF",
            border: "1px solid #bfdbfe",
            borderRadius: 10,
            padding: "10px 16px",
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 13, color: "#1d4ed8" }}>
            This session was started as a voice interview.
          </span>
          <button
            type="button"
            onClick={() => { setMicCheckDone(false); setShowVoiceRoom(true); }}
            style={{
              padding: "6px 14px",
              background: "#1D4ED8",
              color: "#fff",
              border: "none",
              borderRadius: 7,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Resume voice →
          </button>
        </div>
      )}

      {/* Header */}
      <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", padding: "16px 20px", marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, boxShadow: "0 1px 3px #1d427106" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#15233c" }}>{session.topic}</h2>
          <p style={{ margin: "3px 0 0", fontSize: 12, color: "#9ca3af" }}>
            {difficultyLabel(session.difficulty)}
            {session.company_name ? ` · ${session.company_name} context` : ""}
          </p>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#1D4ED8", marginBottom: 4 }}>{progress}</div>
          <div style={{ width: 140, height: 6, background: "#e4ebf4", borderRadius: 100, overflow: "hidden" }}>
            <div style={{ width: `${progressPct}%`, height: "100%", background: "#1D4ED8", borderRadius: 100, transition: "width 0.4s" }} />
          </div>
        </div>
      </div>

      {/* Question card */}
      <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", marginBottom: 16, boxShadow: "0 1px 4px #1d427108" }}>
        <div style={{ background: "#1D4ED8", padding: "16px 24px 12px" }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(255,255,255,0.7)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
            Question {currentQuestion.position}
          </span>
        </div>
        <div style={{ padding: "24px" }}>
          <p style={{ margin: "0 0 24px", fontSize: 17, fontWeight: 600, color: "#15233c", lineHeight: 1.6 }}>
            {currentQuestion.question_text}
          </p>

          {submitError && (
            <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 }}>
              {submitError}
            </div>
          )}

          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 8 }}>
            Your answer
          </label>
          <textarea
            ref={textareaRef}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Type your answer here…"
            rows={6}
            maxLength={5000}
            disabled={submitting}
            style={{ width: "100%", padding: "12px 14px", border: "1.5px solid #e4ebf4", borderRadius: 10, fontSize: 14, color: "#15233c", resize: "vertical", outline: "none", boxSizing: "border-box", fontFamily: "inherit", lineHeight: 1.6 }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !submitting) {
                void submitAnswer(false);
              }
            }}
          />
          <p style={{ margin: "4px 0 20px", fontSize: 11, color: "#9ca3af" }}>
            Ctrl+Enter to submit · Answers are saved when you click Submit
          </p>

          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => void submitAnswer(false)}
              disabled={submitting || !answer.trim()}
              style={{
                padding: "11px 28px",
                background: submitting || !answer.trim() ? "#93c5fd" : "#1D4ED8",
                color: "#fff",
                border: "none",
                borderRadius: 10,
                fontSize: 14,
                fontWeight: 700,
                cursor: submitting || !answer.trim() ? "default" : "pointer",
                transition: "background 0.15s",
              }}
            >
              {submitting ? "Submitting…" : "Submit answer"}
            </button>
            <button
              type="button"
              onClick={() => void submitAnswer(true)}
              disabled={submitting}
              style={{ padding: "11px 20px", background: "none", color: "#9ca3af", border: "1px solid #e4ebf4", borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: submitting ? "default" : "pointer" }}
            >
              Skip question
            </button>
          </div>
        </div>
      </div>

      {/* Answered questions mini list */}
      {session.questions.filter((q) => q.answer_text || q.skipped).length > 0 && (
        <div style={{ background: "#FFFFFF", borderRadius: 12, border: "1px solid #e4ebf4", padding: "14px 16px" }}>
          <p style={{ margin: "0 0 10px", fontSize: 12, fontWeight: 700, color: "#9ca3af", letterSpacing: "0.05em", textTransform: "uppercase" }}>Answered</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {session.questions.filter((q) => q.answer_text || q.skipped).map((q) => (
              <div key={q.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 20, height: 20, borderRadius: "50%", background: q.skipped ? "#f3f4f6" : "#F1F6FF", color: q.skipped ? "#9ca3af" : "#1d4ed8", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {q.position}
                </span>
                <span style={{ fontSize: 13, color: "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {q.question_text}
                </span>
                {q.skipped && <span style={{ fontSize: 11, color: "#9ca3af" }}>Skipped</span>}
                {q.answer_text && <span style={{ fontSize: 11, color: "#166534" }}>✓</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
