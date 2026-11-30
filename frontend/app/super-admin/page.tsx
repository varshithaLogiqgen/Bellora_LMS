"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import styles from "../company/_components/BelloraDashboard.module.css";
import AskBellora from "../_components/AskBellora";
import WelcomeToast from "../_components/WelcomeToast";
import { API_BASE } from "../_lib/api";

const API = `${API_BASE}/super-admin`;

type Section = "overview" | "organizations" | "invitations" | "activity";

type Stats = { companies: number; institutes: number; active: number; suspended: number };
type Org = {
  id: string; name: string; type: "company" | "institute"; status: "active" | "suspended";
  created_at: string; suspended_at: string | null;
  invitation_id: string | null; invitation_email: string | null;
  invitation_role: string | null; invitation_expires_at: string | null;
  invitation_consumed_at: string | null;
};
type Invitation = {
  id: string; organization_id: string; organization_name: string;
  organization_type: string; email: string; role: string;
  expires_at: string; consumed_at: string | null; created_at: string;
};
type Activity = {
  id: string; action: string; organization_name: string;
  organization_id: string | null; actor_name: string; created_at: string;
};
type AdminUser = { id: string; full_name: string; email: string };

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function fmtDate(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function invStatus(inv: { expires_at: string; consumed_at: string | null }) {
  if (inv.consumed_at) return "accepted";
  if (new Date(inv.expires_at) < new Date()) return "expired";
  return "pending";
}

function initials(name: string) {
  return name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

const actionLabel: Record<string, string> = {
  org_created: "Organization created",
  org_suspended: "Organization suspended",
  org_reactivated: "Organization reactivated",
  invitation_replaced: "Invitation regenerated",
};

const badgeTone: Record<string, string> = {
  company: "blue",
  institute: "purple",
  active: "green",
  suspended: "red",
  pending: "amber",
  expired: "red",
  accepted: "green",
};

function Badge({ children, tone = "blue" }: { children: ReactNode; tone?: string }) {
  return <span className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}

function NavIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v12h5v-7h4v7h5V9" /></>,
    building: <><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /><line x1="12" y1="12" x2="12" y2="16" /><line x1="10" y1="14" x2="14" y2="14" /></>,
    mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></>,
    log: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></>,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
    plus: <path d="M12 4v16M4 12h16" />,
    search: <><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" /></>,
    check: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="m8 12 3 3 5-6" /></>,
    pause: <><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></>,
    menu: <path d="M3 5h18M3 12h18M3 19h18" />,
    close: <path d="M18 6 6 18M6 6l12 12" />,
    copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
    refresh: <><path d="M21 2v6h-6" /><path d="M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" /></>,
    book: <path d="M12 5v16M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2Z" />,
  };
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? paths.book}
    </svg>
  );
}

function Panel({ title, subtitle, action, children }: {
  title: string; subtitle?: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function SuperAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AdminUser | null>(null);
  const [section, setSection] = useState<Section>("overview");
  const [authLoading, setAuthLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // ── Overview ──
  const [stats, setStats] = useState<Stats | null>(null);
  const [recentOrgs, setRecentOrgs] = useState<Org[]>([]);
  const [pendingInv, setPendingInv] = useState<{ organization_name: string; organization_type: string; invitation_expires_at: string; invitation_consumed_at: string | null }[]>([]);
  const [recentActivity, setRecentActivity] = useState<Activity[]>([]);

  // ── Organizations ──
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [orgSearch, setOrgSearch] = useState("");
  const [orgTypeFilter, setOrgTypeFilter] = useState("");
  const [orgStatusFilter, setOrgStatusFilter] = useState("");
  const [selectedOrg, setSelectedOrg] = useState<Org | null>(null);

  // ── Invitations ──
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [invLoading, setInvLoading] = useState(false);
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});

  // ── Activity ──
  const [activity, setActivity] = useState<Activity[]>([]);
  const [actLoading, setActLoading] = useState(false);

  // ── Add org modal ──
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState("");
  const [addType, setAddType] = useState<"company" | "institute">("company");
  const [addEmail, setAddEmail] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState("");
  const [newLink, setNewLink] = useState("");

  // ── Misc ──
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [pageError, setPageError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("bellora_sidebar_collapsed") === "1"); } catch {}
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("bellora_sidebar_collapsed", next ? "1" : "0"); } catch {}
      return next;
    });
  }

  // Auth check
  useEffect(() => {
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) { router.replace("/login?mode=platform"); return; }
        const d = await r.json();
        setUser(d.user);
      })
      .catch(() => setPageError("Could not connect to Bellora. Check the backend is running."))
      .finally(() => setAuthLoading(false));
  }, [router]);

  const loadOverview = useCallback(async () => {
    const r = await fetch(`${API}/overview`, { credentials: "include", cache: "no-store" });
    const d = await r.json();
    if (r.ok) {
      setStats(d.stats);
      setRecentOrgs(d.recentOrganizations);
      setPendingInv(d.pendingInvitations);
      setRecentActivity(d.recentActivity);
    }
  }, []);

  const loadOrgs = useCallback(async () => {
    setOrgsLoading(true);
    try {
      const params = new URLSearchParams();
      if (orgTypeFilter) params.set("type", orgTypeFilter);
      if (orgStatusFilter) params.set("status", orgStatusFilter);
      if (orgSearch.trim()) params.set("search", orgSearch.trim());
      const r = await fetch(`${API}/organizations?${params}`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (r.ok) setOrgs(d.organizations);
    } finally { setOrgsLoading(false); }
  }, [orgTypeFilter, orgStatusFilter, orgSearch]);

  const loadInvitations = useCallback(async () => {
    setInvLoading(true);
    try {
      const r = await fetch(`${API}/invitations`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (r.ok) setInvitations(d.invitations);
    } finally { setInvLoading(false); }
  }, []);

  const loadActivity = useCallback(async () => {
    setActLoading(true);
    try {
      const r = await fetch(`${API}/activity`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (r.ok) setActivity(d.activity);
    } finally { setActLoading(false); }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (section === "overview") loadOverview();
    if (section === "organizations") loadOrgs();
    if (section === "invitations") loadInvitations();
    if (section === "activity") loadActivity();
  }, [section, authLoading, loadOverview, loadOrgs, loadInvitations, loadActivity]);

  async function signOut() {
    await fetch(`${API_BASE}/auth/logout`, { method: "POST", credentials: "include" });
    router.replace("/login");
  }

  async function addOrg(e: FormEvent) {
    e.preventDefault();
    if (addBusy) return;
    setAddBusy(true); setAddError(""); setNewLink("");
    try {
      const r = await fetch(`${API}/organizations`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: addName.trim(), type: addType, adminEmail: addEmail.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? "Could not create organization.");
      setNewLink(d.inviteLink);
      setInviteLinks((p) => ({ ...p, [d.organizationId]: d.inviteLink }));
      loadOverview();
      if (section === "organizations") loadOrgs();
      if (section === "invitations") loadInvitations();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Could not create organization.");
    } finally { setAddBusy(false); }
  }

  function resetAddForm() {
    setAddName(""); setAddType("company"); setAddEmail("");
    setAddBusy(false); setAddError(""); setNewLink("");
  }

  async function suspend(orgId: string) {
    setActionBusy(orgId + "-suspend");
    try {
      const r = await fetch(`${API}/organizations/${orgId}/suspend`, { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!r.ok) { setPageError(d.message ?? "Could not suspend."); return; }
      reload(orgId);
    } finally { setActionBusy(null); }
  }

  async function reactivate(orgId: string) {
    setActionBusy(orgId + "-reactivate");
    try {
      const r = await fetch(`${API}/organizations/${orgId}/reactivate`, { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!r.ok) { setPageError(d.message ?? "Could not reactivate."); return; }
      reload(orgId);
    } finally { setActionBusy(null); }
  }

  async function regenerate(orgId: string) {
    setActionBusy(orgId + "-regen");
    try {
      const r = await fetch(`${API}/organizations/${orgId}/invitation/regenerate`, { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!r.ok) { setPageError(d.message ?? "Could not regenerate."); return; }
      setInviteLinks((p) => ({ ...p, [orgId]: d.inviteLink }));
      copyLink(orgId, d.inviteLink);
      reload(orgId);
    } finally { setActionBusy(null); }
  }

  function reload(updatedOrgId?: string) {
    if (section === "overview") loadOverview();
    if (section === "organizations") loadOrgs();
    if (section === "invitations") loadInvitations();
    if (section === "activity") loadActivity();
    if (selectedOrg && updatedOrgId) {
      fetch(`${API}/organizations`, { credentials: "include", cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          const updated = d.organizations?.find((o: Org) => o.id === selectedOrg.id);
          if (updated) setSelectedOrg(updated);
        });
    }
  }

  function copyLink(key: string, link: string) {
    navigator.clipboard.writeText(link).catch(() => {});
    setCopied(key);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(null), 2000);
  }

  const displayName = user?.full_name ?? "Admin";
  const userInitials = initials(displayName);

  if (authLoading) {
    return (
      <div className={styles.app} style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh" }}>
        <p style={{ color: "var(--muted)" }}>Loading…</p>
      </div>
    );
  }

  const navItems: { key: Section; icon: string; label: string }[] = [
    { key: "overview", icon: "home", label: "Overview" },
    { key: "organizations", icon: "building", label: "Organizations" },
    { key: "invitations", icon: "mail", label: "Invitations" },
    { key: "activity", icon: "log", label: "Activity Log" },
  ];

  const pageTitles: Record<Section, { title: string; sub: string }> = {
    overview: { title: "Platform Overview", sub: "Manage all organizations and first-admin onboarding." },
    organizations: { title: "Organizations", sub: "Search, filter, suspend, and reactivate organizations." },
    invitations: { title: "Invitations", sub: "Track first-admin invitation status across all organizations." },
    activity: { title: "Activity Log", sub: "All platform-level actions performed by Super Admins." },
  };

  function OrgTableRows({ rows }: { rows: Org[] }) {
    return (
      <>
        {rows.map((org) => (
          <tr key={org.id}>
            <td>
              <div className={styles.person}>
                <span className={`${styles.statIcon} ${org.type === "company" ? styles.blue : styles.purple}`}
                  style={{ width: 32, height: 32 }}>
                  <NavIcon name="building" />
                </span>
                <div>
                  <b>{org.name}</b>
                  <small>{fmtDate(org.created_at)}</small>
                </div>
              </div>
            </td>
            <td><Badge tone={badgeTone[org.type]}>{org.type === "company" ? "Company" : "Institute"}</Badge></td>
            <td><Badge tone={badgeTone[org.status]}>{org.status === "active" ? "Active" : "Suspended"}</Badge></td>
            <td>
              <button className={styles.outlineButton} style={{ minHeight: 32, padding: "5px 13px", fontSize: 12 }}
                onClick={() => setSelectedOrg(org)}>
                View details
              </button>
            </td>
          </tr>
        ))}
      </>
    );
  }

  const pendingCount = pendingInv.filter((i) =>
    invStatus({ expires_at: i.invitation_expires_at, consumed_at: i.invitation_consumed_at }) === "pending"
  ).length;

  return (
    <div className={styles.app}>
      {mobileOpen && (
        <button className={styles.scrim} aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
      )}

      {/* Sidebar */}
      <aside className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""} ${collapsed ? styles.sidebarCollapsed : ""}`}>
        <nav aria-label="Platform navigation">
          {navItems.map((item) => (
            <button key={item.key} className={section === item.key ? styles.navActive : ""}
              onClick={() => { setSection(item.key); setMobileOpen(false); }}
              title={collapsed ? item.label : undefined}>
              <NavIcon name={item.icon} />
              <span className={styles.navLabel}>{item.label}</span>
            </button>
          ))}
        </nav>

        <button onClick={toggleCollapsed} className={styles.collapseBtn}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {collapsed ? <path d="M9 18l6-6-6-6" /> : <path d="M15 18l-6-6 6-6" />}
          </svg>
        </button>

        <div className={styles.sidebarBottom}>
          <span style={{ fontWeight: 600, color: "#c5d8f0" }}>{displayName}</span>
          <small>Super Admin</small>
          <button onClick={signOut} style={{ background: "none", border: "none", color: "#64c4ff", fontSize: 12, cursor: "pointer", padding: 0, textAlign: "left", display: "flex", alignItems: "center", gap: 5 }}>
            <NavIcon name="logout" /> Sign out
          </button>
        </div>
      </aside>

      {/* Main workspace */}
      <div className={`${styles.workspace} ${collapsed ? styles.workspaceCollapsed : ""}`}>
        {/* Topbar */}
        <header className={styles.topbar}>
          <button className={`${styles.iconButton} ${styles.mobileToggle}`}
            aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
            <NavIcon name="menu" />
          </button>

          <a href="/" className={styles.topbarBrand}>
            <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
              <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
              <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
            </svg>
            <span className={styles.topbarBrandText}>
              <b>Bellora</b>
              <small>L M S</small>
            </span>
          </a>

          <span className={styles.topbarSep} aria-hidden="true" />

          <div className={styles.topbarOrg}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4a6880" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
              <path d="M12 2l10 5-10 5L2 7z" /><path d="M2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            <span className={styles.topbarOrgName}>Platform Admin</span>
          </div>

          <div className={styles.topActions}>
            <span className={styles.topDivider} />
            <details style={{ position: "relative", flexShrink: 0 }}>
              <summary style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", listStyle: "none", padding: "5px 8px", borderRadius: 10 }}>
                <span className={styles.avatar}>{userInitials}</span>
                <span className={styles.profile}>
                  <b>{displayName}</b>
                  <span>Super Admin</span>
                </span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8fa5be" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
                <span className="sr-only">Open account menu</span>
              </summary>
              <div style={{ position: "absolute", right: 0, top: "calc(100% + 12px)", width: "260px", maxWidth: "calc(100vw - 32px)", padding: "10px", borderRadius: "14px", border: "1px solid #dce5f2", background: "#ffffff", color: "#173457", boxShadow: "0 12px 36px rgba(16,39,74,0.14)", zIndex: 50 }}>
                <div style={{ padding: "10px 12px 14px", borderBottom: "1px solid #e8eef6", marginBottom: "6px" }}>
                  <strong>{displayName}</strong>
                  <p style={{ marginTop: "4px", fontSize: "12px", color: "#687b93", overflowWrap: "anywhere" }}>{user?.email}</p>
                </div>
                {[
                  ["Bellora home", "/"],
                  ["Change password", "/account/password"],
                ].map(([label, href]) => (
                  <a key={href} href={href} style={{ display: "block", padding: "10px 12px", fontSize: "13px", borderRadius: "8px" }}>{label}</a>
                ))}
                <button onClick={signOut} style={{ display: "block", width: "100%", padding: "10px 12px", marginTop: "6px", border: 0, borderRadius: "8px", background: "#fff1f2", color: "#b42336", textAlign: "left", fontSize: "13px", fontFamily: "inherit", cursor: "pointer" }}>
                  Sign out
                </button>
              </div>
            </details>
          </div>
        </header>

        {/* Content */}
        <main className={styles.main}>
          {pageError && (
            <div className={styles.notice} style={{ background: "#fff0f1", borderColor: "#f3ccd4", color: "#a3212a", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 20 }}>
              {pageError}
              <button onClick={() => setPageError("")} style={{ background: "none", border: "none", cursor: "pointer", color: "#a3212a", fontSize: 16 }}>✕</button>
            </div>
          )}

          <div className={styles.pageHeading}>
            <div>
              <h1>{pageTitles[section].title}</h1>
              <p>{pageTitles[section].sub}</p>
            </div>
            <div className={styles.headingActions}>
              <button className={styles.primaryButton} onClick={() => { resetAddForm(); setShowAdd(true); }}>
                <NavIcon name="plus" /> Add organization
              </button>
            </div>
          </div>

          {/* ── OVERVIEW ── */}
          {section === "overview" && (
            <>
              <div className={styles.stats}>
                {[
                  { label: "Companies", value: stats?.companies, icon: "building", tone: "blue" },
                  { label: "Institutes", value: stats?.institutes, icon: "book", tone: "purple" },
                  { label: "Active organizations", value: stats?.active, icon: "users", tone: "green" },
                  { label: "Suspended", value: stats?.suspended, icon: "pause", tone: "red" },
                ].map(({ label, value, icon, tone }) => (
                  <div className={styles.stat} key={label}>
                    <span className={`${styles.statIcon} ${styles[tone]}`}><NavIcon name={icon} /></span>
                    <div>
                      <p>{label}</p>
                      <strong>{value ?? "—"}</strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className={styles.middleGrid}>
                <Panel title="Organizations" subtitle="Most recently created organizations."
                  action={<button className={styles.textButton} onClick={() => setSection("organizations")}>View all →</button>}>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Organization</th><th>Type</th><th>Status</th><th>Action</th></tr></thead>
                      <tbody>
                        {recentOrgs.length === 0
                          ? <tr><td colSpan={4}><p className={styles.empty}>No organizations yet.</p></td></tr>
                          : <OrgTableRows rows={recentOrgs} />
                        }
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <Panel title="First-admin invitations"
                  action={pendingCount > 0 ? <Badge>{pendingCount} pending</Badge> : undefined}>
                  {pendingInv.length === 0
                    ? <p className={styles.empty}>No pending invitations.</p>
                    : (
                      <div className={styles.list}>
                        {pendingInv.slice(0, 6).map((inv, i) => {
                          const st = invStatus({ expires_at: inv.invitation_expires_at, consumed_at: inv.invitation_consumed_at });
                          return (
                            <div className={styles.listRow} key={i} style={{ cursor: "default" }}>
                              <span className={`${styles.statIcon} ${inv.organization_type === "company" ? styles.blue : styles.purple}`}
                                style={{ width: 36, height: 36 }}>
                                <NavIcon name="building" />
                              </span>
                              <span className={styles.rowText}>
                                <b>{inv.organization_name}</b>
                              </span>
                              <Badge tone={badgeTone[st]}>{st.charAt(0).toUpperCase() + st.slice(1)}</Badge>
                            </div>
                          );
                        })}
                      </div>
                    )
                  }
                  {pendingInv.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <button className={styles.primaryButton} style={{ width: "100%" }} onClick={() => setSection("invitations")}>
                        View all invitations →
                      </button>
                    </div>
                  )}
                </Panel>
              </div>

              <Panel title="Recent activity" subtitle="Latest platform-level actions."
                action={<button className={styles.textButton} onClick={() => setSection("activity")}>View all →</button>}>
                {recentActivity.length === 0
                  ? <p className={styles.empty}>No activity recorded yet.</p>
                  : (
                    <div className={styles.list}>
                      {recentActivity.map((a) => (
                        <div className={styles.listRow} key={a.id} style={{ cursor: "default" }}>
                          <span className={`${styles.statIcon} ${styles.blue}`} style={{ width: 36, height: 36 }}>
                            <NavIcon name="log" />
                          </span>
                          <span className={styles.rowText}>
                            <b>{actionLabel[a.action]} · {a.organization_name}</b>
                            <small>Platform Admin · {timeAgo(a.created_at)}</small>
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                }
              </Panel>
            </>
          )}

          {/* ── ORGANIZATIONS ── */}
          {section === "organizations" && (
            <Panel title="All Organizations" subtitle="Search, filter, and manage every organization on the platform."
              action={
                <div className={styles.tableTools}>
                  <select aria-label="Filter by type" value={orgTypeFilter} onChange={(e) => setOrgTypeFilter(e.target.value)}>
                    <option value="">All types</option>
                    <option value="company">Company</option>
                    <option value="institute">Institute</option>
                  </select>
                  <select aria-label="Filter by status" value={orgStatusFilter} onChange={(e) => setOrgStatusFilter(e.target.value)}>
                    <option value="">All statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  <input aria-label="Search organizations" placeholder="Search…" value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && loadOrgs()} />
                  <button className={styles.outlineButton} style={{ minHeight: 36 }} onClick={loadOrgs}>Search</button>
                </div>
              }>
              {orgsLoading
                ? <p className={styles.empty}>Loading…</p>
                : orgs.length === 0
                  ? <p className={styles.empty}>No organizations found.</p>
                  : (
                    <div className={styles.tableWrap}>
                      <table>
                        <thead><tr><th>Organization</th><th>Type</th><th>Status</th><th>Action</th></tr></thead>
                        <tbody><OrgTableRows rows={orgs} /></tbody>
                      </table>
                    </div>
                  )
              }
            </Panel>
          )}

          {/* ── INVITATIONS ── */}
          {section === "invitations" && (
            <Panel title="First-admin Invitations" subtitle="One invitation per organization. Copy or regenerate links here.">
              {invLoading
                ? <p className={styles.empty}>Loading…</p>
                : invitations.length === 0
                  ? <p className={styles.empty}>No invitations have been created yet.</p>
                  : (
                    <div className={styles.tableWrap}>
                      <table>
                        <thead>
                          <tr>
                            <th>Organization</th>
                            <th>Invited email</th>
                            <th>Role</th>
                            <th>Status</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {invitations.map((inv) => {
                            const st = invStatus({ expires_at: inv.expires_at, consumed_at: inv.consumed_at });
                            const link = inviteLinks[inv.organization_id];
                            const isBusy = actionBusy === `${inv.organization_id}-regen`;
                            return (
                              <tr key={inv.id}>
                                <td>
                                  <div className={styles.person}>
                                    <span className={`${styles.statIcon} ${inv.organization_type === "company" ? styles.blue : styles.purple}`}
                                      style={{ width: 32, height: 32 }}>
                                      <NavIcon name="building" />
                                    </span>
                                    <div>
                                      <b>{inv.organization_name}</b>
                                      <small><Badge tone={badgeTone[inv.organization_type]}>{inv.organization_type}</Badge></small>
                                    </div>
                                  </div>
                                </td>
                                <td>{inv.email}</td>
                                <td style={{ fontSize: 12 }}>{inv.role.replace("_", " ")}</td>
                                <td><Badge tone={badgeTone[st]}>{st.charAt(0).toUpperCase() + st.slice(1)}</Badge></td>
                                <td>
                                  {st !== "accepted" && (
                                    <div style={{ display: "flex", gap: 8 }}>
                                      {link && (
                                        <button className={styles.outlineButton} style={{ minHeight: 32, padding: "5px 11px", fontSize: 12, gap: 5 }}
                                          onClick={() => copyLink(inv.organization_id, link)}>
                                          <NavIcon name="copy" />
                                          {copied === inv.organization_id ? "Copied!" : "Copy"}
                                        </button>
                                      )}
                                      <button className={styles.outlineButton} style={{ minHeight: 32, padding: "5px 11px", fontSize: 12, gap: 5 }}
                                        disabled={isBusy} onClick={() => regenerate(inv.organization_id)}>
                                        <NavIcon name="refresh" />
                                        {isBusy ? "…" : link ? "New link" : "Get link"}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
              }
            </Panel>
          )}

          {/* ── ACTIVITY LOG ── */}
          {section === "activity" && (
            <Panel title="Activity Log" subtitle="Complete log of all platform-level admin actions.">
              {actLoading
                ? <p className={styles.empty}>Loading…</p>
                : activity.length === 0
                  ? <p className={styles.empty}>No activity has been recorded yet.</p>
                  : (
                    <div className={styles.tableWrap}>
                      <table>
                        <thead>
                          <tr><th>Action</th><th>Organization</th><th>Actor</th><th>Time</th></tr>
                        </thead>
                        <tbody>
                          {activity.map((a) => (
                            <tr key={a.id}>
                              <td><b>{actionLabel[a.action]}</b></td>
                              <td>{a.organization_name}</td>
                              <td>{a.actor_name}</td>
                              <td style={{ whiteSpace: "nowrap", color: "var(--muted)", fontSize: 12 }}>{timeAgo(a.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
              }
            </Panel>
          )}
        </main>
      </div>

      {/* ── Org detail panel ── */}
      {selectedOrg && (
        <>
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.35)", zIndex: 40 }}
            onClick={() => setSelectedOrg(null)} />
          <aside style={{
            position: "fixed", right: 0, top: 0, bottom: 0, width: 400, maxWidth: "90vw",
            background: "#fff", zIndex: 50, boxShadow: "-4px 0 32px rgba(13,24,41,.15)",
            display: "flex", flexDirection: "column", overflow: "hidden",
          }}>
            <div style={{ padding: "24px 24px 20px", borderBottom: "1px solid #e1eaf4", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: -0.3 }}>{selectedOrg.name}</h2>
                <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Badge tone={badgeTone[selectedOrg.type]}>{selectedOrg.type === "company" ? "Company" : "Institute"}</Badge>
                  <Badge tone={badgeTone[selectedOrg.status]}>{selectedOrg.status === "active" ? "Active" : "Suspended"}</Badge>
                </div>
              </div>
              <button onClick={() => setSelectedOrg(null)} className={styles.iconButton} aria-label="Close" style={{ marginTop: 2 }}>
                <NavIcon name="close" />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--muted)", marginBottom: 5 }}>Created</div>
                <div>{fmtDate(selectedOrg.created_at)}</div>
              </div>
              {selectedOrg.suspended_at && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--muted)", marginBottom: 5 }}>Suspended on</div>
                  <div>{fmtDate(selectedOrg.suspended_at)}</div>
                </div>
              )}
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--muted)", marginBottom: 5 }}>First admin invitation</div>
                {selectedOrg.invitation_email ? (
                  <div>
                    <div style={{ fontSize: 13 }}>{selectedOrg.invitation_email}</div>
                    <div style={{ marginTop: 6 }}>
                      {(() => {
                        const st = selectedOrg.invitation_consumed_at ? "accepted"
                          : selectedOrg.invitation_expires_at && new Date(selectedOrg.invitation_expires_at) < new Date() ? "expired"
                          : "pending";
                        return <Badge tone={badgeTone[st]}>{st.charAt(0).toUpperCase() + st.slice(1)}</Badge>;
                      })()}
                    </div>
                    {selectedOrg.invitation_expires_at && !selectedOrg.invitation_consumed_at && (
                      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 5 }}>
                        Expires {fmtDate(selectedOrg.invitation_expires_at)}
                      </div>
                    )}
                    {inviteLinks[selectedOrg.id] && (
                      <div style={{ marginTop: 14, padding: "12px 14px", background: "#f0f7ff", border: "1px solid #c8defa", borderRadius: 10 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#1D4ED8", marginBottom: 8 }}>Invite link</div>
                        <div style={{ fontSize: 11, color: "var(--muted)", wordBreak: "break-all", fontFamily: "monospace", marginBottom: 10 }}>
                          {inviteLinks[selectedOrg.id]}
                        </div>
                        <button className={styles.outlineButton} style={{ width: "100%", minHeight: 34, fontSize: 12, gap: 6 }}
                          onClick={() => copyLink(selectedOrg.id, inviteLinks[selectedOrg.id])}>
                          <NavIcon name="copy" />
                          {copied === selectedOrg.id ? "Copied!" : "Copy invite link"}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ color: "var(--muted)", fontSize: 13 }}>No invitation created.</div>
                )}
              </div>
            </div>

            <div style={{ padding: "16px 24px", borderTop: "1px solid #e1eaf4", display: "flex", gap: 10, flexWrap: "wrap" }}>
              {!selectedOrg.invitation_consumed_at && selectedOrg.invitation_id && selectedOrg.status === "active" && (
                <button className={styles.outlineButton} style={{ minHeight: 36, fontSize: 12, gap: 6 }}
                  disabled={actionBusy === `${selectedOrg.id}-regen`}
                  onClick={() => regenerate(selectedOrg.id)}>
                  <NavIcon name="refresh" />
                  {actionBusy === `${selectedOrg.id}-regen` ? "Generating…" : inviteLinks[selectedOrg.id] ? "New invite link" : "Copy invite link"}
                </button>
              )}
              {selectedOrg.status === "active"
                ? (
                  <button style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "7px 15px", border: "1.5px solid #fecaca", borderRadius: 8, background: "#fff", color: "#dc2626", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                    disabled={actionBusy === `${selectedOrg.id}-suspend`}
                    onClick={() => suspend(selectedOrg.id)}>
                    <NavIcon name="pause" />
                    {actionBusy === `${selectedOrg.id}-suspend` ? "Suspending…" : "Suspend organization"}
                  </button>
                ) : (
                  <button className={styles.outlineButton} style={{ minHeight: 36, fontSize: 12, gap: 6 }}
                    disabled={actionBusy === `${selectedOrg.id}-reactivate`}
                    onClick={() => reactivate(selectedOrg.id)}>
                    <NavIcon name="check" />
                    {actionBusy === `${selectedOrg.id}-reactivate` ? "Reactivating…" : "Reactivate organization"}
                  </button>
                )
              }
            </div>
          </aside>
        </>
      )}

      {/* ── Add org modal ── */}
      {showAdd && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
          onClick={(e) => { if (e.target === e.currentTarget && !newLink) { setShowAdd(false); resetAddForm(); } }}>
          <div style={{ background: "#fff", borderRadius: 16, padding: 32, width: "100%", maxWidth: 480, boxShadow: "0 12px 40px rgba(13,24,41,.2)" }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: -0.3 }}>Add Organization</h2>
            <p style={{ color: "var(--muted)", marginTop: 6, fontSize: 13 }}>
              Create the organization and generate a first-admin invitation in one step.
            </p>

            {addError && (
              <div className={styles.notice} style={{ background: "#fff0f1", borderColor: "#f3ccd4", color: "#a3212a", marginTop: 14 }}>
                {addError}
              </div>
            )}

            {!newLink ? (
              <form onSubmit={addOrg}>
                <div style={{ marginTop: 20 }}>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 7 }}>Organization name</label>
                  <input required maxLength={200} value={addName} onChange={(e) => setAddName(e.target.value)}
                    placeholder="e.g. Acme Corp" disabled={addBusy}
                    style={{ width: "100%", border: "1px solid #e1eaf4", borderRadius: 9, padding: "10px 13px", fontSize: 13, fontFamily: "inherit", background: "#fff", color: "var(--ink)" }} />
                </div>

                <div style={{ marginTop: 18 }}>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Organization type</label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, padding: 5, background: "#f4f7fc", borderRadius: 10 }}>
                    {(["company", "institute"] as const).map((t) => (
                      <button key={t} type="button" disabled={addBusy}
                        onClick={() => setAddType(t)}
                        style={{
                          border: "none", borderRadius: 7, padding: "9px 0", fontSize: 12, fontWeight: 600,
                          fontFamily: "inherit", cursor: "pointer",
                          background: addType === t ? "#fff" : "transparent",
                          color: addType === t ? "#1D4ED8" : "#64768f",
                          boxShadow: addType === t ? "0 2px 7px rgba(24,58,99,.1)" : "none",
                        }}>
                        {t === "company" ? "Company LMS" : "Institute LMS"}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginTop: 18 }}>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 7 }}>First admin email</label>
                  <input type="email" required maxLength={254} value={addEmail} onChange={(e) => setAddEmail(e.target.value)}
                    placeholder="admin@example.com" disabled={addBusy}
                    style={{ width: "100%", border: "1px solid #e1eaf4", borderRadius: 9, padding: "10px 13px", fontSize: 13, fontFamily: "inherit", background: "#fff", color: "var(--ink)" }} />
                  <span style={{ display: "block", marginTop: 5, fontSize: 11, color: "var(--muted)" }}>
                    Role auto-set to {addType === "company" ? "Company Admin" : "Institute Admin"}.
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 24 }}>
                  <button type="button" className={styles.outlineButton} disabled={addBusy}
                    onClick={() => { setShowAdd(false); resetAddForm(); }}>Cancel</button>
                  <button type="submit" className={styles.primaryButton} disabled={addBusy}>
                    {addBusy ? "Creating…" : "Create & get invite link"}
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <div style={{ marginTop: 20, padding: "14px 16px", background: "#e4f5ec", border: "1px solid #bce0cc", borderRadius: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#176342" }}>Organization created successfully</div>
                  <div style={{ fontSize: 12, color: "#176342", marginTop: 3 }}>Share the invite link with the first admin. It expires in 7 days.</div>
                </div>
                <div style={{ marginTop: 16, padding: "12px 14px", background: "#f0f7ff", border: "1px solid #c8defa", borderRadius: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#1D4ED8", marginBottom: 8 }}>Invite link</div>
                  <div style={{ fontSize: 11, color: "var(--muted)", wordBreak: "break-all", fontFamily: "monospace", marginBottom: 10 }}>
                    {newLink}
                  </div>
                  <button className={styles.primaryButton} style={{ width: "100%", justifyContent: "center", gap: 7 }}
                    onClick={() => copyLink("modal", newLink)}>
                    <NavIcon name="copy" />
                    {copied === "modal" ? "Copied!" : "Copy invite link"}
                  </button>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
                  <button className={styles.outlineButton} onClick={() => { setShowAdd(false); resetAddForm(); }}>Done</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <AskBellora dashboardRole="platform_admin" section={section} />
      <WelcomeToast name={displayName} />
    </div>
  );
}
