"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-announcements`;

type AnnStatus = "draft" | "published" | "removed";

interface AnnSummary {
  id: string;
  title: string;
  audience_type: string;
  batch_names: string | null;
  is_important: boolean;
  status: AnnStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  read_count: number;
}

interface AnnDetail extends AnnSummary {
  message: string;
  batches: { batch_id: string; batch_name: string }[];
}

interface Batch { id: string; name: string; course_name: string; }

interface FormState {
  title: string;
  message: string;
  audience_type: "all" | "selected_batches";
  batch_ids: string[];
  is_important: boolean;
  notify_update: boolean;
}

function emptyForm(): FormState {
  return { title: "", message: "", audience_type: "all", batch_ids: [], is_important: false, notify_update: false };
}

const primaryBtnStyle: React.CSSProperties = { padding: "9px 20px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" };
const ghostBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "#fff", color: "#334e73", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" };
const dangerBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "#fff1f2", color: "#b42336", border: "1px solid #fecdd3", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" };
const inputStyle: React.CSSProperties = { width: "100%", padding: "9px 12px", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 14, color: "#173457", background: "#fff", boxSizing: "border-box" };
const alertStyle: React.CSSProperties = { background: "#fff1f2", border: "1px solid #fecdd3", color: "#b42336", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 };
const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "#334e73", marginBottom: 5, display: "block" };

const STATUS_COLOR: Record<AnnStatus, { bg: string; text: string }> = {
  draft:     { bg: "#f1f5f9", text: "#475569" },
  published: { bg: "#d1fae5", text: "#064e3b" },
  removed:   { bg: "#fee2e2", text: "#7f1d1d" },
};

function fmt(ts: string | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function audienceSummary(form: FormState, batches: Batch[]): string {
  if (form.audience_type === "all") return "All students in this institute";
  if (form.batch_ids.length === 0) return "No batches selected";
  const names = form.batch_ids
    .map((id) => batches.find((b) => b.id === id)?.name ?? id)
    .join(", ");
  return `Students in ${names}`;
}

export default function InstituteAnnouncements({ role }: { role: "institute_admin" | "teacher" }) {
  const [orgId, setOrgId] = useState("");
  const [view, setView] = useState<"list" | "compose" | "detail">("list");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // List state
  const [announcements, setAnnouncements] = useState<AnnSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "published">("all");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState<AnnSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");

  // Compose state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingPublished, setEditingPublished] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [availBatches, setAvailBatches] = useState<Batch[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Detail state
  const [detail, setDetail] = useState<AnnDetail | null>(null);

  const loadList = useCallback(async (oid: string, sf: string, pg: number) => {
    try {
      const r = await fetch(`${API}/${oid}/author/announcements?status=${sf}&page=${pg}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { announcements: AnnSummary[]; total: number; pages: number; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Could not load");
      setAnnouncements(data.announcements);
      setTotal(data.total);
      setTotalPages(data.pages);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load announcements"); }
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        const ws = data.memberships.find((m) => m.organization_type === "institute" && m.role === role);
        if (!ws) { setError("No membership found."); setLoading(false); return; }
        setOrgId(ws.organization_id);
        void loadList(ws.organization_id, "all", 1).finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!orgId) return;
    void loadList(orgId, statusFilter, page);
  }, [orgId, statusFilter, page, loadList]);

  async function loadBatches(oid: string) {
    try {
      const r = await fetch(`${API}/${oid}/author/batches`, { credentials: "include" });
      const data = await r.json() as { batches: Batch[] };
      setAvailBatches(data.batches ?? []);
    } catch {}
  }

  function openCompose() {
    setForm(emptyForm());
    setEditingId(null);
    setEditingPublished(false);
    setFormError("");
    setView("compose");
    void loadBatches(orgId);
  }

  async function openEdit(ann: AnnSummary) {
    setFormError("");
    setEditingId(ann.id);
    setEditingPublished(ann.status === "published");
    try {
      const r = await fetch(`${API}/${orgId}/author/announcements/${ann.id}`, { credentials: "include" });
      const data = await r.json() as { announcement: AnnDetail; batches: { batch_id: string; batch_name: string }[] };
      const a = data.announcement;
      setForm({
        title: a.title,
        message: a.message,
        audience_type: a.audience_type as "all" | "selected_batches",
        batch_ids: data.batches.map((b) => b.batch_id),
        is_important: a.is_important,
        notify_update: false,
      });
      setView("compose");
      void loadBatches(orgId);
    } catch { setFormError("Could not load announcement"); }
  }

  async function openDetail(ann: AnnSummary) {
    try {
      const r = await fetch(`${API}/${orgId}/author/announcements/${ann.id}`, { credentials: "include" });
      const data = await r.json() as { announcement: AnnDetail; batches: { batch_id: string; batch_name: string }[] };
      setDetail({ ...data.announcement, batches: data.batches });
      setView("detail");
    } catch { setActionError("Could not load announcement"); }
  }

  async function submitForm(action: "draft" | "publish") {
    if (!form.title.trim()) { setFormError("Title is required"); return; }
    if (!form.message.trim()) { setFormError("Message is required"); return; }
    if (form.audience_type === "selected_batches" && form.batch_ids.length === 0) {
      setFormError("Select at least one batch"); return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      if (editingId) {
        // Edit existing
        const patchR = await fetch(`${API}/${orgId}/author/announcements/${editingId}`, {
          method: "PATCH", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: form.title, message: form.message, is_important: form.is_important, notify_update: form.notify_update }),
        });
        const patchD = await patchR.json() as { success?: boolean; message?: string };
        if (!patchR.ok) throw new Error(patchD.message ?? "Save failed");

        // If was draft and want to publish
        if (!editingPublished && action === "publish") {
          const pubR = await fetch(`${API}/${orgId}/author/announcements/${editingId}/publish`, {
            method: "POST", credentials: "include",
          });
          if (!pubR.ok) throw new Error("Publish failed");
        }
      } else {
        // Create new
        const body = { ...form, publish: action === "publish" };
        const r = await fetch(`${API}/${orgId}/author/announcements`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const d = await r.json() as { success?: boolean; message?: string };
        if (!r.ok) throw new Error(d.message ?? "Save failed");
      }
      setView("list");
      void loadList(orgId, statusFilter, page);
    } catch (e) { setFormError(e instanceof Error ? e.message : "Save failed"); }
    finally { setSubmitting(false); }
  }

  async function doDelete(ann: AnnSummary) {
    setDeleting(true);
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/author/announcements/${ann.id}`, {
        method: "DELETE", credentials: "include",
      });
      const d = await r.json() as { success?: boolean; message?: string };
      if (!r.ok) throw new Error(d.message ?? "Delete failed");
      setConfirmDelete(null);
      void loadList(orgId, statusFilter, page);
    } catch (e) { setActionError(e instanceof Error ? e.message : "Delete failed"); }
    finally { setDeleting(false); }
  }

  async function publishFromDetail(ann: AnnDetail) {
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/author/announcements/${ann.id}/publish`, {
        method: "POST", credentials: "include",
      });
      if (!r.ok) throw new Error("Publish failed");
      setView("list");
      void loadList(orgId, statusFilter, page);
    } catch (e) { setActionError(e instanceof Error ? e.message : "Publish failed"); }
  }

  if (loading) return <div className={styles.main}><p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p></div>;
  if (error && !orgId) return <div className={styles.main}><p role="alert" style={{ color: "#b42336" }}>{error}</p></div>;

  // ── Compose view ────────────────────────────────────────────────────────────
  if (view === "compose") {
    return (
      <div className={styles.main} style={{ maxWidth: 720 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle}>← Back</button>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#173457" }}>
            {editingId ? "Edit Announcement" : "New Announcement"}
          </h1>
        </div>

        {formError && <p role="alert" style={alertStyle}>{formError}</p>}

        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "24px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Title */}
          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={labelStyle}>Title <span style={{ color: "#b42336" }}>*</span></span>
            <input
              style={inputStyle}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Announcement title"
              maxLength={200}
              disabled={submitting}
            />
          </label>

          {/* Message */}
          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={labelStyle}>Message <span style={{ color: "#b42336" }}>*</span></span>
            <textarea
              style={{ ...inputStyle, minHeight: 160, resize: "vertical", lineHeight: 1.6 }}
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              placeholder="Write your announcement here…"
              maxLength={10000}
              disabled={submitting}
            />
            <span style={{ fontSize: 11, color: "#8daac8", textAlign: "right" }}>{form.message.length} / 10000</span>
          </label>

          {/* Important */}
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={form.is_important}
              onChange={(e) => setForm((f) => ({ ...f, is_important: e.target.checked }))}
              disabled={submitting}
            />
            <span style={{ fontSize: 13, color: "#334e73", fontWeight: 500 }}>Mark as Important</span>
            <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef3c7", color: "#92400e" }}>Important</span>
          </label>

          {/* Audience — fixed after publish */}
          {!editingPublished ? (
            <div>
              <span style={labelStyle}>Audience <span style={{ color: "#b42336" }}>*</span></span>
              {role === "institute_admin" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="audience"
                      value="all"
                      checked={form.audience_type === "all"}
                      onChange={() => setForm((f) => ({ ...f, audience_type: "all", batch_ids: [] }))}
                      disabled={submitting}
                    />
                    <span style={{ fontSize: 13, color: "#334e73" }}>Entire institute</span>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="audience"
                      value="selected_batches"
                      checked={form.audience_type === "selected_batches"}
                      onChange={() => setForm((f) => ({ ...f, audience_type: "selected_batches" }))}
                      disabled={submitting}
                    />
                    <span style={{ fontSize: 13, color: "#334e73" }}>Selected batches</span>
                  </label>
                </div>
              ) : (
                <p style={{ fontSize: 13, color: "#687b93", margin: "0 0 8px" }}>Choose one or more of your assigned batches:</p>
              )}

              {(form.audience_type === "selected_batches" || role === "teacher") && (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, padding: "12px 16px", border: "1px solid #e8f0fb", borderRadius: 10, background: "#f8fafc", maxHeight: 220, overflowY: "auto" }}>
                  {availBatches.length === 0 && <p style={{ fontSize: 13, color: "#687b93", margin: 0 }}>No batches available</p>}
                  {availBatches.map((b) => (
                    <label key={b.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={form.batch_ids.includes(b.id)}
                        onChange={(e) => setForm((f) => ({
                          ...f,
                          audience_type: "selected_batches",
                          batch_ids: e.target.checked
                            ? [...f.batch_ids, b.id]
                            : f.batch_ids.filter((id) => id !== b.id),
                        }))}
                        disabled={submitting}
                      />
                      <span style={{ fontSize: 13, color: "#334e73" }}>
                        <strong>{b.name}</strong>
                        <span style={{ color: "#687b93", marginLeft: 6 }}>{b.course_name}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: "10px 14px", background: "#f8fafc", border: "1px solid #e8f0fb", borderRadius: 8, fontSize: 13, color: "#687b93" }}>
              Audience is fixed after publishing. You can update the title, message, and importance.
            </div>
          )}

          {/* Audience summary */}
          <div style={{ padding: "10px 14px", background: "#EEF4FF", borderRadius: 8, fontSize: 13, color: "#1D4ED8", fontWeight: 500 }}>
            Will be sent to: {audienceSummary(form, availBatches)}
          </div>

          {/* Notify about edit (published only) */}
          {editingPublished && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={form.notify_update}
                onChange={(e) => setForm((f) => ({ ...f, notify_update: e.target.checked }))}
                disabled={submitting}
              />
              <span style={{ fontSize: 13, color: "#334e73" }}>Notify students about this update</span>
            </label>
          )}

          {/* Footer buttons */}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 4, borderTop: "1px solid #f1f5f9" }}>
            <button type="button" onClick={() => setView("list")} style={ghostBtnStyle} disabled={submitting}>Cancel</button>
            {!editingPublished && (
              <button type="button" onClick={() => void submitForm("draft")} disabled={submitting} style={ghostBtnStyle}>
                {submitting ? "Saving…" : "Save Draft"}
              </button>
            )}
            <button type="button" onClick={() => void submitForm("publish")} disabled={submitting} style={primaryBtnStyle}>
              {submitting ? "Publishing…" : editingPublished ? "Save Changes" : "Publish"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Detail view ─────────────────────────────────────────────────────────────
  if (view === "detail" && detail) {
    const sc = STATUS_COLOR[detail.status];
    return (
      <div className={styles.main} style={{ maxWidth: 760 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle}>← Back</button>
          <span style={{ flex: 1 }} />
          {detail.status !== "removed" && (
            <button type="button" onClick={() => void openEdit(detail as unknown as AnnSummary)} style={{ ...ghostBtnStyle, fontSize: 13 }}>Edit</button>
          )}
          {detail.status === "draft" && (
            <button type="button" onClick={() => void publishFromDetail(detail)} style={primaryBtnStyle}>Publish</button>
          )}
          {detail.status !== "removed" && (
            <button type="button" onClick={() => setConfirmDelete(detail as unknown as AnnSummary)} style={dangerBtnStyle}>
              {detail.status === "draft" ? "Delete" : "Remove"}
            </button>
          )}
        </div>

        {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}

        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "24px 28px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
            <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.text }}>
              {detail.status.charAt(0).toUpperCase() + detail.status.slice(1)}
            </span>
            {detail.is_important && (
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef3c7", color: "#92400e" }}>Important</span>
            )}
            {detail.status === "published" && (
              <span style={{ fontSize: 12, color: "#687b93", marginLeft: "auto" }}>
                {detail.read_count} student{detail.read_count !== 1 ? "s" : ""} read this
              </span>
            )}
          </div>

          <h2 style={{ margin: "0 0 12px", fontSize: 20, fontWeight: 700, color: "#173457" }}>{detail.title}</h2>
          <p style={{ margin: "0 0 20px", fontSize: 13, color: "#687b93" }}>
            {detail.audience_type === "all"
              ? "Entire institute"
              : detail.batches.map((b) => b.batch_name).join(", ")}
            {detail.published_at && <> · Published {fmt(detail.published_at)}</>}
          </p>
          <div style={{ fontSize: 15, color: "#334e73", lineHeight: 1.75, whiteSpace: "pre-wrap", borderTop: "1px solid #f1f5f9", paddingTop: 16 }}>
            {detail.message}
          </div>
        </div>
      </div>
    );
  }

  // ── List view ───────────────────────────────────────────────────────────────
  return (
    <div className={styles.main} style={{ maxWidth: 1000 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>Announcements</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>
            {role === "institute_admin" ? "Publish notices to your institute or selected batches." : "Post notices to your assigned batches."}
          </p>
        </div>
        <button type="button" onClick={openCompose} style={primaryBtnStyle}>+ New Announcement</button>
      </div>

      {error && <p role="alert" style={alertStyle}>{error}</p>}
      {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}

      {/* Status tabs */}
      <div style={{ display: "flex", gap: 0, border: "1px solid #dce5f2", borderRadius: 8, overflow: "hidden", marginBottom: 20, width: "fit-content" }}>
        {(["all", "draft", "published"] as const).map((s) => (
          <button key={s} type="button"
            onClick={() => { setStatusFilter(s); setPage(1); }}
            style={{
              padding: "7px 16px", border: "none",
              background: statusFilter === s ? "#EEF4FF" : "#fff",
              color: statusFilter === s ? "#1D4ED8" : "#687b93",
              fontSize: 13, fontWeight: statusFilter === s ? 700 : 500, cursor: "pointer",
            }}>
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      {announcements.length === 0 ? (
        <div style={{ textAlign: "center", padding: "64px 24px", border: "1px dashed #dce5f2", borderRadius: 14, color: "#687b93" }}>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 12 }}>
            <path d="M3 11l19-9-9 19-2-8-8-2z" />
          </svg>
          <p style={{ fontSize: 15, fontWeight: 600, color: "#334e73", margin: "0 0 6px" }}>No announcements yet.</p>
          <p style={{ fontSize: 13, margin: 0 }}>Create your first announcement to notify students.</p>
          <button type="button" onClick={openCompose} style={{ ...primaryBtnStyle, marginTop: 20 }}>+ New Announcement</button>
        </div>
      ) : (
        <>
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #dce5f2", background: "#f8fafc" }}>
                  {["Title", "Audience", "Status", "Published", ""].map((h) => (
                    <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontWeight: 600, color: "#334e73", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {announcements.map((ann) => {
                  const sc = STATUS_COLOR[ann.status];
                  return (
                    <tr key={ann.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {ann.is_important && (
                            <span style={{ padding: "1px 6px", borderRadius: 999, fontSize: 10, fontWeight: 700, background: "#fef3c7", color: "#92400e", flexShrink: 0 }}>!</span>
                          )}
                          <span style={{ fontWeight: 600, color: "#173457" }}>{ann.title}</span>
                        </div>
                      </td>
                      <td style={{ padding: "12px 16px", color: "#687b93", fontSize: 12 }}>
                        {ann.audience_type === "all" ? "Entire institute" : (ann.batch_names ?? "Selected batches")}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.text }}>
                          {ann.status.charAt(0).toUpperCase() + ann.status.slice(1)}
                        </span>
                      </td>
                      <td style={{ padding: "12px 16px", color: "#687b93", whiteSpace: "nowrap", fontSize: 12 }}>
                        {ann.published_at ? fmt(ann.published_at) : "—"}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          <button type="button" onClick={() => void openDetail(ann)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>View</button>
                          {ann.status !== "removed" && (
                            <button type="button" onClick={() => void openEdit(ann)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>Edit</button>
                          )}
                          {ann.status !== "removed" && (
                            <button type="button" onClick={() => setConfirmDelete(ann)} style={{ ...dangerBtnStyle, padding: "5px 12px", fontSize: 12 }}>
                              {ann.status === "draft" ? "Delete" : "Remove"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20 }}>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} style={ghostBtnStyle}>Prev</button>
              <span style={{ lineHeight: "36px", fontSize: 13, color: "#687b93" }}>Page {page} of {totalPages}</span>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} style={ghostBtnStyle}>Next</button>
            </div>
          )}
        </>
      )}

      {/* Confirm delete dialog */}
      {confirmDelete && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,39,74,0.3)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 20 }}>
          <div style={{ background: "#fff", borderRadius: 14, padding: "28px 32px", maxWidth: 420, width: "100%", boxShadow: "0 16px 48px rgba(16,39,74,0.18)" }}>
            <h3 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 700, color: "#173457" }}>
              {confirmDelete.status === "draft" ? "Delete draft?" : "Remove announcement?"}
            </h3>
            <p style={{ margin: "0 0 20px", fontSize: 14, color: "#687b93" }}>
              {confirmDelete.status === "draft"
                ? "This draft will be permanently deleted."
                : "This announcement will be removed from the student feed. This cannot be undone."}
            </p>
            {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => { setConfirmDelete(null); setActionError(""); }} style={ghostBtnStyle} disabled={deleting}>Cancel</button>
              <button type="button" onClick={() => void doDelete(confirmDelete)} disabled={deleting} style={dangerBtnStyle}>
                {deleting ? "Removing…" : confirmDelete.status === "draft" ? "Delete" : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
