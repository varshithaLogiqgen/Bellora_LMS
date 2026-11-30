"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-interview-prep`;

// ── Types ────────────────────────────────────────────────────────────────────

interface PracticeQuestion {
  id: string;
  topic: string;
  subtopic: string | null;
  difficulty: "beginner" | "intermediate" | "advanced";
  question_text: string;
  answer_text: string;
  explanation: string;
  source?: "bank" | "ai"; // set locally
}

interface SavedQuestion extends PracticeQuestion {
  savedId: string;
  bank_question_id: string | null;
  created_at: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const TOPICS = ["SQL", "Python", "Java", "Data Structures", "Aptitude", "HR"];
const DIFFICULTIES = ["beginner", "intermediate", "advanced"] as const;

// ── Style helpers ────────────────────────────────────────────────────────────

function diffPill(d: string) {
  if (d === "beginner") return { bg: "#f0fdf4", color: "#166534", border: "#bbf7d0" };
  if (d === "advanced") return { bg: "#fef2f2", color: "#991b1b", border: "#fecaca" };
  return { bg: "#F1F6FF", color: "#1d4ed8", border: "#bfdbfe" };
}

const pill = (bg: string, color: string, border: string): React.CSSProperties => ({
  display: "inline-block",
  padding: "2px 9px",
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 600,
  background: bg,
  color,
  border: `1px solid ${border}`,
});

const btnPrimary = (disabled = false): React.CSSProperties => ({
  padding: "10px 22px",
  background: disabled ? "#93c5fd" : "#1D4ED8",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  fontSize: 14,
  fontWeight: 600,
  cursor: disabled ? "default" : "pointer",
});

const btnGhost: React.CSSProperties = {
  padding: "7px 14px",
  background: "#fff",
  color: "#334e73",
  border: "1px solid #dce5f2",
  borderRadius: 7,
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer",
};

const alertErr: React.CSSProperties = {
  background: "#fff1f2",
  border: "1px solid #fecdd3",
  color: "#b42336",
  borderRadius: 8,
  padding: "10px 14px",
  fontSize: 13,
  marginBottom: 16,
};

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ebf4",
  borderRadius: 12,
  boxShadow: "0 1px 3px #1d427106",
};

// ── Sub-tab: Question Bank ───────────────────────────────────────────────────

function QuestionBank({
  orgId,
  savedIds,
  onSave,
  onUnsave,
}: {
  orgId: string;
  savedIds: Set<string>; // bank_question_id values that are saved
  onSave: (q: PracticeQuestion) => Promise<string>;
  onUnsave: (bankId: string) => Promise<void>;
}) {
  const [topic, setTopic] = useState("SQL");
  const [difficulty, setDifficulty] = useState<string>("");
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ topic });
    if (difficulty) params.set("difficulty", difficulty);
    fetch(`${API}/${orgId}/practice/bank?${params}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { questions?: PracticeQuestion[] }) => {
        setQuestions((d.questions ?? []).map((q) => ({ ...q, source: "bank" as const })));
      })
      .catch(() => setError("Could not load questions."))
      .finally(() => setLoading(false));
  }, [orgId, topic, difficulty]);

  useEffect(() => { load(); }, [load]);

  function toggleReveal(id: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function handleSaveToggle(q: PracticeQuestion) {
    setSavingId(q.id);
    try {
      if (savedIds.has(q.id)) {
        await onUnsave(q.id);
      } else {
        await onSave(q);
      }
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div>
      {/* Filters */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}>
        {TOPICS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTopic(t)}
            style={{
              padding: "7px 16px",
              borderRadius: 8,
              border: `1.5px solid ${topic === t ? "#1D4ED8" : "#e4ebf4"}`,
              background: topic === t ? "#F1F6FF" : "#fff",
              color: topic === t ? "#1D4ED8" : "#6b7f9a",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t}
          </button>
        ))}
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          style={{ padding: "7px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 13, color: "#334e73", background: "#fff", cursor: "pointer" }}
        >
          <option value="">All levels</option>
          {DIFFICULTIES.map((d) => (
            <option key={d} value={d}>{d.charAt(0).toUpperCase() + d.slice(1)}</option>
          ))}
        </select>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      {loading ? (
        <p style={{ color: "#6b7f9a", fontSize: 14 }}>Loading questions…</p>
      ) : questions.length === 0 ? (
        <div style={{ textAlign: "center", padding: "36px 0", color: "#6b7f9a", fontSize: 14 }}>
          No questions found for this filter.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {questions.map((q, idx) => {
            const dp = diffPill(q.difficulty);
            const isRevealed = revealed.has(q.id);
            const isSaved = savedIds.has(q.id);
            const isSaving = savingId === q.id;
            return (
              <div key={q.id} style={{ ...card, padding: "18px 20px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "#8daac8" }}>Q{idx + 1}</span>
                    <span style={pill(dp.bg, dp.color, dp.border)}>{q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1)}</span>
                    {q.subtopic && <span style={pill("#f8fafc", "#64748b", "#e2e8f0")}>{q.subtopic}</span>}
                    <span style={pill("#f1f5f9", "#64748b", "#e2e8f0")}>Question Bank</span>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSaveToggle(q)}
                    style={{ ...btnGhost, flexShrink: 0, color: isSaved ? "#b42336" : "#334e73", borderColor: isSaved ? "#fecdd3" : "#dce5f2", background: isSaved ? "#fff1f2" : "#fff" }}
                    aria-label={isSaved ? "Unsave question" : "Save for review"}
                  >
                    {isSaving ? "…" : isSaved ? "✕ Unsave" : "♥ Save"}
                  </button>
                </div>

                <p style={{ margin: "0 0 12px", fontSize: 15, color: "#15233c", lineHeight: 1.65, fontWeight: 500 }}>
                  {q.question_text}
                </p>

                <button
                  type="button"
                  onClick={() => toggleReveal(q.id)}
                  aria-expanded={isRevealed}
                  style={{ ...btnGhost, fontSize: 13 }}
                >
                  {isRevealed ? "Hide answer" : "Show sample answer"}
                </button>

                {isRevealed && (
                  <div style={{ marginTop: 14, background: "#f8fafc", border: "1px solid #e4ebf4", borderRadius: 8, padding: "14px 16px" }}>
                    <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334e73" }}>Sample Answer</p>
                    <pre style={{ margin: 0, fontSize: 13, color: "#15233c", whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.65, fontFamily: "inherit" }}>
                      {q.answer_text}
                    </pre>
                    {q.explanation && (
                      <p style={{ margin: "10px 0 0", fontSize: 12, color: "#687b93", lineHeight: 1.6, borderTop: "1px solid #e4ebf4", paddingTop: 10 }}>
                        <strong>Why:</strong> {q.explanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Sub-tab: Generate with AI ─────────────────────────────────────────────────

function GenerateWithAI({
  orgId,
  savedIds,
  onSave,
  onUnsave,
}: {
  orgId: string;
  savedIds: Set<string>; // "ai-<question_text_hash>" — we track by question_text for AI qs
  onSave: (q: PracticeQuestion) => Promise<string>;
  onUnsave: (aiKey: string) => Promise<void>;
  savedAiKeys: Set<string>;
}) {
  const [topic, setTopic] = useState("SQL");
  const [customTopic, setCustomTopic] = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [difficulty, setDifficulty] = useState<"beginner" | "intermediate" | "advanced">("intermediate");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [questions, setQuestions] = useState<(PracticeQuestion & { aiKey: string })[]>([]);
  const [prevQuestions, setPrevQuestions] = useState<(PracticeQuestion & { aiKey: string })[]>([]);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [savedAiKeys, setSavedAiKeys] = useState<Map<string, string>>(new Map()); // aiKey → savedId
  const [savingKey, setSavingKey] = useState<string | null>(null);

  function toggleReveal(key: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }

  async function generate() {
    const effectiveTopic = customTopic.trim() || topic;
    setGenerating(true);
    setError("");
    if (questions.length > 0) setPrevQuestions(questions);
    try {
      const r = await fetch(`${API}/${orgId}/practice/generate`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: effectiveTopic, subtopic: subtopic.trim() || undefined, difficulty }),
      });
      const data = await r.json() as { success: boolean; questions?: PracticeQuestion[]; message?: string; code?: string };
      if (!r.ok || !data.success) {
        setError(data.message ?? "Could not generate questions. Please try again.");
        setQuestions(prevQuestions);
        return;
      }
      const qs = (data.questions ?? []).map((q) => ({
        ...q,
        source: "ai" as const,
        aiKey: `ai-${effectiveTopic}-${q.question_text.slice(0, 40)}`,
      }));
      setQuestions(qs);
      setRevealed(new Set());
      setSavedAiKeys(new Map());
    } catch {
      setError("Network error. Check your connection and try again.");
      setQuestions(prevQuestions);
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveToggle(q: PracticeQuestion & { aiKey: string }) {
    setSavingKey(q.aiKey);
    try {
      if (savedAiKeys.has(q.aiKey)) {
        const savedId = savedAiKeys.get(q.aiKey)!;
        await onUnsave(savedId);
        setSavedAiKeys((prev) => { const m = new Map(prev); m.delete(q.aiKey); return m; });
      } else {
        const savedId = await onSave(q);
        setSavedAiKeys((prev) => new Map(prev).set(q.aiKey, savedId));
      }
    } finally {
      setSavingKey(null);
    }
  }

  const effectiveTopic = customTopic.trim() || topic;

  return (
    <div>
      {/* Controls */}
      <div style={{ ...card, padding: "20px 24px", marginBottom: 20 }}>
        {/* Topic row */}
        <div style={{ marginBottom: 16 }}>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 8 }}>Topic</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            {TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => { setTopic(t); setCustomTopic(""); }}
                style={{
                  padding: "6px 14px",
                  borderRadius: 8,
                  border: `1.5px solid ${topic === t && !customTopic ? "#1D4ED8" : "#e4ebf4"}`,
                  background: topic === t && !customTopic ? "#F1F6FF" : "#fff",
                  color: topic === t && !customTopic ? "#1D4ED8" : "#6b7f9a",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Or type a custom topic (e.g. Python list comprehensions)"
            maxLength={300}
            style={{ width: "100%", padding: "9px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 14, color: "#15233c", outline: "none", boxSizing: "border-box" }}
          />
        </div>

        {/* Subtopic + Difficulty row */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
              Subtopic <span style={{ color: "#9ca3af", fontWeight: 400 }}>(optional)</span>
            </label>
            <input
              type="text"
              value={subtopic}
              onChange={(e) => setSubtopic(e.target.value)}
              placeholder="e.g. Joins, Recursion, Binary trees"
              maxLength={200}
              style={{ width: "100%", padding: "9px 12px", border: "1.5px solid #e4ebf4", borderRadius: 8, fontSize: 14, color: "#15233c", outline: "none", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Difficulty</label>
            <div style={{ display: "flex", gap: 8 }}>
              {DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  style={{
                    flex: 1,
                    padding: "9px 0",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: `1.5px solid ${difficulty === d ? "#1D4ED8" : "#e4ebf4"}`,
                    background: difficulty === d ? "#F1F6FF" : "#fff",
                    color: difficulty === d ? "#1D4ED8" : "#6b7f9a",
                    cursor: "pointer",
                    textTransform: "capitalize",
                  }}
                >
                  {d.charAt(0).toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={generating || !effectiveTopic.trim()}
          onClick={() => void generate()}
          style={btnPrimary(generating || !effectiveTopic.trim())}
        >
          {generating ? (
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ display: "inline-block", width: 14, height: 14, border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} aria-hidden="true" />
              Generating…
            </span>
          ) : "Generate 5 Questions"}
        </button>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      {questions.length === 0 && !generating && (
        <div style={{ textAlign: "center", padding: "36px 0", color: "#6b7f9a", fontSize: 14 }}>
          Select a topic, choose a difficulty, and click Generate.
        </div>
      )}

      {questions.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#334e73" }}>
              {effectiveTopic}{subtopic.trim() ? ` — ${subtopic.trim()}` : ""} · {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}
            </span>
            <span style={pill("#f1f5f9", "#64748b", "#e2e8f0")}>AI-generated practice</span>
          </div>

          {questions.map((q, idx) => {
            const dp = diffPill(q.difficulty);
            const isRevealed = revealed.has(q.aiKey);
            const isSaved = savedAiKeys.has(q.aiKey);
            const isSaving = savingKey === q.aiKey;
            return (
              <div key={q.aiKey} style={{ ...card, padding: "18px 20px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "#8daac8" }}>Q{idx + 1}</span>
                    <span style={pill(dp.bg, dp.color, dp.border)}>{q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1)}</span>
                    <span style={pill("#fefce8", "#854d0e", "#fde68a")}>AI-generated</span>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSaveToggle(q)}
                    style={{ ...btnGhost, flexShrink: 0, color: isSaved ? "#b42336" : "#334e73", borderColor: isSaved ? "#fecdd3" : "#dce5f2", background: isSaved ? "#fff1f2" : "#fff" }}
                    aria-label={isSaved ? "Unsave question" : "Save for review"}
                  >
                    {isSaving ? "…" : isSaved ? "✕ Unsave" : "♥ Save"}
                  </button>
                </div>

                <p style={{ margin: "0 0 12px", fontSize: 15, color: "#15233c", lineHeight: 1.65, fontWeight: 500 }}>
                  {q.question_text}
                </p>

                <button
                  type="button"
                  onClick={() => toggleReveal(q.aiKey)}
                  aria-expanded={isRevealed}
                  style={{ ...btnGhost, fontSize: 13 }}
                >
                  {isRevealed ? "Hide answer" : "Show sample answer"}
                </button>

                {isRevealed && (
                  <div style={{ marginTop: 14, background: "#f8fafc", border: "1px solid #e4ebf4", borderRadius: 8, padding: "14px 16px" }}>
                    <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334e73" }}>Sample Answer</p>
                    <pre style={{ margin: 0, fontSize: 13, color: "#15233c", whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.65, fontFamily: "inherit" }}>
                      {q.answer_text}
                    </pre>
                    {q.explanation && (
                      <p style={{ margin: "10px 0 0", fontSize: 12, color: "#687b93", lineHeight: 1.6, borderTop: "1px solid #e4ebf4", paddingTop: 10 }}>
                        <strong>Why:</strong> {q.explanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Sub-tab: Saved Questions ──────────────────────────────────────────────────

function SavedQuestions({
  orgId,
  reloadTrigger,
  onUnsaveById,
}: {
  orgId: string;
  reloadTrigger: number;
  onUnsaveById: (savedId: string) => Promise<void>;
}) {
  const [saved, setSaved] = useState<(SavedQuestion)[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError("");
    fetch(`${API}/${orgId}/practice/saved`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { saved?: Array<{ id: string; source: string; topic: string; subtopic: string | null; difficulty: string; question_text: string; answer_text: string; explanation: string; bank_question_id: string | null; created_at: string }> }) => {
        setSaved((d.saved ?? []).map((s) => ({
          savedId: s.id,
          id: s.id,
          source: s.source as "bank" | "ai",
          topic: s.topic,
          subtopic: s.subtopic,
          difficulty: s.difficulty as "beginner" | "intermediate" | "advanced",
          question_text: s.question_text,
          answer_text: s.answer_text,
          explanation: s.explanation,
          bank_question_id: s.bank_question_id,
          created_at: s.created_at,
        })));
      })
      .catch(() => setError("Could not load saved questions."))
      .finally(() => setLoading(false));
  }, [orgId, reloadTrigger]);

  function toggleReveal(id: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function handleUnsave(savedId: string) {
    setRemovingId(savedId);
    try {
      await onUnsaveById(savedId);
      setSaved((prev) => prev.filter((s) => s.savedId !== savedId));
    } finally {
      setRemovingId(null);
    }
  }

  if (loading) return <p style={{ color: "#6b7f9a", fontSize: 14 }}>Loading saved questions…</p>;
  if (error) return <p style={alertErr}>{error}</p>;
  if (saved.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "48px 0", color: "#6b7f9a" }}>
        <p style={{ fontSize: 15, margin: "0 0 6px" }}>No saved questions yet.</p>
        <p style={{ fontSize: 13 }}>Use ♥ Save on any question to bookmark it here.</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ margin: "0 0 4px", fontSize: 13, color: "#6b7f9a" }}>{saved.length} saved question{saved.length !== 1 ? "s" : ""}</p>
      {saved.map((q) => {
        const dp = diffPill(q.difficulty);
        const isRevealed = revealed.has(q.savedId);
        const isRemoving = removingId === q.savedId;
        return (
          <div key={q.savedId} style={{ ...card, padding: "18px 20px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={pill(dp.bg, dp.color, dp.border)}>{q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1)}</span>
                <span style={pill("#f8fafc", "#64748b", "#e2e8f0")}>{q.topic}{q.subtopic ? ` · ${q.subtopic}` : ""}</span>
                <span style={q.source === "ai" ? pill("#fefce8", "#854d0e", "#fde68a") : pill("#f1f5f9", "#64748b", "#e2e8f0")}>
                  {q.source === "ai" ? "AI-generated" : "Question Bank"}
                </span>
              </div>
              <button
                type="button"
                disabled={isRemoving}
                onClick={() => void handleUnsave(q.savedId)}
                style={{ ...btnGhost, flexShrink: 0, color: "#b42336", borderColor: "#fecdd3", background: "#fff1f2" }}
              >
                {isRemoving ? "…" : "✕ Remove"}
              </button>
            </div>

            <p style={{ margin: "0 0 12px", fontSize: 15, color: "#15233c", lineHeight: 1.65, fontWeight: 500 }}>
              {q.question_text}
            </p>

            <button
              type="button"
              onClick={() => toggleReveal(q.savedId)}
              aria-expanded={isRevealed}
              style={{ ...btnGhost, fontSize: 13 }}
            >
              {isRevealed ? "Hide answer" : "Show sample answer"}
            </button>

            {isRevealed && (
              <div style={{ marginTop: 14, background: "#f8fafc", border: "1px solid #e4ebf4", borderRadius: 8, padding: "14px 16px" }}>
                <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334e73" }}>Sample Answer</p>
                <pre style={{ margin: 0, fontSize: 13, color: "#15233c", whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.65, fontFamily: "inherit" }}>
                  {q.answer_text}
                </pre>
                {q.explanation && (
                  <p style={{ margin: "10px 0 0", fontSize: 12, color: "#687b93", lineHeight: 1.6, borderTop: "1px solid #e4ebf4", paddingTop: 10 }}>
                    <strong>Why:</strong> {q.explanation}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function InstitutePracticeByTopic({ orgId }: { orgId: string }) {
  const [subTab, setSubTab] = useState<"bank" | "ai" | "saved">("bank");

  // Saved bank question IDs (bank_question_id values) — shared across bank + saved tabs
  const [savedBankIds, setSavedBankIds] = useState<Set<string>>(new Set());
  const [savedReloadTrigger, setSavedReloadTrigger] = useState(0);

  // Load which bank questions this student already has saved
  useEffect(() => {
    if (!orgId) return;
    fetch(`${API}/${orgId}/practice/saved`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { saved?: Array<{ bank_question_id: string | null }> }) => {
        const ids = new Set<string>();
        for (const s of d.saved ?? []) {
          if (s.bank_question_id) ids.add(s.bank_question_id);
        }
        setSavedBankIds(ids);
      })
      .catch(() => { /* silent — save button still works */ });
  }, [orgId]);

  // Called from QuestionBank when saving a bank question
  async function saveQuestion(q: PracticeQuestion): Promise<string> {
    const r = await fetch(`${API}/${orgId}/practice/saved`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: q.source ?? "bank",
        topic: q.topic,
        subtopic: q.subtopic ?? undefined,
        difficulty: q.difficulty,
        question_text: q.question_text,
        answer_text: q.answer_text,
        explanation: q.explanation,
        bank_question_id: q.source === "bank" ? q.id : undefined,
      }),
    });
    const data = await r.json() as { success: boolean; id?: string };
    if (!r.ok || !data.success) throw new Error("Save failed");
    if (q.source === "bank") {
      setSavedBankIds((prev) => new Set(prev).add(q.id));
    }
    setSavedReloadTrigger((n) => n + 1);
    return data.id ?? "";
  }

  // Called from QuestionBank when unsaving by bank_question_id (the bank question's id)
  async function unsaveBankQuestion(bankQId: string): Promise<void> {
    // We need the savedId — refetch to find it
    const r = await fetch(`${API}/${orgId}/practice/saved`, { credentials: "include", cache: "no-store" });
    const data = await r.json() as { saved?: Array<{ id: string; bank_question_id: string | null }> };
    const match = (data.saved ?? []).find((s) => s.bank_question_id === bankQId);
    if (match) await unsaveById(match.id);
    setSavedBankIds((prev) => { const s = new Set(prev); s.delete(bankQId); return s; });
  }

  async function unsaveById(savedId: string): Promise<void> {
    await fetch(`${API}/${orgId}/practice/saved/${savedId}`, {
      method: "DELETE",
      credentials: "include",
    });
    setSavedReloadTrigger((n) => n + 1);
  }

  const SUBTABS = [
    { key: "bank", label: "Question Bank" },
    { key: "ai", label: "Generate with AI" },
    { key: "saved", label: "Saved Questions" },
  ] as const;

  return (
    <div>
      {/* Sub-tabs */}
      <div style={{ display: "flex", gap: 0, borderBottom: "2px solid #e4ebf4", marginBottom: 24 }}>
        {SUBTABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key)}
            style={{
              padding: "9px 20px",
              fontSize: 14,
              fontWeight: 600,
              background: "none",
              border: "none",
              borderBottom: `2px solid ${subTab === t.key ? "#1D4ED8" : "transparent"}`,
              marginBottom: -2,
              color: subTab === t.key ? "#1D4ED8" : "#6b7f9a",
              cursor: "pointer",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "bank" && (
        <QuestionBank
          orgId={orgId}
          savedIds={savedBankIds}
          onSave={saveQuestion}
          onUnsave={unsaveBankQuestion}
        />
      )}

      {subTab === "ai" && (
        <GenerateWithAI
          orgId={orgId}
          savedIds={new Set()}
          onSave={saveQuestion}
          onUnsave={unsaveById}
          savedAiKeys={new Set()}
        />
      )}

      {subTab === "saved" && (
        <SavedQuestions
          orgId={orgId}
          reloadTrigger={savedReloadTrigger}
          onUnsaveById={unsaveById}
        />
      )}
    </div>
  );
}
