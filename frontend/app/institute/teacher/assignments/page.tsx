"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import cc from "../course-content/CourseContent.module.css";
import qa from "./Assignments.module.css";

type Batch = { id: string; name: string; course_id: string; course_title: string };
type Course = { id: string; title: string };
type Chapter = { id: string; title: string };
type QuizOption = { text: string };
type QuizQuestion = { prompt: string; options: QuizOption[]; correctOptionIndex: number };
type Quiz = { id: string; title: string; instructions: string; passing_score: number; attempt_limit: number | null; status: string; question_count?: number };

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

function emptyQuestion(): QuizQuestion {
  return { prompt: "", options: [{ text: "" }, { text: "" }, { text: "" }, { text: "" }], correctOptionIndex: 0 };
}

function BatchModal({ batches, onConfirm, onClose }: {
  batches: { id: string; name: string }[];
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const allSelected = selected.length === batches.length;
  function toggle(id: string) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 440, boxShadow: "0 8px 40px #1d427144" }}>
        <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Publish to batches</h3>
        <p style={{ fontSize: 13, color: "#6b7f9a", marginBottom: 16 }}>Select which batches will receive this assignment.</p>
        <button type="button" onClick={() => setSelected(allSelected ? [] : batches.map(b => b.id))}
          style={{ fontSize: 12, color: "#1D4ED8", background: "none", border: "none", cursor: "pointer", marginBottom: 10, padding: 0 }}>
          {allSelected ? "Deselect all" : "Select all"}
        </button>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto" }}>
          {batches.map(b => (
            <label key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: `1.5px solid ${selected.includes(b.id) ? "#87b9f7" : "#e3eaf4"}`, borderRadius: 9, cursor: "pointer", background: selected.includes(b.id) ? "#f0f7ff" : "white" }}>
              <input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} style={{ width: 16, height: 16 }} />
              <span style={{ fontSize: 13, fontWeight: 500 }}>{b.name}</span>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
          <button onClick={() => onConfirm(selected)} disabled={selected.length === 0}
            style={{ flex: 2, padding: "10px 0", borderRadius: 8, border: "none", background: selected.length === 0 ? "#b0c8f0" : "#1D4ED8", color: "white", fontWeight: 600, fontSize: 13, cursor: selected.length === 0 ? "not-allowed" : "pointer" }}>
            Publish to {selected.length} batch{selected.length === 1 ? "" : "es"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TeacherAssignmentsPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);

  // Creation state
  const [creating, setCreating] = useState(false);
  const [selCourse, setSelCourse] = useState("");
  const [selChapter, setSelChapter] = useState("");
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [passingScore, setPassingScore] = useState(60);
  const [attemptLimit, setAttemptLimit] = useState<number | "">("");
  const [questions, setQuestions] = useState<QuizQuestion[]>([emptyQuestion()]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Listing state
  const [viewBatchId, setViewBatchId] = useState("");
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");

  useEffect(() => {
    void (async () => {
      const res = await fetch(`${API}/me`, { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      const inst = data.memberships?.find((m: { organization_type: string; role: string }) =>
        m.organization_type === "institute" && m.role === "teacher");
      if (!inst) return;
      setOrgId(inst.organization_id);
      const br = await fetch(`${API}/institute-batches/${inst.organization_id}`, { credentials: "include" });
      if (!br.ok) return;
      const bd = await br.json();
      const all: Batch[] = bd.batches ?? [];
      setBatches(all);
      if (all.length) setViewBatchId(all[0].id);
      const unique = Array.from(new Map(all.map(b => [b.course_id, { id: b.course_id, title: b.course_title }])).values());
      setCourses(unique);
    })();
  }, []);

  useEffect(() => {
    if (!viewBatchId || !orgId) return;
    setLoading(true);
    void fetch(`${API}/institute-quizzes/${orgId}/batches/${viewBatchId}/quizzes`, { credentials: "include" })
      .then(r => r.json())
      .then(d => { setQuizzes(d.quizzes ?? []); setLoading(false); })
      .catch(() => { setPageError("Failed to load assignments"); setLoading(false); });
  }, [viewBatchId, orgId]);

  useEffect(() => {
    if (!selCourse || !orgId) { setChapters([]); return; }
    const batch = batches.find(b => b.course_id === selCourse);
    if (!batch) return;
    setChaptersLoading(true);
    void fetch(`${API}/institute-chapters/${orgId}/batches/${batch.id}/chapters`, { credentials: "include" })
      .then(r => r.json())
      .then(d => { setChapters(d.chapters ?? []); setChaptersLoading(false); })
      .catch(() => setChaptersLoading(false));
  }, [selCourse, orgId, batches]);

  function batchesForCourse() {
    return batches.filter(b => b.course_id === selCourse);
  }

  function validateForm() {
    if (!selCourse) { setFormError("Select a course"); return false; }
    if (!title.trim()) { setFormError("Enter an assignment title"); return false; }
    for (const [qi, q] of questions.entries()) {
      if (!q.prompt.trim()) { setFormError(`Question ${qi + 1} needs a prompt`); return false; }
      if (q.options.filter(o => o.text.trim()).length < 2) { setFormError(`Question ${qi + 1} needs at least 2 options`); return false; }
    }
    return true;
  }

  async function publishToBatches(batchIds: string[]) {
    setShowBatchModal(false);
    setSaving(true); setFormError("");
    try {
      await Promise.all(batchIds.map(bId =>
        fetch(`${API}/institute-quizzes/${orgId}/batches/${bId}/quizzes`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(), instructions: instructions.trim(),
            passingScore, attemptLimit: attemptLimit === "" ? null : Number(attemptLimit),
            status: "published",
            questions: questions.map(q => ({
              prompt: q.prompt.trim(),
              options: q.options.filter(o => o.text.trim()).map(o => o.text.trim()),
              correctOptionIndex: q.correctOptionIndex,
            })),
          }),
        })
      ));
      resetForm();
      // Refresh list
      if (viewBatchId) {
        const r = await fetch(`${API}/institute-quizzes/${orgId}/batches/${viewBatchId}/quizzes`, { credentials: "include" });
        const d = await r.json();
        setQuizzes(d.quizzes ?? []);
      }
    } catch { setFormError("Failed to publish — please try again"); }
    setSaving(false);
  }

  async function saveDraft() {
    if (!validateForm()) return;
    const batch = batchesForCourse()[0];
    if (!batch) { setFormError("No batch found for this course"); return; }
    setSaving(true); setFormError("");
    try {
      await fetch(`${API}/institute-quizzes/${orgId}/batches/${batch.id}/quizzes`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(), instructions: instructions.trim(),
          passingScore, attemptLimit: attemptLimit === "" ? null : Number(attemptLimit),
          status: "draft",
          questions: questions.map(q => ({
            prompt: q.prompt.trim(),
            options: q.options.filter(o => o.text.trim()).map(o => o.text.trim()),
            correctOptionIndex: q.correctOptionIndex,
          })),
        }),
      });
      resetForm();
      if (viewBatchId === batch.id) {
        const r = await fetch(`${API}/institute-quizzes/${orgId}/batches/${batch.id}/quizzes`, { credentials: "include" });
        const d = await r.json();
        setQuizzes(d.quizzes ?? []);
      }
    } catch { setFormError("Failed to save draft"); }
    setSaving(false);
  }

  function resetForm() {
    setCreating(false); setSelCourse(""); setSelChapter(""); setTitle("");
    setInstructions(""); setPassingScore(60); setAttemptLimit(""); setQuestions([emptyQuestion()]); setFormError("");
  }

  function addQuestion() { setQuestions(p => [...p, emptyQuestion()]); }
  function removeQuestion(i: number) { setQuestions(p => p.filter((_, j) => j !== i)); }
  function updateQuestion(i: number, f: keyof QuizQuestion, v: unknown) {
    setQuestions(p => p.map((q, j) => j === i ? { ...q, [f]: v } : q));
  }
  function updateOption(qi: number, oi: number, text: string) {
    setQuestions(p => p.map((q, i) => i === qi ? { ...q, options: q.options.map((o, j) => j === oi ? { text } : o) } : q));
  }
  function addOption(qi: number) {
    setQuestions(p => p.map((q, i) => i === qi && q.options.length < 6 ? { ...q, options: [...q.options, { text: "" }] } : q));
  }
  function removeOption(qi: number, oi: number) {
    setQuestions(p => p.map((q, i) => i === qi && q.options.length > 2
      ? { ...q, options: q.options.filter((_, j) => j !== oi), correctOptionIndex: q.correctOptionIndex >= oi && q.correctOptionIndex > 0 ? q.correctOptionIndex - 1 : q.correctOptionIndex }
      : q));
  }

  async function toggleStatus(quiz: Quiz) {
    const newStatus = quiz.status === "published" ? "draft" : "published";
    const res = await fetch(`${API}/institute-quizzes/${orgId}/batches/${viewBatchId}/quizzes/${quiz.id}`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    if (res.ok) setQuizzes(p => p.map(q => q.id === quiz.id ? { ...q, status: newStatus } : q));
  }

  return (
    <>
      {showBatchModal && (
        <BatchModal
          batches={batchesForCourse()}
          onConfirm={ids => void publishToBatches(ids)}
          onClose={() => setShowBatchModal(false)}
        />
      )}

      <div className={styles.pageHeading}>
        <div>
          <h1>Assignments</h1>
          <p>Create MCQ-based quizzes for your students.</p>
        </div>
        <div className={styles.headingActions}>
          {!creating && (
            <button className={styles.primaryButton} onClick={() => setCreating(true)}>
              + New assignment
            </button>
          )}
        </div>
      </div>

      {pageError && <div className={cc.errorBanner}>{pageError}</div>}

      {creating && (
        <div className={cc.card ?? styles.panel} style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>New MCQ assignment</h3>

          {formError && <div className={cc.errorBanner}>{formError}</div>}

          {/* Step 1: Course + Chapter */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16, padding: "16px", background: "#f6f9fd", borderRadius: 10, border: "1px solid #e3eaf4" }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: "#253554" }}>
              Course <span style={{ color: "#e53935" }}>*</span>
              <select value={selCourse} onChange={e => { setSelCourse(e.target.value); setSelChapter(""); }}
                style={{ display: "block", width: "100%", marginTop: 5, padding: "9px 12px", border: "1.5px solid #e3eaf4", borderRadius: 8, fontSize: 13, background: "white" }}>
                <option value="">Select course…</option>
                {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 13, fontWeight: 600, color: "#253554" }}>
              Chapter <span style={{ fontSize: 11, fontWeight: 400, color: "#8fa5be" }}>optional</span>
              <select value={selChapter} onChange={e => setSelChapter(e.target.value)} disabled={!selCourse || chaptersLoading}
                style={{ display: "block", width: "100%", marginTop: 5, padding: "9px 12px", border: "1.5px solid #e3eaf4", borderRadius: 8, fontSize: 13, background: "white" }}>
                <option value="">{chaptersLoading ? "Loading…" : "— No chapter —"}</option>
                {chapters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
          </div>

          <div className={cc.form}>
            <input className={cc.input} placeholder="Assignment title *" value={title} onChange={e => setTitle(e.target.value)} required />
            <textarea className={cc.textarea} placeholder="Instructions for students (optional)" rows={2} value={instructions} onChange={e => setInstructions(e.target.value)} />
            <div className={qa.inlineRow}>
              <label className={qa.inlineLabel}>Passing score (%)</label>
              <input className={cc.input} type="number" min={0} max={100} value={passingScore} onChange={e => setPassingScore(Number(e.target.value))} style={{ maxWidth: 90 }} />
              <label className={qa.inlineLabel} style={{ marginLeft: 16 }}>Max attempts</label>
              <input className={cc.input} type="number" min={1} max={99} value={attemptLimit} onChange={e => setAttemptLimit(e.target.value === "" ? "" : Number(e.target.value))} placeholder="Unlimited" style={{ maxWidth: 90 }} />
            </div>

            <div className={qa.questionsHeader}>
              <span>Questions ({questions.length})</span>
              <button type="button" style={{ background: "none", border: "none", color: "#1D4ED8", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0 }} onClick={addQuestion}>+ Add question</button>
            </div>

            {questions.map((q, qi) => (
              <div key={qi} className={qa.questionCard}>
                <div className={qa.questionTop}>
                  <span className={qa.qNum}>Q{qi + 1}</span>
                  <input className={cc.input} placeholder="Question prompt" value={q.prompt} onChange={e => updateQuestion(qi, "prompt", e.target.value)} />
                  {questions.length > 1 && <button type="button" style={{ background: "#fee2e2", border: "none", borderRadius: 6, color: "#dc2626", cursor: "pointer", padding: "4px 8px", fontSize: 13, flexShrink: 0 }} onClick={() => removeQuestion(qi)}>✕</button>}
                </div>
                <div className={qa.optionsList}>
                  {q.options.map((opt, oi) => (
                    <div key={oi} className={qa.optionRow}>
                      <input type="radio" name={`correct-${qi}`} checked={q.correctOptionIndex === oi} onChange={() => updateQuestion(qi, "correctOptionIndex", oi)} />
                      <input className={cc.input} placeholder={`Option ${oi + 1}`} value={opt.text} onChange={e => updateOption(qi, oi, e.target.value)} />
                      {q.options.length > 2 && <button type="button" style={{ background: "#fee2e2", border: "none", borderRadius: 6, color: "#dc2626", cursor: "pointer", padding: "4px 8px", fontSize: 13, flexShrink: 0 }} onClick={() => removeOption(qi, oi)}>✕</button>}
                    </div>
                  ))}
                  {q.options.length < 6 && <button type="button" className={qa.addOptionBtn} onClick={() => addOption(qi)}>+ Add option</button>}
                </div>
                <p className={qa.correctHint}>Select the radio button next to the correct answer.</p>
              </div>
            ))}

            <div className={cc.formRow} style={{ marginTop: 8 }}>
              <button type="button" className={styles.primaryButton} disabled={saving}
                onClick={() => { if (validateForm()) setShowBatchModal(true); }}>
                {saving ? "Publishing…" : "Publish to batches…"}
              </button>
              <button type="button" className={styles.outlineButton} disabled={saving} onClick={() => void saveDraft()}>
                Save as draft
              </button>
              <button type="button" className={styles.outlineButton} onClick={resetForm}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Listing */}
      <div className={styles.panel}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "#253554" }}>View by batch</span>
          <select value={viewBatchId} onChange={e => setViewBatchId(e.target.value)}
            style={{ padding: "7px 12px", border: "1px solid #d4e0ef", borderRadius: 8, fontSize: 13 }}>
            {batches.map(b => <option key={b.id} value={b.id}>{b.name} — {b.course_title}</option>)}
          </select>
        </div>
        {loading && <p className={cc.muted}>Loading assignments…</p>}
        {!loading && quizzes.length === 0 && <p className={cc.empty}>No assignments in this batch yet.</p>}
        <div className={qa.quizGrid}>
          {quizzes.map(quiz => (
            <div key={quiz.id} className={qa.quizCard}>
              <div className={qa.quizCardTop}>
                <h4 className={qa.quizTitle}>{quiz.title || "Untitled"}</h4>
                <span className={quiz.status === "published" ? qa.badgeGreen : qa.badgeGray}>{quiz.status}</span>
              </div>
              {quiz.instructions && <p className={qa.quizInstructions}>{quiz.instructions}</p>}
              <div className={qa.quizMeta}>
                <span>Passing: {quiz.passing_score}%</span>
                <span>Attempts: {quiz.attempt_limit ?? "∞"}</span>
              </div>
              <div className={cc.formRow} style={{ marginTop: 12 }}>
                <button className={quiz.status === "published" ? styles.outlineButton : styles.primaryButton} onClick={() => void toggleStatus(quiz)}>
                  {quiz.status === "published" ? "Unpublish" : "Publish"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
