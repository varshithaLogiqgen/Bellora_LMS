"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import cc from "../course-content/CourseContent.module.css";
import as_ from "./Assessments.module.css";

type Batch = { id: string; name: string; course_id: string; course_title: string };
type Course = { id: string; title: string };
type Chapter = { id: string; title: string };
type Submission = { submission_id: string; full_name: string; email: string; submission_url: string | null; submitted_at: string | null; score: number | null; feedback: string | null; graded_at: string | null; released_at: string | null; state: string };
type Assessment = { id: string; title: string; instructions: string; deadline: string | null; maximum_score: number; submission_format: string; status: string; _expanded?: boolean; _submissions?: Submission[]; _loadingSubmissions?: boolean };

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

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
        <p style={{ fontSize: 13, color: "#6b7f9a", marginBottom: 16 }}>Select which batches will receive this assessment.</p>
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

export default function TeacherAssessmentsPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);

  // Creation
  const [creating, setCreating] = useState(false);
  const [selCourse, setSelCourse] = useState("");
  const [selChapter, setSelChapter] = useState("");
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [deadline, setDeadline] = useState("");
  const [maxScore, setMaxScore] = useState(100);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Listing
  const [viewBatchId, setViewBatchId] = useState("");
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [gradeId, setGradeId] = useState<string | null>(null);
  const [gradeScore, setGradeScore] = useState("");
  const [gradeFeedback, setGradeFeedback] = useState("");
  const [gradeRelease, setGradeRelease] = useState(true);
  const [gradeSaving, setGradeSaving] = useState(false);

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
      const bd = await br.json();
      const all: Batch[] = bd.batches ?? [];
      setBatches(all);
      if (all.length) setViewBatchId(all[0].id);
      setCourses(Array.from(new Map(all.map(b => [b.course_id, { id: b.course_id, title: b.course_title }])).values()));
    })();
  }, []);

  useEffect(() => {
    if (!viewBatchId || !orgId) return;
    setLoading(true);
    void fetch(`${API}/institute-assignments/${orgId}/batches/${viewBatchId}/assignments`, { credentials: "include" })
      .then(r => r.json())
      .then(d => {
        setAssessments((d.assignments ?? []).filter((a: Assessment) => a.submission_format === "url"));
        setLoading(false);
      })
      .catch(() => { setPageError("Failed to load assessments"); setLoading(false); });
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
    if (!title.trim()) { setFormError("Enter an assessment title"); return false; }
    return true;
  }

  async function publishToBatches(batchIds: string[]) {
    setShowBatchModal(false);
    setSaving(true); setFormError("");
    try {
      await Promise.all(batchIds.map(bId =>
        fetch(`${API}/institute-assignments/${orgId}/batches/${bId}/assignments`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(), instructions: instructions.trim(),
            deadline: deadline ? new Date(deadline).toISOString() : null,
            maximumScore: maxScore, submissionFormat: "url", status: "published",
          }),
        })
      ));
      resetForm();
      if (viewBatchId) {
        const r = await fetch(`${API}/institute-assignments/${orgId}/batches/${viewBatchId}/assignments`, { credentials: "include" });
        const d = await r.json();
        setAssessments((d.assignments ?? []).filter((a: Assessment) => a.submission_format === "url"));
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
      await fetch(`${API}/institute-assignments/${orgId}/batches/${batch.id}/assignments`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(), instructions: instructions.trim(),
          deadline: deadline ? new Date(deadline).toISOString() : null,
          maximumScore: maxScore, submissionFormat: "url", status: "draft",
        }),
      });
      resetForm();
      if (viewBatchId === batch.id) {
        const r = await fetch(`${API}/institute-assignments/${orgId}/batches/${batch.id}/assignments`, { credentials: "include" });
        const d = await r.json();
        setAssessments((d.assignments ?? []).filter((a: Assessment) => a.submission_format === "url"));
      }
    } catch { setFormError("Failed to save draft"); }
    setSaving(false);
  }

  function resetForm() {
    setCreating(false); setSelCourse(""); setSelChapter(""); setTitle("");
    setInstructions(""); setDeadline(""); setMaxScore(100); setFormError("");
  }

  async function toggleStatus(a: Assessment) {
    const newStatus = a.status === "published" ? "draft" : "published";
    const res = await fetch(`${API}/institute-assignments/${orgId}/batches/${viewBatchId}/assignments/${a.id}`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    if (res.ok) setAssessments(p => p.map(x => x.id === a.id ? { ...x, status: newStatus } : x));
  }

  async function loadSubmissions(a: Assessment) {
    if (a._expanded) { setAssessments(p => p.map(x => x.id === a.id ? { ...x, _expanded: false } : x)); return; }
    setAssessments(p => p.map(x => x.id === a.id ? { ...x, _expanded: true, _loadingSubmissions: true } : x));
    const res = await fetch(`${API}/institute-assignments/${orgId}/batches/${viewBatchId}/assignments/${a.id}/submissions`, { credentials: "include" });
    const d = await res.json();
    setAssessments(p => p.map(x => x.id === a.id ? { ...x, _submissions: d.submissions ?? [], _loadingSubmissions: false } : x));
  }

  async function gradeSubmission(submissionId: string, assignmentId: string) {
    setGradeSaving(true);
    const res = await fetch(`${API}/institute-assignments/${orgId}/batches/${viewBatchId}/assignments/${assignmentId}/submissions/${submissionId}/grade`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ score: Number(gradeScore), feedback: gradeFeedback, release: gradeRelease }),
    });
    if (res.ok) {
      setGradeId(null); setGradeScore(""); setGradeFeedback(""); setGradeRelease(true);
      setAssessments(p => p.map(a => ({ ...a, _submissions: a._submissions?.map(s => s.submission_id === submissionId ? { ...s, score: Number(gradeScore), feedback: gradeFeedback, state: "Graded", released_at: gradeRelease ? new Date().toISOString() : null } : s) })));
    }
    setGradeSaving(false);
  }

  return (
    <>
      {showBatchModal && (
        <BatchModal batches={batchesForCourse()} onConfirm={ids => void publishToBatches(ids)} onClose={() => setShowBatchModal(false)} />
      )}

      <div className={styles.pageHeading}>
        <div>
          <h1>Assessments</h1>
          <p>Project-based work — students submit a URL, you review and grade.</p>
        </div>
        <div className={styles.headingActions}>
          {!creating && <button className={styles.primaryButton} onClick={() => setCreating(true)}>+ New assessment</button>}
        </div>
      </div>

      {pageError && <div className={cc.errorBanner}>{pageError}</div>}

      {creating && (
        <div className={styles.panel} style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>New assessment</h3>
          {formError && <div className={cc.errorBanner}>{formError}</div>}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16, padding: 16, background: "#f6f9fd", borderRadius: 10, border: "1px solid #e3eaf4" }}>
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
            <input className={cc.input} placeholder="Assessment title *" value={title} onChange={e => setTitle(e.target.value)} required />
            <textarea className={cc.textarea} placeholder="Describe the project/task for students (optional)" rows={3} value={instructions} onChange={e => setInstructions(e.target.value)} />
            <div className={as_.inlineRow}>
              <label className={as_.inlineLabel}>Deadline</label>
              <input className={cc.input} type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)} style={{ maxWidth: 220 }} />
              <label className={as_.inlineLabel} style={{ marginLeft: 12 }}>Max score</label>
              <input className={cc.input} type="number" min={1} max={1000000} value={maxScore} onChange={e => setMaxScore(Number(e.target.value))} style={{ maxWidth: 90 }} />
            </div>
            <div className={cc.formRow} style={{ marginTop: 8 }}>
              <button type="button" className={styles.primaryButton} disabled={saving}
                onClick={() => { if (validateForm()) setShowBatchModal(true); }}>
                {saving ? "Publishing…" : "Publish to batches…"}
              </button>
              <button type="button" className={styles.outlineButton} disabled={saving} onClick={() => void saveDraft()}>Save as draft</button>
              <button type="button" className={styles.outlineButton} onClick={resetForm}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div className={styles.panel}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "#253554" }}>View by batch</span>
          <select value={viewBatchId} onChange={e => setViewBatchId(e.target.value)}
            style={{ padding: "7px 12px", border: "1px solid #d4e0ef", borderRadius: 8, fontSize: 13 }}>
            {batches.map(b => <option key={b.id} value={b.id}>{b.name} — {b.course_title}</option>)}
          </select>
        </div>
        {loading && <p className={cc.muted}>Loading…</p>}
        {!loading && assessments.length === 0 && <p className={cc.empty}>No assessments in this batch yet.</p>}
        {assessments.map(a => (
          <div key={a.id} className={as_.assessmentCard}>
            <div className={as_.assessmentHeader}>
              <div className={as_.assessmentDetails}>
                <h3 className={as_.assessmentTitle}>{a.title || "Untitled"}</h3>
                {a.instructions && <p className={as_.assessmentDescription}>{a.instructions}</p>}
                <div className={as_.assessmentMetadata}>
                  {a.deadline && <span>Due: {new Date(a.deadline).toLocaleDateString()}</span>}
                  <span>Max: {a.maximum_score} pts</span>
                  <span className={a.status === "published" ? as_.badgeGreen : as_.badgeGray}>{a.status === "published" ? "Published" : "Draft"}</span>
                </div>
              </div>
              <div className={as_.assessmentActions}>
                <button type="button" className={styles.outlineButton} onClick={() => void loadSubmissions(a)}>
                  {a._expanded ? "Hide submissions" : "View submissions"}
                </button>
                <button type="button" className={a.status === "published" ? styles.outlineButton : styles.primaryButton} onClick={() => void toggleStatus(a)}>
                  {a.status === "published" ? "Unpublish" : "Publish"}
                </button>
              </div>
            </div>
            {a._expanded && (
              <div className={as_.submissionsPanel}>
                {a._loadingSubmissions && <p className={cc.muted}>Loading submissions…</p>}
                {!a._loadingSubmissions && !a._submissions?.length && <p className={cc.muted}>No submissions yet.</p>}
                {a._submissions?.map(s => (
                  <div key={s.submission_id} className={as_.submissionRow}>
                    <div className={as_.submissionInfo}>
                      <span className={as_.studentName}>{s.full_name}</span>
                      <span className={as_.studentEmail}>{s.email}</span>
                      {s.submission_url && <a href={s.submission_url} target="_blank" rel="noopener noreferrer" className={as_.submissionLink}>View submission ↗</a>}
                      <span className={s.state === "Graded" ? as_.badgeGreen : s.state === "Submitted" ? as_.badgeBlue : as_.badgeGray}>{s.state}</span>
                    </div>
                    {s.state === "Submitted" && gradeId !== s.submission_id && (
                      <button type="button" className={styles.primaryButton} onClick={() => { setGradeId(s.submission_id); setGradeScore(""); setGradeFeedback(""); setGradeRelease(true); }}>Grade</button>
                    )}
                    {s.state === "Graded" && <span className={as_.gradeDisplay}>{s.score} / {a.maximum_score} pts</span>}
                    {gradeId === s.submission_id && (
                      <div className={as_.gradeForm}>
                        <input className={cc.input} type="number" placeholder="Score" value={gradeScore} onChange={e => setGradeScore(e.target.value)} style={{ maxWidth: 100 }} />
                        <textarea className={cc.textarea} placeholder="Feedback (optional)" rows={2} value={gradeFeedback} onChange={e => setGradeFeedback(e.target.value)} />
                        <label className={as_.checkLabel}>
                          <input type="checkbox" checked={gradeRelease} onChange={e => setGradeRelease(e.target.checked)} />
                          Release grade to student now
                        </label>
                        <div className={cc.formRow}>
                          <button type="button" className={styles.primaryButton} disabled={gradeSaving} onClick={() => void gradeSubmission(s.submission_id, a.id)}>
                            {gradeSaving ? "Saving…" : "Save grade"}
                          </button>
                          <button type="button" className={styles.outlineButton} onClick={() => setGradeId(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
