"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "../../company/_components/BelloraDashboard.module.css";
import FlameDay from "./FlameDay";
import InstituteGoalDashboardCard from "./InstituteGoalDashboardCard";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;
const ATT_API = `${API_BASE}/auth/institute-attendance`;

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAY_LABELS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

type Enrollment = {
  batch_id: string; batch_name: string; course_title: string;
  start_date: string | null; end_date: string | null; enrolled_at: string;
  completed_at: string | null; completion_configured: boolean; completion_complete: boolean;
  materials_total: number; materials_completed: number;
};
type UpcomingAssignment = {
  id: string; batch_id: string; batch_name: string; title: string; deadline: string; course_title?: string;
};
type AttSummary = { present: number; late: number; absent: number; excused: number; not_marked: number; total: number };

function formatDeadline(iso: string) {
  const d = new Date(iso);
  const diff = d.getTime() - Date.now();
  const days = Math.floor(diff / 86400000);
  if (days <= 0) {
    const hrs = Math.floor(diff / 3600000);
    return hrs <= 0 ? "Overdue" : `Today · ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (days === 1) return `Tomorrow · ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
  return `${MONTH_NAMES[d.getMonth()].slice(0,3)} ${d.getDate()} · ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
}

const coursePalettes = [
  { bg: "#dff0ff", icon: "#1D4ED8" }, { bg: "#dbf6e5", icon: "#078349" },
  { bg: "#fff0c3", icon: "#ac6b00" }, { bg: "#ebe6ff", icon: "#6251ec" },
  { bg: "#fce4ec", icon: "#c2185b" },
];
function coursePalette(title: string) {
  let h = 0; for (const c of title) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return coursePalettes[h % coursePalettes.length];
}

function getMonthCells(year: number, month: number) {
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7; // Mon-first
  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  return cells;
}

export default function InstituteStudentDashboard() {
  const [orgId, setOrgId] = useState("");
  const [fullName, setFullName] = useState("");
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [upcoming, setUpcoming] = useState<UpcomingAssignment[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loginDays, setLoginDays] = useState<{ login_date: string; first_login_at: string }[]>([]);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [attSummary, setAttSummary] = useState<AttSummary | null>(null);

  const now = new Date(); now.setHours(0, 0, 0, 0);
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());

  useEffect(() => {
    let active = true;
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((json: { user?: { full_name?: string }; memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        if (!active) return;
        if (json.user?.full_name) setFullName(json.user.full_name);
        const m = json.memberships.find((x) => x.organization_type === "institute" && x.role === "student");
        if (m) setOrgId(m.organization_id);
        else setLoading(false);
      })
      .catch(() => { if (active) { setError("Could not load workspace"); setLoading(false); } });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!orgId) return;
    // Login streak
    fetch(`${ATT_API}/${orgId}/student/login-streak`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success: boolean; days?: { login_date: string; first_login_at: string }[] }) => {
        if (!d.success || !d.days) return;
        setLoginDays(d.days);
        const set = new Set(d.days.map((x) => x.login_date));
        const p = new Date(now);
        let streak = 0;
        while (set.has(p.toISOString().slice(0, 10))) { streak++; p.setDate(p.getDate() - 1); }
        setCurrentStreak(streak);
      })
      .catch(() => {});
    // Attendance summary
    fetch(`${ATT_API}/${orgId}/student/attendance`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success: boolean; summary?: AttSummary }) => { if (d.success && d.summary) setAttSummary(d.summary); })
      .catch(() => {});
    // Dashboard data
    let active = true;
    fetch(`${API}/institute-student-dashboard/${orgId}/dashboard`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((json: { success: boolean; enrollments: Enrollment[]; upcomingAssignments: UpcomingAssignment[]; message?: string }) => {
        if (!active) return;
        if (!json.success) throw new Error(json.message ?? "Could not load dashboard");
        setEnrollments(json.enrollments); setUpcoming(json.upcomingAssignments);
      })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : "Could not load dashboard"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [orgId]);

  if (loading) return <p className={styles.empty}>Loading dashboard...</p>;
  if (error) return <p role="alert" className={styles.empty} style={{ color: "#dc303a" }}>{error}</p>;

  const firstName = fullName.split(" ")[0] ?? fullName;
  const initials = fullName.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase() || "?";
  const completedCount = enrollments.filter((e) => e.completion_complete).length;
  const activeEnrollments = enrollments.filter((e) => !e.completion_complete);
  const continueEnrollment = [...activeEnrollments].sort((a, b) => {
    const pa = a.materials_total > 0 ? a.materials_completed / a.materials_total : 0;
    const pb = b.materials_total > 0 ? b.materials_completed / b.materials_total : 0;
    return pb - pa;
  })[0] ?? enrollments[0];

  // Attendance rate
  const attPresent = Number(attSummary?.present ?? 0);
  const attLate = Number(attSummary?.late ?? 0);
  const attAbsent = Number(attSummary?.absent ?? 0);
  const attMarked = Number(attSummary?.total ?? 0) - Number(attSummary?.not_marked ?? 0);
  const attRate = attMarked > 0 ? Math.round(((attPresent + attLate) / attMarked) * 100) : null;
  const attColor = attRate === null ? "#6b7f9a" : attRate >= 75 ? "#16a34a" : attRate >= 50 ? "#a16207" : "#dc2626";

  // Calendar
  const loginDateSet = new Set(loginDays.map((d) => d.login_date));
  const loginMap = new Map(loginDays.map((d) => [d.login_date, d.first_login_at]));
  const calCells = getMonthCells(viewYear, viewMonth);
  const isCurrentCalMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth();
  const loginDaysThisMonth = loginDays.filter((d) => d.login_date.startsWith(`${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`)).length;

  function calPrev() {
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
    else setViewMonth((m) => m - 1);
  }
  function calNext() {
    if (isCurrentCalMonth) return;
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
    else setViewMonth((m) => m + 1);
  }

  const dateLabel = new Date().toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

      {/* ── Welcome Banner ── */}
      <div style={{
        background: "white", borderRadius: 14, border: "1px solid #e4ebf4",
        padding: "20px 28px", display: "flex", alignItems: "center", gap: 20,
        boxShadow: "0 1px 6px #1d427110",
      }}>
        {/* Avatar */}
        <div style={{
          width: 68, height: 68, borderRadius: "50%", flexShrink: 0,
          background: "#dbeeff", border: "3px solid #bfdbfe",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 22, fontWeight: 800, color: "#1D4ED8", letterSpacing: -1, userSelect: "none",
        }}>
          {initials}
        </div>
        {/* Text */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 11, color: "#94a3b8", fontWeight: 500, marginBottom: 4 }}>{dateLabel}</p>
          <h2 style={{ fontSize: 22, fontWeight: 800, color: "#0F172A", marginBottom: 3, letterSpacing: -0.4 }}>
            Welcome back, {firstName || "Student"}.
          </h2>
          <p style={{ fontSize: 13, color: "#6b7f9a" }}>Keep building your skills, one day at a time.</p>
        </div>
        {/* CTA */}
        <Link href="/institute/student/my-courses" style={{
          display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0,
          background: "#1D4ED8", color: "white", fontWeight: 700, fontSize: 13,
          borderRadius: 10, padding: "11px 22px", textDecoration: "none",
          boxShadow: "0 2px 8px #1D4ED830",
        }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3" /></svg>
          Continue learning
        </Link>
      </div>

      {/* ── 4 Stat Tiles ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14 }}>
        {/* Attendance */}
        <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 4px #1d427108" }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: "#dbeeff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /><path d="M9 16l2 2 4-4" />
            </svg>
          </span>
          <div>
            <p style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 2 }}>Class attendance</p>
            <strong style={{ fontSize: 24, fontWeight: 800, color: attColor, lineHeight: 1 }}>
              {attRate !== null ? `${attRate}%` : "—"}
            </strong>
          </div>
        </div>
        {/* Enrolled */}
        <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 4px #1d427108" }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: "#ebe6ff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6251ec" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
          </span>
          <div>
            <p style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 2 }}>Enrolled courses</p>
            <strong style={{ fontSize: 24, fontWeight: 800, color: "#15233c", lineHeight: 1 }}>{enrollments.length}</strong>
          </div>
        </div>
        {/* Assignments due */}
        <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 4px #1d427108" }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: "#fff0c3", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ac6b00" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="2" width="14" height="20" rx="2" /><line x1="9" y1="7" x2="15" y2="7" /><line x1="9" y1="11" x2="15" y2="11" /><line x1="9" y1="15" x2="12" y2="15" />
            </svg>
          </span>
          <div>
            <p style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 2 }}>Assignments due</p>
            <strong style={{ fontSize: 24, fontWeight: 800, color: upcoming.length > 0 ? "#ac6b00" : "#15233c", lineHeight: 1 }}>{upcoming.length}</strong>
          </div>
        </div>
        {/* Certificates */}
        <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 4px #1d427108" }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: "#dbf6e5", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#078349" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="6" /><path d="M9 12l1.5 1.5L14.5 9M8 14l-2 7 6-3 6 3-2-7" />
            </svg>
          </span>
          <div>
            <p style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 2 }}>Certificates earned</p>
            <strong style={{ fontSize: 24, fontWeight: 800, color: "#15233c", lineHeight: 1 }}>{completedCount}</strong>
          </div>
        </div>
      </div>

      {/* ── Two-column main layout ── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 348px", gap: 18, alignItems: "start" }}>

        {/* ── LEFT column ── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* Continue learning */}
          <div style={{ background: "white", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ padding: "16px 22px 12px", borderBottom: "1px solid #f0f4f9", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A" }}>Continue learning</h3>
              <Link href="/institute/student/my-courses" style={{ fontSize: 12, color: "#1D4ED8", fontWeight: 600, textDecoration: "none" }}>View all courses →</Link>
            </div>
            <div style={{ padding: "14px 22px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
              {enrollments.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px 0" }}>
                  <p style={{ color: "#6b7f9a", fontSize: 13, marginBottom: 12 }}>You are not enrolled in any courses yet.</p>
                  <Link href="/institute/student/courses" style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#1D4ED8", color: "white", fontWeight: 600, fontSize: 13, borderRadius: 8, padding: "9px 18px", textDecoration: "none" }}>Browse catalog</Link>
                </div>
              ) : (
                enrollments.slice(0, 3).map((e) => {
                  const pct = e.materials_total > 0 ? Math.round((e.materials_completed / e.materials_total) * 100) : 0;
                  const pal = coursePalette(e.course_title);
                  return (
                    <div key={e.batch_id} style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 14px", borderRadius: 10, border: "1px solid #f0f4f9", background: "#fafcff" }}>
                      {/* Thumbnail */}
                      <div style={{ width: 72, height: 52, borderRadius: 8, background: pal.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={pal.icon} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                        </svg>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#15233c", marginBottom: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.course_title}</div>
                        <div style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 8 }}>{e.batch_name}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ flex: 1, height: 6, background: "#e4ebf4", borderRadius: 100, overflow: "hidden" }}>
                            <div style={{ width: `${pct}%`, height: "100%", background: e.completion_complete ? "#078349" : "#1D4ED8", borderRadius: 100, transition: "width 0.4s" }} />
                          </div>
                          <span style={{ fontSize: 11, fontWeight: 600, color: "#6b7f9a", minWidth: 32 }}>{pct}%</span>
                        </div>
                      </div>
                      <Link href="/institute/student/my-courses" style={{
                        display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0,
                        background: "#1D4ED8", color: "white", fontWeight: 700, fontSize: 12,
                        borderRadius: 8, padding: "8px 14px", textDecoration: "none",
                      }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3" /></svg>
                        Resume
                      </Link>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Your learning toolkit */}
          <div style={{ background: "white", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ padding: "16px 22px 12px", borderBottom: "1px solid #f0f4f9" }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", marginBottom: 2 }}>Your learning toolkit</h3>
              <p style={{ fontSize: 12, color: "#6b7f9a" }}>Everything available to you on this platform</p>
            </div>
            <div style={{ padding: "16px 22px 20px", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
              {[
                { label: "Project Ideas", description: "100+ hands-on project ideas", href: "/institute/student/project-ideas", iconColor: "#f59e0b", iconBg: "#fff7e6", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>, badge: "100+ ideas" },
                { label: "Learning Roadmaps", description: "AI-generated step-by-step roadmaps", href: "/institute/student/roadmaps", iconColor: "#6251ec", iconBg: "#ebe6ff", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>, badge: "AI-powered" },
                { label: "Resume Builder", description: "Build a professional resume step by step", href: "/institute/student/resume-builder", iconColor: "#0891b2", iconBg: "#e0f2fe", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>, badge: null },
                { label: "My Courses", description: "Access your enrolled course materials", href: "/institute/student/my-courses", iconColor: "#1D4ED8", iconBg: "#dbeeff", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>, badge: null },
                { label: "Jobs & Placements", description: "Browse placement drives and jobs", href: "/institute/student/placements", iconColor: "#dc2626", iconBg: "#fee2e2", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /></svg>, badge: "New" },
                { label: "Ask Bellora", description: "AI tutor — ask questions, take quizzes", href: null, iconColor: "#0891b2", iconBg: "#e0f2fe", icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>, badge: "AI chat" },
              ].map(({ label, description, href, iconColor, iconBg, icon, badge }) => {
                const inner = (
                  <div
                    style={{ border: "1px solid #e4ebf4", borderRadius: 10, padding: "14px", cursor: href ? "pointer" : "default", background: "#fafcff", display: "flex", flexDirection: "column", gap: 8, transition: "all 0.15s" }}
                    onMouseEnter={(e) => { if (href) { const el = e.currentTarget as HTMLDivElement; el.style.borderColor = iconColor; el.style.background = "white"; el.style.boxShadow = `0 2px 10px ${iconColor}20`; } }}
                    onMouseLeave={(e) => { const el = e.currentTarget as HTMLDivElement; el.style.borderColor = "#e4ebf4"; el.style.background = "#fafcff"; el.style.boxShadow = "none"; }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <span style={{ width: 38, height: 38, borderRadius: 9, background: iconBg, color: iconColor, display: "flex", alignItems: "center", justifyContent: "center" }}>{icon}</span>
                      {badge && <span style={{ fontSize: 9, fontWeight: 700, padding: "2px 7px", borderRadius: 20, background: `${iconColor}18`, color: iconColor }}>{badge}</span>}
                    </div>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>{label}</div>
                      <div style={{ fontSize: 10, color: "#6b7f9a", lineHeight: 1.5 }}>{description}</div>
                    </div>
                  </div>
                );
                return href ? <Link key={label} href={href} style={{ textDecoration: "none" }}>{inner}</Link> : <div key={label}>{inner}</div>;
              })}
            </div>
          </div>
        </div>

        {/* ── RIGHT column ── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* Goal tracker card */}
          {orgId && <InstituteGoalDashboardCard orgId={orgId} />}

          {/* Login activity calendar */}
          <div style={{ background: "white", borderRadius: 14, border: "1px solid #e4ebf4", padding: "18px 20px", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>Login activity</h3>
            </div>

            {/* Month nav */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#15233c" }}>{MONTH_NAMES[viewMonth]} {viewYear}</span>
              <div style={{ display: "flex", gap: 4 }}>
                <button onClick={calPrev} style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e4ebf4", background: "white", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#475569", fontSize: 14 }}>‹</button>
                <button onClick={calNext} disabled={isCurrentCalMonth} style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #e4ebf4", background: isCurrentCalMonth ? "#f8fafc" : "white", cursor: isCurrentCalMonth ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: isCurrentCalMonth ? "#cbd5e1" : "#475569", fontSize: 14 }}>›</button>
              </div>
            </div>

            {/* Day headers */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", marginBottom: 4 }}>
              {DAY_LABELS.map((d) => (
                <div key={d} style={{ textAlign: "center", fontSize: 10, color: "#94a3b8", fontWeight: 600, padding: "2px 0" }}>{d}</div>
              ))}
            </div>

            {/* Day cells */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
              {calCells.map((day, idx) => {
                if (day === null) return <div key={`b-${idx}`} style={{ height: 32 }} />;
                const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const hasLogin = loginDateSet.has(dateStr);
                const isTodayCell = isCurrentCalMonth && day === now.getDate();
                const isFuture = new Date(viewYear, viewMonth, day) > now;

                if (hasLogin) {
                  return (
                    <div key={dateStr} style={{ height: 32, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <FlameDay day={day} dateStr={dateStr} firstLoginAt={loginMap.get(dateStr)} size={30} isToday={isTodayCell} />
                    </div>
                  );
                }

                return (
                  <div
                    key={dateStr}
                    style={{
                      height: 32, display: "flex", alignItems: "center", justifyContent: "center",
                      borderRadius: 6,
                      border: isTodayCell ? "2px solid #1D4ED8" : "none",
                      boxSizing: "border-box",
                    }}
                  >
                    <span style={{
                      fontSize: 11, fontWeight: isTodayCell ? 700 : 400,
                      color: isFuture ? "#d1d5db" : isTodayCell ? "#1D4ED8" : "#475569",
                    }}>
                      {day}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #f0f4f9", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#475569", fontWeight: 600 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                {loginDaysThisMonth} login day{loginDaysThisMonth !== 1 ? "s" : ""} this month
              </div>
              <div style={{ display: "flex", gap: 10, fontSize: 10, color: "#6b7f9a", alignItems: "center" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontSize: 12 }} aria-hidden="true">🔥</span>
                  Logged in
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 10, height: 10, border: "1.5px solid #1D4ED8", borderRadius: 2, display: "inline-block", boxSizing: "border-box" }} />Today
                </span>
              </div>
            </div>
            {currentStreak > 0 && (
              <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569" }}>
                <span style={{ fontSize: 14 }} aria-hidden="true">🔥</span>
                <span style={{ fontWeight: 700, color: "#0F172A" }}>{currentStreak}-day streak</span>
                <span style={{ color: "#6b7f9a" }}>· keep it up!</span>
              </div>
            )}
            <Link href="/institute/student/login-streak" style={{ display: "block", marginTop: 8, fontSize: 11, color: "#1D4ED8", fontWeight: 600, textDecoration: "none" }}>
              View full year calendar →
            </Link>
          </div>

          {/* Upcoming deadlines */}
          <div style={{ background: "white", borderRadius: 14, border: "1px solid #e4ebf4", overflow: "hidden", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ padding: "14px 20px 10px", borderBottom: "1px solid #f0f4f9", display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 28, height: 28, borderRadius: 7, background: "#dbeeff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </span>
              <h3 style={{ fontSize: 13, fontWeight: 700, color: "#0F172A" }}>Upcoming deadlines</h3>
            </div>
            <div>
              {upcoming.length === 0 ? (
                <p style={{ fontSize: 12, color: "#6b7f9a", padding: "12px 20px" }}>No upcoming assignments due.</p>
              ) : (
                upcoming.slice(0, 4).map((a) => {
                  const urgent = (new Date(a.deadline).getTime() - Date.now()) / 3600000 <= 48;
                  return (
                    <div key={a.id} style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: "10px 20px", borderBottom: "1px solid #f8fafc", gap: 10 }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
                        <span style={{ width: 28, height: 28, borderRadius: 7, background: "#f0f4f9", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="5" y="2" width="14" height="20" rx="2" /><line x1="9" y1="7" x2="15" y2="7" /><line x1="9" y1="11" x2="15" y2="11" />
                          </svg>
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, color: "#15233c", marginBottom: 1 }}>{a.title}</div>
                          <div style={{ fontSize: 10, color: "#6b7f9a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.batch_name}</div>
                        </div>
                      </div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: urgent ? "#dc2626" : "#ac6b00", textAlign: "right", flexShrink: 0 }}>
                        {formatDeadline(a.deadline)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
