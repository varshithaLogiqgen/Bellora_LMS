"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-placements`;

type OppType = "internal_drive" | "job" | "internship";
type OppStatus = "draft" | "published" | "closed" | "archived";
type RegStatus = "registered" | "shortlisted" | "interview_scheduled" | "selected" | "not_selected";

interface Opportunity {
  id: string;
  opportunity_type: OppType;
  status: OppStatus;
  company_name: string;
  job_title: string;
  audience_type: string;
  deadline_at: string | null;
  published_at: string | null;
  created_at: string;
  registration_count: string;
}

interface OppDetail extends Opportunity {
  description: string;
  responsibilities: string | null;
  required_qualifications: string | null;
  required_skills: string[];
  experience_requirements: string | null;
  salary_package: string | null;
  location: string | null;
  work_mode: string | null;
  employment_type: string | null;
  additional_eligibility: string | null;
  drive_date_at: string | null;
  venue: string | null;
  selection_rounds: string | null;
  coordinator_contact: string | null;
  external_url: string | null;
  internship_duration: string | null;
  creator_name: string;
}

interface Registration {
  id: string;
  status: RegStatus;
  registered_at: string;
  updated_at: string;
  student_name: string;
  student_email: string;
  student_membership_id: string;
}

interface Batch { id: string; name: string; course_name: string; }

interface FormState {
  opportunity_type: OppType;
  company_name: string;
  job_title: string;
  description: string;
  responsibilities: string;
  required_qualifications: string;
  skills_input: string;
  experience_requirements: string;
  salary_package: string;
  location: string;
  work_mode: string;
  employment_type: string;
  audience_type: string;
  additional_eligibility: string;
  deadline_at: string;
  drive_date_at: string;
  venue: string;
  selection_rounds: string;
  coordinator_contact: string;
  external_url: string;
  internship_duration: string;
  target_batch_ids: string[];
}

function emptyForm(type: OppType = "internal_drive"): FormState {
  return {
    opportunity_type: type,
    company_name: "", job_title: "", description: "", responsibilities: "",
    required_qualifications: "", skills_input: "", experience_requirements: "",
    salary_package: "", location: "", work_mode: "", employment_type: "",
    audience_type: "all", additional_eligibility: "", deadline_at: "",
    drive_date_at: "", venue: "", selection_rounds: "", coordinator_contact: "",
    external_url: "", internship_duration: "", target_batch_ids: [],
  };
}

const TYPE_LABEL: Record<OppType, string> = {
  internal_drive: "Internal Drive",
  job: "External Job",
  internship: "External Internship",
};

const STATUS_LABEL: Record<OppStatus, string> = {
  draft: "Draft", published: "Published", closed: "Closed", archived: "Archived",
};

const STATUS_COLOR: Record<OppStatus, { bg: string; text: string }> = {
  draft:     { bg: "#f1f5f9", text: "#475569" },
  published: { bg: "#d1fae5", text: "#064e3b" },
  closed:    { bg: "#fef3c7", text: "#92400e" },
  archived:  { bg: "#e2e8f0", text: "#334155" },
};

const REG_STATUS_LABEL: Record<RegStatus, string> = {
  registered: "Registered",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview Scheduled",
  selected: "Selected",
  not_selected: "Not Selected",
};

const REG_STATUS_COLOR: Record<RegStatus, { bg: string; text: string }> = {
  registered:         { bg: "#dbeafe", text: "#1e3a8a" },
  shortlisted:        { bg: "#ede9fe", text: "#5b21b6" },
  interview_scheduled:{ bg: "#fef3c7", text: "#92400e" },
  selected:           { bg: "#d1fae5", text: "#064e3b" },
  not_selected:       { bg: "#fee2e2", text: "#7f1d1d" },
};

function fmt(ts: string | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtDate(ts: string | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function InstitutePlacements() {
  const [orgId, setOrgId] = useState("");
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Form state
  const [view, setView] = useState<"list" | "form" | "detail" | "imports">("list");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [availBatches, setAvailBatches] = useState<Batch[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Detail state
  const [detail, setDetail] = useState<OppDetail | null>(null);
  const [detailTargetBatches, setDetailTargetBatches] = useState<{ batch_id: string; batch_name: string; course_name: string }[]>([]);
  const [detailTab, setDetailTab] = useState<"info" | "registrations">("info");
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [regLoading, setRegLoading] = useState(false);
  const [regPage, setRegPage] = useState(1);
  const [regTotal, setRegTotal] = useState(0);
  const [regTotalPages, setRegTotalPages] = useState(1);
  const [updatingReg, setUpdatingReg] = useState<string | null>(null);
  const [regStatusModal, setRegStatusModal] = useState<{ id: string; current: RegStatus } | null>(null);
  const [newStatus, setNewStatus] = useState<RegStatus>("shortlisted");
  const [statusReason, setStatusReason] = useState("");
  const [actionError, setActionError] = useState("");

  // Import config state
  const [importCfg, setImportCfg] = useState<{
    provider: string | null; enabled: boolean; auto_publish: boolean;
    keywords: string[]; locations: string[]; experience_levels: string[];
    sync_types: string[]; sync_interval_minutes: number;
    last_sync_started_at: string | null; last_sync_succeeded_at: string | null; next_sync_at: string | null;
  } | null>(null);
  const [importCfgLoading, setImportCfgLoading] = useState(false);
  const [importCfgError, setImportCfgError] = useState("");
  const [importCfgSaving, setImportCfgSaving] = useState(false);
  const [importKeywordsInput, setImportKeywordsInput] = useState("");
  const [importLocationsInput, setImportLocationsInput] = useState("");
  const [syncNowLoading, setSyncNowLoading] = useState(false);
  const [syncNowMsg, setSyncNowMsg] = useState("");
  const [syncHistory, setSyncHistory] = useState<{
    id: string; provider: string | null; started_at: string; finished_at: string | null;
    status: string; triggered_by: string; fetched: number; imported: number;
    updated_count: number; skipped: number; failed_count: number; error_message: string | null;
  }[]>([]);
  const [syncHistoryLoading, setSyncHistoryLoading] = useState(false);
  const [reviewListings, setReviewListings] = useState<{
    id: string; opportunity_type: string; company_name: string; job_title: string;
    description: string; location: string | null; external_url: string | null;
    import_source: string; import_first_seen_at: string;
  }[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewAction, setReviewAction] = useState<string | null>(null);

  const orgIdRef = { current: "" };

  const loadList = useCallback(async (oid: string, sf: string, tf: string, pg: number) => {
    try {
      const r = await fetch(
        `${API}/${oid}/admin/opportunities?status=${sf}&type=${tf}&page=${pg}`,
        { credentials: "include", cache: "no-store" },
      );
      const data = await r.json() as { opportunities: Opportunity[]; total: number; pages: number };
      if (!r.ok) throw new Error((data as { message?: string }).message ?? "Could not load");
      setOpportunities(data.opportunities);
      setTotal(data.total);
      setTotalPages(data.pages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load opportunities");
    }
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        const ws = data.memberships.find(
          (m) => m.organization_type === "institute" && m.role === "institute_admin",
        );
        if (!ws) { setError("No admin membership found."); setLoading(false); return; }
        orgIdRef.current = ws.organization_id;
        setOrgId(ws.organization_id);
        void loadList(ws.organization_id, "all", "all", 1).finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reload = useCallback(() => {
    if (!orgId) return;
    void loadList(orgId, statusFilter, typeFilter, page);
  }, [orgId, statusFilter, typeFilter, page, loadList]);

  useEffect(() => { reload(); }, [reload]);

  async function loadImportConfig(oid: string) {
    setImportCfgLoading(true);
    setImportCfgError("");
    try {
      const r = await fetch(`${API}/${oid}/admin/import-config`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { config: typeof importCfg };
      if (!r.ok) throw new Error((data as { message?: string }).message ?? "Failed");
      setImportCfg(data.config);
      if (data.config) {
        setImportKeywordsInput((data.config.keywords ?? []).join(", "));
        setImportLocationsInput((data.config.locations ?? []).join(", "));
      }
    } catch (e) { setImportCfgError(e instanceof Error ? e.message : "Could not load config"); }
    finally { setImportCfgLoading(false); }
  }

  async function loadSyncHistory(oid: string) {
    setSyncHistoryLoading(true);
    try {
      const r = await fetch(`${API}/${oid}/admin/import-config/sync-history`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { runs: typeof syncHistory };
      if (r.ok) setSyncHistory(data.runs ?? []);
    } catch {}
    finally { setSyncHistoryLoading(false); }
  }

  async function loadReviewQueue(oid: string, pg = 1) {
    setReviewLoading(true);
    try {
      const r = await fetch(`${API}/${oid}/admin/import-review?page=${pg}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { listings: typeof reviewListings; total: number };
      if (r.ok) { setReviewListings(data.listings ?? []); setReviewTotal(data.total); }
    } catch {}
    finally { setReviewLoading(false); }
  }

  function openImports() {
    setView("imports");
    void loadImportConfig(orgId);
    void loadSyncHistory(orgId);
    void loadReviewQueue(orgId, 1);
  }

  async function saveImportConfig(patch: Record<string, unknown>) {
    setImportCfgSaving(true);
    setImportCfgError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/import-config`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await r.json() as { config: typeof importCfg; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Save failed");
      setImportCfg(data.config);
    } catch (e) { setImportCfgError(e instanceof Error ? e.message : "Save failed"); }
    finally { setImportCfgSaving(false); }
  }

  async function triggerSyncNow() {
    setSyncNowLoading(true);
    setSyncNowMsg("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/import-config/sync-now`, {
        method: "POST", credentials: "include",
      });
      const data = await r.json() as { success?: boolean; message?: string; runId?: string };
      if (!r.ok) throw new Error(data.message ?? "Failed");
      setSyncNowMsg("Sync started. Results will appear in history shortly.");
      setTimeout(() => void loadSyncHistory(orgId), 3000);
    } catch (e) { setSyncNowMsg(e instanceof Error ? e.message : "Sync failed"); }
    finally { setSyncNowLoading(false); }
  }

  async function reviewAction_do(placementId: string, action: "approve" | "hide") {
    setReviewAction(placementId + action);
    try {
      const r = await fetch(`${API}/${orgId}/admin/import-review/${placementId}/${action}`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (r.ok) void loadReviewQueue(orgId, reviewPage);
    } catch {}
    finally { setReviewAction(null); }
  }

  async function loadBatches(oid: string) {
    try {
      const r = await fetch(`${API}/${oid}/admin/batches`, { credentials: "include" });
      const data = await r.json() as { batches: Batch[] };
      setAvailBatches(data.batches ?? []);
    } catch {}
  }

  function openCreate(type?: OppType) {
    setForm(emptyForm(type));
    setEditingId(null);
    setFormError("");
    setView("form");
    void loadBatches(orgId);
  }

  async function openEdit(opp: Opportunity) {
    setFormError("");
    setEditingId(opp.id);
    try {
      const r = await fetch(`${API}/${orgId}/admin/opportunities/${opp.id}`, { credentials: "include" });
      const data = await r.json() as { opportunity: OppDetail; target_batches: { batch_id: string }[] };
      const o = data.opportunity;
      setForm({
        opportunity_type: o.opportunity_type,
        company_name: o.company_name, job_title: o.job_title,
        description: o.description, responsibilities: o.responsibilities ?? "",
        required_qualifications: o.required_qualifications ?? "",
        skills_input: (o.required_skills ?? []).join(", "),
        experience_requirements: o.experience_requirements ?? "",
        salary_package: o.salary_package ?? "", location: o.location ?? "",
        work_mode: o.work_mode ?? "", employment_type: o.employment_type ?? "",
        audience_type: o.audience_type, additional_eligibility: o.additional_eligibility ?? "",
        deadline_at: isoToLocalInput(o.deadline_at),
        drive_date_at: isoToLocalInput(o.drive_date_at),
        venue: o.venue ?? "", selection_rounds: o.selection_rounds ?? "",
        coordinator_contact: o.coordinator_contact ?? "",
        external_url: o.external_url ?? "", internship_duration: o.internship_duration ?? "",
        target_batch_ids: data.target_batches.map((b) => b.batch_id),
      });
      setView("form");
      void loadBatches(orgId);
    } catch { setError("Could not load opportunity details"); }
  }

  async function openDetail(opp: Opportunity) {
    setDetailTab("info");
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/opportunities/${opp.id}`, { credentials: "include" });
      const data = await r.json() as { opportunity: OppDetail; target_batches: { batch_id: string; batch_name: string; course_name: string }[] };
      setDetail(data.opportunity);
      setDetailTargetBatches(data.target_batches);
      setView("detail");
    } catch { setError("Could not load details"); }
  }

  async function loadRegistrations(placementId: string, pg = 1) {
    setRegLoading(true);
    try {
      const r = await fetch(`${API}/${orgId}/admin/opportunities/${placementId}/registrations?page=${pg}`, { credentials: "include" });
      const data = await r.json() as { registrations: Registration[]; total: number; pages: number };
      setRegistrations(data.registrations);
      setRegTotal(data.total);
      setRegTotalPages(data.pages);
      setRegPage(pg);
    } catch {}
    finally { setRegLoading(false); }
  }

  function setF(key: keyof FormState, val: string | string[]) {
    setForm((prev) => ({ ...prev, [key]: val }));
  }

  function toggleBatch(batchId: string) {
    setForm((prev) => ({
      ...prev,
      target_batch_ids: prev.target_batch_ids.includes(batchId)
        ? prev.target_batch_ids.filter((b) => b !== batchId)
        : [...prev.target_batch_ids, batchId],
    }));
  }

  async function submitForm(action: "draft" | "publish") {
    setFormError("");
    if (!form.company_name.trim()) { setFormError("Company name is required"); return; }
    if (!form.job_title.trim()) { setFormError("Job title is required"); return; }
    if (action === "publish" && (form.opportunity_type === "job" || form.opportunity_type === "internship") && !form.external_url.trim()) {
      setFormError("External URL is required before publishing"); return;
    }

    const body = {
      opportunity_type: form.opportunity_type,
      company_name: form.company_name, job_title: form.job_title,
      description: form.description, responsibilities: form.responsibilities || null,
      required_qualifications: form.required_qualifications || null,
      required_skills: form.skills_input.split(",").map((s) => s.trim()).filter(Boolean),
      experience_requirements: form.experience_requirements || null,
      salary_package: form.salary_package || null, location: form.location || null,
      work_mode: form.work_mode || null, employment_type: form.employment_type || null,
      audience_type: form.audience_type,
      additional_eligibility: form.additional_eligibility || null,
      deadline_at: form.deadline_at ? new Date(form.deadline_at).toISOString() : null,
      drive_date_at: form.drive_date_at ? new Date(form.drive_date_at).toISOString() : null,
      venue: form.venue || null, selection_rounds: form.selection_rounds || null,
      coordinator_contact: form.coordinator_contact || null,
      external_url: form.external_url || null,
      internship_duration: form.internship_duration || null,
      target_batch_ids: form.audience_type === "selected_batches" ? form.target_batch_ids : [],
    };

    setSubmitting(true);
    try {
      let placementId = editingId;
      if (editingId) {
        const r = await fetch(`${API}/${orgId}/admin/opportunities/${editingId}`, {
          method: "PATCH", credentials: "include",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        const d = await r.json() as { success: boolean; message?: string };
        if (!r.ok) { setFormError(d.message ?? "Could not save"); return; }
      } else {
        const r = await fetch(`${API}/${orgId}/admin/opportunities`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        const d = await r.json() as { success: boolean; id: string; message?: string };
        if (!r.ok) { setFormError(d.message ?? "Could not create"); return; }
        placementId = d.id;
      }

      if (action === "publish" && placementId) {
        const r = await fetch(`${API}/${orgId}/admin/opportunities/${placementId}/publish`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}",
        });
        const d = await r.json() as { success: boolean; message?: string };
        if (!r.ok) { setFormError(d.message ?? "Saved but could not publish"); return; }
      }

      setView("list");
      reload();
    } catch { setFormError("Could not save. Try again."); }
    finally { setSubmitting(false); }
  }

  async function doAction(opp: Opportunity, action: "publish" | "close" | "archive") {
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/opportunities/${opp.id}/${action}`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const d = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(d.message ?? `Could not ${action}`); return; }
      reload();
      if (view === "detail" && detail?.id === opp.id) {
        setDetail((prev) => prev ? { ...prev, status: action === "publish" ? "published" : action === "close" ? "closed" : "archived" } : prev);
      }
    } catch { setActionError(`Could not ${action}. Try again.`); }
  }

  async function updateRegStatus() {
    if (!regStatusModal || !detail) return;
    setUpdatingReg(regStatusModal.id);
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/admin/registrations/${regStatusModal.id}`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus, reason: statusReason || null }),
      });
      const d = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(d.message ?? "Could not update status"); return; }
      setRegStatusModal(null);
      setStatusReason("");
      void loadRegistrations(detail.id, regPage);
    } catch { setActionError("Could not update status"); }
    finally { setUpdatingReg(null); }
  }

  async function exportCSV(opp: Opportunity) {
    try {
      const r = await fetch(`${API}/${orgId}/admin/opportunities/${opp.id}/export`, { credentials: "include" });
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `registrations-${opp.company_name}-${opp.job_title}.csv`;
      a.click(); URL.revokeObjectURL(url);
    } catch { setActionError("Export failed"); }
  }

  if (loading) {
    return <div className={styles.main}><p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p></div>;
  }
  if (error && !orgId) {
    return <div className={styles.main}><p role="alert" style={{ color: "#b42336" }}>{error}</p></div>;
  }

  // ── Form view ──────────────────────────────────────────────────────────────
  if (view === "form") {
    const isExternal = form.opportunity_type === "job" || form.opportunity_type === "internship";
    const isInternship = form.opportunity_type === "internship";
    return (
      <div className={styles.main} style={{ maxWidth: 760 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle}>← Back</button>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#173457" }}>
            {editingId ? "Edit Opportunity" : "New Opportunity"}
          </h1>
        </div>

        {formError && <p role="alert" style={alertStyle}>{formError}</p>}

        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "24px 28px", display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Type selector — only on create */}
          {!editingId && (
            <div>
              <div style={labelStyle}>Opportunity Type *</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {(["internal_drive", "job", "internship"] as OppType[]).map((t) => (
                  <button
                    key={t} type="button"
                    onClick={() => setF("opportunity_type", t)}
                    style={{
                      padding: "9px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                      border: form.opportunity_type === t ? "2px solid #1D4ED8" : "2px solid #dce5f2",
                      background: form.opportunity_type === t ? "#EEF4FF" : "#fff",
                      color: form.opportunity_type === t ? "#1D4ED8" : "#475569",
                      cursor: "pointer",
                    }}
                  >{TYPE_LABEL[t]}</button>
                ))}
              </div>
            </div>
          )}

          <Row label="Company Name *">
            <input style={inputStyle} value={form.company_name} onChange={(e) => setF("company_name", e.target.value)} maxLength={200} placeholder="e.g. Acme Corp" />
          </Row>
          <Row label="Job / Role Title *">
            <input style={inputStyle} value={form.job_title} onChange={(e) => setF("job_title", e.target.value)} maxLength={200} placeholder="e.g. Software Engineer" />
          </Row>

          {isExternal && (
            <Row label={`External Application URL${!editingId || form.opportunity_type !== "internal_drive" ? " *" : ""}`}>
              <input style={inputStyle} type="url" value={form.external_url} onChange={(e) => setF("external_url", e.target.value)} maxLength={2000} placeholder="https://company.com/careers/..." />
              <div style={{ fontSize: 11, color: "#687b93", marginTop: 3 }}>
                Students will be redirected to this URL to apply. Required before publishing.
              </div>
            </Row>
          )}

          {isInternship && (
            <Row label="Internship Duration">
              <input style={inputStyle} value={form.internship_duration} onChange={(e) => setF("internship_duration", e.target.value)} maxLength={200} placeholder="e.g. 3 months" />
            </Row>
          )}

          <Row label="Description">
            <textarea style={{ ...inputStyle, resize: "vertical", minHeight: 90 }} value={form.description} onChange={(e) => setF("description", e.target.value)} maxLength={10000} placeholder="Role overview and company description…" rows={4} />
          </Row>
          <Row label="Responsibilities">
            <textarea style={{ ...inputStyle, resize: "vertical" }} value={form.responsibilities} onChange={(e) => setF("responsibilities", e.target.value)} maxLength={5000} placeholder="Key responsibilities…" rows={3} />
          </Row>
          <Row label="Required Qualifications">
            <textarea style={{ ...inputStyle, resize: "vertical" }} value={form.required_qualifications} onChange={(e) => setF("required_qualifications", e.target.value)} maxLength={5000} placeholder="Education, certifications…" rows={3} />
          </Row>
          <Row label="Required Skills">
            <input style={inputStyle} value={form.skills_input} onChange={(e) => setF("skills_input", e.target.value)} placeholder="e.g. JavaScript, Node.js, SQL (comma-separated)" />
          </Row>
          <Row label="Experience Requirements">
            <input style={inputStyle} value={form.experience_requirements} onChange={(e) => setF("experience_requirements", e.target.value)} maxLength={1000} placeholder="e.g. 1-3 years of relevant experience" />
          </Row>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <Row label="Location">
              <input style={inputStyle} value={form.location} onChange={(e) => setF("location", e.target.value)} maxLength={300} placeholder="e.g. Mumbai, MH" />
            </Row>
            <Row label="Work Mode">
              <select style={inputStyle} value={form.work_mode} onChange={(e) => setF("work_mode", e.target.value)}>
                <option value="">— Select —</option>
                <option value="onsite">Onsite</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
              </select>
            </Row>
          </div>

          {!form.opportunity_type.includes("drive") && (
            <Row label="Employment Type">
              <select style={inputStyle} value={form.employment_type} onChange={(e) => setF("employment_type", e.target.value)}>
                <option value="">— Select —</option>
                <option value="full_time">Full Time</option>
                <option value="part_time">Part Time</option>
                <option value="contract">Contract</option>
                <option value="freelance">Freelance</option>
                <option value="other">Other</option>
              </select>
            </Row>
          )}

          <Row label="Salary / Package (optional)">
            <input style={inputStyle} value={form.salary_package} onChange={(e) => setF("salary_package", e.target.value)} maxLength={200} placeholder="e.g. ₹8–12 LPA or ₹20,000/month stipend" />
          </Row>

          {/* Internal drive specific */}
          {form.opportunity_type === "internal_drive" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <Row label="Registration Deadline">
                  <input style={inputStyle} type="datetime-local" value={form.deadline_at} onChange={(e) => setF("deadline_at", e.target.value)} />
                  <div style={{ fontSize: 11, color: "#687b93", marginTop: 3 }}>Your local time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}</div>
                </Row>
                <Row label="Drive Date &amp; Time">
                  <input style={inputStyle} type="datetime-local" value={form.drive_date_at} onChange={(e) => setF("drive_date_at", e.target.value)} />
                </Row>
              </div>
              <Row label="Venue / Meeting Link">
                <input style={inputStyle} value={form.venue} onChange={(e) => setF("venue", e.target.value)} maxLength={1000} placeholder="Seminar Hall B or https://meet.google.com/..." />
              </Row>
              <Row label="Selection Rounds">
                <textarea style={{ ...inputStyle, resize: "vertical" }} value={form.selection_rounds} onChange={(e) => setF("selection_rounds", e.target.value)} maxLength={2000} placeholder="e.g. Round 1: Aptitude Test, Round 2: Technical Interview…" rows={3} />
              </Row>
              <Row label="Placement Coordinator Contact">
                <input style={inputStyle} value={form.coordinator_contact} onChange={(e) => setF("coordinator_contact", e.target.value)} maxLength={500} placeholder="Name, email, phone" />
              </Row>
            </>
          )}

          {/* External deadline */}
          {isExternal && (
            <Row label="Application Deadline">
              <input style={inputStyle} type="datetime-local" value={form.deadline_at} onChange={(e) => setF("deadline_at", e.target.value)} />
              <div style={{ fontSize: 11, color: "#687b93", marginTop: 3 }}>Your local time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}</div>
            </Row>
          )}

          {/* Audience */}
          <div>
            <div style={labelStyle}>Eligible Audience</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {(["all", "selected_batches"] as const).map((a) => (
                <button key={a} type="button"
                  onClick={() => setF("audience_type", a)}
                  style={{
                    padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                    border: form.audience_type === a ? "2px solid #1D4ED8" : "2px solid #dce5f2",
                    background: form.audience_type === a ? "#EEF4FF" : "#fff",
                    color: form.audience_type === a ? "#1D4ED8" : "#475569", cursor: "pointer",
                  }}>
                  {a === "all" ? "All Institute Students" : "Selected Batches"}
                </button>
              ))}
            </div>
            {form.audience_type === "selected_batches" && (
              <div style={{ marginTop: 12, padding: "14px 16px", background: "#f8fafc", border: "1px solid #dce5f2", borderRadius: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#334e73", marginBottom: 8 }}>Select batches:</div>
                {availBatches.length === 0
                  ? <div style={{ fontSize: 13, color: "#687b93" }}>No batches available.</div>
                  : availBatches.map((b) => (
                    <label key={b.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, fontSize: 13, color: "#334e73", cursor: "pointer" }}>
                      <input type="checkbox" checked={form.target_batch_ids.includes(b.id)} onChange={() => toggleBatch(b.id)} />
                      {b.course_name} — {b.name}
                    </label>
                  ))
                }
              </div>
            )}
          </div>

          <Row label="Additional Eligibility Requirements">
            <textarea style={{ ...inputStyle, resize: "vertical" }} value={form.additional_eligibility} onChange={(e) => setF("additional_eligibility", e.target.value)} maxLength={2000} placeholder="Any specific criteria students should check before registering…" rows={2} />
          </Row>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle} disabled={submitting}>Cancel</button>
          <button type="button" onClick={() => void submitForm("draft")} disabled={submitting} style={{ ...ghostBtnStyle, color: "#334e73" }}>
            {submitting ? "Saving…" : "Save as Draft"}
          </button>
          <button type="button" onClick={() => void submitForm("publish")} disabled={submitting} style={{ ...primaryBtnStyle, flex: 1 }}>
            {submitting ? "Publishing…" : editingId ? "Save & Publish" : "Publish Opportunity"}
          </button>
        </div>
      </div>
    );
  }

  // ── Detail view ────────────────────────────────────────────────────────────
  if (view === "detail" && detail) {
    const isInternal = detail.opportunity_type === "internal_drive";
    const typeBadge = isInternal
      ? { bg: "#dbeafe", text: "#1e3a8a", label: "Internal Drive" }
      : { bg: "#fef3c7", text: "#92400e", label: "External Opportunity" };
    const sc = STATUS_COLOR[detail.status];

    return (
      <div className={styles.main} style={{ maxWidth: 820 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle}>← Back</button>
          <span style={{ flex: 1 }} />
          {detail.status !== "archived" && detail.status !== "published" && (
            <button type="button" onClick={() => void openEdit(detail as unknown as Opportunity)} style={{ ...ghostBtnStyle, fontSize: 13 }}>Edit</button>
          )}
          {detail.status === "draft" && (
            <button type="button" onClick={() => void doAction(detail as unknown as Opportunity, "publish")} style={{ ...primaryBtnStyle, fontSize: 13 }}>Publish</button>
          )}
          {detail.status === "published" && (
            <button type="button" onClick={() => void doAction(detail as unknown as Opportunity, "close")} style={{ ...dangerBtnStyle, fontSize: 13 }}>Close</button>
          )}
          {detail.status !== "archived" && (
            <button type="button" onClick={() => void doAction(detail as unknown as Opportunity, "archive")} style={{ ...ghostBtnStyle, fontSize: 13, color: "#64748b" }}>Archive</button>
          )}
          {isInternal && (
            <button type="button" onClick={() => void exportCSV(detail as unknown as Opportunity)} style={{ ...ghostBtnStyle, fontSize: 13 }}>Export CSV</button>
          )}
        </div>

        {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}

        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, overflow: "hidden" }}>
          <div style={{ padding: "24px 28px", borderBottom: "1px solid #f1f5f9" }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: typeBadge.bg, color: typeBadge.text }}>{typeBadge.label}</span>
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.text }}>{STATUS_LABEL[detail.status]}</span>
            </div>
            <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700, color: "#173457" }}>{detail.job_title}</h2>
            <div style={{ fontSize: 15, color: "#687b93" }}>{detail.company_name}</div>
            {(detail.location || detail.work_mode) && (
              <div style={{ fontSize: 13, color: "#687b93", marginTop: 6 }}>
                {[detail.location, detail.work_mode ? workModeLabel(detail.work_mode) : null].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>

          {/* Tabs */}
          <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #dce5f2", paddingLeft: 28 }}>
            {([
              { key: "info", label: "Details" },
              ...(isInternal ? [{ key: "registrations", label: `Registrations (${detail.registration_count ?? 0})` }] : []),
            ] as { key: "info" | "registrations"; label: string }[]).map((t) => (
              <button key={t.key} type="button"
                onClick={() => {
                  setDetailTab(t.key);
                  if (t.key === "registrations" && detail) void loadRegistrations(detail.id, 1);
                }}
                style={{
                  padding: "12px 20px", border: "none", background: "transparent",
                  fontSize: 13, fontWeight: detailTab === t.key ? 700 : 500,
                  color: detailTab === t.key ? "#1D4ED8" : "#687b93",
                  borderBottom: detailTab === t.key ? "2px solid #1D4ED8" : "2px solid transparent",
                  cursor: "pointer",
                }}>{t.label}</button>
            ))}
          </div>

          <div style={{ padding: "24px 28px" }}>
            {detailTab === "info" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {detail.description && <InfoSection title="Description" text={detail.description} />}
                {detail.responsibilities && <InfoSection title="Responsibilities" text={detail.responsibilities} />}
                {detail.required_qualifications && <InfoSection title="Required Qualifications" text={detail.required_qualifications} />}
                {detail.required_skills.length > 0 && (
                  <div>
                    <div style={detailLabelStyle}>Required Skills</div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                      {detail.required_skills.map((s) => (
                        <span key={s} style={{ padding: "3px 10px", background: "#EEF4FF", color: "#1D4ED8", borderRadius: 999, fontSize: 12, fontWeight: 500 }}>{s}</span>
                      ))}
                    </div>
                  </div>
                )}
                {detail.experience_requirements && <InfoSection title="Experience" text={detail.experience_requirements} />}
                {detail.salary_package && <InfoSection title="Salary / Package" text={detail.salary_package} />}
                {detail.additional_eligibility && <InfoSection title="Additional Eligibility" text={detail.additional_eligibility} />}
                {detail.deadline_at && <InfoSection title="Registration / Application Deadline" text={fmt(detail.deadline_at)} />}
                {detail.drive_date_at && <InfoSection title="Drive Date & Time" text={fmt(detail.drive_date_at)} />}
                {detail.venue && <InfoSection title="Venue / Meeting Link" text={detail.venue} />}
                {detail.selection_rounds && <InfoSection title="Selection Rounds" text={detail.selection_rounds} />}
                {detail.coordinator_contact && <InfoSection title="Coordinator Contact" text={detail.coordinator_contact} />}
                {detail.external_url && (
                  <div>
                    <div style={detailLabelStyle}>External Application URL</div>
                    <a href={detail.external_url} target="_blank" rel="noopener noreferrer" style={{ color: "#1D4ED8", fontSize: 13, wordBreak: "break-all" }}>{detail.external_url}</a>
                  </div>
                )}
                {detail.internship_duration && <InfoSection title="Internship Duration" text={detail.internship_duration} />}
                {detailTargetBatches.length > 0 && (
                  <div>
                    <div style={detailLabelStyle}>Target Batches</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                      {detailTargetBatches.map((b) => (
                        <span key={b.batch_id} style={{ fontSize: 13, color: "#334e73" }}>{b.course_name} — {b.batch_name}</span>
                      ))}
                    </div>
                  </div>
                )}
                <InfoSection title="Created by" text={detail.creator_name} />
                <InfoSection title="Created" text={fmtDate(detail.created_at)} />
                {detail.published_at && <InfoSection title="Published" text={fmtDate(detail.published_at)} />}
              </div>
            )}

            {detailTab === "registrations" && (
              <div>
                {regLoading && <p style={{ color: "#687b93" }}>Loading registrations…</p>}
                {!regLoading && registrations.length === 0 && (
                  <div style={{ textAlign: "center", padding: "32px 0", color: "#687b93" }}>No registrations yet.</div>
                )}
                {!regLoading && registrations.length > 0 && (
                  <>
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid #dce5f2" }}>
                            {["Student", "Email", "Status", "Registered", "Actions"].map((h) => (
                              <th key={h} style={{ padding: "8px 12px", textAlign: "left", fontWeight: 600, color: "#334e73", whiteSpace: "nowrap" }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {registrations.map((reg) => {
                            const rc = REG_STATUS_COLOR[reg.status];
                            return (
                              <tr key={reg.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                                <td style={{ padding: "10px 12px", color: "#173457", fontWeight: 500 }}>{reg.student_name}</td>
                                <td style={{ padding: "10px 12px", color: "#687b93" }}>{reg.student_email}</td>
                                <td style={{ padding: "10px 12px" }}>
                                  <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: rc.bg, color: rc.text }}>{REG_STATUS_LABEL[reg.status]}</span>
                                </td>
                                <td style={{ padding: "10px 12px", color: "#687b93", whiteSpace: "nowrap" }}>{fmtDate(reg.registered_at)}</td>
                                <td style={{ padding: "10px 12px" }}>
                                  <button type="button"
                                    onClick={() => { setRegStatusModal({ id: reg.id, current: reg.status }); setNewStatus("shortlisted"); setStatusReason(""); setActionError(""); }}
                                    style={{ padding: "5px 12px", background: "#EEF4FF", color: "#1D4ED8", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                                    disabled={updatingReg === reg.id}
                                  >Update Status</button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {regTotalPages > 1 && (
                      <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 16 }}>
                        <button type="button" disabled={regPage <= 1} onClick={() => void loadRegistrations(detail.id, regPage - 1)} style={ghostBtnStyle}>Prev</button>
                        <span style={{ lineHeight: "36px", fontSize: 13, color: "#687b93" }}>Page {regPage} of {regTotalPages} · {regTotal} total</span>
                        <button type="button" disabled={regPage >= regTotalPages} onClick={() => void loadRegistrations(detail.id, regPage + 1)} style={ghostBtnStyle}>Next</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Status update modal */}
        {regStatusModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(16,39,74,0.45)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div style={{ background: "#fff", borderRadius: 14, padding: "24px 24px 20px", width: "100%", maxWidth: 400, boxShadow: "0 24px 64px rgba(16,39,74,0.22)" }}>
              <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700, color: "#173457" }}>Update Selection Status</h3>
              {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73", marginBottom: 14 }}>
                New Status
                <select style={inputStyle} value={newStatus} onChange={(e) => setNewStatus(e.target.value as RegStatus)}>
                  {(["shortlisted", "interview_scheduled", "selected", "not_selected"] as RegStatus[]).map((s) => (
                    <option key={s} value={s}>{REG_STATUS_LABEL[s]}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#334e73", marginBottom: 20 }}>
                Reason (optional)
                <input style={inputStyle} value={statusReason} onChange={(e) => setStatusReason(e.target.value)} maxLength={500} placeholder="Note for the record…" />
              </label>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" onClick={() => setRegStatusModal(null)} style={ghostBtnStyle}>Cancel</button>
                <button type="button" onClick={() => void updateRegStatus()} disabled={!!updatingReg} style={{ ...primaryBtnStyle, flex: 1 }}>
                  {updatingReg ? "Updating…" : "Update Status"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Imports view ───────────────────────────────────────────────────────────
  if (view === "imports") {
    const cfg = importCfg;
    const hasProvider = cfg?.provider != null;
    const syncStatusColor = !cfg || !cfg.enabled ? "#687b93"
      : cfg.last_sync_succeeded_at ? "#059669" : "#d97706";

    return (
      <div className={styles.main} style={{ maxWidth: 820 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <button type="button" onClick={() => setView("list")} style={ghostBtnStyle}>← Back</button>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#173457" }}>Manage Imports</h1>
        </div>

        {importCfgError && <p role="alert" style={alertStyle}>{importCfgError}</p>}
        {importCfgLoading && <p style={{ color: "#687b93" }}>Loading configuration…</p>}

        {/* Provider status card */}
        <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "20px 24px", marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#173457" }}>Provider</h2>
            <span style={{
              padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700,
              background: hasProvider ? (cfg?.enabled ? "#d1fae5" : "#f1f5f9") : "#f1f5f9",
              color: hasProvider ? (cfg?.enabled ? "#064e3b" : "#475569") : "#475569",
            }}>
              {hasProvider ? (cfg?.enabled ? "Active" : "Paused") : "Not configured"}
            </span>
          </div>
          <div style={{ fontSize: 13, color: "#687b93", marginBottom: 16 }}>
            {hasProvider
              ? <>Provider: <strong style={{ color: "#334e73" }}>{cfg!.provider}</strong>. API credentials must be set via <code>JOBS_API_KEY</code> environment variable on the server.</>
              : "No provider configured. Set JOBS_API_PROVIDER=jsearch and JOBS_API_KEY in your server environment, then save a provider name below."}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "#334e73", flex: "1 1 180px" }}>
              Provider name
              <select
                style={{ ...inputStyle, fontSize: 13 }}
                value={cfg?.provider ?? ""}
                onChange={(e) => void saveImportConfig({ provider: e.target.value || null })}
                disabled={importCfgSaving}
              >
                <option value="">None (disabled)</option>
                <option value="jsearch">JSearch (RapidAPI)</option>
              </select>
            </label>
            {hasProvider && (
              <>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#334e73", paddingTop: 20 }}>
                  <input type="checkbox" checked={cfg?.enabled ?? false}
                    onChange={(e) => void saveImportConfig({ enabled: e.target.checked })}
                    disabled={importCfgSaving} />
                  Enable automatic sync
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#334e73", paddingTop: 20 }}>
                  <input type="checkbox" checked={cfg?.auto_publish ?? false}
                    onChange={(e) => void saveImportConfig({ auto_publish: e.target.checked })}
                    disabled={importCfgSaving} />
                  Auto-publish imports
                </label>
              </>
            )}
          </div>
          {hasProvider && (
            <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ fontSize: 12, color: syncStatusColor }}>
                {cfg!.last_sync_succeeded_at
                  ? `Last sync: ${fmt(cfg!.last_sync_succeeded_at)}`
                  : "No successful sync yet"}
              </div>
              {cfg!.next_sync_at && <div style={{ fontSize: 12, color: "#687b93" }}>Next: {fmt(cfg!.next_sync_at)}</div>}
              <button
                type="button"
                onClick={() => void triggerSyncNow()}
                disabled={syncNowLoading || !cfg?.enabled}
                style={{ ...primaryBtnStyle, padding: "6px 14px", fontSize: 12, marginLeft: "auto" }}
              >
                {syncNowLoading ? "Starting…" : "Sync Now"}
              </button>
            </div>
          )}
          {syncNowMsg && <p style={{ margin: "10px 0 0", fontSize: 13, color: syncNowMsg.includes("failed") || syncNowMsg.includes("Failed") ? "#b42336" : "#059669" }}>{syncNowMsg}</p>}
        </div>

        {/* Filters */}
        {hasProvider && (
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "20px 24px", marginBottom: 20 }}>
            <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#173457" }}>Filters</h2>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "#334e73", flex: "1 1 220px" }}>
                Keywords (comma-separated)
                <input style={inputStyle}
                  value={importKeywordsInput}
                  onChange={(e) => setImportKeywordsInput(e.target.value)}
                  onBlur={() => void saveImportConfig({ keywords: importKeywordsInput.split(",").map((s) => s.trim()).filter(Boolean) })}
                  placeholder="e.g. software engineer, data analyst"
                  disabled={importCfgSaving}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "#334e73", flex: "1 1 220px" }}>
                Locations (comma-separated)
                <input style={inputStyle}
                  value={importLocationsInput}
                  onChange={(e) => setImportLocationsInput(e.target.value)}
                  onBlur={() => void saveImportConfig({ locations: importLocationsInput.split(",").map((s) => s.trim()).filter(Boolean) })}
                  placeholder="e.g. Bangalore, Remote"
                  disabled={importCfgSaving}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "#334e73", flex: "0 1 180px" }}>
                Sync interval (minutes)
                <input type="number" min={15} style={inputStyle}
                  defaultValue={cfg?.sync_interval_minutes ?? 60}
                  onBlur={(e) => void saveImportConfig({ sync_interval_minutes: parseInt(e.target.value, 10) || 60 })}
                  disabled={importCfgSaving}
                />
              </label>
              <div style={{ flex: "0 1 160px" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#334e73", marginBottom: 6 }}>Import types</div>
                {(["job", "internship"] as const).map((t) => (
                  <label key={t} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#334e73", marginBottom: 4 }}>
                    <input type="checkbox"
                      checked={(cfg?.sync_types ?? ["job", "internship"]).includes(t)}
                      onChange={(e) => {
                        const current = cfg?.sync_types ?? ["job", "internship"];
                        const next = e.target.checked ? [...current, t] : current.filter((x) => x !== t);
                        void saveImportConfig({ sync_types: next });
                      }}
                      disabled={importCfgSaving}
                    />
                    {t === "job" ? "Jobs" : "Internships"}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Review queue */}
        {hasProvider && (
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "20px 24px", marginBottom: 20 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#173457" }}>
                Review Queue
                {reviewTotal > 0 && (
                  <span style={{ marginLeft: 8, padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fee2e2", color: "#7f1d1d" }}>
                    {reviewTotal}
                  </span>
                )}
              </h2>
              <button type="button" onClick={() => void loadReviewQueue(orgId, reviewPage)} style={{ ...ghostBtnStyle, fontSize: 12, padding: "5px 12px" }}>Refresh</button>
            </div>
            {reviewLoading && <p style={{ color: "#687b93", fontSize: 13 }}>Loading…</p>}
            {!reviewLoading && reviewListings.length === 0 && (
              <p style={{ color: "#687b93", fontSize: 13, margin: 0 }}>No listings pending review.</p>
            )}
            {!reviewLoading && reviewListings.map((item) => (
              <div key={item.id} style={{ border: "1px solid #e8f0fb", borderRadius: 10, padding: "14px 16px", marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ fontWeight: 700, color: "#173457", fontSize: 14 }}>{item.job_title}</div>
                    <div style={{ fontSize: 12, color: "#687b93", marginTop: 2 }}>{item.company_name} · {item.location ?? "Remote"}</div>
                    <div style={{ fontSize: 11, color: "#8daac8", marginTop: 2 }}>via {item.import_source} · seen {fmtDate(item.import_first_seen_at)}</div>
                    <div style={{ fontSize: 12, color: "#334e73", marginTop: 6, maxHeight: 60, overflow: "hidden" }}>{item.description.slice(0, 180)}…</div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    {item.external_url && (
                      <a href={item.external_url} target="_blank" rel="noopener noreferrer" style={{ ...ghostBtnStyle, textDecoration: "none", fontSize: 12, padding: "5px 12px" }}>View</a>
                    )}
                    <button type="button"
                      onClick={() => void reviewAction_do(item.id, "approve")}
                      disabled={reviewAction === item.id + "approve"}
                      style={{ ...primaryBtnStyle, fontSize: 12, padding: "5px 12px" }}>
                      Approve
                    </button>
                    <button type="button"
                      onClick={() => void reviewAction_do(item.id, "hide")}
                      disabled={reviewAction === item.id + "hide"}
                      style={{ ...dangerBtnStyle, fontSize: 12, padding: "5px 12px" }}>
                      Hide
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {reviewTotal > 10 && (
              <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 8 }}>
                <button type="button" disabled={reviewPage <= 1}
                  onClick={() => { const p = reviewPage - 1; setReviewPage(p); void loadReviewQueue(orgId, p); }}
                  style={ghostBtnStyle}>Prev</button>
                <span style={{ lineHeight: "36px", fontSize: 13, color: "#687b93" }}>Page {reviewPage}</span>
                <button type="button" disabled={reviewListings.length < 10}
                  onClick={() => { const p = reviewPage + 1; setReviewPage(p); void loadReviewQueue(orgId, p); }}
                  style={ghostBtnStyle}>Next</button>
              </div>
            )}
          </div>
        )}

        {/* Sync history */}
        {hasProvider && (
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, padding: "20px 24px" }}>
            <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#173457" }}>Sync History</h2>
            {syncHistoryLoading && <p style={{ color: "#687b93", fontSize: 13 }}>Loading…</p>}
            {!syncHistoryLoading && syncHistory.length === 0 && (
              <p style={{ color: "#687b93", fontSize: 13, margin: 0 }}>No sync runs yet.</p>
            )}
            {!syncHistoryLoading && syncHistory.length > 0 && (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #dce5f2" }}>
                      {["Started", "Trigger", "Status", "Fetched", "New", "Updated", "Skipped", "Failed"].map((h) => (
                        <th key={h} style={{ padding: "8px 12px", textAlign: "left", fontWeight: 600, color: "#334e73", whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {syncHistory.map((run) => {
                      const sc = run.status === "success"
                        ? { bg: "#d1fae5", text: "#064e3b" }
                        : run.status === "failed"
                          ? { bg: "#fee2e2", text: "#7f1d1d" }
                          : run.status === "running"
                            ? { bg: "#dbeafe", text: "#1e3a8a" }
                            : { bg: "#f1f5f9", text: "#475569" };
                      return (
                        <tr key={run.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "8px 12px", whiteSpace: "nowrap", color: "#334e73" }}>{fmt(run.started_at)}</td>
                          <td style={{ padding: "8px 12px", color: "#687b93" }}>{run.triggered_by}</td>
                          <td style={{ padding: "8px 12px" }}>
                            <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.text }}>{run.status}</span>
                            {run.error_message && <div style={{ fontSize: 11, color: "#b42336", marginTop: 2, maxWidth: 200 }}>{run.error_message.slice(0, 80)}</div>}
                          </td>
                          <td style={{ padding: "8px 12px", textAlign: "center", color: "#334e73" }}>{run.fetched}</td>
                          <td style={{ padding: "8px 12px", textAlign: "center", color: "#059669", fontWeight: 700 }}>{run.imported}</td>
                          <td style={{ padding: "8px 12px", textAlign: "center", color: "#334e73" }}>{run.updated_count}</td>
                          <td style={{ padding: "8px 12px", textAlign: "center", color: "#687b93" }}>{run.skipped}</td>
                          <td style={{ padding: "8px 12px", textAlign: "center", color: run.failed_count > 0 ? "#b42336" : "#334e73" }}>{run.failed_count}</td>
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

  // ── List view ──────────────────────────────────────────────────────────────
  return (
    <div className={styles.main} style={{ maxWidth: 1000 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>Jobs &amp; Placements</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>Manage placement drives, job listings, and internship opportunities for your students.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => openImports()} style={{ ...ghostBtnStyle, fontSize: 13 }}>Manage Imports</button>
          <button type="button" onClick={() => openCreate()} style={primaryBtnStyle}>+ Add Opportunity</button>
        </div>
      </div>

      {error && <p role="alert" style={alertStyle}>{error}</p>}
      {actionError && <p role="alert" style={alertStyle}>{actionError}</p>}

      {/* Filters */}
      <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 0, border: "1px solid #dce5f2", borderRadius: 8, overflow: "hidden" }}>
          {(["all", "draft", "published", "closed", "archived"] as const).map((s) => (
            <button key={s} type="button"
              onClick={() => { setStatusFilter(s); setPage(1); }}
              style={{
                padding: "7px 14px", border: "none", background: statusFilter === s ? "#EEF4FF" : "#fff",
                color: statusFilter === s ? "#1D4ED8" : "#687b93",
                fontSize: 12, fontWeight: statusFilter === s ? 700 : 500, cursor: "pointer",
              }}>
              {s === "all" ? "All" : STATUS_LABEL[s as OppStatus]}
            </button>
          ))}
        </div>
        <select
          style={{ ...inputStyle, maxWidth: 200 }}
          value={typeFilter}
          onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
        >
          <option value="all">All types</option>
          <option value="internal_drive">Internal Drives</option>
          <option value="job">Jobs</option>
          <option value="internship">Internships</option>
        </select>
        <span style={{ fontSize: 13, color: "#687b93", marginLeft: "auto" }}>{total} opportunit{total === 1 ? "y" : "ies"}</span>
      </div>

      {loading && <p style={{ color: "#687b93" }}>Loading…</p>}

      {!loading && opportunities.length === 0 && (
        <div style={{ textAlign: "center", padding: "64px 24px", border: "1px dashed #dce5f2", borderRadius: 14, color: "#687b93" }}>
          <div style={{ marginBottom: 12 }}>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>
          </div>
          <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 6px", color: "#334e73" }}>No opportunities yet.</p>
          <p style={{ fontSize: 13, margin: 0 }}>Create a placement drive, job listing, or internship to get started.</p>
          <button type="button" onClick={() => openCreate()} style={{ ...primaryBtnStyle, marginTop: 20 }}>+ Add Opportunity</button>
        </div>
      )}

      {!loading && opportunities.length > 0 && (
        <>
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #dce5f2", background: "#f8fafc" }}>
                  {["Opportunity", "Type", "Audience", "Deadline", "Status", ""].map((h) => (
                    <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontWeight: 600, color: "#334e73", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {opportunities.map((opp) => {
                  const sc = STATUS_COLOR[opp.status];
                  const isInternal = opp.opportunity_type === "internal_drive";
                  return (
                    <tr key={opp.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ fontWeight: 600, color: "#173457" }}>{opp.job_title}</div>
                        <div style={{ fontSize: 12, color: "#687b93", marginTop: 2 }}>{opp.company_name}</div>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span style={{
                          padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700,
                          background: isInternal ? "#dbeafe" : "#fef3c7",
                          color: isInternal ? "#1e3a8a" : "#92400e",
                        }}>{TYPE_LABEL[opp.opportunity_type]}</span>
                      </td>
                      <td style={{ padding: "12px 16px", color: "#687b93" }}>
                        {opp.audience_type === "all" ? "All students" : "Selected batches"}
                      </td>
                      <td style={{ padding: "12px 16px", color: "#687b93", whiteSpace: "nowrap" }}>
                        {opp.deadline_at ? fmtDate(opp.deadline_at) : "—"}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.text }}>{STATUS_LABEL[opp.status]}</span>
                        {isInternal && opp.status !== "draft" && (
                          <div style={{ fontSize: 11, color: "#687b93", marginTop: 3 }}>{opp.registration_count} registered</div>
                        )}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                          <button type="button" onClick={() => void openDetail(opp)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>View</button>
                          {opp.status !== "archived" && opp.status !== "published" && (
                            <button type="button" onClick={() => void openEdit(opp)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>Edit</button>
                          )}
                          {opp.status === "draft" && (
                            <button type="button" onClick={() => void doAction(opp, "publish")} style={{ ...primaryBtnStyle, padding: "5px 12px", fontSize: 12 }}>Publish</button>
                          )}
                          {opp.status === "published" && (
                            <button type="button" onClick={() => void doAction(opp, "close")} style={{ ...dangerBtnStyle, padding: "5px 12px", fontSize: 12 }}>Close</button>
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
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <span style={labelStyle}>{label}</span>
      {children}
    </label>
  );
}

function InfoSection({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <div style={detailLabelStyle}>{title}</div>
      <div style={{ fontSize: 14, color: "#334e73", marginTop: 4, whiteSpace: "pre-line" }}>{text}</div>
    </div>
  );
}

function workModeLabel(wm: string) {
  return wm === "onsite" ? "Onsite" : wm === "remote" ? "Remote" : wm === "hybrid" ? "Hybrid" : wm;
}

const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: "#334e73" };
const detailLabelStyle: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#8fa5be", textTransform: "uppercase", letterSpacing: "0.06em" };
const inputStyle: React.CSSProperties = { padding: "9px 12px", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, color: "#173457", background: "#fff", outline: "none", width: "100%", boxSizing: "border-box" };
const primaryBtnStyle: React.CSSProperties = { padding: "10px 20px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" };
const ghostBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "transparent", color: "#687b93", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" };
const dangerBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "#fee2e2", color: "#b42336", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" };
const alertStyle: React.CSSProperties = { padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336", margin: "0 0 16px" };
