"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-mentoring`;

type SessionStatus = "pending" | "new_time_proposed" | "confirmed" | "declined" | "cancelled" | "completed";

type Session = {
  id: string;
  topic: string;
  notes: string | null;
  status: SessionStatus;
  requested_time: string;
  proposed_time: string | null;
  confirmed_time: string | null;
  duration_minutes: number;
  decline_note: string | null;
  cancel_note: string | null;
  batch_name: string | null;
  course_name: string | null;
  teacher_name: string;
  zoom_join_url: string | null;
  created_at: string;
};

type Teacher = { membership_id: string; name: string };
type Context = { batch_id: string; batch_name: string; course_name: string; teachers: Teacher[] };

const STATUS_LABEL: Record<SessionStatus, string> = {
  pending:           "Pending",
  new_time_proposed: "New Time Proposed",
  confirmed:         "Confirmed",
  declined:          "Declined",
  cancelled:         "Cancelled",
  completed:         "Completed",
};

const STATUS_COLOR: Record<SessionStatus, { bg: string; text: string }> = {
  pending:           { bg: "#fef3c7", text: "#92400e" },
  new_time_proposed: { bg: "#ede9fe", text: "#5b21b6" },
  confirmed:         { bg: "#d1fae5", text: "#064e3b" },
  declined:          { bg: "#fee2e2", text: "#7f1d1d" },
  cancelled:         { bg: "#f1f5f9", text: "#475569" },
  completed:         { bg: "#dbeafe", text: "#1e3a8a" },
};

function fmt(ts: string | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString(undefined, {
    weekday: "short", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function localTz() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// Convert datetime-local input value → UTC ISO string
function localToIso(localStr: string): string {
  if (!localStr) return "";
  return new Date(localStr).toISOString();
}

// Convert UTC ISO → datetime-local input value (YYYY-MM-DDTHH:mm)
function isoToLocal(isoStr: string): string {
  const d = new Date(isoStr);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function minDateTimeLocal() {
  return isoToLocal(new Date(Date.now() + 60 * 60 * 1000).toISOString());
}

export default function StudentMentoringPage() {
  const [orgId, setOrgId] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [contexts, setContexts] = useState<Context[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"all" | "active" | "confirmed" | "past">("all");
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionId, setActionId] = useState(""); // session being acted on

  // Form fields
  const [batchId, setBatchId] = useState("");
  const [teacherMembershipId, setTeacherMembershipId] = useState("");
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [dateTime, setDateTime] = useState("");

  const orgIdRef = useRef("");

  const loadSessions = useCallback(async (oid: string) => {
    try {
      const r = await fetch(`${API}/${oid}/sessions`, { credentials: "include" });
      if (!r.ok) throw new Error();
      const data = await r.json() as { sessions: Session[] };
      setSessions(data.sessions);
    } catch {
      setError("Could not load sessions.");
    }
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        const ws = data.memberships.filter(
          (m) => m.organization_type === "institute" && m.role === "student",
        );
        if (!ws.length) { setError("No student membership found."); setLoading(false); return; }
        const oid = ws[0].organization_id;
        setOrgId(oid);
        orgIdRef.current = oid;

        void Promise.all([
          loadSessions(oid),
          fetch(`${API}/${oid}/my-contexts`, { credentials: "include" })
            .then((r) => r.json())
            .then((d: { contexts?: Context[] }) => { if (Array.isArray(d.contexts)) setContexts(d.contexts); })
            .catch(() => {}),
        ]).finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
  }, [loadSessions]);

  // Auto-select teacher when batch changes and only one teacher
  useEffect(() => {
    if (!batchId) { setTeacherMembershipId(""); return; }
    const ctx = contexts.find((c) => c.batch_id === batchId);
    if (ctx?.teachers.length === 1) setTeacherMembershipId(ctx.teachers[0].membership_id);
    else setTeacherMembershipId("");
  }, [batchId, contexts]);

  async function submitRequest() {
    if (!topic.trim()) { setFormError("Topic is required"); return; }
    if (!batchId) { setFormError("Select a batch"); return; }
    if (!teacherMembershipId) { setFormError("Select a teacher"); return; }
    if (!dateTime) { setFormError("Choose a date and time"); return; }
    const iso = localToIso(dateTime);
    if (new Date(iso) <= new Date()) { setFormError("Choose a future date and time"); return; }

    setSubmitting(true);
    setFormError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, teacherMembershipId, topic, notes: notes || undefined, requestedTime: iso }),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setFormError(body.message ?? "Could not submit request"); return; }
      setShowForm(false);
      setBatchId(""); setTeacherMembershipId(""); setTopic(""); setNotes(""); setDateTime("");
      await loadSessions(orgId);
    } catch { setFormError("Could not submit request. Try again."); }
    finally { setSubmitting(false); }
  }

  async function acceptTime(sessionId: string) {
    setActionId(sessionId); setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}/accept-time`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(body.message ?? "Could not accept time"); return; }
      await loadSessions(orgId);
    } catch { setActionError("Could not accept time. Try again."); }
    finally { setActionId(""); }
  }

  async function declineTime(sessionId: string) {
    if (!window.confirm("Decline this proposed time? The request will be closed.")) return;
    setActionId(sessionId); setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}/decline-time`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(body.message ?? "Could not decline time"); return; }
      await loadSessions(orgId);
    } catch { setActionError("Could not decline time. Try again."); }
    finally { setActionId(""); }
  }

  async function cancelSession(sessionId: string) {
    if (!window.confirm("Cancel this session? This cannot be undone.")) return;
    setActionId(sessionId); setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}/cancel`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(body.message ?? "Could not cancel session"); return; }
      await loadSessions(orgId);
    } catch { setActionError("Could not cancel. Try again."); }
    finally { setActionId(""); }
  }

  const activeSessions = sessions.filter((s) => s.status === "pending" || s.status === "new_time_proposed");
  const confirmedSessions = sessions.filter((s) => s.status === "confirmed");
  const pastSessions = sessions.filter((s) => ["declined","cancelled","completed"].includes(s.status));

  const nextConfirmed = confirmedSessions.find(
    (s) => s.confirmed_time && new Date(s.confirmed_time) > new Date(),
  );

  const displaySessions =
    tab === "active" ? activeSessions :
    tab === "confirmed" ? confirmedSessions :
    tab === "past" ? pastSessions :
    sessions;

  const selectedContext = (contexts ?? []).find((c) => c.batch_id === batchId);

  if (loading) {
    return (
      <div className={styles.main}>
        <p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p>
      </div>
    );
  }

  if (error && !orgId) {
    return (
      <div className={styles.main}>
        <p role="alert" style={{ color: "#b42336" }}>{error}</p>
      </div>
    );
  }

  return (
    <div className={styles.main} style={{ maxWidth: 760 }}>
      {/* Page header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>1:1 Mentoring</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>Request a live session with your assigned teacher.</p>
        </div>
        <button
          type="button"
          onClick={() => { setShowForm(true); setFormError(""); }}
          disabled={!contexts.some((c) => c.teachers.length > 0)}
          style={{
            padding: "10px 20px", background: "#1D4ED8", color: "#fff",
            border: "none", borderRadius: 10, fontSize: 14, fontWeight: 600,
            cursor: !contexts.some((c) => c.teachers.length > 0) ? "not-allowed" : "pointer",
            opacity: !contexts.some((c) => c.teachers.length > 0) ? 0.5 : 1,
          }}
        >
          + Request a Session
        </button>
      </div>

      {contexts.length === 0 && !loading && (
        <div style={{ padding: "16px 20px", background: "#fef9c3", border: "1px solid #fde68a", borderRadius: 10, marginBottom: 20, fontSize: 14, color: "#78350f" }}>
          You are not enrolled in any batch yet. Contact your institute admin.
        </div>
      )}
      {contexts.length > 0 && !contexts.some((c) => c.teachers.length > 0) && !loading && (
        <div style={{ padding: "16px 20px", background: "#fef9c3", border: "1px solid #fde68a", borderRadius: 10, marginBottom: 20, fontSize: 14, color: "#78350f" }}>
          You are enrolled in batches, but no teacher has been assigned to any of them yet. Contact your institute admin.
        </div>
      )}

      {/* Upcoming confirmed session banner */}
      {nextConfirmed && (
        <div style={{ padding: "18px 20px", background: "#F1F6FF", border: "1px solid #DBEAFE", borderRadius: 12, marginBottom: 24, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 4 }}>Upcoming Session</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "#1e3a8a" }}>{nextConfirmed.topic}</div>
            <div style={{ fontSize: 13, color: "#3730a3", marginTop: 3 }}>
              {nextConfirmed.teacher_name} · {fmt(nextConfirmed.confirmed_time)} ({localTz()})
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {nextConfirmed.zoom_join_url && (
              <a
                href={nextConfirmed.zoom_join_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ padding: "9px 18px", background: "#1D4ED8", color: "#fff", borderRadius: 8, fontSize: 13, fontWeight: 700, textDecoration: "none" }}
              >
                Join Zoom Meeting →
              </a>
            )}
            <button
              type="button"
              onClick={() => void cancelSession(nextConfirmed.id)}
              disabled={actionId === nextConfirmed.id}
              style={{ padding: "9px 14px", background: "rgba(255,255,255,0.7)", color: "#64748b", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, cursor: "pointer" }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <p role="alert" style={{ padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336", marginBottom: 16 }}>
          {actionError}
        </p>
      )}

      {/* Tabs */}
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #dce5f2", marginBottom: 20 }}>
        {([
          { key: "all",       label: `All (${sessions.length})` },
          { key: "active",    label: `Pending (${activeSessions.length})` },
          { key: "confirmed", label: `Confirmed (${confirmedSessions.length})` },
          { key: "past",      label: "Past" },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            style={{
              padding: "8px 14px", border: "none", background: "transparent",
              fontSize: 13, fontWeight: tab === t.key ? 700 : 500,
              color: tab === t.key ? "#1D4ED8" : "#687b93",
              borderBottom: tab === t.key ? "2px solid #1D4ED8" : "2px solid transparent",
              cursor: "pointer",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Session list */}
      {displaySessions.length === 0 ? (
        <div style={{ textAlign: "center", padding: "48px 24px", color: "#687b93" }}>
          <div style={{ marginBottom: 12, display: "flex", justifyContent: "center" }}><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
          <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 6px", color: "#334e73" }}>
            {tab === "all" ? "No sessions yet." : "Nothing here."}
          </p>
          <p style={{ fontSize: 13, margin: 0 }}>
            {tab === "all" ? "Request a meeting with your tutor to get started." : ""}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {displaySessions.map((s) => (
            <SessionCard
              key={s.id}
              session={s}
              acting={actionId === s.id}
              onAcceptTime={() => void acceptTime(s.id)}
              onDeclineTime={() => void declineTime(s.id)}
              onCancel={() => void cancelSession(s.id)}
            />
          ))}
        </div>
      )}

      {/* Request form modal */}
      {showForm && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(16,39,74,0.45)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowForm(false); }}
        >
          <div style={{ background: "#fff", borderRadius: 16, padding: "28px 28px 24px", width: "100%", maxWidth: 480, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 24px 64px rgba(16,39,74,0.22)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#173457" }}>Request a Session</h2>
              <button type="button" onClick={() => setShowForm(false)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#687b93" }} aria-label="Close">×</button>
            </div>

            {formError && (
              <p role="alert" style={{ margin: "0 0 16px", padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336" }}>
                {formError}
              </p>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73" }}>
                Batch / Course *
                <select
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  style={inputStyle}
                >
                  <option value="">Select a batch…</option>
                  {contexts.map((c) => (
                    <option key={c.batch_id} value={c.batch_id}>
                      {c.course_name} — {c.batch_name}
                    </option>
                  ))}
                </select>
              </label>

              {batchId && (
                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73" }}>
                  Teacher *
                  {selectedContext?.teachers.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 13, color: "#687b93", padding: "10px 0" }}>
                      No teacher is assigned to this batch. Contact your institute admin.
                    </p>
                  ) : selectedContext?.teachers.length === 1 ? (
                    <div style={{ ...inputStyle, background: "#FFFFFF", color: "#334e73" }}>
                      {selectedContext.teachers[0].name} (auto-selected)
                    </div>
                  ) : (
                    <select
                      value={teacherMembershipId}
                      onChange={(e) => setTeacherMembershipId(e.target.value)}
                      style={inputStyle}
                    >
                      <option value="">Select a teacher…</option>
                      {selectedContext?.teachers.map((t) => (
                        <option key={t.membership_id} value={t.membership_id}>{t.name}</option>
                      ))}
                    </select>
                  )}
                </label>
              )}

              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73" }}>
                Topic *
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Understanding duplicate rows in LEFT JOIN"
                  maxLength={300}
                  style={inputStyle}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73" }}>
                Preferred Date &amp; Time *
                <input
                  type="datetime-local"
                  value={dateTime}
                  onChange={(e) => setDateTime(e.target.value)}
                  min={minDateTimeLocal()}
                  style={inputStyle}
                />
                <span style={{ fontSize: 11, color: "#687b93", fontWeight: 400 }}>
                  Your time zone: {localTz()}
                </span>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73" }}>
                Notes <span style={{ fontWeight: 400, color: "#687b93" }}>(optional)</span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. I can share my query on screen."
                  maxLength={2000}
                  rows={3}
                  style={{ ...inputStyle, resize: "vertical" }}
                />
              </label>
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 24 }}>
              <button type="button" onClick={() => setShowForm(false)} style={ghostBtnStyle}>Cancel</button>
              <button
                type="button"
                onClick={() => void submitRequest()}
                disabled={submitting}
                style={{ ...primaryBtnStyle, flex: 1 }}
              >
                {submitting ? "Sending…" : "Send Request →"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SessionCard({
  session: s,
  acting,
  onAcceptTime,
  onDeclineTime,
  onCancel,
}: {
  session: Session;
  acting: boolean;
  onAcceptTime: () => void;
  onDeclineTime: () => void;
  onCancel: () => void;
}) {
  const badge = STATUS_COLOR[s.status];
  const isActive = s.status === "pending" || s.status === "new_time_proposed";
  const isConfirmed = s.status === "confirmed";
  const isTerminal = ["declined", "cancelled", "completed"].includes(s.status);

  return (
    <div style={{ padding: "18px 20px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 12, boxShadow: "0 1px 4px rgba(16,39,74,0.06)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: "#173457", marginBottom: 4 }}>{s.topic}</div>
          <div style={{ fontSize: 13, color: "#687b93" }}>
            {s.teacher_name}
            {s.batch_name && ` · ${s.batch_name}`}
            {s.course_name && ` · ${s.course_name}`}
          </div>
        </div>
        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: badge.bg, color: badge.text, flexShrink: 0 }}>
          {STATUS_LABEL[s.status]}
        </span>
      </div>

      <div style={{ marginTop: 12, fontSize: 13, color: "#334e73" }}>
        {s.status === "pending" && (
          <span>Requested: {fmt(s.requested_time)}</span>
        )}
        {s.status === "new_time_proposed" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ color: "#687b93", textDecoration: "line-through" }}>Original: {fmt(s.requested_time)}</span>
            <span style={{ fontWeight: 600, color: "#5b21b6" }}>Proposed: {fmt(s.proposed_time)}</span>
          </div>
        )}
        {(isConfirmed || s.status === "completed") && (
          <span style={{ fontWeight: 600, color: "#064e3b" }}>Confirmed: {fmt(s.confirmed_time)}</span>
        )}
        {isTerminal && !isConfirmed && s.status !== "completed" && (
          <span>Requested: {fmt(s.requested_time)}</span>
        )}
        {s.notes && <div style={{ marginTop: 6, fontSize: 12, color: "#687b93", fontStyle: "italic" }}>Note: {s.notes}</div>}
        {s.decline_note && <div style={{ marginTop: 6, padding: "8px 10px", background: "#fef2f2", borderRadius: 6, fontSize: 12, color: "#7f1d1d" }}>Decline note: {s.decline_note}</div>}
        {s.cancel_note && <div style={{ marginTop: 6, padding: "8px 10px", background: "#FFFFFF", borderRadius: 6, fontSize: 12, color: "#475569" }}>Cancelled: {s.cancel_note}</div>}
      </div>

      {/* Actions */}
      {(isActive || isConfirmed) && (
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          {s.status === "new_time_proposed" && (
            <>
              <button type="button" onClick={onAcceptTime} disabled={acting} style={{ ...primaryBtnStyle, padding: "8px 16px", fontSize: 13 }}>
                ✓ Accept New Time
              </button>
              <button type="button" onClick={onDeclineTime} disabled={acting} style={{ ...dangerBtnStyle, padding: "8px 16px", fontSize: 13 }}>
                ✕ Decline New Time
              </button>
            </>
          )}
          {isConfirmed && s.zoom_join_url && (
            <a
              href={s.zoom_join_url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ ...primaryBtnStyle, padding: "8px 16px", fontSize: 13, textDecoration: "none", display: "inline-block" }}
            >
              Join Zoom Meeting →
            </a>
          )}
          {(isActive || (isConfirmed && s.confirmed_time && new Date(s.confirmed_time) > new Date())) && (
            <button type="button" onClick={onCancel} disabled={acting} style={{ ...ghostBtnStyle, padding: "7px 14px", fontSize: 13 }}>
              Cancel session
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: "9px 12px", border: "1px solid #dce5f2", borderRadius: 8,
  fontSize: 13, color: "#173457", background: "#fff", outline: "none",
};

const primaryBtnStyle: React.CSSProperties = {
  padding: "10px 20px", background: "#1D4ED8", color: "#fff",
  border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
};

const ghostBtnStyle: React.CSSProperties = {
  padding: "10px 16px", background: "transparent", color: "#687b93",
  border: "1px solid #dce5f2", borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: "pointer",
};

const dangerBtnStyle: React.CSSProperties = {
  padding: "10px 16px", background: "#fee2e2", color: "#b42336",
  border: "1px solid #fca5a5", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
};
