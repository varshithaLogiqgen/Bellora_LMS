"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-placement-exams`;

// ── Types ────────────────────────────────────────────────────────────────────

interface ExamSummary {
  id: string; title: string; description: string | null;
  duration_minutes: number; marks_per_question: number; question_count: number;
  published_at: string;
  attempt_id: string | null; attempt_status: "active" | "submitted" | null;
  score: number | null; total_marks: number | null;
  submitted_at: string | null; submission_reason: string | null;
}

interface Question {
  id: string; position: number;
  question_text: string; option_a: string; option_b: string; option_c: string; option_d: string;
}

interface Attempt {
  id: string; status: "active" | "submitted";
  started_at: string; deadline: string;
  submitted_at: string | null; submission_reason: string | null;
  score: number | null; total_marks: number | null;
  fullscreen_exit_count: number;
}

type SaveStatus = "idle" | "saving" | "saved" | "error";

// ── Helpers ──────────────────────────────────────────────────────────────────

const btnPrimary = (disabled = false): React.CSSProperties => ({
  padding: "11px 24px", background: disabled ? "#93c5fd" : "#1D4ED8",
  color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 700,
  cursor: disabled ? "default" : "pointer",
});

const btnGhost: React.CSSProperties = {
  padding: "9px 18px", background: "#fff", color: "#334e73",
  border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
};

const alertAmber: React.CSSProperties = {
  background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e",
  borderRadius: 8, padding: "12px 16px", fontSize: 13, lineHeight: 1.6,
};

const alertErr: React.CSSProperties = {
  background: "#fff1f2", border: "1px solid #fecdd3", color: "#b42336",
  borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 12,
};

function formatTime(secs: number) {
  if (secs <= 0) return "0:00";
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function submissionLabel(reason: string | null) {
  if (reason === "manual") return "Submitted manually";
  if (reason === "timer") return "Auto-submitted — time expired";
  if (reason === "fullscreen_auto") return "Auto-submitted after 3 fullscreen exits";
  return "Submitted";
}

// ── SVG icons ────────────────────────────────────────────────────────────────

function IconShield() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    </svg>
  );
}

function IconWarnTriangle({ color }: { color: string }) {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  );
}

function IconXCircle({ color }: { color: string }) {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
    </svg>
  );
}

function IconWifi({ color }: { color: string }) {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="1" y1="1" x2="23" y2="23"/>
      <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/>
      <path d="M10.71 5.05A16 16 0 0 1 22.56 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/>
      <path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#dbeafe" strokeWidth="2" fill="#eff6ff"/>
      <polyline points="9 12 11 14 15 10" stroke="#1D4ED8"/>
    </svg>
  );
}

function IconMaximize() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
    </svg>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function InstituteStudentPlacementExams({ orgId }: { orgId: string }) {
  type View = "list" | "preExam" | "examRoom" | "submitted";

  const [view, setView] = useState<View>("list");
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [selectedExam, setSelectedExam] = useState<ExamSummary | null>(null);

  // Exam room state
  const [questions, setQuestions] = useState<Question[]>([]);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentQ, setCurrentQ] = useState(0);

  // Fullscreen state
  const [isInFullscreen, setIsInFullscreen] = useState(false);
  const [fsExitCount, setFsExitCount] = useState(0);
  const [pendingExitKey, setPendingExitKey] = useState<string | null>(null);
  const [exitReporting, setExitReporting] = useState<"idle" | "pending" | "error">("idle");
  const [warningModal, setWarningModal] = useState<1 | 2 | null>(null);

  // Exam flow state
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [finalResult, setFinalResult] = useState<{ score: number; total_marks: number; submission_reason: string } | null>(null);
  const [examLoadError, setExamLoadError] = useState("");
  const [startingExam, setStartingExam] = useState(false);
  const [fsPromptError, setFsPromptError] = useState("");

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const examRoomRef = useRef<HTMLDivElement | null>(null);
  const autoSubmittedRef = useRef(false);

  // ── Load exam list ───────────────────────────────────────────────────────

  const loadExams = useCallback(() => {
    setLoading(true); setListError("");
    fetch(`${API}/${orgId}/student/exams`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { exams?: ExamSummary[] }) => setExams(d.exams ?? []))
      .catch(() => setListError("Could not load exams."))
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => { if (orgId) loadExams(); }, [orgId, loadExams]);

  // ── Load exam + restore attempt ──────────────────────────────────────────

  async function loadExamDetail(exam: ExamSummary) {
    setExamLoadError(""); setStartingExam(true);
    try {
      const r = await fetch(`${API}/${orgId}/student/exams/${exam.id}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as {
        success: boolean; questions?: Question[];
        attempt?: Attempt; saved_answers?: Record<string, string>;
        message?: string;
      };
      if (!r.ok || !data.success) { setExamLoadError(data.message ?? "Could not load exam."); return false; }
      setQuestions(data.questions ?? []);
      setAnswers(data.saved_answers ?? {});
      if (data.attempt) {
        setAttempt(data.attempt);
        setFsExitCount(data.attempt.fullscreen_exit_count);
        if (data.attempt.status === "submitted") {
          setFinalResult({
            score: data.attempt.score ?? 0,
            total_marks: data.attempt.total_marks ?? 0,
            submission_reason: data.attempt.submission_reason ?? "manual",
          });
          setView("submitted");
          return false;
        }
      }
      return true;
    } catch { setExamLoadError("Network error."); return false; }
    finally { setStartingExam(false); }
  }

  function openPreExam(exam: ExamSummary) {
    setSelectedExam(exam);
    setFsPromptError("");
    setExamLoadError("");
    setView("preExam");
  }

  // ── Start exam — request fullscreen THEN create attempt ──────────────────

  async function handleStartExam() {
    if (!selectedExam) return;
    setFsPromptError("");
    setStartingExam(true);

    const ok = await loadExamDetail(selectedExam);
    if (!ok) { setStartingExam(false); return; }

    try {
      const target = examRoomRef.current ?? document.documentElement;
      await target.requestFullscreen();
      setIsInFullscreen(true); // Fix: set immediately so first render of examRoom is not blocked
    } catch {
      setFsPromptError("Fullscreen was denied. Please allow fullscreen in your browser and try again. Your attempt has NOT been started yet.");
      setStartingExam(false);
      return;
    }

    try {
      const r = await fetch(`${API}/${orgId}/student/exams/${selectedExam.id}/attempt`, {
        method: "POST", credentials: "include",
      });
      const data = await r.json() as { success: boolean; attempt?: Attempt; message?: string };
      if (!r.ok || !data.success) {
        setFsPromptError(data.message ?? "Could not start exam.");
        setStartingExam(false);
        return;
      }
      setAttempt(data.attempt ?? null);
      setFsExitCount(data.attempt?.fullscreen_exit_count ?? 0);
      autoSubmittedRef.current = false;
      setWarningModal(null);
      setView("examRoom");
      setCurrentQ(0);
    } catch {
      setFsPromptError("Network error. Please try again.");
    } finally {
      setStartingExam(false);
    }
  }

  // ── Fullscreen change listener ───────────────────────────────────────────

  useEffect(() => {
    if (view !== "examRoom") return;

    const handleFsChange = () => {
      const inFs = !!document.fullscreenElement;
      setIsInFullscreen(inFs);

      if (!inFs && attempt && attempt.status === "active" && !autoSubmittedRef.current && exitReporting === "idle") {
        const exitKey = crypto.randomUUID();
        setPendingExitKey(exitKey);
        void reportExit(exitKey);
      }
    };

    document.addEventListener("fullscreenchange", handleFsChange);
    setIsInFullscreen(!!document.fullscreenElement);

    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, attempt, exitReporting]);

  async function reportExit(exitKey: string) {
    if (!selectedExam) return;
    setExitReporting("pending");
    try {
      const r = await fetch(`${API}/${orgId}/student/exams/${selectedExam.id}/attempt/fullscreen-exit`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotency_key: exitKey }),
      });
      const data = await r.json() as {
        success: boolean; exit_count?: number; action?: string;
        result?: { score: number; total_marks: number }; message?: string;
      };
      if (!r.ok || !data.success) throw new Error(data.message ?? "Report failed");

      const count = data.exit_count ?? 0;
      setFsExitCount(count);
      setExitReporting("idle");
      setPendingExitKey(null);

      if (data.action === "auto_submitted") {
        autoSubmittedRef.current = true;
        setFinalResult({
          score: data.result?.score ?? 0,
          total_marks: data.result?.total_marks ?? 0,
          submission_reason: "fullscreen_auto",
        });
        try { await document.exitFullscreen(); } catch { /* ok */ }
        setView("submitted");
      } else if (data.action === "warn_2") {
        setWarningModal(2);
      } else if (data.action === "warn_1") {
        setWarningModal(1);
      }
    } catch {
      setExitReporting("error");
    }
  }

  async function retryExitReport() {
    if (!pendingExitKey) return;
    setExitReporting("idle");
    void reportExit(pendingExitKey);
  }

  async function returnToFullscreen() {
    try {
      await document.documentElement.requestFullscreen();
      setWarningModal(null);
    } catch { /* user denied — warning stays */ }
  }

  // ── Timer ────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!attempt || attempt.status !== "active" || view !== "examRoom") return;
    const deadline = new Date(attempt.deadline).getTime();

    const tick = () => {
      const remaining = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      setTimeRemaining(remaining);
      if (remaining === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit("timer");
      }
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, view]);

  // ── Autosave (debounced 3 s) ─────────────────────────────────────────────

  const autosave = useCallback((currentAnswers: Record<string, string>) => {
    if (!selectedExam || !attempt || attempt.status !== "active") return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus("saving");
    saveTimerRef.current = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/${orgId}/student/exams/${selectedExam.id}/attempt/answers`, {
          method: "PUT", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: currentAnswers }),
        });
        const data = await r.json() as { success: boolean };
        setSaveStatus(data.success ? "saved" : "error");
        if (data.success) setTimeout(() => setSaveStatus("idle"), 2000);
      } catch { setSaveStatus("error"); }
    }, 3000);
  }, [orgId, selectedExam, attempt]);

  function selectAnswer(questionId: string, option: string) {
    if (!attempt || attempt.status !== "active") return;
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: option };
      autosave(next);
      return next;
    });
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  async function handleSubmit(reason: "manual" | "timer" | "fullscreen_auto" = "manual") {
    if (!selectedExam || submitting) return;
    setSubmitting(true); setSubmitError("");

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      try {
        await fetch(`${API}/${orgId}/student/exams/${selectedExam.id}/attempt/answers`, {
          method: "PUT", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers }),
        });
      } catch { /* best-effort */ }
    }

    try {
      const r = await fetch(`${API}/${orgId}/student/exams/${selectedExam.id}/attempt/submit`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await r.json() as { success: boolean; score?: number; total_marks?: number; submission_reason?: string; message?: string };
      if (!r.ok || !data.success) { setSubmitError(data.message ?? "Submission failed. Please try again."); return; }
      setFinalResult({ score: data.score ?? 0, total_marks: data.total_marks ?? 0, submission_reason: data.submission_reason ?? reason });
      try { await document.exitFullscreen(); } catch { /* ok */ }
      setView("submitted");
    } catch { setSubmitError("Network error. Please try again."); }
    finally { setSubmitting(false); }
  }

  // ── Views ─────────────────────────────────────────────────────────────────

  // ── List ─────────────────────────────────────────────────────────────────

  if (view === "list") {
    return (
      <div className={styles.main}>
        <div className={styles.pageHeading}>
          <div>
            <h1>Placement Exams</h1>
            <p>Timed MCQ exams for placement shortlisting. One attempt per exam.</p>
          </div>
        </div>

        {listError && <p style={alertErr}>{listError}</p>}

        {loading ? (
          <p style={{ color: "#6b7f9a" }}>Loading exams…</p>
        ) : exams.length === 0 ? (
          <div style={{ textAlign: "center", padding: "48px 0", color: "#6b7f9a" }}>
            <p style={{ fontSize: 15 }}>No placement exams available yet.</p>
            <p style={{ fontSize: 13 }}>Exams will appear here once your institute publishes one for your batch.</p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {exams.map((e) => {
              const done = e.attempt_status === "submitted";
              const inProgress = e.attempt_status === "active";
              const pct = e.score !== null && e.total_marks ? Math.round((e.score / e.total_marks) * 100) : null;
              return (
                <div key={e.id} style={{ background: "#fff", border: "1px solid #e4ebf4", borderRadius: 12, padding: "18px 20px", boxShadow: "0 1px 3px #1d427106" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <span style={{ fontSize: 16, fontWeight: 700, color: "#15233c" }}>{e.title}</span>
                        {done && (
                          <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0" }}>Completed</span>
                        )}
                        {inProgress && (
                          <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a" }}>In Progress</span>
                        )}
                      </div>
                      {e.description && <p style={{ margin: "0 0 8px", fontSize: 13, color: "#687b93", lineHeight: 1.5 }}>{e.description}</p>}
                      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "#6b7f9a" }}>
                        <span>{e.question_count} questions</span>
                        <span>{e.duration_minutes} minutes</span>
                        <span>{e.marks_per_question} mark per question</span>
                        {done && pct !== null && (
                          <span style={{ fontWeight: 700, color: pct >= 60 ? "#166534" : "#b42336" }}>
                            Score: {e.score}/{e.total_marks} ({pct}%)
                          </span>
                        )}
                        {done && e.submission_reason && (
                          <span style={{ color: e.submission_reason === "fullscreen_auto" ? "#b45309" : "#6b7f9a" }}>
                            {submissionLabel(e.submission_reason)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center" }}>
                      {!done && !inProgress && (
                        <button type="button" onClick={() => openPreExam(e)} style={btnPrimary()}>View exam</button>
                      )}
                      {inProgress && (
                        <button type="button" onClick={() => openPreExam(e)} style={{ ...btnPrimary(), background: "#0f766e" }}>Resume exam</button>
                      )}
                      {done && <span style={{ color: "#6b7f9a", fontSize: 13 }}>No further attempts</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── Pre-exam ──────────────────────────────────────────────────────────────

  if (view === "preExam" && selectedExam) {
    const isResume = selectedExam.attempt_status === "active";
    const rules = [
      `${selectedExam.question_count} questions · ${selectedExam.marks_per_question} mark per question`,
      `${selectedExam.duration_minutes} minutes — timer starts the moment you enter`,
      "One attempt only — you cannot retake once submitted",
      "Fullscreen required — 3 exits auto-submit your exam",
      "Answers are saved automatically every few seconds",
    ];

    return (
      <div className={styles.main} style={{ maxWidth: 580 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <button type="button" onClick={() => setView("list")} style={{ ...btnGhost, padding: "6px 14px" }}>← Back</button>
        </div>

        {examLoadError && <p style={alertErr}>{examLoadError}</p>}
        {fsPromptError && (
          <div style={{ ...alertAmber, marginBottom: 16 }}>{fsPromptError}</div>
        )}

        <div style={{ background: "#fff", border: "1px solid #e4ebf4", borderRadius: 16, overflow: "hidden", boxShadow: "0 2px 8px rgba(13,27,60,0.06)" }}>
          {/* Header band */}
          <div style={{ background: "linear-gradient(135deg, #1D4ED8 0%, #2563eb 100%)", padding: "28px 32px", display: "flex", alignItems: "flex-start", gap: 16 }}>
            <div style={{ background: "rgba(255,255,255,0.15)", borderRadius: 12, padding: 10, flexShrink: 0 }}>
              <IconShield />
            </div>
            <div>
              <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.7)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                {isResume ? "Resume exam" : "Before you begin"}
              </p>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "#fff", lineHeight: 1.3 }}>{selectedExam.title}</h2>
            </div>
          </div>

          {/* Rules */}
          <div style={{ padding: "24px 32px" }}>
            {isResume && (
              <div style={{ ...alertAmber, marginBottom: 20 }}>
                You have an active attempt. Clicking Resume will re-enter fullscreen and restore your saved progress.
              </div>
            )}

            <p style={{ margin: "0 0 16px", fontSize: 13, fontWeight: 600, color: "#6b7f9a", textTransform: "uppercase", letterSpacing: "0.06em" }}>Exam rules</p>

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 28 }}>
              {rules.map((rule, i) => (
                <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <span style={{ flexShrink: 0, marginTop: 1 }}><IconCheck /></span>
                  <span style={{ fontSize: 14, color: "#334e73", lineHeight: 1.5 }}>{rule}</span>
                </div>
              ))}
            </div>

            {/* Fullscreen detail note */}
            <div style={{ background: "#fafbff", border: "1px solid #e0e9ff", borderRadius: 10, padding: "12px 16px", marginBottom: 24, fontSize: 13, color: "#4b6b9a", lineHeight: 1.65 }}>
              <strong style={{ color: "#15233c" }}>Fullscreen exits:</strong> 1st exit = warning, 2nd exit = final warning, 3rd exit = exam auto-submitted.
            </div>

            <button
              type="button"
              disabled={startingExam}
              onClick={() => void handleStartExam()}
              style={{ ...btnPrimary(startingExam), width: "100%", padding: "14px 0", fontSize: 15, borderRadius: 10, background: startingExam ? "#93c5fd" : isResume ? "#0f766e" : "#1D4ED8" }}
            >
              {startingExam ? "Starting…" : isResume ? "Resume exam (enter fullscreen)" : "Start exam (enter fullscreen)"}
            </button>
          </div>
        </div>

        {/* Hidden container to target for fullscreen */}
        <div ref={examRoomRef} />
      </div>
    );
  }

  // ── Exam room ─────────────────────────────────────────────────────────────

  if (view === "examRoom" && selectedExam && attempt) {
    const q = questions[currentQ];
    const totalQ = questions.length;
    const answered = Object.keys(answers).length;
    const isBlocked = !isInFullscreen || warningModal !== null || exitReporting === "pending" || exitReporting === "error";
    const timeLow = timeRemaining > 0 && timeRemaining <= 120;
    const optionLetters = ["A", "B", "C", "D"] as const;

    return (
      <div style={{ position: "fixed", inset: 0, background: "#f1f5f9", zIndex: 9000, display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* ── Top bar ── */}
        <div style={{
          background: "#fff", borderBottom: "1px solid #e2e8f0",
          height: 60, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "0 20px", gap: 12,
        }}>
          {/* Left */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 220 }}>
              {selectedExam.title}
            </span>
            <span style={{ background: "#f1f5f9", border: "1px solid #e2e8f0", borderRadius: 20, padding: "3px 10px", fontSize: 12, fontWeight: 600, color: "#475569", whiteSpace: "nowrap", flexShrink: 0 }}>
              Q {currentQ + 1} / {totalQ}
            </span>
            <span style={{ fontSize: 12, color: "#94a3b8", whiteSpace: "nowrap", flexShrink: 0 }}>
              {answered} answered
            </span>
          </div>

          {/* Right */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
            {saveStatus !== "idle" && (
              <span style={{
                fontSize: 11, fontWeight: 600, letterSpacing: "0.03em",
                color: saveStatus === "saved" ? "#16a34a" : saveStatus === "error" ? "#dc2626" : "#2563eb",
              }}>
                {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "Saved" : "Save error"}
              </span>
            )}
            <div style={{
              display: "flex", alignItems: "center", gap: 6,
              padding: "6px 14px", borderRadius: 8, fontWeight: 700, fontSize: 15,
              background: timeLow ? "#fef2f2" : "#f8fafc",
              color: timeLow ? "#dc2626" : "#0f172a",
              border: `1.5px solid ${timeLow ? "#fca5a5" : "#e2e8f0"}`,
            }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
              </svg>
              {formatTime(timeRemaining)}
            </div>
            {!isInFullscreen && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 7, background: "#fefce8", color: "#a16207", border: "1px solid #fde68a", fontSize: 12, fontWeight: 600 }}>
                <IconMaximize /> Not fullscreen
              </div>
            )}
          </div>
        </div>

        {/* ── Warning / error overlay ── */}
        {(warningModal !== null || exitReporting === "error") && (
          <div style={{
            position: "absolute", inset: 0, zIndex: 200,
            background: "rgba(10, 20, 50, 0.72)",
            backdropFilter: "blur(4px)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "16px",
          }}>
            <div style={{
              background: "#fff", borderRadius: 16,
              boxShadow: "0 24px 60px rgba(0,0,0,0.3)",
              maxWidth: 460, width: "100%",
              borderLeft: exitReporting === "error"
                ? "4px solid #3b82f6"
                : warningModal === 2 ? "4px solid #dc2626" : "4px solid #f59e0b",
              overflow: "hidden",
            }} role="alertdialog" aria-modal="true">
              <div style={{ padding: "28px 28px 24px" }}>
                {exitReporting === "error" ? (
                  <>
                    <div style={{ marginBottom: 16 }}><IconWifi color="#3b82f6" /></div>
                    <h3 style={{ margin: "0 0 10px", fontSize: 19, fontWeight: 800, color: "#1e40af" }}>Connection Error</h3>
                    <p style={{ margin: "0 0 24px", fontSize: 14, color: "#334e73", lineHeight: 1.7 }}>
                      Your fullscreen exit could not be recorded. Your exam controls are blocked until this is resolved. Please retry.
                    </p>
                    <button type="button" onClick={() => void retryExitReport()} style={{ ...btnPrimary(), background: "#2563eb" }}>
                      Retry
                    </button>
                  </>
                ) : warningModal === 1 ? (
                  <>
                    <div style={{ marginBottom: 16 }}><IconWarnTriangle color="#f59e0b" /></div>
                    <h3 style={{ margin: "0 0 8px", fontSize: 19, fontWeight: 800, color: "#92400e" }}>Fullscreen Exit — Warning 1 of 2</h3>
                    <p style={{ margin: "0 0 6px", fontSize: 14, color: "#334e73", lineHeight: 1.7 }}>
                      You exited fullscreen. Please return immediately to continue your exam.
                    </p>
                    <p style={{ margin: "0 0 24px", fontSize: 13, color: "#6b7f9a", lineHeight: 1.65 }}>
                      One more exit will trigger a <strong>final warning</strong>. A third exit will <strong>auto-submit your exam</strong> with the answers saved so far.
                    </p>
                    <button type="button" onClick={() => void returnToFullscreen()} style={{ ...btnPrimary(), background: "#d97706" }} autoFocus>
                      Return to fullscreen
                    </button>
                  </>
                ) : (
                  <>
                    <div style={{ marginBottom: 16 }}><IconXCircle color="#dc2626" /></div>
                    <h3 style={{ margin: "0 0 8px", fontSize: 19, fontWeight: 800, color: "#991b1b" }}>Final Warning</h3>
                    <p style={{ margin: "0 0 6px", fontSize: 14, color: "#334e73", lineHeight: 1.7 }}>
                      This is your <strong>last chance</strong>. If you exit fullscreen again, your exam will be <strong>submitted immediately</strong> with the answers saved so far.
                    </p>
                    <p style={{ margin: "0 0 24px", fontSize: 13, color: "#6b7f9a" }}>No further warnings will be given.</p>
                    <button type="button" onClick={() => void returnToFullscreen()} style={{ ...btnPrimary(), background: "#dc2626" }} autoFocus>
                      Return to fullscreen
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Not-in-fullscreen soft overlay ── */}
        {!isInFullscreen && warningModal === null && exitReporting === "idle" && (
          <div style={{
            position: "absolute", inset: 0, zIndex: 150,
            background: "rgba(10, 20, 50, 0.65)",
            backdropFilter: "blur(3px)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "16px",
          }}>
            <div style={{ background: "#fff", borderRadius: 16, padding: "32px 36px", maxWidth: 380, width: "100%", textAlign: "center", boxShadow: "0 20px 50px rgba(0,0,0,0.25)" }}>
              <div style={{ marginBottom: 16, display: "flex", justifyContent: "center" }}>
                <div style={{ background: "#fef2f2", borderRadius: "50%", width: 56, height: 56, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <IconMaximize />
                </div>
              </div>
              <h3 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 700, color: "#0f172a" }}>Fullscreen required</h3>
              <p style={{ margin: "0 0 24px", fontSize: 14, color: "#64748b", lineHeight: 1.6 }}>
                Return to fullscreen to access your exam questions.
              </p>
              <button type="button" onClick={() => void returnToFullscreen()} style={{ ...btnPrimary(), width: "100%" }}>
                Enter fullscreen
              </button>
            </div>
          </div>
        )}

        {/* ── Main exam area ── */}
        <div style={{ flex: 1, overflow: "auto", padding: "20px 16px 100px" }}>
          <div style={{ maxWidth: 740, margin: "0 auto" }}>
            {submitError && <div style={{ ...alertErr, marginBottom: 16 }}>{submitError}</div>}

            {/* Question navigator */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 20 }}>
              {questions.map((qq, i) => {
                const isCurrent = i === currentQ;
                const isAnswered = !!answers[qq.id];
                return (
                  <button
                    key={qq.id}
                    type="button"
                    disabled={isBlocked}
                    onClick={() => setCurrentQ(i)}
                    aria-label={`Question ${i + 1}${isAnswered ? " (answered)" : ""}`}
                    style={{
                      width: 36, height: 36, borderRadius: 8, fontSize: 12, fontWeight: 700,
                      border: `2px solid ${isCurrent ? "#2563eb" : isAnswered ? "#86efac" : "#e2e8f0"}`,
                      background: isCurrent ? "#2563eb" : isAnswered ? "#f0fdf4" : "#fff",
                      color: isCurrent ? "#fff" : isAnswered ? "#15803d" : "#94a3b8",
                      cursor: isBlocked ? "default" : "pointer",
                      transition: "all 0.1s",
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>

            {/* Question card */}
            {q && (
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, overflow: "hidden", boxShadow: "0 1px 4px rgba(15,23,42,0.06)" }}>
                {/* Question header */}
                <div style={{ padding: "18px 24px 0", display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ background: "#2563eb", color: "#fff", borderRadius: 8, padding: "3px 10px", fontSize: 11, fontWeight: 700, letterSpacing: "0.05em" }}>
                    Q{currentQ + 1}
                  </span>
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>of {totalQ}</span>
                </div>

                {/* Question text */}
                <div style={{ padding: "14px 24px 20px" }}>
                  <p style={{ margin: 0, fontSize: 15, color: "#0f172a", lineHeight: 1.75, fontWeight: 500, whiteSpace: "pre-wrap" }}>
                    {q.question_text}
                  </p>
                </div>

                {/* Options */}
                <div style={{ padding: "0 20px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
                  {(["a", "b", "c", "d"] as const).map((opt, idx) => {
                    const optText = (q as unknown as Record<string, string>)[`option_${opt}`];
                    const selected = answers[q.id] === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={isBlocked}
                        onClick={() => selectAnswer(q.id, opt)}
                        aria-pressed={selected}
                        style={{
                          display: "flex", alignItems: "center", gap: 12,
                          padding: "13px 16px", textAlign: "left", borderRadius: 10,
                          border: `2px solid ${selected ? "#2563eb" : "#e2e8f0"}`,
                          background: selected ? "#eff6ff" : "#fafafa",
                          color: "#0f172a", fontSize: 14, lineHeight: 1.5,
                          cursor: isBlocked ? "default" : "pointer",
                          transition: "border-color 0.12s, background 0.12s",
                        }}
                      >
                        {/* Radio indicator */}
                        <span style={{
                          width: 20, height: 20, borderRadius: "50%", flexShrink: 0,
                          border: `2px solid ${selected ? "#2563eb" : "#cbd5e1"}`,
                          background: selected ? "#2563eb" : "#fff",
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}>
                          {selected && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fff" }} />}
                        </span>
                        {/* Letter badge */}
                        <span style={{
                          width: 24, height: 24, borderRadius: 6, flexShrink: 0,
                          background: selected ? "#2563eb" : "#e2e8f0",
                          color: selected ? "#fff" : "#64748b",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 11, fontWeight: 800,
                        }}>
                          {optionLetters[idx]}
                        </span>
                        <span style={{ flex: 1 }}>{optText}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Prev / Next */}
                <div style={{ padding: "12px 20px 20px", borderTop: "1px solid #f1f5f9", display: "flex", justifyContent: "space-between" }}>
                  <button
                    type="button"
                    disabled={isBlocked || currentQ === 0}
                    onClick={() => setCurrentQ((n) => n - 1)}
                    style={{ ...btnGhost, opacity: (isBlocked || currentQ === 0) ? 0.4 : 1 }}
                  >
                    ← Previous
                  </button>
                  {currentQ < totalQ - 1 && (
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => setCurrentQ((n) => n + 1)}
                      style={btnPrimary(isBlocked)}
                    >
                      Next →
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Bottom submit bar ── */}
        <div style={{
          position: "absolute", bottom: 0, left: 0, right: 0,
          background: "#fff", borderTop: "1px solid #e2e8f0",
          padding: "12px 20px",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          boxShadow: "0 -2px 8px rgba(15,23,42,0.06)",
        }}>
          <div style={{ fontSize: 13, color: "#64748b" }}>
            <span style={{ fontWeight: 700, color: answered === totalQ ? "#15803d" : "#0f172a" }}>{answered}</span>
            <span> / {totalQ} answered</span>
          </div>
          <button
            type="button"
            disabled={isBlocked || submitting}
            onClick={() => void handleSubmit("manual")}
            style={{ ...btnPrimary(isBlocked || submitting), padding: "10px 28px" }}
          >
            {submitting ? "Submitting…" : "Submit exam"}
          </button>
        </div>
      </div>
    );
  }

  // ── Submitted ─────────────────────────────────────────────────────────────

  if (view === "submitted" && finalResult) {
    const pct = finalResult.total_marks > 0
      ? Math.round((finalResult.score / finalResult.total_marks) * 100)
      : 0;
    const isAutoSubmit = finalResult.submission_reason === "fullscreen_auto";
    const passed = pct >= 60;

    return (
      <div className={styles.main} style={{ maxWidth: 500 }}>
        <div style={{ background: "#fff", border: "1px solid #e4ebf4", borderRadius: 16, overflow: "hidden", boxShadow: "0 2px 12px rgba(13,27,60,0.08)" }}>
          {/* Score band */}
          <div style={{
            background: passed ? "linear-gradient(135deg,#16a34a,#15803d)" : "linear-gradient(135deg,#dc2626,#b91c1c)",
            padding: "36px 32px", textAlign: "center",
          }}>
            <p style={{ margin: "0 0 4px", fontSize: 56, fontWeight: 900, color: "#fff", lineHeight: 1 }}>{pct}%</p>
            <p style={{ margin: 0, fontSize: 15, color: "rgba(255,255,255,0.8)" }}>
              {finalResult.score} out of {finalResult.total_marks} marks
            </p>
          </div>
          <div style={{ padding: "24px 28px" }}>
            {isAutoSubmit && (
              <div style={{ ...alertAmber, marginBottom: 16 }}>
                {submissionLabel("fullscreen_auto")}
              </div>
            )}
            <p style={{ margin: "0 0 24px", fontSize: 14, color: "#6b7f9a", textAlign: "center" }}>
              {submissionLabel(finalResult.submission_reason)}
            </p>
            <button
              type="button"
              onClick={() => { setView("list"); loadExams(); }}
              style={{ ...btnPrimary(), width: "100%" }}
            >
              Back to exams
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
