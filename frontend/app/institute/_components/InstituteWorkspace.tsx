"use client";

import React, { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import styles from "../../company/_components/BelloraDashboard.module.css";
import InstituteNotificationBell from "./InstituteNotificationBell";
import { clearMeCache, fetchMe } from "../../_lib/meCache";
import AskBellora from "../../_components/AskBellora";
import WelcomeToast from "../../_components/WelcomeToast";
import { API_BASE } from "../../_lib/api";
import UserAvatar from "../../_components/UserAvatar";
import {
  LayoutDashboard, Users, BookOpen, ScanSearch, ClipboardList,
  ClipboardCheck, ShieldCheck, BadgeCheck, FileBarChart2,
  Layers, School, Video, SquareUser,
  BrainCircuit, CalendarDays, Briefcase, Megaphone, FileText,
  Lightbulb, Map, FileEdit, ChevronLeft, ChevronRight,
  TrendingUp, Flag, CalendarCheck, MessagesSquare, StickyNote, Target,
  type LucideProps,
} from "lucide-react";

export type InstituteRole = "institute_admin" | "teacher" | "student" | "coordinator";

type Membership = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Account = {
  full_name: string;
  email: string;
  avatar_url?: string | null;
};

const roleTitles: Record<InstituteRole, string> = {
  institute_admin: "Institute Admin",
  teacher: "Teacher",
  student: "Student",
  coordinator: "Batch Coordinator",
};

const roleDescriptions: Record<InstituteRole, string> = {
  institute_admin: "Manage institute users, courses, and batches from a single place.",
  teacher: "View your assigned batches and student rosters.",
  student: "Browse published courses and manage your enrollments.",
  coordinator: "Record attendance, track progress, and manage follow-ups for your batches.",
};

const navigation: Record<
  InstituteRole,
  { label: string; href: string }[]
> = {
  institute_admin: [
    { label: "Dashboard", href: "/institute/admin" },
    { label: "Users", href: "/institute/admin/people" },
    { label: "Announcements", href: "/institute/admin/announcements" },
    { label: "Courses", href: "/institute/admin/courses" },
    { label: "Course catalog", href: "/institute/admin/catalog" },
    { label: "Batches", href: "/institute/admin/batches" },
    { label: "Jobs & Placements", href: "/institute/admin/placements" },
    { label: "Placement Exams", href: "/institute/admin/placement-exams" },
    { label: "Attendance", href: "/institute/admin/attendance" },
    { label: "Reports", href: "/institute/admin/reports" },
  ],
  teacher: [
    { label: "Dashboard", href: "/institute/teacher" },
    { label: "Announcements", href: "/institute/teacher/announcements" },
    { label: "My batches", href: "/institute/teacher/batches" },
    { label: "Course content", href: "/institute/teacher/course-content" },
    { label: "Assignments", href: "/institute/teacher/assignments" },
    { label: "Assessments", href: "/institute/teacher/assessments" },
    { label: "Approvals", href: "/institute/teacher/approvals" },
    { label: "1:1 Mentoring", href: "/institute/teacher/mentoring" },
    { label: "Batch Commons", href: "/institute/teacher/batch-commons" },
    { label: "My Notes",      href: "/institute/teacher/notes" },
  ],
  student: [
    { label: "Dashboard", href: "/institute/student" },
    { label: "Announcements", href: "/institute/student/announcements" },
    { label: "Course catalog", href: "/institute/student/courses" },
    { label: "My courses", href: "/institute/student/my-courses" },
    { label: "Assignments", href: "/institute/student/assignments" },
    { label: "Assessments", href: "/institute/student/assessments" },
    { label: "Certificates",    href: "/institute/student/certificates" },
    { label: "Interview Prep", href: "/institute/student/interview-prep" },
    { label: "1:1 Mentoring",  href: "/institute/student/mentoring" },
    { label: "Jobs & Placements", href: "/institute/student/placements" },
    { label: "Placement Exams", href: "/institute/student/placement-exams" },
    { label: "Project Ideas",   href: "/institute/student/project-ideas" },
    { label: "Learning Roadmaps", href: "/institute/student/roadmaps" },
    { label: "Resume Builder",  href: "/institute/student/resume-builder" },
    { label: "My Attendance",   href: "/institute/student/attendance" },
    { label: "My Profile",      href: "/institute/student/profile" },
    { label: "Batch Commons",   href: "/institute/student/batch-commons" },
    { label: "My Notes",        href: "/institute/student/notes" },
    { label: "Goal Tracker",    href: "/institute/student/goals" },
  ],
  coordinator: [
    { label: "Dashboard",          href: "/institute/coordinator" },
    { label: "My Batches",         href: "/institute/coordinator/batches" },
    { label: "Attendance",         href: "/institute/coordinator/attendance" },
    { label: "Learning Progress",  href: "/institute/coordinator/progress" },
    { label: "Follow-ups",         href: "/institute/coordinator/followups" },
  ],
};

const INSTITUTE_ICONS: Record<string, React.ComponentType<LucideProps>> = {
  "Dashboard":         LayoutDashboard,
  "Users":             Users,
  "Courses":           BookOpen,
  "Course catalog":    ScanSearch,
  "Course content":    Video,
  "Batches":           Layers,
  "My batches":        SquareUser,
  "My courses":        School,
  "Assignments":       ClipboardList,
  "Assessments":       ClipboardCheck,
  "Approvals":         ShieldCheck,
  "Certificates":      BadgeCheck,
  "Reports":           FileBarChart2,
  "Interview Prep":    BrainCircuit,
  "1:1 Mentoring":     CalendarDays,
  "Jobs & Placements": Briefcase,
  "Announcements":     Megaphone,
  "Placement Exams":   FileText,
  "Project Ideas":     Lightbulb,
  "Learning Roadmaps": Map,
  "Resume Builder":    FileEdit,
  "My Attendance":     CalendarCheck,
  "My Profile":        SquareUser,
  "Batch Commons":     MessagesSquare,
  "My Notes":          StickyNote,
  "Goal Tracker":      Target,
  "My Batches":        Layers,
  "Attendance":        ClipboardCheck,
  "Learning Progress": TrendingUp,
  "Follow-ups":        Flag,
};

function SidebarIcon({ label }: { label: string }) {
  const LucideIcon = INSTITUTE_ICONS[label] ?? BookOpen;
  return (
    <LucideIcon
      size={22}
      strokeWidth={1.75}
      color="currentColor"
      aria-hidden="true"
      style={{ flexShrink: 0, minWidth: 22 }}
    />
  );
}

function InstituteWorkspaceContent({
  role,
  children,
  actions,
  noPageHeading,
}: {
  role: InstituteRole;
  children: ReactNode;
  actions?: ReactNode;
  noPageHeading?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [account, setAccount] = useState<Account | null>(null);
  const [institutes, setInstitutes] = useState<Membership[]>([]);
  const [error, setError] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(232);
  const [isResizing, setIsResizing] = useState(false);
  const [prevLoginAt, setPrevLoginAt] = useState<string | null | undefined>(undefined);

  const isCollapsed = sidebarWidth <= 80;

  useEffect(() => {
    try {
      const saved = localStorage.getItem("bellora_sidebar_width");
      if (saved) setSidebarWidth(Number(saved) || 232);
    } catch {}
  }, []);

  useEffect(() => {
    if (!isResizing) {
      try { localStorage.setItem("bellora_sidebar_width", String(sidebarWidth)); } catch {}
    }
  }, [isResizing, sidebarWidth]);

  function startResize(e: React.MouseEvent) {
    const startX = e.clientX;
    const startW = sidebarWidth;
    setIsResizing(true);
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";

    function onMove(ev: MouseEvent) {
      const raw = startW + (ev.clientX - startX);
      const next = raw < 120 ? 64 : Math.max(160, Math.min(320, raw));
      setSidebarWidth(next);
    }

    function onUp() {
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    }

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    e.preventDefault();
  }

  useEffect(() => {
    let active = true;

    async function checkAccess() {
      try {
        const data = await fetchMe();

        if (!active) return;

        const memberships = (data.memberships as Membership[]).filter(
          (membership) =>
            membership.organization_type === "institute" &&
            membership.role === role,
        );

        if (memberships.length === 0) {
          router.replace("/dashboard");
          return;
        }

        setAccount(data.user);
        setInstitutes(memberships);

        // Set popup timestamp immediately from session data — no extra round trip
        setPrevLoginAt(data.user.last_signed_in_at ?? null);

        // Track per-workspace visit time (drives dashboard "last active" display)
        const oid = memberships[0].organization_id;
        const sessionKey = `wt_shown_${oid}`;
        if (!sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, "1");
          fetch(`${API_BASE}/auth/workspace-enter`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ organizationId: oid }),
          })
            .then((r) => r.json())
            .then(() => {})
            .catch(() => {});
        }
      } catch (failure: unknown) {
        if (!active) return;
        const status = (failure as { status?: number }).status;
        if (status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not connect to Bellora",
        );
      }
    }

    void checkAccess();

    return () => {
      active = false;
    };
  }, [role, router]);

  async function signOut() {
    setSigningOut(true);
    try {
      const response = await fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Could not sign out. Please try again.");
      }

      clearMeCache();
      router.replace("/login");
      router.refresh();
    } catch (failure) {
      setSigningOut(false);
      setError(
        failure instanceof Error ? failure.message : "Could not sign out",
      );
    }
  }

  if (error) {
    return (
      <main className={styles.app}>
        <p role="alert">{error}</p>
        <Link href="/login" className="mt-4 inline-block text-sky-700">
          Return to sign in
        </Link>
      </main>
    );
  }

  if (!account || institutes.length === 0) {
    return (
      <main className={styles.app}>
        Opening your institute workspace...
      </main>
    );
  }

  const activePage =
    navigation[role].find(
      (item) => item.href === pathname || pathname.startsWith(item.href + "/"),
    )?.label ?? "Dashboard";
  const pageTitle =
    activePage === "Dashboard"
      ? `${roleTitles[role]} Dashboard`
      : activePage === "Courses"
        ? "Course management"
        : activePage === "Batches"
          ? "Batch management"
          : activePage === "Users"
            ? "User management"
            : activePage;

  return (
    <div
      className={`${styles.app}${isResizing ? ` ${styles.appResizing}` : ""}`}
      style={{ "--sidebar-w": `${sidebarWidth}px` } as React.CSSProperties}
    >
      {mobileOpen && (
        <button
          className={styles.scrim}
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""} ${isCollapsed ? styles.sidebarCollapsed : ""}`}
      >
        <nav aria-label={`${roleTitles[role]} navigation`}>
          {navigation[role].map((item) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={activePage === item.label ? styles.navActive : ""}
              title={isCollapsed ? item.label : undefined}
            >
              <SidebarIcon label={item.label} />
              <span className={styles.navLabel}>{item.label}</span>
            </Link>
          ))}
        </nav>

        {/* Drag-to-resize handle — arrow appears on hover */}
        <div
          className={styles.resizeHandle}
          onMouseDown={startResize}
          aria-hidden="true"
        >
          <div className={styles.resizeArrow}>
            <ChevronLeft size={9} strokeWidth={2.5} />
            <ChevronRight size={9} strokeWidth={2.5} />
          </div>
        </div>

        <div className={styles.sidebarBottom}>
          <span style={{ fontWeight: 600, color: "#0F172A", fontSize: "13px" }}>{account?.full_name || roleTitles[role]}</span>
          <small style={{ color: "#475569" }}>
            {roleTitles[role]} · {institutes.length === 1
              ? institutes[0].organization_name
              : `${institutes.length} institutes`}
          </small>
          <Link href="/dashboard" style={{ color: "#1D4ED8", fontSize: "12px", marginTop: "2px", display: "inline-block" }}>
            Switch workspace →
          </Link>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <button
            className={`${styles.iconButton} ${styles.mobileToggle}`}
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M3 5h18M3 12h18M3 19h18" />
            </svg>
          </button>

          <Link href="/" className={styles.topbarBrand}>
            <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
              <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
              <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
            </svg>
            <span className={styles.topbarBrandText}>
              <b>Bellora</b>
              <small>L M S</small>
            </span>
          </Link>

          <span className={styles.topbarSep} aria-hidden="true" />

          {institutes[0]?.organization_name && (
            <div className={styles.topbarOrg}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4a6880" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span className={styles.topbarOrgName}>
                {institutes.length === 1 ? institutes[0].organization_name : `${institutes.length} institutes`}
              </span>
              <svg className={styles.topbarOrgChevron} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
          )}

          <div className={styles.topActions}>
            <InstituteNotificationBell role={role} />
            <span className={styles.topDivider} />
            <details style={{ position: "relative", flexShrink: 0 }}>
              <summary style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", listStyle: "none", padding: "5px 8px", borderRadius: 10 }}>
                <UserAvatar
                  name={account.full_name}
                  avatarUrl={account.avatar_url}
                  size={38}
                  className={styles.avatar}
                />
                <span className={styles.profile}>
                  <b>{account.full_name}</b>
                  <span>{roleTitles[role]}</span>
                </span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8fa5be" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
                <span className="sr-only">Open account menu</span>
              </summary>
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "calc(100% + 12px)",
                  width: "260px",
                  maxWidth: "calc(100vw - 32px)",
                  padding: "10px",
                  borderRadius: "14px",
                  border: "1px solid #dce5f2",
                  background: "#ffffff",
                  color: "#173457",
                  boxShadow: "0 12px 36px rgba(16,39,74,0.14)",
                  zIndex: 50,
                }}
              >
                <div
                  style={{
                    padding: "10px 12px 14px",
                    borderBottom: "1px solid #e8eef6",
                    marginBottom: "6px",
                  }}
                >
                  <strong>{account.full_name}</strong>
                  <p
                    style={{
                      marginTop: "4px",
                      fontSize: "12px",
                      color: "#687b93",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {account.email}
                  </p>
                </div>
                {/* Primary account links */}
                {(role === "teacher" || role === "student") && (
                  <Link
                    href={`/institute/${role}/profile`}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", fontSize: "13px", borderRadius: "8px", color: "inherit", textDecoration: "none" }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#687b93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                    </svg>
                    My Profile
                  </Link>
                )}
                <Link
                  href={`/institute/${role === "institute_admin" ? "admin" : role}/settings`}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", fontSize: "13px", borderRadius: "8px", color: "inherit", textDecoration: "none" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#687b93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  Settings
                </Link>

                {/* Utility links */}
                <div style={{ borderTop: "1px solid #e8eef6", margin: "6px 0" }} />
                <Link
                  href="/"
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", fontSize: "13px", borderRadius: "8px", color: "inherit", textDecoration: "none" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#687b93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                  Bellora home
                </Link>
                <Link
                  href="/account/password"
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", fontSize: "13px", borderRadius: "8px", color: "inherit", textDecoration: "none" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#687b93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  Change password
                </Link>
                <button
                  onClick={() => void signOut()}
                  disabled={signingOut}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: "100%",
                    padding: "10px 12px",
                    marginTop: "6px",
                    border: 0,
                    borderRadius: "8px",
                    background: "#fff1f2",
                    color: "#b42336",
                    textAlign: "left",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b42336" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  {signingOut ? "Signing out..." : "Sign out"}
                </button>
              </div>
            </details>
          </div>
        </header>

        <main className={styles.main}>
          {!noPageHeading && (
            <div className={styles.pageHeading}>
              <div>
                <h1>{pageTitle}</h1>
                <p>{roleDescriptions[role]}</p>
              </div>
              {actions}
            </div>
          )}
          {children}
        </main>
      </div>
      <AskBellora
        dashboardRole={role}
        section={activePage}
        orgId={institutes[0]?.organization_id}
        orgName={institutes[0]?.organization_name}
      />
      <WelcomeToast name={account.full_name} prevLoginAt={prevLoginAt} />
    </div>
  );
}

export default function InstituteWorkspace(
  props: Parameters<typeof InstituteWorkspaceContent>[0],
) {
  return (
    <Suspense fallback={<p>Loading workspace…</p>}>
      <InstituteWorkspaceContent {...props} />
    </Suspense>
  );
}
