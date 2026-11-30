"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import AvatarUploader from "../../../_components/AvatarUploader";
import { API_BASE } from "../../../_lib/api";

type Tab = "profile" | "security" | "notifications" | "institute" | "whatsapp";
type Me = { full_name: string; email: string; avatar_url?: string | null };
type InstituteSettings = { name: string; description: string; contact_email: string; website: string; enrollment_requires_approval: boolean };
type WaMember = { membership_id: string; user_id: string; full_name: string; email: string; role: string; phone: string | null; whatsapp_opted_in: boolean };
type PhoneEdit = Record<string, string>;

export default function AdminSettingsPage() {
  const [activeTab, setActiveTab] = useState<Tab>("profile");
  const [me, setMe] = useState<Me | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState("");
  const [profileError, setProfileError] = useState("");

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  const [notifEnrollment, setNotifEnrollment] = useState(true);
  const [notifSubmission, setNotifSubmission] = useState(true);
  const [notifAnnouncement, setNotifAnnouncement] = useState(true);

  const [orgId, setOrgId] = useState("");
  const [instSettings, setInstSettings] = useState<InstituteSettings>({ name: "", description: "", contact_email: "", website: "", enrollment_requires_approval: false });
  const [instSaving, setInstSaving] = useState(false);
  const [instSuccess, setInstSuccess] = useState("");
  const [instError, setInstError] = useState("");

  const [waMembers, setWaMembers] = useState<WaMember[]>([]);
  const [waLoading, setWaLoading] = useState(false);
  const [waPhoneEdits, setWaPhoneEdits] = useState<PhoneEdit>({});
  const [waSelected, setWaSelected] = useState<Set<string>>(new Set());
  const [waSaving, setWaSaving] = useState(false);
  const [waSuccess, setWaSuccess] = useState("");
  const [waError, setWaError] = useState("");
  const [waSearch, setWaSearch] = useState("");
  const [waRoleFilter, setWaRoleFilter] = useState<"all" | "student" | "teacher" | "coordinator">("all");
  const [waAvailable, setWaAvailable] = useState(false);

  useEffect(() => {
    void fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { user?: Me; memberships?: { organization_id: string; organization_type: string; role: string }[] }) => {
        if (d.user) { setMe(d.user); setFullName(d.user.full_name); setAvatarUrl(d.user.avatar_url ?? null); }
        const adminMembership = d.memberships?.find((m) => m.organization_type === "institute" && m.role === "institute_admin");
        if (adminMembership) setOrgId(adminMembership.organization_id);
      });
  }, []);

  useEffect(() => {
    if (!orgId) return;
    void fetch(`${API_BASE}/auth/institute-settings/${orgId}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success?: boolean; settings?: InstituteSettings }) => {
        if (d.settings) setInstSettings(d.settings);
      })
      .catch(() => {});
  }, [orgId]);

  const loadWaMembers = useCallback(async () => {
    if (!orgId) return;
    setWaLoading(true);
    try {
      const r = await fetch(`${API_BASE}/auth/institute-whatsapp/${orgId}/whatsapp/admin/members`, { credentials: "include", cache: "no-store" });
      const d = await r.json() as { success?: boolean; members?: WaMember[] };
      if (d.members) {
        setWaMembers(d.members);
        const edits: PhoneEdit = {};
        for (const m of d.members) edits[m.user_id] = m.phone ?? "";
        setWaPhoneEdits(edits);
      }
    } catch { /* ignore */ }
    setWaLoading(false);
  }, [orgId]);

  useEffect(() => {
    if (activeTab === "whatsapp" && orgId) {
      void loadWaMembers();
      fetch(`${API_BASE}/auth/institute-whatsapp/${orgId}/whatsapp`, { credentials: "include", cache: "no-store" })
        .then((r) => r.json())
        .then((d: { whatsapp_available?: boolean }) => setWaAvailable(d.whatsapp_available ?? false))
        .catch(() => {});
    }
  }, [activeTab, orgId, loadWaMembers]);

  function toggleWaSelect(userId: string) {
    setWaSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId); else next.add(userId);
      return next;
    });
  }

  function selectAllVisible(members: WaMember[]) {
    setWaSelected((prev) => {
      const next = new Set(prev);
      const allSelected = members.every((m) => next.has(m.user_id));
      if (allSelected) members.forEach((m) => next.delete(m.user_id));
      else members.forEach((m) => next.add(m.user_id));
      return next;
    });
  }

  async function waBulkSave() {
    if (!orgId || waSaving) return;
    setWaSaving(true); setWaError(""); setWaSuccess("");
    const entries = waMembers
      .filter((m) => waSelected.has(m.user_id))
      .map((m) => {
        const phone = waPhoneEdits[m.user_id]?.trim() || undefined;
        return { user_id: m.user_id, ...(phone ? { phone } : {}), whatsapp_opted_in: true };
      });
    if (!entries.length) { setWaError("Select at least one member"); setWaSaving(false); return; }
    const phoneMissing = entries.filter((e) => !e.phone && !waMembers.find((m) => m.user_id === e.user_id)?.phone);
    if (phoneMissing.length) {
      setWaError(`${phoneMissing.length} selected member(s) have no phone number. Add their numbers first.`);
      setWaSaving(false); return;
    }
    try {
      const r = await fetch(`${API_BASE}/auth/institute-whatsapp/${orgId}/whatsapp/admin/bulk-update`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ members: entries }),
      });
      const d = await r.json() as { success?: boolean; updated?: number; message?: string };
      if (d.success) {
        setWaSuccess(`${d.updated ?? entries.length} member(s) updated and opted in.`);
        setWaSelected(new Set());
        void loadWaMembers();
      } else { setWaError(d.message ?? "Failed to update"); }
    } catch { setWaError("Network error"); }
    setWaSaving(false);
  }

  async function waBulkOptOut() {
    if (!orgId || waSaving) return;
    setWaSaving(true); setWaError(""); setWaSuccess("");
    const entries = waMembers
      .filter((m) => waSelected.has(m.user_id))
      .map((m) => ({ user_id: m.user_id, whatsapp_opted_in: false }));
    if (!entries.length) { setWaError("Select at least one member"); setWaSaving(false); return; }
    try {
      const r = await fetch(`${API_BASE}/auth/institute-whatsapp/${orgId}/whatsapp/admin/bulk-update`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ members: entries }),
      });
      const d = await r.json() as { success?: boolean; updated?: number; message?: string };
      if (d.success) {
        setWaSuccess(`${d.updated ?? entries.length} member(s) opted out.`);
        setWaSelected(new Set());
        void loadWaMembers();
      } else { setWaError(d.message ?? "Failed"); }
    } catch { setWaError("Network error"); }
    setWaSaving(false);
  }

  async function waEnableAll() {
    if (!orgId || waSaving) return;
    setWaSaving(true); setWaError(""); setWaSuccess("");
    try {
      const r = await fetch(`${API_BASE}/auth/institute-whatsapp/${orgId}/whatsapp/admin/enable-all`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: waRoleFilter === "all" ? "all" : waRoleFilter }),
      });
      const d = await r.json() as { success?: boolean; opted_in?: number; message?: string };
      if (d.success) {
        setWaSuccess(`${d.opted_in ?? 0} member(s) with phone numbers opted in.`);
        void loadWaMembers();
      } else { setWaError(d.message ?? "Failed"); }
    } catch { setWaError("Network error"); }
    setWaSaving(false);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError(""); setProfileSuccess("");
    if (!fullName.trim()) { setProfileError("Full name cannot be empty"); return; }
    setProfileSaving(true);
    const res = await fetch(`${API_BASE}/auth/profile`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: fullName.trim() }),
    });
    const d = await res.json() as { success?: boolean; message?: string; full_name?: string };
    if (res.ok) {
      setProfileSuccess("Profile saved.");
      if (d.full_name) setMe((prev) => prev ? { ...prev, full_name: d.full_name as string } : prev);
    } else { setProfileError(d.message ?? "Failed to save profile"); }
    setProfileSaving(false);
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(""); setPwSuccess("");
    if (newPw.length < 12) { setPwError("New password must be at least 12 characters"); return; }
    if (newPw !== confirmPw) { setPwError("New passwords do not match"); return; }
    setPwSaving(true);
    const res = await fetch(`${API_BASE}/auth/password/change`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
    });
    const d = await res.json() as { success?: boolean; message?: string };
    if (res.ok) { setPwSuccess("Password updated."); setCurrentPw(""); setNewPw(""); setConfirmPw(""); }
    else { setPwError(d.message ?? "Failed to update password"); }
    setPwSaving(false);
  }

  async function saveInstSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) return;
    setInstSaving(true); setInstError(""); setInstSuccess("");
    const body: Record<string, unknown> = { name: instSettings.name };
    if (instSettings.description !== undefined) body.description = instSettings.description;
    if (instSettings.contact_email !== undefined) body.contact_email = instSettings.contact_email;
    if (instSettings.website !== undefined) body.website = instSettings.website;
    body.enrollment_requires_approval = instSettings.enrollment_requires_approval;
    const res = await fetch(`${API_BASE}/auth/institute-settings/${orgId}`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json() as { success?: boolean; message?: string; name?: string };
    if (res.ok) { setInstSuccess("Institute settings saved."); }
    else { setInstError(d.message ?? "Failed to save settings"); }
    setInstSaving(false);
  }

  const panelStyle: React.CSSProperties = { background: "#fff", border: "1.5px solid #e0eaf5", borderRadius: 16, padding: "24px 28px", marginBottom: 20 };
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 700, color: "#0a1628", marginBottom: 6 };
  const inputStyle: React.CSSProperties = { width: "100%", padding: "10px 14px", borderRadius: 9, border: "1.5px solid #d0dbe8", fontSize: 14, color: "#0a1628", outline: "none" };
  const fieldStyle: React.CSSProperties = { marginBottom: 16 };
  const successStyle: React.CSSProperties = { padding: "10px 14px", borderRadius: 8, background: "#d1fae5", color: "#065f46", fontSize: 13, marginBottom: 14 };
  const errorStyle: React.CSSProperties = { padding: "10px 14px", borderRadius: 8, background: "#fee2e2", color: "#b91c1c", fontSize: 13, marginBottom: 14 };

  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Settings</h1>
          <p>Manage your profile, security, notifications, and institute configuration.</p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 24, flexWrap: "wrap" }}>
        {(["profile", "security", "notifications", "institute", "whatsapp"] as const).map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)} style={{
            padding: "9px 20px", borderRadius: 9, fontWeight: 700, fontSize: 13.5, cursor: "pointer",
            background: activeTab === tab ? "#EFF6FF" : "#fff",
            color: activeTab === tab ? "#1D4ED8" : "#526882",
            border: `1.5px solid ${activeTab === tab ? "#1D4ED8" : "#e0eaf5"}`,
          }}>
            {tab === "profile" ? "Profile" : tab === "security" ? "Security" : tab === "notifications" ? "Notifications" : tab === "institute" ? "Institute" : "WhatsApp"}
          </button>
        ))}
      </div>

      {activeTab === "profile" && (
        <div style={panelStyle}>
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 4, color: "#0a1628" }}>Personal information</h3>
          <p style={{ fontSize: 13, color: "#8898ac", marginBottom: 20 }}>Your account details used across the LMS.</p>
          <div style={{ marginBottom: 24 }}>
            <AvatarUploader
              name={me?.full_name ?? fullName ?? "Admin"}
              avatarUrl={avatarUrl}
              onSaved={(url) => setAvatarUrl(url)}
              size={80}
            />
          </div>
          {profileSuccess && <div style={successStyle}>{profileSuccess}</div>}
          {profileError && <div style={errorStyle}>{profileError}</div>}
          <form onSubmit={(e) => void saveProfile(e)}>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor="admin-fullname">Full name</label>
              <input id="admin-fullname" style={inputStyle} type="text" value={fullName}
                onChange={(e) => setFullName(e.target.value)} autoComplete="name" required />
            </div>
            <div style={fieldStyle}>
              <label style={labelStyle}>Email address</label>
              <input style={{ ...inputStyle, background: "#f8faff", color: "#8898ac" }} type="email" value={me?.email ?? ""} readOnly tabIndex={-1} />
              <span style={{ fontSize: 12, color: "#8898ac" }}>Email cannot be changed here.</span>
            </div>
            <button type="submit" disabled={profileSaving} style={{
              padding: "10px 24px", borderRadius: 9, background: "#1D4ED8", color: "#fff",
              fontWeight: 700, fontSize: 14, border: "none", cursor: "pointer", opacity: profileSaving ? 0.6 : 1,
            }}>
              {profileSaving ? "Saving…" : "Save profile"}
            </button>
          </form>
        </div>
      )}

      {activeTab === "security" && (
        <div style={panelStyle}>
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 4, color: "#0a1628" }}>Change password</h3>
          <p style={{ fontSize: 13, color: "#8898ac", marginBottom: 20 }}>Update your password to keep your account secure.</p>
          <form onSubmit={(e) => void changePassword(e)}>
            {pwError && <div style={errorStyle}>{pwError}</div>}
            {pwSuccess && <div style={successStyle}>{pwSuccess}</div>}
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor="admin-cur-pw">Current password</label>
              <input id="admin-cur-pw" style={inputStyle} type="password" value={currentPw} required
                onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
            </div>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor="admin-new-pw">New password</label>
              <input id="admin-new-pw" style={inputStyle} type="password" value={newPw} required
                onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
              <span style={{ fontSize: 12, color: "#8898ac" }}>Minimum 12 characters</span>
            </div>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor="admin-conf-pw">Confirm new password</label>
              <input id="admin-conf-pw" style={inputStyle} type="password" value={confirmPw} required
                onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
            </div>
            <button type="submit" disabled={pwSaving} style={{
              padding: "10px 24px", borderRadius: 9, background: "#1D4ED8", color: "#fff",
              fontWeight: 700, fontSize: 14, border: "none", cursor: "pointer", opacity: pwSaving ? 0.6 : 1,
            }}>
              {pwSaving ? "Updating…" : "Update password"}
            </button>
          </form>
        </div>
      )}

      {activeTab === "institute" && (
        <div style={panelStyle}>
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 4, color: "#0a1628" }}>Institute configuration</h3>
          <p style={{ fontSize: 13, color: "#8898ac", marginBottom: 20 }}>Manage your institute&apos;s public details and enrollment settings.</p>
          {instSuccess && <div style={{ padding: "10px 14px", borderRadius: 8, background: "#d1fae5", color: "#065f46", fontSize: 13, marginBottom: 14 }}>{instSuccess}</div>}
          {instError && <div style={{ padding: "10px 14px", borderRadius: 8, background: "#fee2e2", color: "#b91c1c", fontSize: 13, marginBottom: 14 }}>{instError}</div>}
          {!orgId && <p style={{ fontSize: 13, color: "#8898ac" }}>No institute found for your account.</p>}
          {orgId && (
            <form onSubmit={(e) => void saveInstSettings(e)}>
              <div style={fieldStyle}>
                <label style={labelStyle} htmlFor="inst-name">Institute name</label>
                <input id="inst-name" style={inputStyle} type="text" value={instSettings.name} required maxLength={200}
                  onChange={(e) => setInstSettings((s) => ({ ...s, name: e.target.value }))} />
              </div>
              <div style={fieldStyle}>
                <label style={labelStyle} htmlFor="inst-desc">Description</label>
                <textarea id="inst-desc" style={{ ...inputStyle, resize: "vertical" }} rows={3} maxLength={2000} value={instSettings.description}
                  onChange={(e) => setInstSettings((s) => ({ ...s, description: e.target.value }))} />
              </div>
              <div style={fieldStyle}>
                <label style={labelStyle} htmlFor="inst-email">Contact email</label>
                <input id="inst-email" style={inputStyle} type="email" maxLength={254} value={instSettings.contact_email}
                  onChange={(e) => setInstSettings((s) => ({ ...s, contact_email: e.target.value }))} />
              </div>
              <div style={fieldStyle}>
                <label style={labelStyle} htmlFor="inst-website">Website</label>
                <input id="inst-website" style={inputStyle} type="url" maxLength={500} placeholder="https://" value={instSettings.website}
                  onChange={(e) => setInstSettings((s) => ({ ...s, website: e.target.value }))} />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", padding: "14px 0", borderTop: "1px solid #e8edf5", marginTop: 4, marginBottom: 16 }}>
                <input type="checkbox" checked={instSettings.enrollment_requires_approval} onChange={(e) => setInstSettings((s) => ({ ...s, enrollment_requires_approval: e.target.checked }))}
                  style={{ width: 18, height: 18, cursor: "pointer", flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#0a1628" }}>Require enrollment approval</div>
                  <div style={{ fontSize: 13, color: "#8898ac" }}>Admins must approve student batch enrollment requests.</div>
                </div>
              </label>
              <button type="submit" disabled={instSaving} style={{
                padding: "10px 24px", borderRadius: 9, background: "#1D4ED8", color: "#fff",
                fontWeight: 700, fontSize: 14, border: "none", cursor: "pointer", opacity: instSaving ? 0.6 : 1,
              }}>
                {instSaving ? "Saving…" : "Save institute settings"}
              </button>
            </form>
          )}
        </div>
      )}

      {activeTab === "notifications" && (
        <div style={panelStyle}>
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 4, color: "#0a1628" }}>Notification preferences</h3>
          <p style={{ fontSize: 13, color: "#8898ac", marginBottom: 20 }}>Choose which events trigger in-app notifications for you.</p>
          {[
            { label: "Student enrollment", desc: "Notify when a new student is enrolled in a batch.", value: notifEnrollment, set: setNotifEnrollment },
            { label: "Assignment submissions", desc: "Notify when a student submits an assignment.", value: notifSubmission, set: setNotifSubmission },
            { label: "Announcements", desc: "Receive institute-wide announcements.", value: notifAnnouncement, set: setNotifAnnouncement },
          ].map(({ label, desc, value, set }) => (
            <label key={label} style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, padding: "16px 0", borderBottom: "1px solid #e8edf5", cursor: "pointer" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0a1628", marginBottom: 3 }}>{label}</div>
                <div style={{ fontSize: 13, color: "#8898ac" }}>{desc}</div>
              </div>
              <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)}
                style={{ width: 18, height: 18, flexShrink: 0, marginTop: 2, cursor: "pointer" }} />
            </label>
          ))}
        </div>
      )}

      {activeTab === "whatsapp" && (() => {
        const roleLabel = (r: string) => r === "institute_admin" ? "Admin" : r === "teacher" ? "Teacher" : r === "coordinator" ? "Coordinator" : "Student";
        const filtered = waMembers.filter((m) => {
          if (waRoleFilter !== "all" && m.role !== waRoleFilter) return false;
          if (waSearch && !m.full_name.toLowerCase().includes(waSearch.toLowerCase()) && !m.email.toLowerCase().includes(waSearch.toLowerCase())) return false;
          return true;
        });
        const allVisibleSelected = filtered.length > 0 && filtered.every((m) => waSelected.has(m.user_id));
        const withPhone = filtered.filter((m) => m.phone || waPhoneEdits[m.user_id]?.trim());
        const optedIn = filtered.filter((m) => m.whatsapp_opted_in);

        return (
          <div style={panelStyle}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 6 }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 4, color: "#0a1628" }}>WhatsApp notifications</h3>
                <p style={{ fontSize: 13, color: "#8898ac", marginBottom: 16 }}>
                  Manage phone numbers and WhatsApp opt-in for all members. Opted-in members with a phone number receive WhatsApp copies of class cancellations, mentoring confirmations, and exam reminders.
                </p>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 99,
                background: waAvailable ? "#d1fae5" : "#fee2e2",
                color: waAvailable ? "#065f46" : "#b91c1c",
              }}>
                {waAvailable ? "Connected" : "Not configured"}
              </span>
            </div>

            {waSuccess && <div style={successStyle}>{waSuccess}</div>}
            {waError && <div style={errorStyle}>{waError}</div>}

            {/* Stats row */}
            <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
              {[
                { label: "Total members", value: waMembers.length, color: "#1D4ED8" },
                { label: "With phone", value: waMembers.filter((m) => m.phone).length, color: "#0d9488" },
                { label: "Opted in", value: waMembers.filter((m) => m.whatsapp_opted_in).length, color: "#16a34a" },
              ].map((s) => (
                <div key={s.label} style={{ background: "#F8FAFC", border: "1px solid #e4ebf4", borderRadius: 10, padding: "10px 16px", minWidth: 120 }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize: 11, color: "#64748b" }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* Filters and actions bar */}
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
              <input
                type="text" placeholder="Search by name or email..." value={waSearch}
                onChange={(e) => setWaSearch(e.target.value)}
                style={{ ...inputStyle, maxWidth: 240, padding: "8px 12px", fontSize: 13 }}
              />
              <select
                value={waRoleFilter}
                onChange={(e) => setWaRoleFilter(e.target.value as typeof waRoleFilter)}
                style={{ padding: "8px 12px", borderRadius: 9, border: "1.5px solid #d0dbe8", fontSize: 13, color: "#0a1628", background: "#fff", cursor: "pointer" }}
              >
                <option value="all">All roles</option>
                <option value="student">Students</option>
                <option value="teacher">Teachers</option>
                <option value="coordinator">Coordinators</option>
              </select>
              <div style={{ flex: 1 }} />
              <button onClick={() => void waEnableAll()} disabled={waSaving} style={{
                padding: "8px 16px", borderRadius: 8, background: "#16a34a", color: "#fff",
                fontWeight: 600, fontSize: 12, border: "none", cursor: "pointer", opacity: waSaving ? 0.6 : 1,
              }}>
                Enable all with phone
              </button>
            </div>

            {waLoading ? (
              <div style={{ textAlign: "center", padding: 40, color: "#8898ac" }}>Loading members...</div>
            ) : (
              <>
                {/* Table */}
                <div style={{ overflowX: "auto", border: "1px solid #e4ebf4", borderRadius: 10 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: "#F8FAFC" }}>
                        <th style={{ padding: "10px 12px", textAlign: "left", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e4ebf4" }}>
                          <input type="checkbox" checked={allVisibleSelected} onChange={() => selectAllVisible(filtered)}
                            style={{ width: 16, height: 16, cursor: "pointer" }} />
                        </th>
                        <th style={{ padding: "10px 12px", textAlign: "left", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e4ebf4" }}>Name</th>
                        <th style={{ padding: "10px 12px", textAlign: "left", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e4ebf4" }}>Role</th>
                        <th style={{ padding: "10px 12px", textAlign: "left", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e4ebf4", minWidth: 180 }}>Phone (E.164)</th>
                        <th style={{ padding: "10px 12px", textAlign: "center", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e4ebf4" }}>WhatsApp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 && (
                        <tr><td colSpan={5} style={{ padding: 24, textAlign: "center", color: "#8898ac" }}>No members found</td></tr>
                      )}
                      {filtered.map((m) => (
                        <tr key={m.membership_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "8px 12px" }}>
                            <input type="checkbox" checked={waSelected.has(m.user_id)} onChange={() => toggleWaSelect(m.user_id)}
                              style={{ width: 16, height: 16, cursor: "pointer" }} />
                          </td>
                          <td style={{ padding: "8px 12px" }}>
                            <div style={{ fontWeight: 600, color: "#0a1628" }}>{m.full_name}</div>
                            <div style={{ fontSize: 11, color: "#8898ac" }}>{m.email}</div>
                          </td>
                          <td style={{ padding: "8px 12px" }}>
                            <span style={{
                              fontSize: 11, fontWeight: 600, padding: "3px 8px", borderRadius: 6,
                              background: m.role === "student" ? "#FEF3C7" : m.role === "teacher" ? "#EDE9FE" : m.role === "coordinator" ? "#D1FAE5" : "#DBEAFE",
                              color: m.role === "student" ? "#92400E" : m.role === "teacher" ? "#6B21A8" : m.role === "coordinator" ? "#065F46" : "#1E40AF",
                            }}>
                              {roleLabel(m.role)}
                            </span>
                          </td>
                          <td style={{ padding: "8px 12px" }}>
                            <input
                              type="text" placeholder="+919876543210"
                              value={waPhoneEdits[m.user_id] ?? ""}
                              onChange={(e) => setWaPhoneEdits((p) => ({ ...p, [m.user_id]: e.target.value }))}
                              style={{
                                width: "100%", padding: "6px 10px", borderRadius: 7, fontSize: 13,
                                border: `1.5px solid ${waPhoneEdits[m.user_id] && !/^\+[1-9]\d{6,14}$/.test(waPhoneEdits[m.user_id]) ? "#fca5a5" : "#d0dbe8"}`,
                                color: "#0a1628", outline: "none",
                              }}
                            />
                          </td>
                          <td style={{ padding: "8px 12px", textAlign: "center" }}>
                            {m.whatsapp_opted_in ? (
                              <span style={{ fontSize: 11, fontWeight: 600, color: "#16a34a", background: "#D1FAE5", padding: "3px 8px", borderRadius: 6 }}>On</span>
                            ) : (
                              <span style={{ fontSize: 11, fontWeight: 600, color: "#8898ac", background: "#F1F5F9", padding: "3px 8px", borderRadius: 6 }}>Off</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bulk action bar */}
                {waSelected.size > 0 && (
                  <div style={{
                    display: "flex", alignItems: "center", gap: 10, marginTop: 14,
                    padding: "12px 16px", background: "#EFF6FF", border: "1px solid #BFDBFE", borderRadius: 10,
                  }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "#1E40AF" }}>{waSelected.size} selected</span>
                    <div style={{ flex: 1 }} />
                    <button onClick={() => void waBulkSave()} disabled={waSaving} style={{
                      padding: "7px 16px", borderRadius: 8, background: "#1D4ED8", color: "#fff",
                      fontWeight: 600, fontSize: 12, border: "none", cursor: "pointer", opacity: waSaving ? 0.6 : 1,
                    }}>
                      {waSaving ? "Saving..." : "Save phones & opt in"}
                    </button>
                    <button onClick={() => void waBulkOptOut()} disabled={waSaving} style={{
                      padding: "7px 16px", borderRadius: 8, background: "#fff", color: "#dc2626",
                      fontWeight: 600, fontSize: 12, border: "1.5px solid #fca5a5", cursor: "pointer", opacity: waSaving ? 0.6 : 1,
                    }}>
                      Opt out
                    </button>
                    <button onClick={() => setWaSelected(new Set())} style={{
                      padding: "7px 12px", borderRadius: 8, background: "#fff", color: "#64748b",
                      fontWeight: 600, fontSize: 12, border: "1.5px solid #d0dbe8", cursor: "pointer",
                    }}>
                      Clear
                    </button>
                  </div>
                )}

                <p style={{ fontSize: 11, color: "#94a3b8", marginTop: 12 }}>
                  Select members, enter their phone numbers (E.164 format: +country code followed by number), then click &quot;Save phones &amp; opt in&quot;.
                  Or click &quot;Enable all with phone&quot; to opt in everyone who already has a phone number.
                </p>
              </>
            )}
          </div>
        );
      })()}
    </>
  );
}
