"use client";

import { useEffect, useState } from "react";
import { fetchMe } from "../../../_lib/meCache";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Batch = { id: string; name: string; course_title: string };
type AbsenceFlag = {
  membership_id: string;
  full_name: string;
  email: string;
  absent_in_last_3: number;
  sessions_checked: number;
};
type OverdueFlag = {
  membership_id: string;
  full_name: string;
  email: string;
  overdue_count: number;
  overdue_assignments: { title: string; deadline: string }[];
};
type Note = {
  id: string;
  content: string;
  note_status: "open" | "resolved";
  created_at: string;
  student_name: string;
  author_name: string;
};
type EnrolledStudent = { membership_id: string; full_name: string };

export default function FollowupsPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [tab, setTab] = useState<"flags" | "notes">("flags");

  const [absenceFlags, setAbsenceFlags] = useState<AbsenceFlag[]>([]);
  const [overdueFlags, setOverdueFlags] = useState<OverdueFlag[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [enrolledStudents, setEnrolledStudents] = useState<EnrolledStudent[]>([]);

  const [loading, setLoading] = useState(true);
  const [batchDataLoading, setBatchDataLoading] = useState(false);
  const [error, setError] = useState("");

  const [showNewNote, setShowNewNote] = useState(false);
  const [newNoteStudent, setNewNoteStudent] = useState("");
  const [newNoteContent, setNewNoteContent] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState("");

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const ws = data.memberships.find(
          (m) => m.organization_type === "institute" &&
            (m.role === "coordinator" || m.role === "institute_admin"),
        );
        if (!ws) throw new Error("No coordinator workspace found.");
        setOrgId(ws.organization_id);
        return fetch(`${API}/${ws.organization_id}/coordinator/batches`, {
          credentials: "include", cache: "no-store",
        }).then((r) => r.json());
      })
      .then((d) => { if (d?.batches) setBatches(d.batches); })
      .catch((e) => setError(e.message ?? "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  function loadBatchData(batchId: string) {
    if (!batchId) return;
    setBatchDataLoading(true);
    setAbsenceFlags([]);
    setOverdueFlags([]);
    setNotes([]);
    setEnrolledStudents([]);

    Promise.all([
      fetch(`${API}/${orgId}/coordinator/batches/${batchId}/followup-flags`, { credentials: "include", cache: "no-store" }).then((r) => r.json()),
      fetch(`${API}/${orgId}/coordinator/batches/${batchId}/notes?status=all`, { credentials: "include", cache: "no-store" }).then((r) => r.json()),
      // Get students from progress endpoint (simplest way to get roster)
      fetch(`${API}/${orgId}/coordinator/batches/${batchId}/progress`, { credentials: "include", cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([flagsData, notesData, progressData]) => {
        setAbsenceFlags(flagsData.absenceFlags ?? []);
        setOverdueFlags(flagsData.overdueFlags ?? []);
        setNotes(notesData.notes ?? []);
        setEnrolledStudents((progressData.students ?? []).map((s: { membership_id: string; full_name: string }) => ({
          membership_id: s.membership_id,
          full_name: s.full_name,
        })));
      })
      .catch((e) => setError(e.message))
      .finally(() => setBatchDataLoading(false));
  }

  function handleBatchChange(batchId: string) {
    setSelectedBatchId(batchId);
    loadBatchData(batchId);
  }

  async function handleCreateNote() {
    if (!newNoteStudent || !newNoteContent.trim()) return;
    setSavingNote(true);
    setNoteError("");
    try {
      const r = await fetch(`${API}/${orgId}/coordinator/batches/${selectedBatchId}/notes`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentMembershipId: newNoteStudent, content: newNoteContent.trim() }),
      });
      const data = await r.json();
      if (!data.success) throw new Error(data.message ?? "Failed to save note");
      setShowNewNote(false);
      setNewNoteStudent("");
      setNewNoteContent("");
      loadBatchData(selectedBatchId);
    } catch (e: unknown) {
      setNoteError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSavingNote(false);
    }
  }

  async function handleResolveNote(noteId: string) {
    try {
      await fetch(`${API}/${orgId}/coordinator/notes/${noteId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteStatus: "resolved" }),
      });
      setNotes((prev) => prev.map((n) => n.id === noteId ? { ...n, note_status: "resolved" } : n));
    } catch {}
  }

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error) return <div style={{ padding: 24, color: "#b42336" }}>{error}</div>;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>Follow-ups</h1>
          <p>Absence flags, overdue work alerts, and private coordinator notes.</p>
        </div>
      </div>

      <div className={styles.panel} style={{ marginBottom: 20 }}>
        <div className={styles.panelHeading}><h2>Select Batch</h2></div>
        <div style={{ padding: "12px 20px 20px" }}>
          <select
            value={selectedBatchId}
            onChange={(e) => handleBatchChange(e.target.value)}
            style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, minWidth: 240 }}
          >
            <option value="">— Choose a batch —</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>{b.name} ({b.course_title})</option>
            ))}
          </select>
        </div>
      </div>

      {selectedBatchId && (
        <>
          {/* Tabs */}
          <div style={{ display: "flex", gap: 0, marginBottom: 16, borderBottom: "2px solid #E2E8F0" }}>
            {(["flags", "notes"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                style={{
                  padding: "10px 20px",
                  border: "none",
                  background: "none",
                  fontWeight: tab === t ? 600 : 400,
                  color: tab === t ? "#1D4ED8" : "#64748b",
                  borderBottom: tab === t ? "2px solid #1D4ED8" : "2px solid transparent",
                  marginBottom: -2,
                  cursor: "pointer",
                  fontSize: 14,
                  textTransform: "capitalize",
                }}
              >
                {t === "flags" ? `Flags (${absenceFlags.length + overdueFlags.length})` : `Notes (${notes.length})`}
              </button>
            ))}
          </div>

          {batchDataLoading && (
            <p style={{ padding: "24px 0", color: "#6b7f9a", textAlign: "center" }}>Loading…</p>
          )}

          {!batchDataLoading && tab === "flags" && (
            <div>
              {absenceFlags.length === 0 && overdueFlags.length === 0 && (
                <div className={styles.panel} style={{ padding: "32px 20px", textAlign: "center", color: "#6b7f9a" }}>
                  No flags — all students are on track.
                </div>
              )}

              {absenceFlags.length > 0 && (
                <div className={styles.panel} style={{ marginBottom: 16 }}>
                  <div className={styles.panelHeading}>
                    <h2>Absence Flags</h2>
                    <p>Students who missed 2 or more of the last 3 recorded classes.</p>
                  </div>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Student</th><th>Absences</th></tr></thead>
                      <tbody>
                        {absenceFlags.map((f) => (
                          <tr key={f.membership_id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{f.full_name}</div>
                              <div style={{ fontSize: 11, color: "#64748b" }}>{f.email}</div>
                            </td>
                            <td>
                              <span style={{ padding: "3px 10px", borderRadius: 20, background: "#fee2e2", color: "#991b1b", fontSize: 12, fontWeight: 600 }}>
                                Missed {f.absent_in_last_3} of last {f.sessions_checked} classes
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {overdueFlags.length > 0 && (
                <div className={styles.panel}>
                  <div className={styles.panelHeading}>
                    <h2>Overdue Assignment Flags</h2>
                    <p>Students with one or more past-deadline assignments not submitted.</p>
                  </div>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Student</th><th>Overdue</th><th>Assignments</th></tr></thead>
                      <tbody>
                        {overdueFlags.map((f) => (
                          <tr key={f.membership_id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{f.full_name}</div>
                              <div style={{ fontSize: 11, color: "#64748b" }}>{f.email}</div>
                            </td>
                            <td>
                              <span style={{ padding: "3px 10px", borderRadius: 20, background: "#fef9c3", color: "#854d0e", fontSize: 12, fontWeight: 600 }}>
                                {f.overdue_count} overdue
                              </span>
                            </td>
                            <td style={{ fontSize: 12, color: "#475569" }}>
                              {f.overdue_assignments.map((a, i) => (
                                <div key={i}>{a.title} <span style={{ color: "#94a3b8" }}>· due {new Date(a.deadline).toLocaleDateString("en-IN")}</span></div>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {!batchDataLoading && tab === "notes" && (
            <div>
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
                <button className={styles.primaryButton} onClick={() => setShowNewNote((v) => !v)}>
                  + New Note
                </button>
              </div>

              {showNewNote && (
                <div className={styles.panel} style={{ marginBottom: 16, padding: "16px 20px" }}>
                  <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>New Follow-up Note</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div>
                      <label style={labelStyle}>Student</label>
                      <select
                        value={newNoteStudent}
                        onChange={(e) => setNewNoteStudent(e.target.value)}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, minWidth: 240 }}
                      >
                        <option value="">— Select student —</option>
                        {enrolledStudents.map((s) => (
                          <option key={s.membership_id} value={s.membership_id}>{s.full_name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>Note (private — visible to coordinators and admins only)</label>
                      <textarea
                        value={newNoteContent}
                        onChange={(e) => setNewNoteContent(e.target.value)}
                        rows={4}
                        placeholder="Describe the follow-up needed…"
                        style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, resize: "vertical" }}
                      />
                    </div>
                    {noteError && <div style={{ color: "#b42336", fontSize: 13 }}>{noteError}</div>}
                    <div style={{ display: "flex", gap: 10 }}>
                      <button className={styles.primaryButton} onClick={handleCreateNote} disabled={savingNote || !newNoteStudent || !newNoteContent.trim()}>
                        {savingNote ? "Saving…" : "Save Note"}
                      </button>
                      <button className={styles.outlineButton} onClick={() => setShowNewNote(false)}>Cancel</button>
                    </div>
                  </div>
                </div>
              )}

              {notes.length === 0 ? (
                <div className={styles.panel} style={{ padding: "32px 20px", textAlign: "center", color: "#6b7f9a" }}>
                  No notes yet for this batch.
                </div>
              ) : (
                <div className={styles.panel}>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Student</th><th>Note</th><th>Author</th><th>Status</th><th></th></tr></thead>
                      <tbody>
                        {notes.map((n) => (
                          <tr key={n.id}>
                            <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{n.student_name}</td>
                            <td style={{ fontSize: 13, maxWidth: 300 }}>{n.content}</td>
                            <td style={{ fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>
                              {n.author_name}<br />
                              <span style={{ fontSize: 11 }}>{new Date(n.created_at).toLocaleDateString("en-IN")}</span>
                            </td>
                            <td>
                              <span style={{
                                padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 600,
                                background: n.note_status === "open" ? "#dbeafe" : "#dcfce7",
                                color: n.note_status === "open" ? "#1e40af" : "#166534",
                              }}>
                                {n.note_status}
                              </span>
                            </td>
                            <td>
                              {n.note_status === "open" && (
                                <button
                                  className={styles.outlineButton}
                                  style={{ fontSize: 11, padding: "4px 10px" }}
                                  onClick={() => handleResolveNote(n.id)}
                                >
                                  Resolve
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: "block", fontSize: 12, color: "#475569", marginBottom: 4 };
