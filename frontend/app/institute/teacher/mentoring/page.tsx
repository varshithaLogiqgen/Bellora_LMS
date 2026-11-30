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
  student_name: string;
  zoom_join_url: string | null;
  created_at: string;
};

const STATUS_LABEL: Record<SessionStatus, string> = {
  pending:           "Pending",
  new_time_proposed: "Awaiting Student",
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

function isoToLocal(isoStr: string): string {
  const d = new Date(isoStr);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function minDateTimeLocal() {
  return isoToLocal(new Date(Date.now() + 60 * 60 * 1000).toISOString());
}

type Modal =
  | { type: "confirm"; sessionId: string; topic: string }
  | { type: "propose"; sessionId: string; topic: string }
  | { type: "decline"; sessionId: string; topic: string }
  | { type: "cancel"; sessionId: string; topic: string }
  | null;

export default function TeacherMentoringPage() {
  const [orgId, setOrgId] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"requests" | "upcoming" | "past">("requests");
  const [modal, setModal] = useState<Modal>(null);
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Modal form fields
  const [zoomUrl, setZoomUrl] = useState("");
  const [proposedDateTime, setProposedDateTime] = useState("");
  const [declineNote, setDeclineNote] = useState("");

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
          (m) => m.organization_type === "institute" && m.role === "teacher",
        );
        if (!ws.length) { setError("No teacher membership found."); setLoading(false); return; }
        const oid = ws[0].organization_id;
        setOrgId(oid);
        orgIdRef.current = oid;
        void loadSessions(oid).finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
  }, [loadSessions]);

  function openModal(m: Modal) {
    setModal(m);
    setModalError("");
    setZoomUrl("");
    setProposedDateTime("");
    setDeclineNote("");
  }

  async function confirmSession() {
    if (!modal || modal.type !== "confirm") return;
    if (!zoomUrl.trim()) { setModalError("Paste the Zoom participant join link"); return; }
    setSubmitting(true); setModalError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${modal.sessionId}/confirm`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zoomUrl }),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setModalError(body.message ?? "Could not confirm"); return; }
      setModal(null);
      await loadSessions(orgId);
    } catch { setModalError("Could not confirm. Try again."); }
    finally { setSubmitting(false); }
  }

  async function proposeTime() {
    if (!modal || modal.type !== "propose") return;
    if (!proposedDateTime) { setModalError("Choose a date and time"); return; }
    if (!zoomUrl.trim()) { setModalError("Paste the Zoom participant join link"); return; }
    const iso = new Date(proposedDateTime).toISOString();
    if (new Date(iso) <= new Date()) { setModalError("Choose a future date and time"); return; }
    setSubmitting(true); setModalError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${modal.sessionId}/propose-time`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposedTime: iso, zoomUrl }),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setModalError(body.message ?? "Could not propose time"); return; }
      setModal(null);
      await loadSessions(orgId);
    } catch { setModalError("Could not propose time. Try again."); }
    finally { setSubmitting(false); }
  }

  async function declineSession() {
    if (!modal || modal.type !== "decline") return;
    setSubmitting(true); setModalError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${modal.sessionId}/decline`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: declineNote || undefined }),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setModalError(body.message ?? "Could not decline"); return; }
      setModal(null);
      await loadSessions(orgId);
    } catch { setModalError("Could not decline. Try again."); }
    finally { setSubmitting(false); }
  }

  async function cancelSession() {
    if (!modal || modal.type !== "cancel") return;
    setSubmitting(true); setModalError("");
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${modal.sessionId}/cancel`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setModalError(body.message ?? "Could not cancel"); return; }
      setModal(null);
      await loadSessions(orgId);
    } catch { setModalError("Could not cancel. Try again."); }
    finally { setSubmitting(false); }
  }

  async function completeSession(sessionId: string) {
    if (!window.confirm("Mark this session as completed?")) return;
    try {
      const r = await fetch(`${API}/${orgId}/sessions/${sessionId}/complete`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!r.ok) {
        const body = await r.json() as { message?: string };
        setError(body.message ?? "Could not mark completed");
        return;
      }
      await loadSessions(orgId);
    } catch { setError("Could not mark completed. Try again."); }
  }

  const pendingSessions = sessions.filter((s) => s.status === "pending" || s.status === "new_time_proposed");
  const upcomingSessions = sessions.filter(
    (s) => s.status === "confirmed" && s.confirmed_time && new Date(s.confirmed_time) > new Date(),
  );
  const pastSessions = sessions.filter(
    (s) => ["declined","cancelled","completed"].includes(s.status) ||
           (s.status === "confirmed" && s.confirmed_time && new Date(s.confirmed_time) <= new Date()),
  );

  const displaySessions =
    tab === "requests" ? pendingSessions :
    tab === "upcoming" ? upcomingSessions :
    pastSessions;

  if (loading) {
    return <div className={styles.main}><p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p></div>;
  }

  if (error && !orgId) {
    return <div className={styles.main}><p role="alert" style={{ color: "#b42336" }}>{error}</p></div>;
  }

  return (
    <div className={styles.main} style={{ maxWidth: 760 }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>1:1 Mentoring</h1>
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>Review student requests and manage your sessions.</p>
      </div>

      {error && <p role="alert" style={{ padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336", marginBottom: 16 }}>{error}</p>}

      {/* Tabs */}
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #dce5f2", marginBottom: 20 }}>
        {([
          { key: "requests", label: `Requests (${pendingSessions.length})` },
          { key: "upcoming", label: `Upcoming (${upcomingSessions.length})` },
          { key: "past",     label: "Past" },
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
          <div style={{ marginBottom: 12, display: "flex", justifyContent: "center" }}><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg></div>
          <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 6px", color: "#334e73" }}>
            {tab === "requests" ? "No pending requests." : tab === "upcoming" ? "No upcoming sessions." : "No past sessions."}
          </p>
          {tab === "requests" && <p style={{ fontSize: 13, margin: 0 }}>Students can request sessions from their mentoring page.</p>}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {displaySessions.map((s) => (
            <TeacherSessionCard
              key={s.id}
              session={s}
              onConfirm={() => openModal({ type: "confirm", sessionId: s.id, topic: s.topic })}
              onProposeTime={() => openModal({ type: "propose", sessionId: s.id, topic: s.topic })}
              onDecline={() => openModal({ type: "decline", sessionId: s.id, topic: s.topic })}
              onCancel={() => openModal({ type: "cancel", sessionId: s.id, topic: s.topic })}
              onComplete={() => void completeSession(s.id)}
            />
          ))}
        </div>
      )}

      {/* Modals */}
      {modal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(16,39,74,0.45)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}
        >
          <div style={{ background: "#fff", borderRadius: 16, padding: "28px 28px 24px", width: "100%", maxWidth: 460, boxShadow: "0 24px 64px rgba(16,39,74,0.22)", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#173457" }}>
                {modal.type === "confirm"  && "Confirm Session"}
                {modal.type === "propose"  && "Propose New Time"}
                {modal.type === "decline"  && "Decline Request"}
                {modal.type === "cancel"   && "Cancel Session"}
              </h2>
              <button type="button" onClick={() => setModal(null)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#687b93" }} aria-label="Close">×</button>
            </div>

            <p style={{ margin: "0 0 20px", fontSize: 13, color: "#687b93" }}>"{modal.topic}"</p>

            {modalError && (
              <p role="alert" style={{ margin: "0 0 16px", padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336" }}>
                {modalError}
              </p>
            )}

            {(modal.type === "confirm" || modal.type === "propose") && (
              <>
                {modal.type === "propose" && (
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73", marginBottom: 16 }}>
                    New Date &amp; Time *
                    <input
                      type="datetime-local"
                      value={proposedDateTime}
                      onChange={(e) => setProposedDateTime(e.target.value)}
                      min={minDateTimeLocal()}
                      style={inputStyle}
                    />
                    <span style={{ fontSize: 11, color: "#687b93", fontWeight: 400 }}>Your time zone: {localTz()}</span>
                  </label>
                )}

                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73", marginBottom: 20 }}>
                  Zoom Participant Join Link *
                  <input
                    type="url"
                    value={zoomUrl}
                    onChange={(e) => setZoomUrl(e.target.value)}
                    placeholder="https://zoom.us/j/12345678901?pwd=..."
                    style={inputStyle}
                  />
                  <span style={{ fontSize: 11, color: "#687b93", fontWeight: 400 }}>
                    Schedule the meeting in Zoom, then paste the link you would share with the student. The link must start with /j/.
                  </span>
                </label>

                <div style={{ display: "flex", gap: 10 }}>
                  <button type="button" onClick={() => setModal(null)} style={ghostBtnStyle}>Back</button>
                  <button
                    type="button"
                    onClick={() => void (modal.type === "confirm" ? confirmSession() : proposeTime())}
                    disabled={submitting}
                    style={{ ...primaryBtnStyle, flex: 1 }}
                  >
                    {submitting ? "Saving…" :
                      modal.type === "confirm" ? "Confirm Session" : "Send Proposal"}
                  </button>
                </div>
              </>
            )}

            {modal.type === "decline" && (
              <>
                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73", marginBottom: 20 }}>
                  Note for student <span style={{ fontWeight: 400, color: "#687b93" }}>(optional)</span>
                  <textarea
                    value={declineNote}
                    onChange={(e) => setDeclineNote(e.target.value)}
                    placeholder="e.g. I'm not available this week — please request again for next week."
                    maxLength={1000}
                    rows={3}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </label>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="button" onClick={() => setModal(null)} style={ghostBtnStyle}>Back</button>
                  <button type="button" onClick={() => void declineSession()} disabled={submitting}
                    style={{ ...dangerBtnStyle, flex: 1, padding: "10px 20px" }}>
                    {submitting ? "Declining…" : "Decline Request"}
                  </button>
                </div>
              </>
            )}

            {modal.type === "cancel" && (
              <>
                <p style={{ fontSize: 13, color: "#334e73", margin: "0 0 20px" }}>
                  Cancelling a confirmed session will notify the student. This cannot be undone.
                </p>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="button" onClick={() => setModal(null)} style={ghostBtnStyle}>Back</button>
                  <button type="button" onClick={() => void cancelSession()} disabled={submitting}
                    style={{ ...dangerBtnStyle, flex: 1, padding: "10px 20px" }}>
                    {submitting ? "Cancelling…" : "Cancel Session"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TeacherSessionCard({
  session: s,
  onConfirm, onProposeTime, onDecline, onCancel, onComplete,
}: {
  session: Session;
  onConfirm: () => void;
  onProposeTime: () => void;
  onDecline: () => void;
  onCancel: () => void;
  onComplete: () => void;
}) {
  const badge = STATUS_COLOR[s.status];
  const isPending = s.status === "pending";
  const isProposed = s.status === "new_time_proposed";
  const isConfirmed = s.status === "confirmed";
  const isUpcoming = isConfirmed && s.confirmed_time && new Date(s.confirmed_time) > new Date();
  const isPast = isConfirmed && s.confirmed_time && new Date(s.confirmed_time) <= new Date();

  return (
    <div style={{ padding: "18px 20px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 12, boxShadow: "0 1px 4px rgba(16,39,74,0.06)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: "#173457", marginBottom: 4 }}>{s.topic}</div>
          <div style={{ fontSize: 13, color: "#687b93" }}>
            {s.student_name}
            {s.batch_name && ` · ${s.batch_name}`}
            {s.course_name && ` · ${s.course_name}`}
          </div>
        </div>
        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: badge.bg, color: badge.text, flexShrink: 0 }}>
          {STATUS_LABEL[s.status]}
        </span>
      </div>

      <div style={{ marginTop: 10, fontSize: 13, color: "#334e73" }}>
        {isPending && (
          <div>
            <span>Preferred: <strong>{fmt(s.requested_time)}</strong> ({Intl.DateTimeFormat().resolvedOptions().timeZone})</span>
          </div>
        )}
        {isProposed && (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ color: "#687b93", textDecoration: "line-through" }}>Requested: {fmt(s.requested_time)}</span>
            <span style={{ fontWeight: 600, color: "#5b21b6" }}>Proposed: {fmt(s.proposed_time)}</span>
            <span style={{ fontSize: 12, color: "#7c3aed" }}>Waiting for student to accept</span>
          </div>
        )}
        {isConfirmed && (
          <span style={{ fontWeight: 600, color: "#064e3b" }}>Confirmed: {fmt(s.confirmed_time)}</span>
        )}
        {s.notes && <div style={{ marginTop: 6, fontSize: 12, color: "#687b93", fontStyle: "italic" }}>Student note: {s.notes}</div>}
        {s.cancel_note && <div style={{ marginTop: 6, padding: "8px 10px", background: "#FFFFFF", borderRadius: 6, fontSize: 12, color: "#475569" }}>Cancelled: {s.cancel_note}</div>}
      </div>

      {/* Actions for pending requests */}
      {isPending && (
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" onClick={onConfirm} style={{ ...primaryBtnStyle, padding: "8px 16px", fontSize: 13 }}>
            ✓ Confirm Session
          </button>
          <button type="button" onClick={onProposeTime} style={{ ...secondaryBtnStyle, padding: "8px 16px", fontSize: 13 }}>
            Propose New Time
          </button>
          <button type="button" onClick={onDecline} style={{ ...ghostBtnStyle, padding: "7px 14px", fontSize: 13, color: "#b42336" }}>
            Decline
          </button>
        </div>
      )}

      {/* Actions for upcoming confirmed sessions */}
      {isUpcoming && (
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
          {s.zoom_join_url && (
            <a
              href={s.zoom_join_url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ ...primaryBtnStyle, padding: "8px 16px", fontSize: 13, textDecoration: "none", display: "inline-block" }}
            >
              Join Zoom Meeting →
            </a>
          )}
          <button type="button" onClick={onCancel} style={{ ...ghostBtnStyle, padding: "7px 14px", fontSize: 13 }}>
            Cancel
          </button>
        </div>
      )}

      {/* Actions for past confirmed sessions */}
      {isPast && s.status === "confirmed" && (
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" onClick={onComplete} style={{ ...secondaryBtnStyle, padding: "8px 16px", fontSize: 13 }}>
            ✓ Mark Completed
          </button>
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

const secondaryBtnStyle: React.CSSProperties = {
  padding: "10px 20px", background: "#F1F6FF", color: "#1D4ED8",
  border: "1px solid #bfdbfe", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
};

const ghostBtnStyle: React.CSSProperties = {
  padding: "10px 16px", background: "transparent", color: "#687b93",
  border: "1px solid #dce5f2", borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: "pointer",
};

const dangerBtnStyle: React.CSSProperties = {
  padding: "10px 16px", background: "#fee2e2", color: "#b42336",
  border: "1px solid #fca5a5", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
};
