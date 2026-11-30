"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-placement-exams`;
const BATCHES_API = `${API_BASE}/auth/institute-batches`;

// ── Types ────────────────────────────────────────────────────────────────────

interface Exam {
  id: string; title: string; status: "draft" | "published" | "archived";
  duration_minutes: number; marks_per_question: number; question_count: number;
  published_at: string | null; created_at: string; batch_ids: string[];
  attempt_count?: number;
}

interface Question {
  id?: string; position?: number;
  question_text: string; option_a: string; option_b: string;
  option_c: string; option_d: string; correct_option: "a"|"b"|"c"|"d"; marks?: number;
}

interface Result {
  id: string; student_name: string; score: number | null; total_marks: number | null;
  submitted_at: string | null; submission_reason: string | null;
  fullscreen_exit_count: number; status: string;
}

interface BatchOption { id: string; name: string; }

// ── Helpers ──────────────────────────────────────────────────────────────────

const statusBadge = (s: string): React.CSSProperties => {
  if (s === "published") return { background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0" };
  if (s === "archived")  return { background: "#f8fafc", color: "#64748b", border: "1px solid #e2e8f0" };
  return { background: "#fefce8", color: "#854d0e", border: "1px solid #fde68a" };
};

const card: React.CSSProperties = {
  background: "#fff", border: "1px solid #e4ebf4",
  borderRadius: 12, boxShadow: "0 1px 3px #1d427106",
};

const inputStyle: React.CSSProperties = {
  width: "100%", padding: "9px 12px", border: "1.5px solid #e4ebf4",
  borderRadius: 8, fontSize: 14, color: "#15233c", outline: "none", boxSizing: "border-box",
};

const btnPrimary = (disabled = false): React.CSSProperties => ({
  padding: "10px 22px", background: disabled ? "#93c5fd" : "#1D4ED8",
  color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600,
  cursor: disabled ? "default" : "pointer",
});

const btnGhost: React.CSSProperties = {
  padding: "8px 16px", background: "#fff", color: "#334e73",
  border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer",
};

const btnDanger: React.CSSProperties = {
  padding: "8px 16px", background: "#fff", color: "#b42336",
  border: "1px solid #fecdd3", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer",
};

const alertErr: React.CSSProperties = {
  background: "#fff1f2", border: "1px solid #fecdd3", color: "#b42336",
  borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16,
};

function fmt(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function submissionLabel(reason: string | null) {
  if (reason === "manual") return "Submitted manually";
  if (reason === "timer") return "Auto-submitted (time up)";
  if (reason === "fullscreen_auto") return "Auto-submitted (3 fullscreen exits)";
  return "—";
}

// ── Main component ────────────────────────────────────────────────────────────

export default function InstituteAdminPlacementExams({ orgId }: { orgId: string }) {
  type View = "list" | "edit" | "questions" | "results" | "shortlist";
  const [view, setView] = useState<View>("list");
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [batches, setBatches] = useState<BatchOption[]>([]);

  useEffect(() => {
    if (!orgId) return;
    fetch(`${BATCHES_API}/${orgId}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { batches?: BatchOption[] }) => setBatches(d.batches ?? []))
      .catch(() => { /* batch selection will degrade gracefully */ });
  }, [orgId]);

  const loadExams = useCallback(() => {
    setLoading(true); setError("");
    fetch(`${API}/${orgId}/admin/exams`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { exams?: Exam[] }) => setExams(d.exams ?? []))
      .catch(() => setError("Could not load exams."))
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => { if (orgId) loadExams(); }, [orgId, loadExams]);

  function openEdit(exam?: Exam) {
    setSelectedExam(exam ?? null);
    setView("edit");
  }

  function openQuestions(exam: Exam) { setSelectedExam(exam); setView("questions"); }
  function openResults(exam: Exam) { setSelectedExam(exam); setView("results"); }
  function openShortlist(exam: Exam) { setSelectedExam(exam); setView("shortlist"); }

  function goBack() { setView("list"); setSelectedExam(null); loadExams(); }

  // ── List view ────────────────────────────────────────────────────────────

  if (view === "list") {
    return (
      <div className={styles.main}>
        <div className={styles.pageHeading}>
          <div>
            <h1>Placement Exams</h1>
            <p>Create and manage MCQ exams for student placement shortlisting.</p>
          </div>
          <button type="button" onClick={() => openEdit()} style={btnPrimary()}>+ New Exam</button>
        </div>

        {error && <p style={alertErr}>{error}</p>}

        {loading ? <p style={{ color: "#6b7f9a" }}>Loading…</p> : exams.length === 0 ? (
          <div style={{ textAlign: "center", padding: "48px 0", color: "#6b7f9a" }}>
            <p style={{ fontSize: 15, marginBottom: 20 }}>No placement exams yet.</p>
            <button type="button" onClick={() => openEdit()} style={btnPrimary()}>Create your first exam</button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {exams.map((e) => (
              <div key={e.id} style={{ ...card, padding: "16px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#15233c" }}>{e.title}</span>
                    <span style={{ ...statusBadge(e.status), padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                      {e.status.charAt(0).toUpperCase() + e.status.slice(1)}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "#6b7f9a" }}>
                    <span>{e.question_count} questions</span>
                    <span>{e.duration_minutes} min</span>
                    <span>{e.marks_per_question} mark/q</span>
                    {e.attempt_count !== undefined && <span>{e.attempt_count} attempt{e.attempt_count !== 1 ? "s" : ""}</span>}
                    <span>Created {fmt(e.created_at)}</span>
                    {e.published_at && <span>Published {fmt(e.published_at)}</span>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {e.status === "draft" && (
                    <>
                      <button type="button" onClick={() => openEdit(e)} style={btnGhost}>Edit</button>
                      <button type="button" onClick={() => openQuestions(e)} style={btnGhost}>Questions</button>
                    </>
                  )}
                  {e.status === "published" && (
                    <>
                      <button type="button" onClick={() => openResults(e)} style={btnGhost}>Results</button>
                      <button type="button" onClick={() => openShortlist(e)} style={btnGhost}>Shortlist</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Edit view ────────────────────────────────────────────────────────────

  if (view === "edit") {
    return <ExamEditForm orgId={orgId} exam={selectedExam} batches={batches} onDone={goBack} />;
  }

  // ── Questions view ───────────────────────────────────────────────────────

  if (view === "questions" && selectedExam) {
    return <ExamQuestionsEditor orgId={orgId} exam={selectedExam} onDone={goBack} />;
  }

  // ── Results view ─────────────────────────────────────────────────────────

  if (view === "results" && selectedExam) {
    return <ExamResults orgId={orgId} exam={selectedExam} onShortlist={() => openShortlist(selectedExam)} onBack={goBack} />;
  }

  // ── Shortlist view ───────────────────────────────────────────────────────

  if (view === "shortlist" && selectedExam) {
    return <ExamShortlist orgId={orgId} exam={selectedExam} onBack={() => openResults(selectedExam)} />;
  }

  return null;
}

// ── Exam edit form ────────────────────────────────────────────────────────────

function ExamEditForm({ orgId, exam, batches, onDone }: { orgId: string; exam: Exam | null; batches: BatchOption[]; onDone: () => void }) {
  const [title, setTitle] = useState(exam?.title ?? "");
  const [description, setDescription] = useState(exam ? (exam as unknown as { description?: string }).description ?? "" : "");
  const [duration, setDuration] = useState(String(exam?.duration_minutes ?? 60));
  const [marksPerQ, setMarksPerQ] = useState(String(exam?.marks_per_question ?? 1));
  const [passMark, setPassMark] = useState(String((exam as unknown as { pass_mark?: number })?.pass_mark ?? ""));
  const [selectedBatches, setSelectedBatches] = useState<string[]>(exam?.batch_ids ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function toggleBatch(id: string) {
    setSelectedBatches((prev) => prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]);
  }

  async function save() {
    if (!title.trim()) { setError("Title is required"); return; }
    const dur = parseInt(duration);
    if (isNaN(dur) || dur < 5 || dur > 300) { setError("Duration must be 5–300 minutes"); return; }
    const mpq = parseInt(marksPerQ);
    if (isNaN(mpq) || mpq < 1 || mpq > 10) { setError("Marks per question must be 1–10"); return; }

    setSaving(true); setError("");
    const body = {
      title: title.trim(), description: description.trim() || undefined,
      duration_minutes: dur, marks_per_question: mpq,
      pass_mark: passMark.trim() ? parseInt(passMark) : undefined,
      batch_ids: selectedBatches,
    };
    try {
      const r = await fetch(
        exam ? `${API}/${orgId}/admin/exams/${exam.id}` : `${API}/${orgId}/admin/exams`,
        {
          method: exam ? "PATCH" : "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await r.json() as { success: boolean; message?: string };
      if (!r.ok || !data.success) { setError(data.message ?? "Save failed"); return; }
      onDone();
    } catch { setError("Network error. Please try again."); }
    finally { setSaving(false); }
  }

  return (
    <div className={styles.main} style={{ maxWidth: 680 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <button type="button" onClick={onDone} style={{ ...btnGhost, padding: "6px 12px" }}>← Back</button>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#15233c" }}>
          {exam ? "Edit exam" : "New exam"}
        </h2>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      <div style={{ ...card, padding: "24px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
            Exam title <span style={{ color: "#ef4444" }}>*</span>
          </label>
          <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Campus Hiring 2025 — SQL & Python" maxLength={300} />
        </div>

        <div>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
            Description <span style={{ color: "#9ca3af", fontWeight: 400 }}>(optional)</span>
          </label>
          <textarea
            value={description} onChange={(e) => setDescription(e.target.value)}
            maxLength={2000} rows={3}
            style={{ ...inputStyle, resize: "vertical" }}
            placeholder="Brief description shown to students before they start."
          />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Duration (minutes)</label>
            <input style={inputStyle} type="number" min={5} max={300} value={duration} onChange={(e) => setDuration(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Marks per question</label>
            <input style={inputStyle} type="number" min={1} max={10} value={marksPerQ} onChange={(e) => setMarksPerQ(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>Pass mark <span style={{ color: "#9ca3af", fontWeight: 400 }}>(optional)</span></label>
            <input style={inputStyle} type="number" min={0} value={passMark} onChange={(e) => setPassMark(e.target.value)} placeholder="e.g. 60" />
          </div>
        </div>

        <div>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 8 }}>
            Eligible batches {batches.length === 0 && <span style={{ color: "#9ca3af", fontWeight: 400 }}>(batches will load from your institute)</span>}
          </label>
          {batches.length > 0 ? (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {batches.map((b) => (
                  <button
                    key={b.id} type="button"
                    onClick={() => toggleBatch(b.id)}
                    style={{
                      padding: "6px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
                      border: `1.5px solid ${selectedBatches.includes(b.id) ? "#1D4ED8" : "#e4ebf4"}`,
                      background: selectedBatches.includes(b.id) ? "#F1F6FF" : "#fff",
                      color: selectedBatches.includes(b.id) ? "#1D4ED8" : "#6b7f9a",
                    }}
                  >{b.name}</button>
                ))}
              </div>
              {selectedBatches.length === 0 && (
                <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6b7f9a" }}>
                  No batches selected — this exam will be visible to <strong>all students</strong> in your institute.
                </p>
              )}
            </>
          ) : (
            <p style={{ color: "#9ca3af", fontSize: 13, margin: 0 }}>
              Batches could not be loaded. You can add questions and publish — the exam will be visible to all students until batches are assigned.
            </p>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 8, borderTop: "1px solid #f1f5f9" }}>
          <button type="button" onClick={onDone} style={btnGhost}>Cancel</button>
          <button type="button" disabled={saving} onClick={() => void save()} style={btnPrimary(saving)}>
            {saving ? "Saving…" : "Save exam"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Questions editor ──────────────────────────────────────────────────────────

function ExamQuestionsEditor({ orgId, exam, onDone }: { orgId: string; exam: Exam; onDone: () => void }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [genError, setGenError] = useState("");
  const [topics, setTopics] = useState("");
  const [difficulty, setDifficulty] = useState("intermediate");
  const [genCount, setGenCount] = useState(10);
  const [publishConfirm, setPublishConfirm] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    fetch(`${API}/${orgId}/admin/exams/${exam.id}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { questions?: Question[] }) => setQuestions(d.questions ?? []))
      .catch(() => setError("Could not load questions."))
      .finally(() => setLoading(false));
  }, [orgId, exam.id]);

  function updateQ(idx: number, field: keyof Question, value: string) {
    setQuestions((prev) => prev.map((q, i) => i === idx ? { ...q, [field]: value } : q));
  }

  function addBlank() {
    setQuestions((prev) => [...prev, {
      question_text: "", option_a: "", option_b: "", option_c: "", option_d: "",
      correct_option: "a",
    }]);
  }

  function removeQ(idx: number) { setQuestions((prev) => prev.filter((_, i) => i !== idx)); }

  async function generate() {
    if (!topics.trim()) { setGenError("Enter topics for AI to generate questions on."); return; }
    setGenerating(true); setGenError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/exams/${exam.id}/generate-questions`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topics: topics.trim(), difficulty, count: genCount }),
      });
      const data = await r.json() as { success: boolean; questions?: Question[]; message?: string };
      if (!r.ok || !data.success) { setGenError(data.message ?? "AI generation failed."); return; }
      // Append to existing, don't replace
      setQuestions((prev) => [...prev, ...(data.questions ?? [])]);
    } catch { setGenError("Network error."); }
    finally { setGenerating(false); }
  }

  async function saveAll() {
    if (questions.length === 0) { setError("Add at least one question."); return; }
    const invalid = questions.some(
      (q) => !q.question_text.trim() || !q.option_a.trim() || !q.option_b.trim() || !q.option_c.trim() || !q.option_d.trim(),
    );
    if (invalid) { setError("All question fields must be filled in."); return; }

    setSaving(true); setError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/exams/${exam.id}/questions`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions }),
      });
      const data = await r.json() as { success: boolean; message?: string };
      if (!r.ok || !data.success) { setError(data.message ?? "Save failed."); return; }
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  }

  async function publish() {
    setPublishing(true); setError("");
    try {
      await saveAll();
      const r = await fetch(`${API}/${orgId}/admin/exams/${exam.id}/publish`, {
        method: "POST", credentials: "include",
      });
      const data = await r.json() as { success: boolean; message?: string };
      if (!r.ok || !data.success) { setError(data.message ?? "Publish failed."); return; }
      onDone();
    } catch { setError("Network error."); }
    finally { setPublishing(false); setPublishConfirm(false); }
  }

  return (
    <div className={styles.main}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <button type="button" onClick={onDone} style={{ ...btnGhost, padding: "6px 12px" }}>← Back</button>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#15233c", flex: 1 }}>{exam.title} — Questions</h2>
        <button type="button" disabled={saving} onClick={() => void saveAll()} style={btnGhost}>
          {saving ? "Saving…" : "Save draft"}
        </button>
        <button type="button" onClick={() => setPublishConfirm(true)} style={btnPrimary()}>Publish exam</button>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      {/* AI Generate panel */}
      <div style={{ ...card, padding: "18px 20px", marginBottom: 20 }}>
        <p style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 700, color: "#15233c" }}>Generate questions with AI</p>
        {genError && <p style={{ ...alertErr, marginBottom: 12 }}>{genError}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 10, alignItems: "flex-end" }}>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 5 }}>Topics / subtopics</label>
            <input style={inputStyle} value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="e.g. SQL joins, GROUP BY, Python lists" />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 5 }}>Difficulty</label>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}
              style={{ ...inputStyle, width: "auto" }}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 5 }}>Count</label>
            <select value={genCount} onChange={(e) => setGenCount(parseInt(e.target.value))}
              style={{ ...inputStyle, width: "auto" }}>
              {[5, 10, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <button type="button" disabled={generating} onClick={() => void generate()} style={btnPrimary(generating)}>
            {generating ? "Generating…" : "Generate"}
          </button>
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 12, color: "#9ca3af" }}>
          AI questions are appended to any existing questions. Review and edit before publishing.
        </p>
      </div>

      {/* Question list */}
      {loading ? (
        <p style={{ color: "#6b7f9a" }}>Loading questions…</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {questions.map((q, idx) => (
            <div key={idx} style={{ ...card, padding: "18px 20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#8daac8" }}>Q{idx + 1}</span>
                <button type="button" onClick={() => removeQ(idx)} style={{ ...btnDanger, padding: "4px 10px", fontSize: 12 }}>Remove</button>
              </div>
              <textarea
                value={q.question_text} onChange={(e) => updateQ(idx, "question_text", e.target.value)}
                rows={3} maxLength={2000}
                style={{ ...inputStyle, resize: "vertical", marginBottom: 12 }}
                placeholder="Question text (can include code, schema, etc.)"
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
                {(["a","b","c","d"] as const).map((opt) => (
                  <div key={opt} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                      <input
                        type="radio"
                        name={`correct-${idx}`}
                        checked={q.correct_option === opt}
                        onChange={() => updateQ(idx, "correct_option", opt)}
                        style={{ accentColor: "#1D4ED8" }}
                      />
                      <span style={{ fontSize: 13, fontWeight: 600, color: "#334e73", minWidth: 14 }}>{opt.toUpperCase()}.</span>
                    </label>
                    <input
                      style={{ ...inputStyle, flex: 1 }}
                      value={(q as unknown as Record<string, string>)[`option_${opt}`]}
                      onChange={(e) => updateQ(idx, `option_${opt}` as keyof Question, e.target.value)}
                      placeholder={`Option ${opt.toUpperCase()}`}
                      maxLength={500}
                    />
                  </div>
                ))}
              </div>
              <p style={{ margin: 0, fontSize: 12, color: "#6b7f9a" }}>
                Select the radio button next to the correct answer.
              </p>
            </div>
          ))}

          <button type="button" onClick={addBlank} style={{ ...btnGhost, alignSelf: "flex-start" }}>
            + Add question manually
          </button>
        </div>
      )}

      {/* Publish confirm */}
      {publishConfirm && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex",
          alignItems: "center", justifyContent: "center", zIndex: 1000,
        }}>
          <div style={{ background: "#fff", borderRadius: 14, padding: "28px 32px", maxWidth: 420, width: "90%" }}>
            <h3 style={{ margin: "0 0 10px", fontSize: 18, fontWeight: 700, color: "#15233c" }}>Publish exam?</h3>
            <p style={{ margin: "0 0 20px", fontSize: 14, color: "#6b7f9a", lineHeight: 1.6 }}>
              Publishing saves the current questions and makes the exam live for eligible students.
              Published questions cannot be edited.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setPublishConfirm(false)} style={btnGhost}>Cancel</button>
              <button type="button" disabled={publishing} onClick={() => void publish()} style={btnPrimary(publishing)}>
                {publishing ? "Publishing…" : "Publish"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Results view ──────────────────────────────────────────────────────────────

function ExamResults({ orgId, exam, onShortlist, onBack }: { orgId: string; exam: Exam; onShortlist: () => void; onBack: () => void }) {
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API}/${orgId}/admin/exams/${exam.id}/results`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { results?: Result[] }) => setResults(d.results ?? []))
      .catch(() => setError("Could not load results."))
      .finally(() => setLoading(false));
  }, [orgId, exam.id]);

  const totalMarks = exam.marks_per_question * exam.question_count;

  return (
    <div className={styles.main}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <button type="button" onClick={onBack} style={{ ...btnGhost, padding: "6px 12px" }}>← Back</button>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#15233c", flex: 1 }}>{exam.title} — Results</h2>
        <button type="button" onClick={onShortlist} style={btnPrimary()}>Create shortlist</button>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      {loading ? <p style={{ color: "#6b7f9a" }}>Loading results…</p> : results.length === 0 ? (
        <p style={{ color: "#6b7f9a", fontSize: 14 }}>No submissions yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #e4ebf4" }}>
                {["Student", "Score", "Percentage", "Submission", "FS Exits", "Submitted at"].map((h) => (
                  <th key={h} style={{ padding: "10px 14px", textAlign: "left", color: "#6b7f9a", fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map((r) => {
                const pct = r.score !== null && r.total_marks ? Math.round((r.score / r.total_marks) * 100) : null;
                const isAutoSubmit = r.submission_reason === "fullscreen_auto";
                return (
                  <tr key={r.id} style={{ borderBottom: "1px solid #f1f5f9", background: isAutoSubmit ? "#fffbeb" : "transparent" }}>
                    <td style={{ padding: "10px 14px", color: "#15233c", fontWeight: 500 }}>{r.student_name}</td>
                    <td style={{ padding: "10px 14px", fontWeight: 700, color: pct !== null && pct >= 60 ? "#166534" : "#b42336" }}>
                      {r.score ?? "—"} / {r.total_marks ?? totalMarks}
                    </td>
                    <td style={{ padding: "10px 14px", color: "#334e73" }}>{pct !== null ? `${pct}%` : "—"}</td>
                    <td style={{ padding: "10px 14px", color: isAutoSubmit ? "#b45309" : "#334e73", fontWeight: isAutoSubmit ? 600 : 400 }}>
                      {submissionLabel(r.submission_reason)}
                    </td>
                    <td style={{ padding: "10px 14px", textAlign: "center", fontWeight: r.fullscreen_exit_count > 0 ? 700 : 400, color: r.fullscreen_exit_count >= 3 ? "#b42336" : r.fullscreen_exit_count > 0 ? "#b45309" : "#334e73" }}>
                      {r.fullscreen_exit_count}
                    </td>
                    <td style={{ padding: "10px 14px", color: "#6b7f9a" }}>{r.submitted_at ? fmt(r.submitted_at) : r.status === "active" ? "In progress" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Shortlist view ────────────────────────────────────────────────────────────

function ExamShortlist({ orgId, exam, onBack }: { orgId: string; exam: Exam; onBack: () => void }) {
  const [rule, setRule] = useState<"min_score" | "top_n">("min_score");
  const [minScore, setMinScore] = useState("");
  const [topN, setTopN] = useState("");
  const [shortlisted, setShortlisted] = useState<{ student_name: string; student_membership_id: string; score: number; total_marks: number }[] | null>(null);
  const [cutoff, setCutoff] = useState<number | null>(null);
  const [totalSubmitted, setTotalSubmitted] = useState(0);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState("");
  const [annCreating, setAnnCreating] = useState(false);
  const [annCreated, setAnnCreated] = useState(false);

  async function compute() {
    setComputing(true); setError(""); setShortlisted(null);
    const body = rule === "min_score"
      ? { rule, min_score: parseInt(minScore) || 0 }
      : { rule, top_n: parseInt(topN) || 1 };
    try {
      const r = await fetch(`${API}/${orgId}/admin/exams/${exam.id}/shortlist`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json() as { success: boolean; shortlisted?: typeof shortlisted; cutoff_score?: number; total_submitted?: number; message?: string };
      if (!r.ok || !data.success) { setError(data.message ?? "Could not compute shortlist."); return; }
      setShortlisted(data.shortlisted ?? []);
      setCutoff(data.cutoff_score ?? null);
      setTotalSubmitted(data.total_submitted ?? 0);
    } catch { setError("Network error."); }
    finally { setComputing(false); }
  }

  async function createAnnouncement() {
    if (!shortlisted || shortlisted.length === 0) return;
    setAnnCreating(true);
    const names = shortlisted.map((s) => s.student_name).join(", ");
    const title = `Shortlist — ${exam.title}`;
    const message = `We are pleased to announce the shortlisted candidates for ${exam.title}:\n\n${names}\n\nCongratulations to all shortlisted students. Further details will be shared shortly.`;

    try {
      const r = await fetch(`${API_BASE}/auth/institute-announcements/${orgId}/admin/announcements`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, message,
          audience_type: "all",
          batch_ids: exam.batch_ids,
          is_important: true,
        }),
      });
      const data = await r.json() as { success: boolean; message?: string; id?: string };
      if (!r.ok || !data.success) { setError(data.message ?? "Could not create announcement."); return; }
      setAnnCreated(true);
    } catch { setError("Network error."); }
    finally { setAnnCreating(false); }
  }

  const totalMarks = exam.marks_per_question * exam.question_count;

  return (
    <div className={styles.main} style={{ maxWidth: 760 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <button type="button" onClick={onBack} style={{ ...btnGhost, padding: "6px 12px" }}>← Back</button>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#15233c" }}>{exam.title} — Shortlist</h2>
      </div>

      {error && <p style={alertErr}>{error}</p>}

      <div style={{ ...card, padding: "20px 24px", marginBottom: 24 }}>
        <p style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#15233c" }}>Shortlist rule</p>
        <div style={{ display: "flex", gap: 20, marginBottom: 16 }}>
          {(["min_score", "top_n"] as const).map((r) => (
            <label key={r} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 14, color: "#334e73" }}>
              <input type="radio" name="rule" value={r} checked={rule === r} onChange={() => setRule(r)} style={{ accentColor: "#1D4ED8" }} />
              {r === "min_score" ? "Minimum score" : "Top N students"}
            </label>
          ))}
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
          {rule === "min_score" ? (
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
                Minimum score (out of {totalMarks})
              </label>
              <input style={{ ...inputStyle, width: 160 }} type="number" min={0} max={totalMarks} value={minScore} onChange={(e) => setMinScore(e.target.value)} placeholder={`e.g. ${Math.round(totalMarks * 0.6)}`} />
            </div>
          ) : (
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
                Top N students (ties included)
              </label>
              <input style={{ ...inputStyle, width: 160 }} type="number" min={1} value={topN} onChange={(e) => setTopN(e.target.value)} placeholder="e.g. 20" />
            </div>
          )}
          <button type="button" disabled={computing} onClick={() => void compute()} style={btnPrimary(computing)}>
            {computing ? "Computing…" : "Compute shortlist"}
          </button>
        </div>
      </div>

      {shortlisted !== null && (
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <div>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#15233c" }}>
                {shortlisted.length} student{shortlisted.length !== 1 ? "s" : ""} shortlisted
                {cutoff !== null && <span style={{ color: "#6b7f9a", fontWeight: 400 }}> · Cutoff: {cutoff}/{totalMarks}</span>}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 12, color: "#6b7f9a" }}>
                From {totalSubmitted} total submission{totalSubmitted !== 1 ? "s" : ""}
              </p>
            </div>
            {!annCreated ? (
              <button type="button" disabled={annCreating || shortlisted.length === 0} onClick={() => void createAnnouncement()} style={btnPrimary(annCreating || shortlisted.length === 0)}>
                {annCreating ? "Creating…" : "Create Shortlist Announcement"}
              </button>
            ) : (
              <span style={{ color: "#166534", fontWeight: 600, fontSize: 13 }}>Announcement draft created — go to Announcements to preview and publish.</span>
            )}
          </div>

          {shortlisted.length === 0 ? (
            <p style={{ color: "#6b7f9a", fontSize: 14 }}>No students meet the shortlist criteria.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid #e4ebf4" }}>
                    {["Rank", "Student", "Score", "Percentage"].map((h) => (
                      <th key={h} style={{ padding: "10px 14px", textAlign: "left", color: "#6b7f9a", fontWeight: 600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shortlisted.map((s, idx) => {
                    const pct = s.total_marks ? Math.round((s.score / s.total_marks) * 100) : 0;
                    return (
                      <tr key={s.student_membership_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "10px 14px", color: "#6b7f9a" }}>#{idx + 1}</td>
                        <td style={{ padding: "10px 14px", color: "#15233c", fontWeight: 500 }}>{s.student_name}</td>
                        <td style={{ padding: "10px 14px", fontWeight: 700, color: "#166534" }}>{s.score} / {s.total_marks}</td>
                        <td style={{ padding: "10px 14px", color: "#334e73" }}>{pct}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
