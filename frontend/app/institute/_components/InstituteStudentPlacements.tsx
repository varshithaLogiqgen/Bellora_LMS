"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-placements`;

type OppType = "internal_drive" | "job" | "internship";
type RegStatus = "registered" | "shortlisted" | "interview_scheduled" | "selected" | "not_selected";
type Tab = "placements" | "jobs" | "internships" | "my_activity";

interface OppCard {
  id: string;
  opportunity_type: OppType;
  company_name: string;
  job_title: string;
  location: string | null;
  work_mode: string | null;
  required_skills: string[];
  deadline_at: string | null;
  status: string;
  salary_package: string | null;
  published_at: string | null;
  is_saved: boolean;
  is_applied: boolean;
  my_registration_status: RegStatus | null;
}

interface OppDetail extends OppCard {
  description: string;
  responsibilities: string | null;
  required_qualifications: string | null;
  experience_requirements: string | null;
  audience_type: string;
  additional_eligibility: string | null;
  drive_date_at: string | null;
  venue: string | null;
  selection_rounds: string | null;
  coordinator_contact: string | null;
  external_url: string | null;
  internship_duration: string | null;
  employment_type: string | null;
}

interface MyRegistration {
  id: string;
  status: RegStatus;
  registered_at: string;
  updated_at: string;
}

interface RegHistoryEntry { from_status: string | null; to_status: string; changed_at: string; reason: string | null; }

interface ActivityReg {
  registration_id: string;
  status: RegStatus;
  registered_at: string;
  company_name: string;
  job_title: string;
  drive_date_at: string | null;
  deadline_at: string | null;
  drive_status: string;
  placement_id: string;
}

interface ActivityExt {
  applied_at: string;
  company_name: string;
  job_title: string;
  opportunity_type: string;
  deadline_at: string | null;
  listing_status: string;
  placement_id: string;
}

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

function isDeadlinePassed(ts: string | null | undefined) {
  if (!ts) return false;
  return new Date(ts) < new Date();
}

function workModeLabel(wm: string | null) {
  if (!wm) return null;
  return wm === "onsite" ? "Onsite" : wm === "remote" ? "Remote" : wm === "hybrid" ? "Hybrid" : wm;
}

export default function InstituteStudentPlacements() {
  const [orgId, setOrgId] = useState("");
  const [tab, setTab] = useState<Tab>("placements");
  const [opportunities, setOpportunities] = useState<OppCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [workMode, setWorkMode] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [savedOnly, setSavedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Detail
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OppDetail | null>(null);
  const [myReg, setMyReg] = useState<MyRegistration | null>(null);
  const [regHistory, setRegHistory] = useState<RegHistoryEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  // Actions
  const [actioning, setActioning] = useState(false);
  const [actionError, setActionError] = useState("");
  const [registerConfirm, setRegisterConfirm] = useState(false);

  // My activity
  const [activityRegs, setActivityRegs] = useState<ActivityReg[]>([]);
  const [activityExt, setActivityExt] = useState<ActivityExt[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  const orgIdRef = { current: "" };

  const loadOpportunities = useCallback(async (
    oid: string, t: Tab, s: string, wm: string, so: boolean, sb: string, pg: number,
  ) => {
    if (t === "my_activity") return;
    try {
      const params = new URLSearchParams({
        tab: t, search: s, work_mode: wm, saved_only: String(so), sort: sb, page: String(pg),
      });
      const r = await fetch(`${API}/${oid}/student/opportunities?${params}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { opportunities: OppCard[]; total: number; pages: number; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Could not load");
      setOpportunities(data.opportunities);
      setTotal(data.total);
      setTotalPages(data.pages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load opportunities");
    }
  }, []);

  const loadActivity = useCallback(async (oid: string) => {
    setActivityLoading(true);
    try {
      const r = await fetch(`${API}/${oid}/student/my-activity`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { registrations: ActivityReg[]; external_activity: ActivityExt[] };
      if (!r.ok) throw new Error();
      setActivityRegs(data.registrations);
      setActivityExt(data.external_activity);
    } catch {}
    finally { setActivityLoading(false); }
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        const ws = data.memberships.find((m) => m.organization_type === "institute" && m.role === "student");
        if (!ws) { setError("No student membership found."); setLoading(false); return; }
        orgIdRef.current = ws.organization_id;
        setOrgId(ws.organization_id);
        void loadOpportunities(ws.organization_id, "placements", "", "all", false, "newest", 1)
          .finally(() => setLoading(false));
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!orgId) return;
    if (tab === "my_activity") {
      void loadActivity(orgId);
      return;
    }
    setPage(1);
    void loadOpportunities(orgId, tab, search, workMode, savedOnly, sortBy, 1);
  }, [orgId, tab, workMode, savedOnly, sortBy, loadOpportunities, loadActivity]);  // search handled by debounce below

  // Search with debounce
  useEffect(() => {
    if (!orgId || tab === "my_activity") return;
    const t = setTimeout(() => {
      setPage(1);
      void loadOpportunities(orgId, tab, search, workMode, savedOnly, sortBy, 1);
    }, 300);
    return () => clearTimeout(t);
  }, [search, orgId, tab, workMode, savedOnly, sortBy, loadOpportunities]);

  useEffect(() => {
    if (!orgId || tab === "my_activity") return;
    void loadOpportunities(orgId, tab, search, workMode, savedOnly, sortBy, page);
  }, [page]);  // eslint-disable-line

  async function openDetail(id: string) {
    setDetailId(id);
    setDetail(null);
    setMyReg(null);
    setRegHistory([]);
    setDetailError("");
    setDetailLoading(true);
    setRegisterConfirm(false);
    setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/student/opportunities/${id}`, { credentials: "include", cache: "no-store" });
      const data = await r.json() as { opportunity: OppDetail; is_saved: boolean; is_applied: boolean; my_registration: MyRegistration | null; message?: string };
      if (!r.ok) throw new Error(data.message ?? "Could not load");
      setDetail({ ...data.opportunity, is_saved: data.is_saved, is_applied: data.is_applied, my_registration_status: data.my_registration?.status ?? null });
      setMyReg(data.my_registration);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Could not load details");
    }
    finally { setDetailLoading(false); }
  }

  async function register() {
    if (!detail) return;
    setActioning(true); setActionError("");
    try {
      const r = await fetch(`${API}/${orgId}/student/opportunities/${detail.id}/register`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const data = await r.json() as { success: boolean; registration?: MyRegistration; message?: string };
      if (!r.ok) { setActionError(data.message ?? "Could not register"); return; }
      setRegisterConfirm(false);
      setMyReg(data.registration ?? null);
      setDetail((prev) => prev ? { ...prev, my_registration_status: "registered" } : prev);
      // Update card in list
      setOpportunities((prev) => prev.map((o) => o.id === detail.id ? { ...o, my_registration_status: "registered" } : o));
    } catch { setActionError("Could not register. Try again."); }
    finally { setActioning(false); }
  }

  async function toggleSave() {
    if (!detail) return;
    setActioning(true); setActionError("");
    const saving = !detail.is_saved;
    try {
      const r = await fetch(`${API}/${orgId}/student/opportunities/${detail.id}/save`, {
        method: saving ? "POST" : "DELETE", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const data = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(data.message ?? "Could not update"); return; }
      setDetail((prev) => prev ? { ...prev, is_saved: saving } : prev);
      setOpportunities((prev) => prev.map((o) => o.id === detail.id ? { ...o, is_saved: saving } : o));
    } catch { setActionError("Could not update. Try again."); }
    finally { setActioning(false); }
  }

  async function toggleApplied() {
    if (!detail) return;
    setActioning(true); setActionError("");
    const marking = !detail.is_applied;
    try {
      const r = await fetch(`${API}/${orgId}/student/opportunities/${detail.id}/mark-applied`, {
        method: marking ? "POST" : "DELETE", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const data = await r.json() as { success: boolean; message?: string };
      if (!r.ok) { setActionError(data.message ?? "Could not update"); return; }
      setDetail((prev) => prev ? { ...prev, is_applied: marking } : prev);
      setOpportunities((prev) => prev.map((o) => o.id === detail.id ? { ...o, is_applied: marking } : o));
    } catch { setActionError("Could not update. Try again."); }
    finally { setActioning(false); }
  }

  async function loadRegHistory() {
    if (!myReg) return;
    try {
      const r = await fetch(`${API}/${orgId}/student/opportunities/${detail?.id}/my-registration`, { credentials: "include" });
      const data = await r.json() as { registration: MyRegistration; history: RegHistoryEntry[] };
      setRegHistory(data.history ?? []);
    } catch {}
  }

  if (loading) return <div className={styles.main}><p style={{ color: "#687b93", padding: "40px 0" }}>Loading…</p></div>;
  if (error && !orgId) return <div className={styles.main}><p role="alert" style={alertStyle}>{error}</p></div>;

  // ── Detail view ────────────────────────────────────────────────────────────
  if (detailId && (detailLoading || detail || detailError)) {
    const isInternal = detail?.opportunity_type === "internal_drive";
    const isClosed = detail?.status === "closed" || detail?.status === "archived";
    const deadlinePassed = isDeadlinePassed(detail?.deadline_at);
    const canRegister = isInternal && !isClosed && !deadlinePassed && !myReg;
    const hasApplied = detail?.my_registration_status || detail?.is_applied;

    return (
      <div className={styles.main} style={{ maxWidth: 760 }}>
        <button type="button" onClick={() => setDetailId(null)} style={{ ...ghostBtnStyle, marginBottom: 20 }}>← Back</button>

        {detailLoading && <p style={{ color: "#687b93" }}>Loading…</p>}
        {detailError && <p role="alert" style={alertStyle}>{detailError}</p>}
        {actionError && <p role="alert" style={{ ...alertStyle, marginBottom: 16 }}>{actionError}</p>}

        {detail && (
          <div style={{ background: "#fff", border: "1px solid #dce5f2", borderRadius: 14, overflow: "hidden" }}>
            {/* Header */}
            <div style={{ padding: "24px 28px", borderBottom: "1px solid #f1f5f9" }}>
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{
                  padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700,
                  background: isInternal ? "#dbeafe" : "#fef3c7",
                  color: isInternal ? "#1e3a8a" : "#92400e",
                }}>{isInternal ? "Internal Drive" : "External Opportunity"}</span>
                {isClosed && <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#f1f5f9", color: "#475569" }}>Closed</span>}
                {deadlinePassed && !isClosed && <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef3c7", color: "#92400e" }}>Deadline Passed</span>}
                <span style={{ marginLeft: "auto" }}>
                  <button type="button" onClick={() => void toggleSave()} disabled={actioning}
                    style={{ padding: "5px 12px", background: detail.is_saved ? "#EEF4FF" : "transparent", color: detail.is_saved ? "#1D4ED8" : "#687b93", border: "1px solid #dce5f2", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                    {detail.is_saved ? "Saved" : "Save"}
                  </button>
                </span>
              </div>
              <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700, color: "#173457" }}>{detail.job_title}</h2>
              <div style={{ fontSize: 15, color: "#687b93" }}>{detail.company_name}</div>
              <div style={{ fontSize: 13, color: "#687b93", marginTop: 6 }}>
                {[detail.location, workModeLabel(detail.work_mode)].filter(Boolean).join(" · ")}
              </div>
              {detail.required_skills.length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                  {detail.required_skills.map((s) => (
                    <span key={s} style={{ padding: "3px 10px", background: "#EEF4FF", color: "#1D4ED8", borderRadius: 999, fontSize: 12, fontWeight: 500 }}>{s}</span>
                  ))}
                </div>
              )}
            </div>

            {/* Primary action area */}
            <div style={{ padding: "16px 28px", borderBottom: "1px solid #f1f5f9", background: "#f8fafc" }}>
              {isInternal ? (
                myReg ? (
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#334e73", marginBottom: 2 }}>Your Registration Status</div>
                        <span style={{ padding: "4px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: REG_STATUS_COLOR[myReg.status].bg, color: REG_STATUS_COLOR[myReg.status].text }}>
                          {REG_STATUS_LABEL[myReg.status]}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#687b93" }}>
                        Registered {fmtDate(myReg.registered_at)}
                      </div>
                      <button type="button" onClick={() => void loadRegHistory()} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12, marginLeft: "auto" }}>
                        View History
                      </button>
                    </div>
                    {regHistory.length > 0 && (
                      <div style={{ marginTop: 12, padding: "12px 14px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 8 }}>
                        {regHistory.map((h, i) => (
                          <div key={i} style={{ fontSize: 12, color: "#334e73", padding: "4px 0", borderBottom: i < regHistory.length - 1 ? "1px solid #f1f5f9" : "none" }}>
                            <span style={{ color: "#687b93" }}>{fmtDate(h.changed_at)}</span>
                            {h.from_status && <> · {REG_STATUS_LABEL[h.from_status as RegStatus] ?? h.from_status}</>}
                            {" → "}
                            <strong>{REG_STATUS_LABEL[h.to_status as RegStatus] ?? h.to_status}</strong>
                            {h.reason && <span style={{ color: "#687b93" }}> · {h.reason}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : canRegister ? (
                  registerConfirm ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ fontSize: 13, color: "#334e73", fontWeight: 500 }}>
                        Confirm registration for <strong>{detail.job_title}</strong> at <strong>{detail.company_name}</strong>?
                        Registration does not guarantee selection.
                      </div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <button type="button" onClick={() => setRegisterConfirm(false)} style={ghostBtnStyle}>Cancel</button>
                        <button type="button" onClick={() => void register()} disabled={actioning} style={primaryBtnStyle}>
                          {actioning ? "Registering…" : "Confirm Registration"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setRegisterConfirm(true)} style={primaryBtnStyle}>
                      Register for Drive
                    </button>
                  )
                ) : (
                  <div style={{ fontSize: 13, color: "#687b93" }}>
                    {isClosed ? "This drive is closed. Registration is no longer available." : deadlinePassed ? "The registration deadline has passed." : "Registration unavailable."}
                  </div>
                )
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  {detail.external_url && (
                    <div>
                      <a
                        href={detail.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ ...primaryBtnStyle, textDecoration: "none", display: "inline-block" }}
                      >
                        Apply on Company Website
                      </a>
                      <div style={{ fontSize: 11, color: "#687b93", marginTop: 4 }}>
                        Opens: {new URL(detail.external_url).hostname}
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleApplied()}
                    disabled={actioning}
                    style={{
                      padding: "10px 18px", background: detail.is_applied ? "#f0fdf4" : "transparent",
                      color: detail.is_applied ? "#064e3b" : "#687b93",
                      border: `1px solid ${detail.is_applied ? "#a7f3d0" : "#dce5f2"}`,
                      borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
                    }}
                  >
                    {detail.is_applied ? "Applied (undo)" : "Mark as Applied"}
                  </button>
                  {detail.is_applied && <span style={{ fontSize: 12, color: "#687b93" }}>Recorded as applied externally</span>}
                </div>
              )}
            </div>

            {/* Details */}
            <div style={{ padding: "24px 28px", display: "flex", flexDirection: "column", gap: 18 }}>
              {detail.salary_package && <InfoRow label="Salary / Package" value={detail.salary_package} />}
              {detail.deadline_at && (
                <InfoRow label={isInternal ? "Registration Deadline" : "Application Deadline"} value={`${fmt(detail.deadline_at)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`} />
              )}
              {detail.drive_date_at && <InfoRow label="Drive Date & Time" value={`${fmt(detail.drive_date_at)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`} />}
              {detail.venue && <InfoRow label="Venue / Meeting Link" value={detail.venue} />}
              {detail.description && <InfoRow label="About this opportunity" value={detail.description} />}
              {detail.responsibilities && <InfoRow label="Responsibilities" value={detail.responsibilities} />}
              {detail.required_qualifications && <InfoRow label="Required Qualifications" value={detail.required_qualifications} />}
              {detail.experience_requirements && <InfoRow label="Experience Required" value={detail.experience_requirements} />}
              {detail.additional_eligibility && <InfoRow label="Additional Eligibility Requirements" value={detail.additional_eligibility} />}
              {detail.selection_rounds && <InfoRow label="Selection Rounds" value={detail.selection_rounds} />}
              {detail.coordinator_contact && <InfoRow label="Placement Coordinator" value={detail.coordinator_contact} />}
              {detail.internship_duration && <InfoRow label="Duration" value={detail.internship_duration} />}
              {detail.employment_type && <InfoRow label="Employment Type" value={employmentTypeLabel(detail.employment_type)} />}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── List / My Activity view ────────────────────────────────────────────────
  const TAB_CONFIG = [
    { key: "placements" as Tab, label: "Institute Placements" },
    { key: "jobs" as Tab, label: "Jobs" },
    { key: "internships" as Tab, label: "Internships" },
    { key: "my_activity" as Tab, label: "My Activity" },
  ];

  return (
    <div className={styles.main} style={{ maxWidth: 920 }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#173457" }}>Jobs &amp; Placements</h1>
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "#687b93" }}>Opportunities and placement drives from your institute.</p>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #dce5f2", marginBottom: 24 }}>
        {TAB_CONFIG.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            style={{
              padding: "10px 20px", border: "none", background: "transparent",
              fontSize: 13, fontWeight: tab === t.key ? 700 : 500,
              color: tab === t.key ? "#1D4ED8" : "#687b93",
              borderBottom: tab === t.key ? "2px solid #1D4ED8" : "2px solid transparent",
              cursor: "pointer",
            }}>{t.label}</button>
        ))}
      </div>

      {/* My Activity tab */}
      {tab === "my_activity" && (
        <div>
          {activityLoading && <p style={{ color: "#687b93" }}>Loading…</p>}
          {!activityLoading && activityRegs.length === 0 && activityExt.length === 0 && (
            <div style={{ textAlign: "center", padding: "48px 24px", color: "#687b93", border: "1px dashed #dce5f2", borderRadius: 14 }}>
              <p style={{ margin: "0 0 6px", fontWeight: 600, color: "#334e73" }}>No activity yet.</p>
              <p style={{ margin: 0, fontSize: 13 }}>Register for placement drives or mark external applications here.</p>
            </div>
          )}
          {activityRegs.length > 0 && (
            <section style={{ marginBottom: 32 }}>
              <h2 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 700, color: "#334e73" }}>Institute Placement Registrations</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {activityRegs.map((reg) => {
                  const rc = REG_STATUS_COLOR[reg.status];
                  return (
                    <div key={reg.registration_id} style={{ padding: "16px 20px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                      <div>
                        <div style={{ fontWeight: 600, color: "#173457" }}>{reg.job_title}</div>
                        <div style={{ fontSize: 13, color: "#687b93" }}>{reg.company_name} · Registered {fmtDate(reg.registered_at)}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: rc.bg, color: rc.text }}>
                          {REG_STATUS_LABEL[reg.status]}
                        </span>
                        <button type="button" onClick={() => void openDetail(reg.placement_id)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>View</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {activityExt.length > 0 && (
            <section>
              <h2 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 700, color: "#334e73" }}>External Applications (Self-Reported)</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {activityExt.map((ext) => (
                  <div key={ext.placement_id} style={{ padding: "16px 20px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div style={{ fontWeight: 600, color: "#173457" }}>{ext.job_title}</div>
                      <div style={{ fontSize: 13, color: "#687b93" }}>{ext.company_name} · Marked applied {fmtDate(ext.applied_at)}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#fef3c7", color: "#92400e" }}>External Opportunity</span>
                      <button type="button" onClick={() => void openDetail(ext.placement_id)} style={{ ...ghostBtnStyle, padding: "5px 12px", fontSize: 12 }}>View</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Opportunity list tabs */}
      {tab !== "my_activity" && (
        <>
          {/* Search & filters */}
          <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap", alignItems: "center" }}>
            <input
              style={{ ...inputStyle, maxWidth: 280 }}
              placeholder="Search by role or company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select style={{ ...inputStyle, maxWidth: 160 }} value={workMode} onChange={(e) => setWorkMode(e.target.value)}>
              <option value="all">All modes</option>
              <option value="onsite">Onsite</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
            </select>
            <select style={{ ...inputStyle, maxWidth: 180 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="deadline">Deadline first</option>
            </select>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#334e73", cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} />
              Saved only
            </label>
            <span style={{ marginLeft: "auto", fontSize: 13, color: "#687b93" }}>{total} result{total !== 1 ? "s" : ""}</span>
          </div>

          {loading && <p style={{ color: "#687b93" }}>Loading…</p>}
          {error && <p role="alert" style={alertStyle}>{error}</p>}

          {!loading && opportunities.length === 0 && (
            <div style={{ textAlign: "center", padding: "48px 24px", border: "1px dashed #dce5f2", borderRadius: 14, color: "#687b93" }}>
              <p style={{ margin: "0 0 6px", fontWeight: 600, color: "#334e73" }}>
                {savedOnly ? "No saved opportunities." : "No opportunities available."}
              </p>
              <p style={{ margin: 0, fontSize: 13 }}>
                {savedOnly ? "Save an opportunity to find it here." : "Check back later for new listings."}
              </p>
            </div>
          )}

          {!loading && opportunities.length > 0 && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {opportunities.map((opp) => {
                  const isInternal = opp.opportunity_type === "internal_drive";
                  const isClosed = opp.status === "closed" || opp.status === "archived";
                  const deadlinePassed = isDeadlinePassed(opp.deadline_at);
                  const hasReg = !!opp.my_registration_status;

                  return (
                    <div
                      key={opp.id}
                      onClick={() => void openDetail(opp.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") void openDetail(opp.id); }}
                      style={{ padding: "18px 20px", background: "#fff", border: "1px solid #dce5f2", borderRadius: 12, cursor: "pointer", transition: "box-shadow 0.1s", boxShadow: "0 1px 3px rgba(16,39,74,0.06)" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                        <div style={{ flex: 1, minWidth: 200 }}>
                          <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                            <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: isInternal ? "#dbeafe" : "#fef3c7", color: isInternal ? "#1e3a8a" : "#92400e" }}>
                              {isInternal ? "Internal Drive" : "External Opportunity"}
                            </span>
                            {(isClosed || deadlinePassed) && (
                              <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#f1f5f9", color: "#475569" }}>
                                {isClosed ? "Closed" : "Deadline passed"}
                              </span>
                            )}
                            {hasReg && (
                              <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: REG_STATUS_COLOR[opp.my_registration_status!].bg, color: REG_STATUS_COLOR[opp.my_registration_status!].text }}>
                                {REG_STATUS_LABEL[opp.my_registration_status!]}
                              </span>
                            )}
                            {opp.is_applied && (
                              <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "#f0fdf4", color: "#064e3b" }}>Applied</span>
                            )}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "#173457", marginBottom: 2 }}>{opp.job_title}</div>
                          <div style={{ fontSize: 13, color: "#687b93" }}>{opp.company_name}</div>
                          {(opp.location || opp.work_mode) && (
                            <div style={{ fontSize: 12, color: "#8daac8", marginTop: 4 }}>
                              {[opp.location, workModeLabel(opp.work_mode)].filter(Boolean).join(" · ")}
                            </div>
                          )}
                          {opp.required_skills.length > 0 && (
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 8 }}>
                              {opp.required_skills.slice(0, 5).map((s) => (
                                <span key={s} style={{ padding: "2px 8px", background: "#EEF4FF", color: "#1D4ED8", borderRadius: 999, fontSize: 11, fontWeight: 500 }}>{s}</span>
                              ))}
                              {opp.required_skills.length > 5 && <span style={{ fontSize: 11, color: "#687b93", alignSelf: "center" }}>+{opp.required_skills.length - 5}</span>}
                            </div>
                          )}
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          {opp.salary_package && <div style={{ fontSize: 13, fontWeight: 600, color: "#334e73" }}>{opp.salary_package}</div>}
                          {opp.deadline_at && (
                            <div style={{ fontSize: 12, color: deadlinePassed ? "#b42336" : "#687b93", marginTop: 2 }}>
                              {isInternal ? "Register by " : "Apply by "}{fmtDate(opp.deadline_at)}
                            </div>
                          )}
                          {opp.is_saved && (
                            <div style={{ fontSize: 11, color: "#1D4ED8", marginTop: 4 }}>Saved</div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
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
        </>
      )}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#8fa5be", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, color: "#334e73", whiteSpace: "pre-line" }}>{value}</div>
    </div>
  );
}

function employmentTypeLabel(et: string) {
  const map: Record<string, string> = {
    full_time: "Full Time", part_time: "Part Time", contract: "Contract",
    freelance: "Freelance", other: "Other",
  };
  return map[et] ?? et;
}

const inputStyle: React.CSSProperties = { padding: "9px 12px", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, color: "#173457", background: "#fff", outline: "none", width: "100%", boxSizing: "border-box" };
const primaryBtnStyle: React.CSSProperties = { padding: "10px 20px", background: "#1D4ED8", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer" };
const ghostBtnStyle: React.CSSProperties = { padding: "9px 16px", background: "transparent", color: "#687b93", border: "1px solid #dce5f2", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" };
const alertStyle: React.CSSProperties = { padding: "10px 14px", background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, fontSize: 13, color: "#b42336", margin: "0 0 16px" };
