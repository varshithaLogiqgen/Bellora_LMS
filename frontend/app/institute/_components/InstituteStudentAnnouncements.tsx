"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-announcements`;

interface AnnCard {
  id: string;
  title: string;
  message_preview: string;
  audience_type: string;
  is_important: boolean;
  published_at: string;
  updated_at: string;
  is_read: boolean;
  author_name: string;
  author_role: string;
}

interface AnnDetail {
  id: string;
  title: string;
  message: string;
  is_important: boolean;
  audience_type: string;
  published_at: string;
  updated_at: string;
  author_name: string;
  author_role: string;
}

function roleLabel(role: string) {
  if (role === "institute_admin") return "Admin";
  if (role === "teacher") return "Teacher";
  return role;
}

function fmt(ts: string | null | undefined) {
  if (!ts) return "—";
  const d = new Date(ts);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const ghostBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "#fff", color: "#334e73", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" };
const alertStyle: React.CSSProperties = { background: "#fff1f2", border: "1px solid #fecdd3", color: "#b42336", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 };

export default function InstituteStudentAnnouncements() {
  const [orgId, setOrgId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [announcements, setAnnouncements] = useState<AnnCard[]>([]);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [unreadCount, setUnreadCount] = useState(0);

  const [detail, setDetail] = useState<AnnDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadFeed = useCallback(async (oid: string, f: string, pg: number) => {
    try {
      const r = await fetch(`${API}/${oid}/student/feed?filter=${f}&page=${pg}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { announcements: AnnCard[]; total: number; pages: number; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Could not load");
      setAnnouncements(data.announcements);
      setTotalPages(data.pages);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load"); }
  }, []);

  const loadUnread = useCallback(async (oid: string) => {
    try {
      const r = await fetch(`${API}/${oid}/student/unread-count`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { count: number };
      setUnreadCount(data.count ?? 0);
    } catch {}
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        const ws = data.memberships.find((m) => m.organization_type === "institute" && m.role === "student");
        if (!ws) { setError("No student membership found."); setLoading(false); return; }
        setOrgId(ws.organization_id);
        Promise.all([
          loadFeed(ws.organization_id, "all", 1),
          loadUnread(ws.organization_id),
        ]).finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!orgId) return;
    void loadFeed(orgId, filter, page);
  }, [orgId, filter, page, loadFeed]);

  async function openDetail(ann: AnnCard) {
    setDetailLoading(true);
    try {
      const r = await fetch(`${API}/${orgId}/student/announcements/${ann.id}`, { credentials: "include" });
      const data = await r.json() as { announcement: AnnDetail; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Could not load");
      setDetail(data.announcement);
      // Mark as read in local state
      setAnnouncements((prev) => prev.map((a) => a.id === ann.id ? { ...a, is_read: true } : a));
      setUnreadCount((n) => ann.is_read ? n : Math.max(0, n - 1));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load announcement"); }
    finally { setDetailLoading(false); }
  }

  function closeDetail() {
    setDetail(null);
    // Reload unread count after reading
    if (orgId) void loadUnread(orgId);
  }

  if (loading) return <div className={styles.main}><p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p></div>;
  if (error && !orgId) return <div className={styles.main}><p role="alert" style={{ color: "#b42336" }}>{error}</p></div>;

  // ── Detail view ──────────────────────────────────────────────────────────────
  if (detail) {
    const wasEdited = new Date(detail.updated_at).getTime() - new Date(detail.published_at).getTime() > 5000;
    return (
      <div className={styles.main} style={{ maxWidth: 760 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <button type="button" onClick={closeDetail} style={ghostBtnStyle}>← Back</button>
        </div>

        {error && <p role="alert" style={alertStyle}>{error}</p>}

        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "28px 32px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
            {detail.is_important && (
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef3c7", color: "#92400e" }}>Important</span>
            )}
            {wasEdited && (
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#f1f5f9", color: "#475569" }}>Edited</span>
            )}
          </div>
          <h1 style={{ margin: "0 0 10px", fontSize: 22, fontWeight: 700, color: "#173457" }}>{detail.title}</h1>
          <p style={{ margin: "0 0 20px", fontSize: 13, color: "#687b93" }}>
            {detail.author_name} · {roleLabel(detail.author_role)} · {fmt(detail.published_at)}
            {wasEdited && <> · Updated {fmt(detail.updated_at)}</>}
          </p>
          <div style={{ fontSize: 15, color: "#334e73", lineHeight: 1.8, whiteSpace: "pre-wrap", borderTop: "1px solid #f1f5f9", paddingTop: 18 }}>
            {detail.message}
          </div>
        </div>
      </div>
    );
  }

  // ── Feed view ────────────────────────────────────────────────────────────────
  return (
    <div className={styles.main} style={{ maxWidth: 820 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>Announcements</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>Notices from your institute and teachers.</p>
        </div>
        {unreadCount > 0 && (
          <span style={{ padding: "5px 14px", borderRadius: 999, fontSize: 13, fontWeight: 700, background: "#EEF4FF", color: "#1D4ED8" }}>
            {unreadCount} unread
          </span>
        )}
      </div>

      {error && <p role="alert" style={alertStyle}>{error}</p>}

      {/* Filter tabs */}
      <div style={{ display: "flex", gap: 0, border: "1px solid #dce5f2", borderRadius: 8, overflow: "hidden", marginBottom: 20, width: "fit-content" }}>
        {(["all", "unread"] as const).map((f) => (
          <button key={f} type="button"
            onClick={() => { setFilter(f); setPage(1); }}
            style={{
              padding: "7px 16px", border: "none",
              background: filter === f ? "#EEF4FF" : "#fff",
              color: filter === f ? "#1D4ED8" : "#687b93",
              fontSize: 13, fontWeight: filter === f ? 700 : 500, cursor: "pointer",
            }}>
            {f === "all" ? "All" : "Unread"}
            {f === "unread" && unreadCount > 0 && (
              <span style={{ marginLeft: 6, padding: "1px 7px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#1D4ED8", color: "#fff" }}>{unreadCount}</span>
            )}
          </button>
        ))}
      </div>

      {detailLoading && (
        <p style={{ color: "#687b93", fontSize: 14, padding: "12px 0" }}>Loading…</p>
      )}

      {announcements.length === 0 ? (
        <div style={{ textAlign: "center", padding: "64px 24px", border: "1px dashed #dce5f2", borderRadius: 14, color: "#687b93" }}>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 12 }}>
            <path d="M3 11l19-9-9 19-2-8-8-2z" />
          </svg>
          <p style={{ fontSize: 15, fontWeight: 600, color: "#334e73", margin: "0 0 6px" }}>
            {filter === "unread" ? "No unread announcements." : "No announcements yet."}
          </p>
          <p style={{ fontSize: 13, margin: 0 }}>
            {filter === "unread" ? "You're all caught up!" : "Check back later for notices from your institute."}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {announcements.map((ann) => (
            <button
              key={ann.id}
              type="button"
              onClick={() => void openDetail(ann)}
              style={{
                display: "block", width: "100%", textAlign: "left",
                background: "#fff", border: `1px solid ${ann.is_important ? "#fde68a" : "#dce5f2"}`,
                borderRadius: 12, padding: "18px 20px", cursor: "pointer",
                transition: "box-shadow 0.15s",
                boxShadow: ann.is_read ? "none" : "0 2px 8px rgba(29,78,216,0.08)",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                {/* Unread dot */}
                <div style={{ marginTop: 5, flexShrink: 0 }}>
                  {!ann.is_read ? (
                    <span style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: "#1D4ED8" }} />
                  ) : (
                    <span style={{ display: "block", width: 8, height: 8 }} />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                    {ann.is_important && (
                      <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 10, fontWeight: 700, background: "#fef3c7", color: "#92400e", flexShrink: 0 }}>Important</span>
                    )}
                    <span style={{ fontSize: 15, fontWeight: ann.is_read ? 500 : 700, color: "#173457", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {ann.title}
                    </span>
                  </div>
                  <p style={{ margin: "0 0 8px", fontSize: 13, color: "#687b93", lineHeight: 1.5, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                    {ann.message_preview}
                  </p>
                  <span style={{ fontSize: 12, color: "#8daac8" }}>{ann.author_name} · {roleLabel(ann.author_role)} · {fmt(ann.published_at)}</span>
                </div>

                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 4 }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </div>
            </button>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20 }}>
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} style={ghostBtnStyle}>Prev</button>
          <span style={{ lineHeight: "36px", fontSize: 13, color: "#687b93" }}>Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} style={ghostBtnStyle}>Next</button>
        </div>
      )}
    </div>
  );
}
