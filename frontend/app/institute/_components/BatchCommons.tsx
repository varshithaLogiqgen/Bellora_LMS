"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../_lib/meCache";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-batch-commons`;

type Batch = { id: string; name: string; course_name: string };
type Post = {
  id: string; category: string; title: string; body: string;
  is_locked: boolean; is_hidden: boolean; challenge_id: string | null;
  created_at: string; author_name: string; author_membership_id: string;
  reply_count: number; report_count: number;
};
type Reply = {
  id: string; body: string; is_highlighted: boolean; is_hidden: boolean;
  created_at: string; author_name: string; author_membership_id: string; author_role: string;
};
type Report = {
  id: string; post_id: string | null; reply_id: string | null;
  reason: string; reporter_name: string; target_preview: string; created_at: string;
};
type Challenge = { id: string; title: string; description: string; created_at: string } | null;

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function CategoryBadge({ cat }: { cat: string }) {
  const isAsk = cat === "ask_the_batch";
  return (
    <span style={{
      display: "inline-block", padding: "3px 10px", borderRadius: 6, fontSize: 12,
      fontWeight: 600, letterSpacing: "0.01em",
      background: isAsk ? "#dbeafe" : "#dcfce7",
      color: isAsk ? "#1d4ed8" : "#166534",
    }}>
      {isAsk ? "Ask the Batch" : "Build Together"}
    </span>
  );
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();
}

export default function BatchCommons({ viewRole }: { viewRole: "student" | "teacher" }) {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [activeBatch, setActiveBatch] = useState("");
  const [role, setRole] = useState<"student" | "teacher">(viewRole);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

  // Thread view
  const [activePost, setActivePost] = useState<Post | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [challenge, setChallenge] = useState<Challenge>(null);
  const [replyText, setReplyText] = useState("");
  const [replying, setReplying] = useState(false);

  // New post
  const [showNew, setShowNew] = useState(false);
  const [newCat, setNewCat] = useState<"ask_the_batch" | "build_together">("ask_the_batch");
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [posting, setPosting] = useState(false);

  // Report
  const [reportTarget, setReportTarget] = useState<{ postId?: string; replyId?: string } | null>(null);
  const [reportReason, setReportReason] = useState("");

  // Teacher: review queue
  const [showReview, setShowReview] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);

  // Teacher: challenge creation
  const [showChallenge, setShowChallenge] = useState(false);
  const [chTitle, setChTitle] = useState("");
  const [chDesc, setChDesc] = useState("");

  // Mod reason prompt
  const [modAction, setModAction] = useState<{ action: string; postId?: string; replyId?: string } | null>(null);
  const [modReason, setModReason] = useState("");

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const m = (data.memberships ?? []).find(
          (x: { organization_type: string; role: string }) =>
            x.organization_type === "institute" && x.role === viewRole,
        );
        if (m) setOrgId(m.organization_id);
        else setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [viewRole]);

  const loadBatches = useCallback(() => {
    if (!orgId) return;
    fetch(`${API}/${orgId}/batches`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { success: boolean; role: string; batches: Batch[] }) => {
        if (d.success) {
          setBatches(d.batches);
          setRole(d.role as "student" | "teacher");
          if (d.batches.length > 0 && !activeBatch) setActiveBatch(d.batches[0].id);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [orgId, activeBatch]);

  useEffect(() => { loadBatches(); }, [loadBatches]);

  const loadPosts = useCallback(() => {
    if (!orgId || !activeBatch) return;
    fetch(`${API}/${orgId}/${activeBatch}/posts`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { success: boolean; posts: Post[] }) => {
        if (d.success) setPosts(d.posts);
      })
      .catch(() => {});
  }, [orgId, activeBatch]);

  useEffect(() => { loadPosts(); }, [loadPosts]);

  function openThread(post: Post) {
    fetch(`${API}/${orgId}/${activeBatch}/posts/${post.id}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { success: boolean; post: Post; replies: Reply[]; challenge: Challenge }) => {
        if (d.success) {
          setActivePost(d.post);
          setReplies(d.replies);
          setChallenge(d.challenge);
        }
      })
      .catch(() => {});
  }

  async function submitPost() {
    if (!newTitle.trim()) return;
    setPosting(true);
    const res = await fetch(`${API}/${orgId}/${activeBatch}/posts`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: newCat, title: newTitle, body: newBody }),
    });
    if (res.ok) {
      setShowNew(false); setNewTitle(""); setNewBody("");
      loadPosts();
    }
    setPosting(false);
  }

  async function submitReply() {
    if (!replyText.trim() || !activePost) return;
    setReplying(true);
    const res = await fetch(`${API}/${orgId}/${activeBatch}/posts/${activePost.id}/replies`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: replyText }),
    });
    if (res.ok) {
      setReplyText("");
      openThread(activePost);
    }
    setReplying(false);
  }

  async function submitReport() {
    if (!reportTarget || !reportReason.trim()) return;
    await fetch(`${API}/${orgId}/${activeBatch}/reports`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...reportTarget, reason: reportReason }),
    });
    setReportTarget(null); setReportReason("");
  }

  async function moderate(action: string, postId?: string, replyId?: string, reason = "", reportId?: string) {
    await fetch(`${API}/${orgId}/${activeBatch}/moderate`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, postId, replyId, reason, reportId }),
    });
    if (activePost) openThread(activePost);
    loadPosts();
  }

  function loadReview() {
    fetch(`${API}/${orgId}/${activeBatch}/review`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { success: boolean; reports: Report[] }) => {
        if (d.success) setReports(d.reports);
      })
      .catch(() => {});
    setShowReview(true);
  }

  async function dismissReport(reportId: string) {
    await fetch(`${API}/${orgId}/${activeBatch}/reports/${reportId}/dismiss`, {
      method: "POST", credentials: "include",
    });
    loadReview();
  }

  async function submitChallenge() {
    if (!chTitle.trim() || !activePost) return;
    const res = await fetch(`${API}/${orgId}/${activeBatch}/posts/${activePost.id}/challenge`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: chTitle, description: chDesc }),
    });
    if (res.ok) {
      setShowChallenge(false); setChTitle(""); setChDesc("");
      openThread(activePost);
    }
  }

  async function confirmMod() {
    if (!modAction) return;
    await moderate(modAction.action, modAction.postId, modAction.replyId, modReason);
    setModAction(null); setModReason("");
  }

  // ─── Shared styles ───
  const card: React.CSSProperties = {
    background: "#fff", borderRadius: 12, border: "1px solid #e4ebf4",
    boxShadow: "0 1px 3px rgba(26,63,106,0.06)",
  };
  const btn: React.CSSProperties = {
    padding: "8px 18px", background: "#1D4ED8", color: "#fff",
    border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600,
    cursor: "pointer", fontFamily: "inherit",
  };
  const btnSm: React.CSSProperties = {
    padding: "5px 12px", fontSize: 12, fontWeight: 600, borderRadius: 6,
    border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer",
    fontFamily: "inherit", color: "#475569",
  };
  const inputStyle: React.CSSProperties = {
    width: "100%", padding: "9px 12px", border: "1.5px solid #e3eaf4",
    borderRadius: 8, fontSize: 14, color: "#374151", background: "#fff",
    boxSizing: "border-box", fontFamily: "inherit", outline: "none",
  };

  if (loading) return <p className={styles.empty}>Loading…</p>;
  if (batches.length === 0) return (
    <div className={styles.panel} style={{ marginTop: 0 }}>
      <p className={styles.empty}>You are not {viewRole === "student" ? "enrolled in" : "assigned to"} any batches yet.</p>
    </div>
  );

  // ─── Overlay: thread view ───
  if (activePost) return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <button onClick={() => { setActivePost(null); setReplies([]); setChallenge(null); }}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#1D4ED8", fontSize: 13, fontWeight: 600, padding: 0, marginBottom: 8, fontFamily: "inherit" }}>
            ← Back to posts
          </button>
          <h1 style={{ fontSize: 20 }}>{activePost.title}</h1>
          <p style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <CategoryBadge cat={activePost.category} />
            <span style={{ color: "#6b7f9a", fontSize: 13 }}>by {activePost.author_name} · {timeAgo(activePost.created_at)}</span>
            {activePost.is_locked && <span style={{ fontSize: 12, color: "#dc2626", fontWeight: 600 }}>🔒 Locked</span>}
            {activePost.is_hidden && role === "teacher" && <span style={{ fontSize: 12, color: "#a16207", fontWeight: 600 }}>👁 Hidden</span>}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {role === "teacher" && !activePost.challenge_id && (
            <button onClick={() => { setChTitle(activePost.title); setChDesc(""); setShowChallenge(true); }} style={btn}>
              🏆 Make Challenge
            </button>
          )}
          {role === "teacher" && (
            <>
              <button onClick={() => setModAction({ action: activePost.is_locked ? "unlock" : "lock", postId: activePost.id })}
                style={btnSm}>{activePost.is_locked ? "Unlock" : "Lock"} Thread</button>
              <button onClick={() => setModAction({ action: activePost.is_hidden ? "unhide" : "hide", postId: activePost.id })}
                style={btnSm}>{activePost.is_hidden ? "Unhide" : "Hide"}</button>
              <button onClick={() => setModAction({ action: "remove", postId: activePost.id })}
                style={{ ...btnSm, color: "#dc2626", borderColor: "#fecaca" }}>Remove</button>
            </>
          )}
        </div>
      </div>

      {/* Challenge banner */}
      {challenge && (
        <div style={{ ...card, padding: "14px 20px", marginBottom: 16, background: "#fffbeb", borderColor: "#fde68a" }}>
          <strong style={{ color: "#92400e", fontSize: 14 }}>🏆 Challenge: {challenge.title}</strong>
          {challenge.description && <p style={{ color: "#78350f", fontSize: 13, margin: "4px 0 0" }}>{challenge.description}</p>}
        </div>
      )}

      {/* Post body */}
      {activePost.body && (
        <div style={{ ...card, padding: 20, marginBottom: 16 }}>
          <p style={{ fontSize: 14, color: "#334155", lineHeight: 1.65, margin: 0, whiteSpace: "pre-wrap" }}>{activePost.body}</p>
          {role === "student" && (
            <button onClick={() => setReportTarget({ postId: activePost.id })}
              style={{ ...btnSm, marginTop: 12, fontSize: 11, color: "#94a3b8" }}>Report</button>
          )}
        </div>
      )}

      {/* Replies */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A", margin: "0 0 4px" }}>
          {replies.length} {replies.length === 1 ? "Reply" : "Replies"}
        </h3>
        {replies.map((r) => (
          <div key={r.id} style={{
            ...card, padding: "14px 18px",
            borderLeft: r.is_highlighted ? "3px solid #1D4ED8" : undefined,
            background: r.is_highlighted ? "#f0f7ff" : "#fff",
            opacity: r.is_hidden && role === "teacher" ? 0.6 : 1,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <span style={{
                    width: 28, height: 28, borderRadius: "50%", background: r.author_role === "teacher" ? "#1D4ED8" : "#e2e8f0",
                    color: r.author_role === "teacher" ? "#fff" : "#475569",
                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, flexShrink: 0,
                  }}>{initials(r.author_name)}</span>
                  <strong style={{ fontSize: 13, color: "#0F172A" }}>{r.author_name}</strong>
                  {r.author_role === "teacher" && <span style={{ fontSize: 11, color: "#1D4ED8", fontWeight: 600 }}>Teacher</span>}
                  {r.is_highlighted && <span style={{ fontSize: 11, color: "#1D4ED8", fontWeight: 600 }}>⭐ Highlighted</span>}
                  {r.is_hidden && role === "teacher" && <span style={{ fontSize: 11, color: "#a16207" }}>Hidden</span>}
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>{timeAgo(r.created_at)}</span>
                </div>
                <p style={{ fontSize: 14, color: "#334155", lineHeight: 1.6, margin: 0, whiteSpace: "pre-wrap" }}>{r.body}</p>
              </div>
              <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                {role === "student" && (
                  <button onClick={() => setReportTarget({ replyId: r.id })}
                    style={{ ...btnSm, fontSize: 11, color: "#94a3b8", padding: "3px 8px" }}>Report</button>
                )}
                {role === "teacher" && (
                  <>
                    <button onClick={() => void moderate(r.is_highlighted ? "unhighlight" : "highlight", undefined, r.id)}
                      style={{ ...btnSm, fontSize: 11, padding: "3px 8px" }}>{r.is_highlighted ? "Unhighlight" : "⭐"}</button>
                    <button onClick={() => setModAction({ action: r.is_hidden ? "unhide" : "hide", replyId: r.id })}
                      style={{ ...btnSm, fontSize: 11, padding: "3px 8px" }}>{r.is_hidden ? "Unhide" : "Hide"}</button>
                    <button onClick={() => setModAction({ action: "remove", replyId: r.id })}
                      style={{ ...btnSm, fontSize: 11, padding: "3px 8px", color: "#dc2626" }}>Remove</button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Reply input */}
      {!activePost.is_locked && (
        <div style={{ ...card, padding: 16, marginTop: 14 }}>
          <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write a reply…"
            style={{ ...inputStyle, minHeight: 60, resize: "vertical" as const, marginBottom: 10 }}
            maxLength={5000} />
          <button onClick={() => void submitReply()} disabled={replying || !replyText.trim()} style={{
            ...btn, opacity: replying || !replyText.trim() ? 0.5 : 1,
          }}>{replying ? "Posting…" : "Reply"}</button>
        </div>
      )}

      {/* ── Modals ── */}
      {reportTarget && (
        <Modal title="Report Content" onClose={() => { setReportTarget(null); setReportReason(""); }}>
          <textarea value={reportReason} onChange={(e) => setReportReason(e.target.value)}
            placeholder="Why are you reporting this?"
            style={{ ...inputStyle, minHeight: 60, resize: "vertical" as const, marginBottom: 12 }} maxLength={500} />
          <button onClick={() => void submitReport()} disabled={!reportReason.trim()} style={btn}>Submit Report</button>
        </Modal>
      )}
      {showChallenge && (
        <Modal title="Create Challenge" onClose={() => setShowChallenge(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input value={chTitle} onChange={(e) => setChTitle(e.target.value)}
              placeholder="Challenge title" style={inputStyle} maxLength={300} />
            <textarea value={chDesc} onChange={(e) => setChDesc(e.target.value)}
              placeholder="Describe the challenge…"
              style={{ ...inputStyle, minHeight: 80, resize: "vertical" as const }} maxLength={5000} />
            <button onClick={() => void submitChallenge()} disabled={!chTitle.trim()} style={btn}>Create Challenge</button>
          </div>
        </Modal>
      )}
      {modAction && (
        <Modal title={`${modAction.action.charAt(0).toUpperCase()}${modAction.action.slice(1)} — reason`}
          onClose={() => { setModAction(null); setModReason(""); }}>
          <textarea value={modReason} onChange={(e) => setModReason(e.target.value)}
            placeholder="Reason (optional for hide/lock, recommended for remove)"
            style={{ ...inputStyle, minHeight: 60, resize: "vertical" as const, marginBottom: 12 }} maxLength={500} />
          <button onClick={() => void confirmMod()} style={{
            ...btn, background: modAction.action === "remove" ? "#dc2626" : "#1D4ED8",
          }}>Confirm {modAction.action}</button>
        </Modal>
      )}
    </>
  );

  // ─── Main list view ───
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Batch Commons</h1>
          <p>A shared space for your batch to ask questions, build together, and collaborate.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {batches.length > 1 && (
            <select value={activeBatch} onChange={(e) => setActiveBatch(e.target.value)}
              style={{ ...inputStyle, width: "auto", minWidth: 160 }}>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {role === "teacher" && (
            <button onClick={loadReview} style={{ ...btn, background: "#a16207" }}>
              Needs Review
            </button>
          )}
          {role === "student" && (
            <button onClick={() => setShowNew(true)} style={btn}>+ New Post</button>
          )}
        </div>
      </div>

      {/* Batch name pill */}
      {batches.length === 1 && (
        <p style={{ fontSize: 13, color: "#6b7f9a", margin: "0 0 12px" }}>
          {batches[0].name} · {batches[0].course_name}
        </p>
      )}

      {/* Posts list */}
      {posts.length === 0 ? (
        <div className={styles.panel} style={{ marginTop: 0 }}>
          <p className={styles.empty}>No posts yet. {role === "student" ? "Be the first to post!" : ""}</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {posts.map((p) => (
            <button key={p.id} onClick={() => openThread(p)}
              style={{
                ...card, padding: "16px 20px", textAlign: "left", cursor: "pointer", width: "100%",
                display: "block", opacity: p.is_hidden && role === "teacher" ? 0.6 : 1,
              }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                    <CategoryBadge cat={p.category} />
                    {p.is_locked && <span style={{ fontSize: 11, color: "#dc2626" }}>🔒</span>}
                    {p.is_hidden && role === "teacher" && <span style={{ fontSize: 11, color: "#a16207" }}>Hidden</span>}
                    {p.challenge_id && <span style={{ fontSize: 11, color: "#92400e", fontWeight: 600 }}>🏆 Challenge</span>}
                  </div>
                  <strong style={{ fontSize: 15, color: "#0F172A", display: "block" }}>{p.title}</strong>
                  <span style={{ fontSize: 13, color: "#6b7f9a" }}>
                    {p.author_name} · {timeAgo(p.created_at)}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexShrink: 0 }}>
                  <span style={{ fontSize: 13, color: "#475569" }}>
                    💬 {p.reply_count}
                  </span>
                  {role === "teacher" && p.report_count > 0 && (
                    <span style={{ fontSize: 12, color: "#dc2626", fontWeight: 600 }}>
                      ⚠ {p.report_count} report{p.report_count > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* New post modal */}
      {showNew && (
        <Modal title="New Post" onClose={() => setShowNew(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {(["ask_the_batch", "build_together"] as const).map((cat) => (
                <button key={cat} onClick={() => setNewCat(cat)}
                  style={{
                    ...btnSm,
                    background: newCat === cat ? (cat === "ask_the_batch" ? "#dbeafe" : "#dcfce7") : "#fff",
                    color: newCat === cat ? (cat === "ask_the_batch" ? "#1d4ed8" : "#166534") : "#475569",
                    borderColor: newCat === cat ? (cat === "ask_the_batch" ? "#93c5fd" : "#86efac") : "#e2e8f0",
                  }}>
                  {cat === "ask_the_batch" ? "Ask the Batch" : "Build Together"}
                </button>
              ))}
            </div>
            <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title" style={inputStyle} maxLength={300} />
            <textarea value={newBody} onChange={(e) => setNewBody(e.target.value)}
              placeholder="Details (optional)"
              style={{ ...inputStyle, minHeight: 80, resize: "vertical" as const }} maxLength={5000} />
            <button onClick={() => void submitPost()} disabled={posting || !newTitle.trim()}
              style={{ ...btn, opacity: posting || !newTitle.trim() ? 0.5 : 1 }}>
              {posting ? "Posting…" : "Post"}
            </button>
          </div>
        </Modal>
      )}

      {/* Teacher: review queue modal */}
      {showReview && (
        <Modal title="Needs Review" onClose={() => setShowReview(false)} wide>
          {reports.length === 0 ? (
            <p style={{ fontSize: 14, color: "#94a3b8" }}>No pending reports. All clear!</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {reports.map((rp) => (
                <div key={rp.id} style={{ ...card, padding: "14px 18px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      <strong style={{ fontSize: 13, color: "#0F172A" }}>{rp.target_preview}</strong>
                      <p style={{ fontSize: 13, color: "#475569", margin: "4px 0 0" }}>
                        Reported by {rp.reporter_name}: &ldquo;{rp.reason}&rdquo;
                      </p>
                      <span style={{ fontSize: 12, color: "#94a3b8" }}>{timeAgo(rp.created_at)}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => { void moderate("hide", rp.post_id ?? undefined, rp.reply_id ?? undefined, rp.reason, rp.id); loadReview(); }}
                        style={btnSm}>Hide</button>
                      <button onClick={() => { void moderate("remove", rp.post_id ?? undefined, rp.reply_id ?? undefined, rp.reason, rp.id); loadReview(); }}
                        style={{ ...btnSm, color: "#dc2626" }}>Remove</button>
                      <button onClick={() => void dismissReport(rp.id)}
                        style={{ ...btnSm, color: "#6b7f9a" }}>Dismiss</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function Modal({ title, children, onClose, wide }: {
  title: string; children: React.ReactNode; onClose: () => void; wide?: boolean;
}) {
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(15,23,42,0.5)", padding: 16,
    }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: "#fff", borderRadius: 16, width: "100%",
        maxWidth: wide ? 700 : 520, maxHeight: "85vh", overflow: "auto",
        boxShadow: "0 20px 60px rgba(0,0,0,0.2)", padding: "24px 28px",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0F172A", margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close"
            style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b", padding: 4 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
