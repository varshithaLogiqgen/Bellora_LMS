"use client";

import { useEffect, useState, useRef, type FormEvent } from "react";
import type { InstituteRole } from "../../_components/InstituteWorkspace";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import InstituteBulkImport from "../../_components/InstituteBulkImport";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth`;
const PAGE_SIZE = 5;

type Workspace = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Member = {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: InstituteRole;
  status: string;
  account_status: string;
};

type TabRole = "all" | "institute_admin" | "teacher" | "student" | "coordinator";
type Mode = "new" | "existing";

const avatarBg = ["#dff0ff", "#dbf6e5", "#fff0c3", "#ebe6ff", "#fce4ec"];
function avatarBackground(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return avatarBg[h % avatarBg.length];
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();
}

function roleLabel(role: string) {
  if (role === "institute_admin") return "Admin";
  if (role === "teacher") return "Teacher";
  if (role === "coordinator") return "Coordinator";
  return "Student";
}

function roleBadgeClass(role: string, s: typeof styles) {
  if (role === "institute_admin") return `${s.badge} ${s.blue}`;
  if (role === "teacher") return `${s.badge} ${s.purple}`;
  if (role === "coordinator") return `${s.badge} ${s.green}`;
  return `${s.badge} ${s.amber}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    ...options, credentials: "include", cache: "no-store",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data as { message?: string }).message ?? "Request failed");
  return data as T;
}

export default function InstitutePeoplePage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [membersLoading, setMembersLoading] = useState(false);

  const [search, setSearch] = useState("");
  const [tabRole, setTabRole] = useState<TabRole>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [showModal, setShowModal] = useState(false);
  const [mode, setMode] = useState<Mode>("new");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [addRole, setAddRole] = useState<InstituteRole>("student");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [pageError, setPageError] = useState("");
  const modalRef = useRef<HTMLDivElement>(null);
  const editModalRef = useRef<HTMLDivElement>(null);

  const [showImportModal, setShowImportModal] = useState(false);

  const [editMember, setEditMember] = useState<Member | null>(null);
  const [editName, setEditName] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [editSuccess, setEditSuccess] = useState("");

  useEffect(() => {
    let active = true;
    request<{ memberships: Workspace[] }>("/me")
      .then((data) => {
        if (!active) return;
        const admins = Array.from(new Map(data.memberships.filter((m) => m.organization_type === "institute" && m.role === "institute_admin").map((m) => [m.organization_id, m])).values());
        setWorkspaces(admins);
        setOrganizationId(admins[0]?.organization_id ?? "");
      })
      .catch((e: unknown) => { if (active) setPageError(e instanceof Error ? e.message : "Could not load"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!organizationId) { setMembers([]); return; }
    let active = true;
    setMembersLoading(true);
    request<{ members: Member[] }>(`/institute-users/${organizationId}`)
      .then((data) => { if (active) setMembers(data.members); })
      .catch((e: unknown) => { if (active) setPageError(e instanceof Error ? e.message : "Could not load"); })
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [organizationId]);

  useEffect(() => {
    if (!showModal) return;
    function handleClick(e: MouseEvent) {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) setShowModal(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showModal]);

  useEffect(() => {
    if (!editMember) return;
    function handleClick(e: MouseEvent) {
      if (editModalRef.current && !editModalRef.current.contains(e.target as Node)) setEditMember(null);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [editMember]);

  async function refreshMembers() {
    const data = await request<{ members: Member[] }>(`/institute-users/${organizationId}`);
    setMembers(data.members);
  }

  function openAddModal() {
    setMode("new"); setFullName(""); setEmail(""); setPassword(""); setAddRole("student");
    setShowPassword(false); setFormError(""); setFormSuccess(""); setShowModal(true);
  }

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !organizationId) return;
    setBusy(true); setFormError(""); setFormSuccess("");
    try {
      const body = { email: email.trim(), role: addRole, ...(mode === "new" ? { fullName: fullName.trim(), password } : {}) };
      await request(`/institute-users/${organizationId}`, { method: "POST", body: JSON.stringify(body) });
      setFormSuccess(mode === "new" ? "New account created and added to institute." : "Existing user added to institute.");
      setFullName(""); setEmail(""); setPassword("");
      await refreshMembers();
    } catch (err: unknown) { setFormError(err instanceof Error ? err.message : "Could not add user"); }
    finally { setBusy(false); }
  }

  function openEditModal(member: Member) {
    setOpenMenu(null);
    setEditMember(member);
    setEditName(member.full_name);
    setEditError("");
    setEditSuccess("");
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editMember || editBusy) return;
    setEditBusy(true); setEditError(""); setEditSuccess("");
    try {
      await request(`/institute-users/${organizationId}/${editMember.membership_id}`, {
        method: "PATCH",
        body: JSON.stringify({ fullName: editName.trim() }),
      });
      setEditSuccess("Name updated.");
      await refreshMembers();
    } catch (err: unknown) { setEditError(err instanceof Error ? err.message : "Could not update user"); }
    finally { setEditBusy(false); }
  }

  async function toggleStatus(member: Member) {
    const id = member.membership_id;
    setActionBusy(id); setOpenMenu(null); setPageError("");
    try {
      await request(`/institute-users/${organizationId}/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: member.status === "active" ? "inactive" : "active" }) });
      await refreshMembers();
    } catch (err: unknown) { setPageError(err instanceof Error ? err.message : "Could not update status"); }
    finally { setActionBusy(null); }
  }

  const filtered = members.filter((m) => {
    if (tabRole !== "all" && m.role !== tabRole) return false;
    if (statusFilter !== "all" && m.status !== statusFilter) return false;
    if (search.trim() && ![m.full_name, m.email].join(" ").toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function changeTab(t: TabRole) { setTabRole(t); setPage(1); }

  const tabs: { key: TabRole; label: string }[] = [
    { key: "all", label: "All users" },
    { key: "institute_admin", label: "Admins" },
    { key: "teacher", label: "Teachers" },
    { key: "student", label: "Students" },
    { key: "coordinator", label: "Coordinators" },
  ];

  const inputStyle: React.CSSProperties = { width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "#15233c", background: "#fbfcff", marginTop: 6 };

  return (
    <>
      {pageError && <p role="alert" style={{ color: "#dc303a", marginBottom: 12, fontSize: 13 }}>{pageError}</p>}

      {loading ? (
        <p className={styles.empty}>Loading...</p>
      ) : workspaces.length === 0 ? (
        <p className={styles.empty}>An active Institute Admin membership is required.</p>
      ) : (
        <>
          <div className={styles.pageHeading}>
            <div>
              <h1>Users</h1>
              <p>Manage admin, teacher, and student accounts.</p>
            </div>
            <div className={styles.headingActions}>
              {workspaces.length > 1 && (
                <select value={organizationId} onChange={(e) => { setMembers([]); setSearch(""); setOrganizationId(e.target.value); setPage(1); }}
                  style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px", fontSize: 13 }}>
                  {workspaces.map((w) => <option key={w.organization_id} value={w.organization_id}>{w.organization_name}</option>)}
                </select>
              )}
              <button onClick={() => setShowImportModal(true)} style={{
                display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 18px",
                borderRadius: 9, fontWeight: 700, fontSize: 13, cursor: "pointer",
                background: "#fff", color: "#1D4ED8", border: "1.5px solid #BFDBFE",
              }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Import Users
              </button>
              <button className={styles.primaryButton} onClick={openAddModal}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Add user
              </button>
            </div>
          </div>

          <div className={styles.panel}>
            <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #e4ebf4", marginBottom: 16 }}>
              {tabs.map((t) => (
                <button key={t.key} onClick={() => changeTab(t.key)} style={{ padding: "10px 18px", fontSize: 13, fontWeight: 600, background: "none", border: "none", borderBottom: tabRole === t.key ? "2px solid #1D4ED8" : "2px solid transparent", color: tabRole === t.key ? "#1D4ED8" : "#6b7f9a", cursor: "pointer", marginBottom: -1 }}>
                  {t.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} aria-hidden="true">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search by name or email"
                  style={{ width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px 9px 38px", fontSize: 13, background: "#fbfcff", boxSizing: "border-box" }} />
              </div>
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 36px 9px 12px", fontSize: 13, background: "#fbfcff", minWidth: 150, appearance: "none", backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7f9a' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 10px center" }}>
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            {membersLoading ? (
              <p className={styles.empty}>Loading members...</p>
            ) : (
              <>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageItems.length === 0 ? (
                        <tr><td colSpan={4} className={styles.empty} style={{ padding: "24px 12px" }}>
                          {filtered.length === 0 ? (members.length === 0 ? "No members yet. Click Add user to get started." : "No members match your search.") : "No results on this page."}
                        </td></tr>
                      ) : (
                        pageItems.map((member) => (
                          <tr key={member.membership_id}>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                <span className={styles.avatar} style={{ background: avatarBackground(member.full_name), color: "#1762ab", flexShrink: 0 }}>{initials(member.full_name)}</span>
                                <div>
                                  <div style={{ fontWeight: 600, fontSize: 13 }}>{member.full_name}</div>
                                  <div style={{ fontSize: 11, color: "#6b7f9a" }}>{member.email}</div>
                                </div>
                              </div>
                            </td>
                            <td><span className={roleBadgeClass(member.role, styles)}>{roleLabel(member.role)}</span></td>
                            <td><span className={`${styles.badge} ${member.status === "active" ? styles.green : styles.red}`}>{member.status === "active" ? "Active" : "Inactive"}</span></td>
                            <td style={{ textAlign: "right", position: "relative" }}>
                              <button aria-label="Actions" onClick={() => setOpenMenu(openMenu === member.membership_id ? null : member.membership_id)} disabled={actionBusy === member.membership_id}
                                style={{ background: "none", border: "1px solid #d4e0ef", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 15, color: "#6b7f9a", letterSpacing: 1 }}>
                                {actionBusy === member.membership_id ? "..." : "···"}
                              </button>
                              {openMenu === member.membership_id && (
                                <div style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", background: "white", border: "1px solid #d4e0ef", borderRadius: 8, boxShadow: "0 4px 16px #1d427122", zIndex: 20, minWidth: 160, overflow: "hidden" }}>
                                  <button onClick={() => openEditModal(member)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#15233c" }}>
                                    Edit name
                                  </button>
                                  <button onClick={() => void toggleStatus(member)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: member.status === "active" ? "#dc303a" : "#078349" }}>
                                    {member.status === "active" ? "Deactivate" : "Activate"}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {filtered.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 16, fontSize: 12, color: "#6b7f9a", flexWrap: "wrap", gap: 8 }}>
                    <span>Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage === 1} aria-label="Previous page"
                        style={{ width: 32, height: 32, borderRadius: 6, border: "1px solid #d4e0ef", background: "white", cursor: safePage === 1 ? "default" : "pointer", color: "#6b7f9a", opacity: safePage === 1 ? 0.4 : 1 }}>‹</button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                        <button key={n} onClick={() => setPage(n)}
                          style={{ width: 32, height: 32, borderRadius: 6, border: "1px solid #d4e0ef", background: n === safePage ? "#1D4ED8" : "white", color: n === safePage ? "white" : "#15233c", fontWeight: n === safePage ? 700 : 400, cursor: "pointer", fontSize: 12 }}>
                          {n}
                        </button>
                      ))}
                      <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages} aria-label="Next page"
                        style={{ width: 32, height: 32, borderRadius: 6, border: "1px solid #d4e0ef", background: "white", cursor: safePage === totalPages ? "default" : "pointer", color: "#6b7f9a", opacity: safePage === totalPages ? 0.4 : 1 }}>›</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {editMember && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div ref={editModalRef} style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 420, boxShadow: "0 8px 40px #1d427144" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <h2 style={{ fontSize: 18, fontWeight: 750, letterSpacing: -0.5 }}>Edit user</h2>
              <button onClick={() => setEditMember(null)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#6b7f9a" }} aria-label="Close">×</button>
            </div>
            {editError && <p role="alert" style={{ color: "#dc303a", fontSize: 13, marginBottom: 14, background: "#fff0f0", border: "1px solid #ffd4d4", borderRadius: 7, padding: "10px 12px" }}>{editError}</p>}
            {editSuccess && <p role="status" style={{ color: "#078349", fontSize: 13, marginBottom: 14, background: "#f0fff5", border: "1px solid #c3f0d4", borderRadius: 7, padding: "10px 12px" }}>{editSuccess}</p>}
            <form onSubmit={(e) => void saveEdit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Full name
                <input value={editName} onChange={(e) => setEditName(e.target.value)} required maxLength={150} disabled={editBusy} style={inputStyle} />
              </label>
              <div style={{ fontSize: 13, color: "#6b7f9a" }}>
                <span style={{ fontWeight: 600, color: "#31425e" }}>Email: </span>{editMember.email}
                <span style={{ marginLeft: 12, fontWeight: 600, color: "#31425e" }}>Role: </span>{roleLabel(editMember.role)}
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button type="button" onClick={() => setEditMember(null)} style={{ flex: 1, padding: "11px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={editBusy} className={styles.primaryButton} style={{ flex: 2, opacity: editBusy ? 0.6 : 1 }}>
                  {editBusy ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div ref={modalRef} style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 480, boxShadow: "0 8px 40px #1d427144" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <h2 style={{ fontSize: 20, fontWeight: 750, letterSpacing: -0.5 }}>Add user</h2>
              <button onClick={() => setShowModal(false)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#6b7f9a" }} aria-label="Close">×</button>
            </div>
            {formError && <p role="alert" style={{ color: "#dc303a", fontSize: 13, marginBottom: 14, background: "#fff0f0", border: "1px solid #ffd4d4", borderRadius: 7, padding: "10px 12px" }}>{formError}</p>}
            {formSuccess && <p role="status" style={{ color: "#078349", fontSize: 13, marginBottom: 14, background: "#f0fff5", border: "1px solid #c3f0d4", borderRadius: 7, padding: "10px 12px" }}>{formSuccess}</p>}
            <form onSubmit={(e) => void handleAdd(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 8 }}>
                {(["new", "existing"] as Mode[]).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} style={{ flex: 1, padding: "8px 0", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer", border: mode === m ? "2px solid #1D4ED8" : "2px solid #d4e0ef", background: mode === m ? "#e8f1ff" : "white", color: mode === m ? "#1D4ED8" : "#6b7f9a" }}>
                    {m === "new" ? "Create new account" : "Existing user"}
                  </button>
                ))}
              </div>
              {mode === "new" && (
                <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                  Full name
                  <input value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={150} autoComplete="name" disabled={busy} placeholder="e.g. Priya Sharma" style={inputStyle} />
                </label>
              )}
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Email address
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" disabled={busy} placeholder="user@example.com" style={inputStyle} />
              </label>
              {mode === "new" && (
                <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                  Password
                  <div style={{ position: "relative" }}>
                    <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} maxLength={256} autoComplete="new-password" disabled={busy} placeholder="Min. 12 characters" style={{ ...inputStyle, paddingRight: 44 }} />
                    <button type="button" onClick={() => setShowPassword((v) => !v)} tabIndex={-1} aria-label={showPassword ? "Hide password" : "Show password"}
                      style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "#6b7f9a", padding: 0, display: "flex", alignItems: "center" }}>
                      {showPassword ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </label>
              )}
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Role
                <select value={addRole} onChange={(e) => setAddRole(e.target.value as InstituteRole)} disabled={busy} style={inputStyle}>
                  <option value="institute_admin">Admin</option>
                  <option value="teacher">Teacher</option>
                  <option value="student">Student</option>
                  <option value="coordinator">Batch Coordinator</option>
                </select>
              </label>
              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button type="button" onClick={() => setShowModal(false)} style={{ flex: 1, padding: "11px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={busy} className={styles.primaryButton} style={{ flex: 2, opacity: busy ? 0.6 : 1 }}>
                  {busy ? "Adding..." : "Add user"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showImportModal && organizationId && (
        <InstituteBulkImport
          orgId={organizationId}
          onClose={() => setShowImportModal(false)}
          onDone={() => void refreshMembers()}
        />
      )}
    </>
  );
}
