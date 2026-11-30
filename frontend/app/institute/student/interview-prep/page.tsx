"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import InstitutePracticeByTopic from "../../_components/InstitutePracticeByTopic";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = { organization_id: string; organization_name: string; role: string; organization_type: string };

type Session = {
  id: string;
  topic: string;
  company_name: string | null;
  difficulty: string;
  question_count: number;
  status: "in_progress" | "completed";
  overall_score: number | null;
  created_at: string;
  completed_at: string | null;
  answered_count: string;
};

const SUGGESTIONS = ["SQL joins", "Python basics", "React hooks", "System design", "Data structures", "REST APIs", "JavaScript promises", "Machine learning basics"];
const DIFFICULTIES = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];
const Q_COUNTS = [3, 5, 8];

function difficultyColor(d: string) {
  if (d === "beginner") return { bg: "#f0fdf4", color: "#166534", border: "#bbf7d0" };
  if (d === "advanced") return { bg: "#fef2f2", color: "#991b1b", border: "#fecaca" };
  return { bg: "#F1F6FF", color: "#1d4ed8", border: "#bfdbfe" };
}

function statusBadge(s: Session) {
  if (s.status === "completed") return { label: "Completed", bg: "#f0fdf4", color: "#166534" };
  const answered = parseInt(s.answered_count);
  if (answered === 0) return { label: "Not started", bg: "#FFFFFF", color: "#64748b" };
  return { label: `${answered}/${s.question_count} answered`, bg: "#fffbeb", color: "#92400e" };
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function InterviewPrepPage() {
  const router = useRouter();

  // Workspace state
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [orgId, setOrgId] = useState("");
  const [wsLoading, setWsLoading] = useState(true);
  const [wsError, setWsError] = useState("");

  // Tab
  const [tab, setTab] = useState<"new" | "practice" | "history">("new");

  // Setup form
  const [topic, setTopic] = useState("");
  const [company, setCompany] = useState("");
  const [difficulty, setDifficulty] = useState("intermediate");
  const [qCount, setQCount] = useState(5);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");

  // History
  const [sessions, setSessions] = useState<Session[]>([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState("");

  // Load workspace
  useEffect(() => {
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships?: Workspace[] }) => {
        const ws = (data.memberships ?? []).filter(
          (m) => m.organization_type === "institute" && m.role === "student",
        );
        const unique = Array.from(new Map(ws.map((m) => [m.organization_id, m])).values());
        setWorkspaces(unique);
        if (unique[0]) setOrgId(unique[0].organization_id);
      })
      .catch(() => setWsError("Could not load your workspace. Please refresh."))
      .finally(() => setWsLoading(false));
  }, []);

  const loadHistory = useCallback(() => {
    if (!orgId) return;
    setHistLoading(true);
    setHistError("");
    fetch(`${API}/institute-interview-prep/${orgId}/sessions`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((d: { sessions?: Session[] }) => setSessions(d.sessions ?? []))
      .catch(() => setHistError("Could not load interview history."))
      .finally(() => setHistLoading(false));
  }, [orgId]);

  useEffect(() => {
    if (tab === "history" && orgId) loadHistory();
  }, [tab, orgId, loadHistory]);

  async function startInterviewWithMode(mode: "voice" | "text") {
    const t = topic.trim();
    if (!t) { setStartError("Topic is required"); return; }
    if (!orgId) { setStartError("No institute workspace found"); return; }

    setStarting(true);
    setStartError("");
    try {
      const r = await fetch(`${API}/institute-interview-prep/${orgId}/sessions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: t,
          companyName: company.trim() || undefined,
          difficulty,
          questionCount: qCount,
          mode,
        }),
      });
      const data = await r.json();
      if (!r.ok || !data.success) {
        setStartError(data.message ?? "Could not start interview. Try again.");
        return;
      }
      router.push(`/institute/student/interview-prep/${data.sessionId}?org=${orgId}`);
    } catch {
      setStartError("Network error. Check your connection and try again.");
    } finally {
      setStarting(false);
    }
  }

  if (wsLoading) {
    return (
      <div style={{ padding: "40px 0", textAlign: "center", color: "#6b7f9a" }}>
        Loading your workspace…
      </div>
    );
  }

  if (wsError || workspaces.length === 0) {
    return (
      <div style={{ padding: "24px 0" }}>
        <p style={{ color: "#b42336", fontSize: 14 }}>
          {wsError || "An active Institute Student membership is required."}
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Page heading */}
      <div className={styles.pageHeading}>
        <div>
          <h1>Interview Prep</h1>
          <p>Practice technical interviews with AI — get instant feedback on your answers.</p>
        </div>
      </div>

      {/* Org selector */}
      {workspaces.length > 1 && (
        <label style={{ display: "block", maxWidth: 400, marginBottom: 24, fontSize: 13, fontWeight: 600, color: "#374151" }}>
          Institute
          <select
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            style={{ display: "block", width: "100%", marginTop: 6, padding: "8px 12px", border: "1.5px solid #e1eaf4", borderRadius: 8, fontSize: 14, color: "#15233c", background: "#fff" }}
          >
            {workspaces.map((w) => (
              <option key={w.organization_id} value={w.organization_id}>{w.organization_name}</option>
            ))}
          </select>
        </label>
      )}

      {/* Tabs */}
      <div style={{ display: "flex", gap: 0, borderBottom: "2px solid #e4ebf4", marginBottom: 28 }}>
        {([
          { key: "new", label: "New interview" },
          { key: "practice", label: "Practice by Topic" },
          { key: "history", label: "History" },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            style={{
              padding: "10px 22px",
              fontSize: 14,
              fontWeight: 600,
              background: "none",
              border: "none",
              borderBottom: `2px solid ${tab === t.key ? "#1D4ED8" : "transparent"}`,
              marginBottom: -2,
              color: tab === t.key ? "#1D4ED8" : "#6b7f9a",
              cursor: "pointer",
              transition: "color 0.15s",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── New interview tab ── */}
      {tab === "new" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: 24, alignItems: "start" }}>
          {/* Setup form */}
          <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ background: "#1D4ED8", padding: "18px 24px 14px" }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#fff" }}>Start a mock interview</h2>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "rgba(255,255,255,0.75)" }}>
                Answer one question at a time and get a full feedback report at the end.
              </p>
            </div>
            <form onSubmit={(e) => e.preventDefault()} style={{ padding: "24px" }}>
              {startError && (
                <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 20 }}>
                  {startError}
                </div>
              )}

              {/* Topic */}
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
                  Interview topic <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. SQL joins, React hooks, System design"
                  maxLength={300}
                  style={{ width: "100%", padding: "10px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 14, color: "#15233c", outline: "none", boxSizing: "border-box" }}
                  autoFocus
                />
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setTopic(s)}
                      style={{
                        padding: "4px 10px",
                        fontSize: 12,
                        fontWeight: 500,
                        borderRadius: 20,
                        border: "1px solid #e4ebf4",
                        background: topic === s ? "#F1F6FF" : "#FFFFFF",
                        color: topic === s ? "#1d4ed8" : "#6b7f9a",
                        cursor: "pointer",
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Company */}
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
                  Company name <span style={{ color: "#9ca3af", fontWeight: 400 }}>(optional)</span>
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="e.g. Google, Infosys, Microsoft"
                  maxLength={200}
                  style={{ width: "100%", padding: "10px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 14, color: "#15233c", outline: "none", boxSizing: "border-box" }}
                />
                <p style={{ margin: "6px 0 0", fontSize: 12, color: "#9ca3af" }}>
                  Optional. Adds company context to your practice interview.
                </p>
                {company.trim() && (
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "#b45309", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "5px 10px" }}>
                    AI-generated practice questions. Questions are not verified by the company.
                  </p>
                )}
              </div>

              {/* Difficulty + Count row */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Difficulty</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    style={{ width: "100%", padding: "10px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 14, color: "#15233c", background: "#fff" }}
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Questions</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    {Q_COUNTS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQCount(n)}
                        style={{
                          flex: 1,
                          padding: "9px 0",
                          fontSize: 14,
                          fontWeight: 600,
                          borderRadius: 8,
                          border: `1.5px solid ${qCount === n ? "#1D4ED8" : "#e4ebf4"}`,
                          background: qCount === n ? "#F1F6FF" : "#fff",
                          color: qCount === n ? "#1D4ED8" : "#6b7f9a",
                          cursor: "pointer",
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <button
                  type="button"
                  disabled={starting || !topic.trim()}
                  onClick={() => void startInterviewWithMode("voice")}
                  style={{
                    width: "100%",
                    padding: "13px 0",
                    background: starting || !topic.trim() ? "#93c5fd" : "#1D4ED8",
                    color: "#fff",
                    border: "none",
                    borderRadius: 10,
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: starting || !topic.trim() ? "default" : "pointer",
                    transition: "background 0.15s",
                    letterSpacing: "-0.01em",
                  }}
                >
                  {starting ? "Setting up…" : "Start voice interview"}
                </button>
                <button
                  type="button"
                  disabled={starting || !topic.trim()}
                  onClick={() => void startInterviewWithMode("text")}
                  style={{
                    width: "100%",
                    padding: "11px 0",
                    background: "none",
                    color: starting || !topic.trim() ? "#c0cedf" : "#374151",
                    border: "1.5px solid #e4ebf4",
                    borderRadius: 10,
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: starting || !topic.trim() ? "default" : "pointer",
                    transition: "color 0.15s",
                  }}
                >
                  ⌨️ Continue with typing
                </button>
              </div>
            </form>
          </div>

          {/* Info sidebar */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ background: "#1D4ED8", borderRadius: 14, padding: 20, color: "#fff" }}>
              <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 700 }}>How it works</h3>
              <ol style={{ margin: 0, padding: "0 0 0 18px", fontSize: 13, lineHeight: 1.7, color: "rgba(255,255,255,0.88)" }}>
                <li>Enter a topic and optionally a company.</li>
                <li>Answer one AI-generated question at a time.</li>
                <li>Leave and resume anytime — your progress is saved.</li>
                <li>Get a detailed score and feedback report at the end.</li>
              </ol>
            </div>
            <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4", padding: 20 }}>
              <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 700, color: "#15233c" }}>Report includes</h3>
              <ul style={{ margin: 0, padding: "0 0 0 18px", fontSize: 13, color: "#6b7f9a", lineHeight: 1.7 }}>
                <li>Overall score out of 100</li>
                <li>Per-question feedback citing your answer</li>
                <li>Example model answers for each question</li>
                <li>Summary of strengths and areas to improve</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ── Practice by Topic tab ── */}
      {tab === "practice" && (
        <InstitutePracticeByTopic orgId={orgId} />
      )}

      {/* ── History tab ── */}
      {tab === "history" && (
        <div>
          {histLoading ? (
            <p style={{ color: "#6b7f9a", fontSize: 14 }}>Loading history…</p>
          ) : histError ? (
            <p style={{ color: "#b42336", fontSize: 14 }}>{histError}</p>
          ) : sessions.length === 0 ? (
            <div style={{ textAlign: "center", padding: "48px 0" }}>
              <div style={{ marginBottom: 12, display: "flex", justifyContent: "center" }}><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg></div>
              <p style={{ color: "#6b7f9a", fontSize: 15, marginBottom: 20 }}>No interviews yet. Start your first practice session!</p>
              <button
                type="button"
                onClick={() => setTab("new")}
                style={{ padding: "10px 24px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                Start new interview
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {sessions.map((s) => {
                const badge = statusBadge(s);
                const diff = difficultyColor(s.difficulty);
                const action = s.status === "completed"
                  ? { label: "View results", href: `/institute/student/interview-prep/${s.id}?org=${orgId}` }
                  : parseInt(s.answered_count) >= s.question_count
                    ? { label: "Retry report", href: `/institute/student/interview-prep/${s.id}?org=${orgId}` }
                    : { label: "Resume interview", href: `/institute/student/interview-prep/${s.id}?org=${orgId}` };
                return (
                  <div
                    key={s.id}
                    style={{ background: "#fff", borderRadius: 12, border: "1px solid #e4ebf4", padding: "16px 20px", display: "flex", alignItems: "center", gap: 16, boxShadow: "0 1px 3px #1d427106" }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <span style={{ fontSize: 15, fontWeight: 700, color: "#15233c" }}>{s.topic}</span>
                        {s.company_name && (
                          <span style={{ fontSize: 12, color: "#6b7f9a" }}>· {s.company_name}</span>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 10, background: diff.bg, color: diff.color, border: `1px solid ${diff.border}` }}>
                          {s.difficulty.charAt(0).toUpperCase() + s.difficulty.slice(1)}
                        </span>
                        <span style={{ fontSize: 11, color: "#9ca3af" }}>{s.question_count} questions</span>
                        <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 10, background: badge.bg, color: badge.color }}>
                          {badge.label}
                        </span>
                        {s.overall_score !== null && (
                          <span style={{ fontSize: 13, fontWeight: 700, color: s.overall_score >= 70 ? "#078349" : s.overall_score >= 40 ? "#b45309" : "#b42336" }}>
                            {s.overall_score}/100
                          </span>
                        )}
                        <span style={{ fontSize: 11, color: "#9ca3af", marginLeft: "auto" }}>{formatDate(s.created_at)}</span>
                      </div>
                    </div>
                    <a
                      href={action.href}
                      style={{ padding: "8px 16px", background: s.status === "completed" ? "#f0fdf4" : "#F1F6FF", color: s.status === "completed" ? "#166534" : "#1d4ed8", border: `1px solid ${s.status === "completed" ? "#bbf7d0" : "#bfdbfe"}`, borderRadius: 8, fontSize: 13, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
                    >
                      {action.label}
                    </a>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
