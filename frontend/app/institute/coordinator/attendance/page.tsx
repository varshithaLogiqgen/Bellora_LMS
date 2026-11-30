"use client";

import { useEffect, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { fetchMe } from "../../../_lib/meCache";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Batch = { id: string; name: string; course_title: string };
type Session = {
  id: string;
  title: string;
  scheduled_at: string;
  marked_count: number;
  roster_size: number;
};
type RosterRow = {
  membership_id: string;
  full_name: string;
  email: string;
  status: AttendanceStatus;
  saved_at: string | null;
  record_id: string | null;
};
type Correction = {
  record_id: string;
  old_status: string;
  new_status: string;
  reason: string;
  actor_name: string;
  corrected_at: string;
};
type AttendanceStatus = "present" | "late" | "absent" | "excused" | "not_marked";
type DraftRow = { status: AttendanceStatus; originalStatus: AttendanceStatus; reason: string };

const STATUS_OPTS: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
  { value: "not_marked", label: "Not Marked" },
];

const STATUS_COLORS: Record<AttendanceStatus, { bg: string; color: string }> = {
  present:    { bg: "#dcfce7", color: "#166534" },
  late:       { bg: "#fef9c3", color: "#854d0e" },
  absent:     { bg: "#fee2e2", color: "#991b1b" },
  excused:    { bg: "#dbeafe", color: "#1e40af" },
  not_marked: { bg: "#f1f5f9", color: "#475569" },
};

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    weekday: "short", day: "numeric", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export default function AttendancePage() {
  const params = useSearchParams();
  const preselectedBatchId = params.get("batchId");

  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<Batch | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [draft, setDraft] = useState<Record<string, DraftRow>>({});

  const [showNewSession, setShowNewSession] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newScheduledAt, setNewScheduledAt] = useState("");

  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);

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
        }).then((r) => r.json()).then((d) => ({ batches: d.batches ?? [], orgId: ws.organization_id }));
      })
      .then(({ batches: b, orgId: oid }) => {
        setBatches(b);
        if (preselectedBatchId) {
          const found = b.find((x: Batch) => x.id === preselectedBatchId);
          if (found) selectBatch(found, oid);
        }
      })
      .catch((e) => setError(e.message ?? "Failed to load"))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectBatch = useCallback((batch: Batch, oid: string) => {
    setSelectedBatch(batch);
    setSelectedSession(null);
    setRoster([]);
    setCorrections([]);
    setDraft({});
    setSaveSuccess(false);
    setSaveError("");
    setSessionsLoading(true);
    fetch(`${API}/${oid}/coordinator/batches/${batch.id}/sessions`, {
      credentials: "include", cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => setSessions(d.sessions ?? []))
      .catch((e) => setError(e.message))
      .finally(() => setSessionsLoading(false));
  }, []);

  function handleSelectBatch(batch: Batch) {
    selectBatch(batch, orgId);
  }

  function handleSelectSession(session: Session) {
    setSelectedSession(session);
    setDraft({});
    setSaveSuccess(false);
    setSaveError("");
    setRosterLoading(true);
    fetch(`${API}/${orgId}/coordinator/sessions/${session.id}/roster`, {
      credentials: "include", cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => {
        const rows: RosterRow[] = d.roster ?? [];
        setRoster(rows);
        setCorrections(d.corrections ?? []);
        const initialDraft: Record<string, DraftRow> = {};
        for (const row of rows) {
          initialDraft[row.membership_id] = {
            status: row.status,
            originalStatus: row.status,
            reason: "",
          };
        }
        setDraft(initialDraft);
      })
      .catch((e) => setError(e.message))
      .finally(() => setRosterLoading(false));
  }

  function handleMarkAllPresent() {
    setDraft((prev) => {
      const next = { ...prev };
      for (const id of Object.keys(next)) {
        if (next[id].status === "not_marked") {
          next[id] = { ...next[id], status: "present" };
        }
      }
      return next;
    });
  }

  function handleStatusChange(membershipId: string, status: AttendanceStatus) {
    setDraft((prev) => ({
      ...prev,
      [membershipId]: { ...prev[membershipId], status },
    }));
  }

  function handleReasonChange(membershipId: string, reason: string) {
    setDraft((prev) => ({
      ...prev,
      [membershipId]: { ...prev[membershipId], reason },
    }));
  }

  async function handleSave() {
    if (!selectedSession) return;
    setSaving(true);
    setSaveError("");
    setSaveSuccess(false);

    const statuses = Object.entries(draft).map(([membershipId, row]) => ({
      membershipId,
      status: row.status,
      ...(row.originalStatus !== "not_marked" && row.status !== row.originalStatus && row.reason
        ? { reason: row.reason }
        : {}),
    }));

    try {
      const r = await fetch(`${API}/${orgId}/coordinator/sessions/${selectedSession.id}/save`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statuses }),
      });
      const data = await r.json();
      if (!data.success) throw new Error(data.message ?? "Save failed");
      setSaveSuccess(true);
      // Refresh roster
      handleSelectSession(selectedSession);
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateSession() {
    if (!selectedBatch || !newTitle.trim() || !newScheduledAt) return;
    setCreating(true);
    try {
      const r = await fetch(`${API}/${orgId}/coordinator/batches/${selectedBatch.id}/sessions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle.trim(), scheduledAt: new Date(newScheduledAt).toISOString() }),
      });
      const data = await r.json();
      if (!data.success) throw new Error(data.message ?? "Failed to create session");
      setShowNewSession(false);
      setNewTitle("");
      setNewScheduledAt("");
      selectBatch(selectedBatch, orgId);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to create session");
    } finally {
      setCreating(false);
    }
  }

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error && !selectedBatch) return <div style={{ padding: 24, color: "#b42336" }}>{error}</div>;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>Attendance</h1>
          <p>Select a batch, then a session to record or review attendance.</p>
        </div>
      </div>

      {/* Breadcrumb */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 20, fontSize: 13, color: "#64748b" }}>
        <button onClick={() => { setSelectedBatch(null); setSelectedSession(null); }} style={crumbStyle(!selectedBatch)}>
          Batches
        </button>
        {selectedBatch && (
          <>
            <span>/</span>
            <button onClick={() => setSelectedSession(null)} style={crumbStyle(!selectedSession)}>
              {selectedBatch.name}
            </button>
          </>
        )}
        {selectedSession && (
          <>
            <span>/</span>
            <span style={{ color: "#0f172a", fontWeight: 600 }}>{selectedSession.title}</span>
          </>
        )}
      </div>

      {/* Batch list */}
      {!selectedBatch && (
        <div className={styles.panel}>
          <div className={styles.panelHeading}><h2>Select a Batch</h2></div>
          {batches.length === 0 ? (
            <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>No batches assigned.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Batch</th><th>Course</th><th></th></tr></thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td style={{ fontWeight: 600 }}>{b.name}</td>
                      <td>{b.course_title}</td>
                      <td>
                        <button className={styles.outlineButton} style={{ fontSize: 12 }} onClick={() => handleSelectBatch(b)}>
                          Open →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Session list */}
      {selectedBatch && !selectedSession && (
        <div className={styles.panel}>
          <div className={styles.panelHeading} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h2>{selectedBatch.name} — Sessions</h2>
              <p>{selectedBatch.course_title}</p>
            </div>
            <button className={styles.primaryButton} onClick={() => setShowNewSession((v) => !v)}>
              + New Session
            </button>
          </div>

          {showNewSession && (
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #E2E8F0", background: "#f8fafc" }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div>
                  <label style={labelStyle}>Session title</label>
                  <input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Week 3 — React Hooks"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Date &amp; time</label>
                  <input
                    type="datetime-local"
                    value={newScheduledAt}
                    onChange={(e) => setNewScheduledAt(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <button
                  className={styles.primaryButton}
                  onClick={handleCreateSession}
                  disabled={creating || !newTitle.trim() || !newScheduledAt}
                >
                  {creating ? "Creating…" : "Create"}
                </button>
                <button className={styles.outlineButton} onClick={() => setShowNewSession(false)}>Cancel</button>
              </div>
            </div>
          )}

          {sessionsLoading ? (
            <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>Loading sessions…</p>
          ) : sessions.length === 0 ? (
            <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>No sessions yet. Create one above.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Scheduled</th>
                    <th>Marked</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => {
                    const all = Number(s.roster_size);
                    const marked = Number(s.marked_count);
                    const pct = all > 0 ? Math.round((marked / all) * 100) : 0;
                    return (
                      <tr key={s.id}>
                        <td style={{ fontWeight: 600 }}>{s.title}</td>
                        <td style={{ fontSize: 12 }}>{fmt(s.scheduled_at)}</td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ width: 80, height: 6, background: "#e2e8f0", borderRadius: 3, overflow: "hidden" }}>
                              <div style={{ width: `${pct}%`, height: "100%", background: pct === 100 ? "#16a34a" : "#1D4ED8", borderRadius: 3 }} />
                            </div>
                            <span style={{ fontSize: 12, color: "#475569" }}>{marked}/{all}</span>
                          </div>
                        </td>
                        <td>
                          <button className={styles.outlineButton} style={{ fontSize: 12 }} onClick={() => handleSelectSession(s)}>
                            Open →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Roster */}
      {selectedSession && (
        <div className={styles.panel}>
          <div className={styles.panelHeading} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h2>{selectedSession.title}</h2>
              <p>{fmt(selectedSession.scheduled_at)}</p>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button className={styles.outlineButton} onClick={handleMarkAllPresent}>
                Mark all present
              </button>
              <button className={styles.primaryButton} onClick={handleSave} disabled={saving}>
                {saving ? "Saving…" : "Save Attendance"}
              </button>
            </div>
          </div>

          {saveSuccess && (
            <div style={{ padding: "10px 20px", background: "#dcfce7", color: "#166534", fontSize: 13 }}>
              Attendance saved successfully.
            </div>
          )}
          {saveError && (
            <div style={{ padding: "10px 20px", background: "#fee2e2", color: "#991b1b", fontSize: 13 }}>
              {saveError}
            </div>
          )}

          {rosterLoading ? (
            <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>Loading roster…</p>
          ) : roster.length === 0 ? (
            <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>No students enrolled in this batch.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Status</th>
                    <th>Reason (if changing saved status)</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((row) => {
                    const d = draft[row.membership_id];
                    if (!d) return null;
                    const needsReason = d.originalStatus !== "not_marked" && d.status !== d.originalStatus;
                    return (
                      <tr key={row.membership_id}>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{row.full_name}</div>
                          <div style={{ fontSize: 11, color: "#64748b" }}>{row.email}</div>
                        </td>
                        <td>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                            {STATUS_OPTS.map((opt) => {
                              const active = d.status === opt.value;
                              const col = STATUS_COLORS[opt.value];
                              return (
                                <button
                                  key={opt.value}
                                  onClick={() => handleStatusChange(row.membership_id, opt.value)}
                                  style={{
                                    padding: "4px 10px",
                                    borderRadius: 20,
                                    border: active ? `1.5px solid ${col.color}` : "1.5px solid #e2e8f0",
                                    background: active ? col.bg : "#fff",
                                    color: active ? col.color : "#64748b",
                                    fontSize: 11,
                                    fontWeight: active ? 600 : 400,
                                    cursor: "pointer",
                                    transition: "all 0.12s",
                                  }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td>
                          {needsReason ? (
                            <input
                              value={d.reason}
                              onChange={(e) => handleReasonChange(row.membership_id, e.target.value)}
                              placeholder="Required: reason for change"
                              style={{ ...inputStyle, width: "100%", minWidth: 200 }}
                            />
                          ) : (
                            <span style={{ fontSize: 12, color: "#94a3b8" }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {corrections.length > 0 && (
            <div style={{ padding: "16px 20px", borderTop: "1px solid #E2E8F0" }}>
              <h3 style={{ fontSize: 13, fontWeight: 600, color: "#475569", marginBottom: 10 }}>Correction History</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {corrections.map((c, i) => (
                  <div key={i} style={{ fontSize: 12, color: "#64748b", padding: "8px 12px", background: "#f8fafc", borderRadius: 8, border: "1px solid #e2e8f0" }}>
                    <span style={{ fontWeight: 600, color: "#334155" }}>{c.actor_name}</span> changed{" "}
                    <span style={badgeInline(STATUS_COLORS[c.old_status as AttendanceStatus])}>{c.old_status}</span>
                    {" → "}
                    <span style={badgeInline(STATUS_COLORS[c.new_status as AttendanceStatus])}>{c.new_status}</span>
                    {" · "}<em>"{c.reason}"</em>
                    {" · "}{new Date(c.corrected_at).toLocaleString("en-IN")}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function badgeInline(col: { bg: string; color: string }): React.CSSProperties {
  return {
    display: "inline-block",
    padding: "1px 7px",
    borderRadius: 10,
    background: col.bg,
    color: col.color,
    fontWeight: 600,
    fontSize: 11,
  };
}

function crumbStyle(active: boolean): React.CSSProperties {
  return {
    background: "none",
    border: "none",
    padding: 0,
    cursor: active ? "default" : "pointer",
    color: active ? "#0f172a" : "#1D4ED8",
    fontWeight: active ? 600 : 400,
    fontSize: 13,
    textDecoration: active ? "none" : "underline",
  };
}

const labelStyle: React.CSSProperties = { display: "block", fontSize: 12, color: "#475569", marginBottom: 4 };
const inputStyle: React.CSSProperties = {
  border: "1px solid #E2E8F0",
  borderRadius: 8,
  padding: "7px 10px",
  fontSize: 13,
  outline: "none",
  background: "#fff",
};
