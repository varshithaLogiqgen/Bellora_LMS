"use client";

import Link from "next/link";
import { useState, useRef, useEffect, type KeyboardEvent, type MouseEvent } from "react";

/* ─── Icon system ──────────────────────────────────────────────── */
const ICO: Record<string, React.ReactNode> = {
  person:     <><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></>,
  users:      <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
  settings:   <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
  building:   <><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></>,
  school:     <><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></>,
  book:       <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></>,
  graduation: <><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/><line x1="12" y1="15" x2="12" y2="22"/></>,
  clipboard:  <><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></>,
  medal:      <><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/></>,
  chart:      <><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></>,
  checkmark:  <path d="M20 6L9 17l-5-5"/>,
  folder:     <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>,
  library:    <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><line x1="12" y1="6" x2="12" y2="12"/></>,
  edit:       <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>,
  lock:       <><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></>,
  shield:     <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>,
  device:     <><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></>,
  zap:        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>,
  mail:       <><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></>,
  key:        <><path d="m21 2-9 9"/><circle cx="11" cy="11" r="4"/><path d="M7.5 14.5l-5.5 5.5 1 1 1-1 1 1 1-1 1.5 1.5"/></>,
  rocket:     <><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></>,
  sparkle:    <><path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="M5 3l.75 2.25L8 6l-2.25.75L5 9l-.75-2.25L2 6l2.25-.75z"/><path d="M19 15l.75 2.25L22 18l-2.25.75L19 21l-.75-2.25L16 18l2.25-.75z"/></>,
  alert:      <><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></>,
  calendar:   <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
};

function Ico({ n, s = 20, c = "currentColor" }: { n: string; s?: number; c?: string }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICO[n] ?? <circle cx="12" cy="12" r="9"/>}
    </svg>
  );
}

/* ─── Logo ─────────────────────────────────────────────────────── */
function Logo({ light = false }: { light?: boolean }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 11,
      color: light ? "#fff" : "#0a1628",
      fontSize: 24, fontWeight: 900, letterSpacing: "-0.6px",
    }}>
      <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
        <path d="m3 21 17 10 17-10M3 29l17 9 17-9"
          stroke={light ? "#93c5fd" : "#1D4ED8"} strokeWidth="2.8"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Bellora<span style={{ color: "#1D4ED8" }}>.</span>
    </span>
  );
}

/* ─── Types ─────────────────────────────────────────────────────── */
type CompanyRole = "employee" | "manager" | "admin";

/* ─── Company role data ──────────────────────────────────────────── */
const CO_ROLES: Record<CompanyRole, {
  label: string; icon: string; desc: string; features: string[];
  rows: { icon: string; title: string; meta: string; badge: string; bc: string }[];
}> = {
  employee: {
    label: "Employee", icon: "person",
    desc: "Access your personal learning workspace and track your growth.",
    features: ["Browse the Knowledge Library at your own pace", "Track assigned learning and due dates", "Complete assessments and earn certificates"],
    rows: [
      { icon: "book", title: "Onboarding Essentials", meta: "Module · 12 resources", badge: "In progress", bc: "bc-blue" },
      { icon: "graduation", title: "Leadership Foundations", meta: "Course · 6 chapters", badge: "Completed", bc: "bc-green" },
      { icon: "clipboard", title: "Compliance Training 2025", meta: "Assignment · Due Jan 31", badge: "Not started", bc: "bc-amber" },
      { icon: "medal", title: "Product Excellence Certificate", meta: "Earned Dec 2024", badge: "Issued", bc: "bc-green" },
    ],
  },
  manager: {
    label: "Manager", icon: "users",
    desc: "Support your team's development and review their progress.",
    features: ["View team learning activity and completion rates", "Approve employee content contributions", "Run detailed progress and compliance reports"],
    rows: [
      { icon: "chart", title: "Team Progress Report", meta: "14 members · 84% on track", badge: "Active", bc: "bc-blue" },
      { icon: "checkmark", title: "Content Approval Queue", meta: "3 items pending review", badge: "Pending", bc: "bc-amber" },
      { icon: "person", title: "Sarah M. — Onboarding", meta: "78% complete · 2 items left", badge: "On track", bc: "bc-green" },
      { icon: "clipboard", title: "Compliance Deadline", meta: "Team completion: 11 / 14", badge: "Due soon", bc: "bc-amber" },
    ],
  },
  admin: {
    label: "Admin", icon: "settings",
    desc: "Oversee the entire learning environment for your organisation.",
    features: ["Manage all employees, managers, and invitations", "Publish and configure courses and assignments", "Control organisation-wide settings and reports"],
    rows: [
      { icon: "users", title: "Users", meta: "248 active · 12 pending invites", badge: "Healthy", bc: "bc-green" },
      { icon: "library", title: "Courses Published", meta: "34 active · 8 in draft", badge: "Live", bc: "bc-blue" },
      { icon: "chart", title: "Company Completion Rate", meta: "This quarter: 76% average", badge: "On track", bc: "bc-green" },
      { icon: "settings", title: "Settings & Integrations", meta: "SSO enabled · Notifications on", badge: "Configured", bc: "bc-green" },
    ],
  },
};

/* ─── Institute journey stages ───────────────────────────────────── */
const IN_STAGES = [
  {
    label: "Join a batch", icon: "school",
    desc: "Students are enrolled in a batch by their institute admin.",
    rows: [
      { icon: "clipboard", title: "Batch 2025-A", meta: "Enrolled · 32 students", badge: "Active", bc: "bc-blue" },
      { icon: "person", title: "Teacher: Mr. Arun Verma", meta: "Data Structures, Applied Math", badge: "Assigned", bc: "bc-green" },
      { icon: "calendar", title: "Semester schedule", meta: "Jan 2025 – May 2025", badge: "Current", bc: "bc-blue" },
    ],
  },
  {
    label: "Access courses", icon: "library",
    desc: "Browse your assigned courses and batch materials.",
    rows: [
      { icon: "book", title: "Data Structures & Algorithms", meta: "Chapter 4 of 10 · 68% complete", badge: "Active", bc: "bc-blue" },
      { icon: "chart", title: "Applied Mathematics", meta: "Chapter 2 of 8 · 25% complete", badge: "In progress", bc: "bc-blue" },
      { icon: "device", title: "Web Dev Fundamentals", meta: "Chapter 7 of 7 · Finished", badge: "Completed", bc: "bc-green" },
    ],
  },
  {
    label: "Learn and submit", icon: "edit",
    desc: "Complete assignments and sit assessments as you progress.",
    rows: [
      { icon: "edit", title: "Assignment 3 — Linked Lists", meta: "Submitted · Awaiting grade", badge: "Submitted", bc: "bc-blue" },
      { icon: "edit", title: "Midterm Assessment", meta: "Score: 86 / 100", badge: "Graded", bc: "bc-green" },
      { icon: "edit", title: "Assignment 4 — Binary Trees", meta: "Due Dec 15", badge: "Pending", bc: "bc-amber" },
    ],
  },
  {
    label: "Earn certificates", icon: "medal",
    desc: "Complete courses and receive verifiable certificates.",
    rows: [
      { icon: "medal", title: "Web Development Certificate", meta: "Issued Dec 2024", badge: "Earned", bc: "bc-green" },
      { icon: "medal", title: "Data Structures Certificate", meta: "In progress · 68%", badge: "Pending", bc: "bc-blue" },
      { icon: "medal", title: "Overall Semester Completion", meta: "Projected: May 2025", badge: "On track", bc: "bc-green" },
    ],
  },
];

/* ─── Static data ─────────────────────────────────────────────────── */
const STATS = [
  { number: "6", label: "Role dashboards", sub: "Every user sees exactly what they need" },
  { number: "2", label: "Platforms in one", sub: "Company LMS and Institute LMS" },
  { number: "0", label: "Setup required", sub: "Sign in and your workspace is ready" },
  { number: "∞", label: "Learners supported", sub: "Scale from a small team to thousands" },
];

const STEPS = [
  { num: "01", icon: "mail", title: "Get invited by your organisation", desc: "Your admin creates your account and sends an invite link. No sign-up form, no waiting list." },
  { num: "02", icon: "key", title: "Sign in and find your workspace", desc: "Bellora automatically shows the workspace and dashboard that matches your role." },
  { num: "03", icon: "rocket", title: "Start learning or managing", desc: "Browse courses, track progress, run reports — everything is ready from day one." },
];

const LOGOS = ["Acme Corp", "Greenfield Academy", "Nexus Technologies", "Brightfield Institute", "Helix Solutions", "Crestview College", "Apex Learning", "Meridian Schools"];

const TESTIMONIALS = [
  {
    quote: "Bellora made it easy for our entire team to stay on top of training. Everyone sees exactly what they need — nothing more, nothing less.",
    name: "Priya Sharma", title: "Learning & Development Lead", org: "Nexus Technologies",
    avatar: "PS", bg: "#4361ee",
  },
  {
    quote: "My students can track their assignments, access course content, and check their scores without asking me anything. It just works.",
    name: "Mr. Arun Verma", title: "Senior Faculty", org: "Greenfield Academy",
    avatar: "AV", bg: "#0d9488",
  },
  {
    quote: "As an admin, batch management and reports save us hours every week. I can see exactly where every student stands across every course.",
    name: "Dr. Meena Pillai", title: "Institute Administrator", org: "Crestview College",
    avatar: "MP", bg: "#7c3aed",
  },
];

const FEATURES = [
  { large: true,  icon: "folder", bg: "#eff6ff", tag: "Company LMS", title: "Knowledge Library", desc: "Centralise all training resources in a searchable, organised library. Employees browse on their own schedule — courses, modules, and documents, all in one place. Admins control what each role can access." },
  { large: false, icon: "chart", bg: "#f0fdf4", tag: "Both platforms", title: "Progress Reports", desc: "Real-time dashboards show completion rates, scores, and learning trends at a glance.", hasBar: true },
  { large: false, icon: "clipboard", bg: "#fff7ed", tag: "Both platforms", title: "Assignments & Approvals", desc: "Assign learning tasks, collect submissions, and manage approval workflows end to end." },
  { large: false, icon: "graduation", bg: "#faf5ff", tag: "Both platforms", title: "Certificates", desc: "Automatically issue certificates when learners complete courses or pass assessments." },
  { large: false, icon: "school", bg: "#f0fdfa", tag: "Institute LMS", title: "Batch Management", desc: "Organise students into batches, assign teachers, and track cohort progress throughout the semester." },
];

const FAQS = [
  { q: "How do I get access to Bellora?", a: "Your company or institute administrator creates your account and sends an invitation link. Follow the link to set your password and sign in — no separate sign-up needed." },
  { q: "How does batch enrollment work for institutes?", a: "Institute admins create batches and enroll students manually or via bulk import. Students are notified and immediately access their assigned courses and batch materials." },
  { q: "How do I reset my password?", a: 'On the sign-in page, click "Forgot password" and enter your email. You\'ll receive a reset link within minutes. Admins can also reset passwords for their users from the user management panel.' },
  { q: "Can I use Bellora on mobile?", a: "Yes. Bellora is fully browser-based and works on desktop, tablet, and mobile. No app installation required — open it in any modern browser." },
  { q: "What is the difference between Company LMS and Institute LMS?", a: "Company LMS is for workplace training — employees, managers, and admins. Institute LMS is for academic settings — students, teachers, and institute administrators. Each has its own structure, navigation, and features." },
  { q: "How do I contact support or get more information?", a: "Reach your organisation's Bellora administrator for workspace-specific questions. For platform enquiries, use the contact option in the footer below." },
];

const TRUST = [
  { icon: "lock", label: "Secure login", desc: "Password-protected with session management" },
  { icon: "shield", label: "Role-based access", desc: "Every user sees only what their role allows" },
  { icon: "building", label: "Organisation-scoped", desc: "Your data stays within your workspace" },
  { icon: "device", label: "Any device", desc: "Desktop, tablet, and mobile browsers" },
  { icon: "zap", label: "Zero install", desc: "Open in a browser and start immediately" },
];

/* ─── Component ───────────────────────────────────────────────────── */
export default function HomePage() {
  const [tourTab, setTourTab]       = useState<"company" | "institute">("company");
  const [companyRole, setCompanyRole] = useState<CompanyRole>("employee");
  const [instStage, setInstStage]   = useState(0);
  const [tilt, setTilt]             = useState({ x: 2, y: -6 });
  const [openFaq, setOpenFaq]       = useState<number | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const heroVisualRef = useRef<HTMLDivElement>(null);
  const tabs: Array<"company" | "institute"> = ["company", "institute"];

  /* Scroll-reveal */
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (!els.length) return;
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          (e.target as HTMLElement).classList.add("revealed");
          obs.unobserve(e.target);
        }
      });
    }, { threshold: 0, rootMargin: "0px 0px 400px 0px" });
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  /* Hero 3-D tilt */
  function onHeroMove(e: MouseEvent<HTMLDivElement>) {
    const el = heroVisualRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const rx = ((e.clientY - r.top - r.height / 2) / r.height) * 10;
    const ry = -((e.clientX - r.left - r.width / 2) / r.width) * 10;
    setTilt({ x: rx, y: ry });
  }
  function onHeroLeave() { setTilt({ x: 2, y: -6 }); }

  /* Tab keyboard nav */
  function handleTabKey(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const n = e.key === "ArrowRight" ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
      setTourTab(tabs[n]); tabRefs.current[n]?.focus();
    }
    if (e.key === "Home") { e.preventDefault(); setTourTab(tabs[0]); tabRefs.current[0]?.focus(); }
    if (e.key === "End")  { e.preventDefault(); setTourTab(tabs[1]); tabRefs.current[1]?.focus(); }
  }

  const coData = CO_ROLES[companyRole];
  const inData = IN_STAGES[instStage];
  const companyRoles: CompanyRole[] = ["employee", "manager", "admin"];

  return (
    <div className="hp">
      <style>{`
        /* ── Reset ─────────────────────────────────────────────── */
        html{scroll-padding-top:80px}
        .hp{font-family:var(--font-inter,'Inter','Segoe UI',system-ui,sans-serif);color:#0a1628;background:#fff;line-height:1.6}
        .hp*,.hp*::before,.hp*::after{box-sizing:border-box}
        .hp h1,.hp h2,.hp h3,.hp h4,.hp p,.hp ul{margin:0}
        .hp a{text-decoration:none;color:inherit}
        .hp ul{list-style:none;padding:0}
        .hp button{font-family:inherit;cursor:pointer;border:none;background:none}
        .hp a:focus-visible,.hp button:focus-visible{outline:2.5px solid #60a5fa;outline-offset:3px;border-radius:6px}

        /* ── Layout ────────────────────────────────────────────── */
        .wrap{width:min(1200px,100% - 48px);margin:0 auto}

        /* ── Scroll reveal ─────────────────────────────────────── */
        [data-reveal]{opacity:0.01;transform:translateY(14px);transition:opacity .4s ease-out,transform .4s ease-out}
        [data-reveal][data-d="1"]{transition-delay:.05s}
        [data-reveal][data-d="2"]{transition-delay:.1s}
        [data-reveal][data-d="3"]{transition-delay:.15s}
        [data-reveal][data-d="4"]{transition-delay:.2s}
        [data-reveal][data-d="5"]{transition-delay:.25s}
        [data-reveal].revealed{opacity:1;transform:none}
        @media(prefers-reduced-motion:reduce){[data-reveal]{opacity:1!important;transform:none!important;transition:none!important}}

        /* ── Buttons ───────────────────────────────────────────── */
        .btn{display:inline-flex;align-items:center;gap:7px;padding:12px 26px;border-radius:11px;font-size:14.5px;font-weight:700;transition:all .2s;white-space:nowrap;letter-spacing:-.1px}
        .btn-primary{background:#1D4ED8;color:#fff;box-shadow:0 1px 3px rgba(8,127,255,.3),inset 0 1px 0 rgba(255,255,255,.12)}
        .btn-primary:hover{background:#0670e0;transform:translateY(-2px);box-shadow:0 8px 24px rgba(8,127,255,.4)}
        .btn-outline{background:#fff;border:1.5px solid #d0dbe8;color:#2d4a6a}
        .btn-outline:hover{border-color:#1D4ED8;color:#1D4ED8;transform:translateY(-2px)}
        .btn-glass{background:#fff;border:1.5px solid #E2E8F0;color:#0F172A;}
        .btn-glass:hover{background:#F1F6FF;border-color:#1D4ED8;color:#1D4ED8;transform:translateY(-2px)}
        .btn-white{background:#fff;color:#0a1628;font-weight:800;box-shadow:0 2px 12px rgba(0,0,0,.15)}
        .btn-white:hover{background:#f0f6ff;transform:translateY(-2px)}
        .btn-lg{padding:15px 32px;font-size:16px;border-radius:13px}

        /* ── Announcement strip ─────────────────────────────────── */
        .hp-announce{background:#1D4ED8;text-align:center;padding:9px 24px;font-size:13px;color:rgba(255,255,255,.88);position:relative;z-index:101}
        .hp-announce a{color:#72b8ff;font-weight:700;margin-left:8px;transition:color .15s}
        .hp-announce a:hover{color:#fff}

        /* ── Header ────────────────────────────────────────────── */
        .hp-nav-wrap{position:sticky;top:0;z-index:100;transition:background .3s,border-color .3s,backdrop-filter .3s}
        .hp-nav-wrap.transparent{background:#ffffff;border-bottom:1px solid #E2E8F0}
        .hp-nav-wrap.scrolled{background:rgba(255,255,255,.92);backdrop-filter:blur(20px) saturate(180%);border-bottom:1px solid rgba(14,30,66,.08)}
        .hp-nav{height:72px;display:flex;align-items:center;justify-content:space-between;gap:24px}
        .hp-nav-links{display:flex;gap:2px}
        .transparent .hp-nav-links a{color:#3d566e}
        .transparent .hp-nav-links a:hover{color:#1D4ED8}
        .hp-nav-links a{position:relative;padding:8px 16px;border-radius:8px;font-size:14.5px;font-weight:500;color:#3d566e;transition:color .15s}
        .hp-nav-links a::after{content:"";position:absolute;left:16px;right:16px;bottom:3px;height:2px;background:#1D4ED8;border-radius:2px;transform:scaleX(0);transition:transform .2s}
        .hp-nav-links a:hover{color:#1D4ED8}
        .hp-nav-links a:hover::after{transform:scaleX(1)}

        /* ── Hero ──────────────────────────────────────────────── */
        .hp-hero{background:#F8F9FB;position:relative;overflow:hidden;padding:108px 0 120px}
        .hp-hero-orbs{position:absolute;inset:0;pointer-events:none}
        .hp-hero-orbs::before{content:"";position:absolute;width:900px;height:900px;border-radius:50%;background:radial-gradient(circle,rgba(29,78,216,.07) 0%,transparent 70%);top:-300px;right:-100px}
        .hp-hero-orbs::after{content:"";position:absolute;width:600px;height:600px;border-radius:50%;background:radial-gradient(circle,rgba(99,102,241,.05) 0%,transparent 70%);bottom:-200px;left:-100px}
        .hp-hero-grid{position:relative;z-index:1;display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:72px}
        .hp-pill{display:inline-flex;align-items:center;gap:9px;padding:7px 16px 7px 12px;background:#EFF6FF;border:1px solid #DBEAFE;border-radius:100px;font-size:12.5px;font-weight:600;color:#1D4ED8;margin-bottom:28px}
        .hp-pill-dot{width:8px;height:8px;border-radius:50%;background:#1D4ED8;box-shadow:0 0 0 3px rgba(29,78,216,.15);animation:blink 2.5s ease-in-out infinite}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:.35}}
        .hp-hero h1{font-size:clamp(40px,4.5vw,66px);line-height:1.06;letter-spacing:-2.8px;font-weight:900;color:#0F172A;margin-bottom:24px}
        .hp-hero h1 .g{background:linear-gradient(135deg,#1D4ED8 0%,#4f46e5 55%,#0ea5e9 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
        .hp-hero-sub{font-size:17.5px;color:#475569;line-height:1.78;max-width:470px;margin-bottom:36px}
        .hp-hero-actions{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:44px}
        .hp-checks{display:flex;flex-wrap:wrap;gap:16px}
        .hp-check{display:flex;align-items:center;gap:7px;font-size:13px;color:#64748b}
        .hp-check svg{flex-shrink:0}

        /* Hero visual */
        .hp-hero-visual{position:relative;cursor:default}
        .hp-glow{position:absolute;inset:-60px;background:radial-gradient(ellipse 70% 60% at 50% 50%,rgba(29,78,216,.06) 0%,transparent 70%);pointer-events:none;border-radius:50%}
        .hp-mockup-tilt{position:relative;z-index:1;transition:transform .35s ease}
        .hp-mockup{border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 20px 60px rgba(15,23,42,.12);background:#FFFFFF}
        .hp-mbar{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#FFFFFF;border-bottom:1px solid #E2E8F0}
        .hp-dots{display:flex;gap:6px}
        .hp-dots i{display:block;width:11px;height:11px;border-radius:50%}
        .hp-dots i:nth-child(1){background:#ff5f56}.hp-dots i:nth-child(2){background:#febc2e}.hp-dots i:nth-child(3){background:#27c93f}
        .hp-murl{flex:1;height:26px;border-radius:6px;background:rgba(255,255,255,.06);max-width:200px;display:flex;align-items:center;padding:0 10px;gap:7px}
        .hp-murl-dot{width:8px;height:8px;border-radius:50%;background:#94a3b8;flex-shrink:0}
        .hp-murl-bar{flex:1;height:6px;border-radius:3px;background:#E2E8F0}
        .hp-mbody{display:flex;height:316px}
        .hp-mside{width:155px;flex-shrink:0;background:#FFFFFF;border-right:1px solid #E2E8F0}
        .hp-msbrand{display:flex;align-items:center;gap:8px;padding:12px 10px;border-bottom:1px solid #E2E8F0;margin-bottom:4px}
        .hp-msbrand-ic{width:22px;height:22px;border-radius:6px;background:#1D4ED8;flex-shrink:0}
        .hp-msbrand-b{height:7px;border-radius:3px;background:#E2E8F0;flex:1}
        .hp-msrow{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:8px}
        .hp-msrow.on{background:#EFF6FF}
        .hp-msrow-ic{width:14px;height:14px;border-radius:4px;flex-shrink:0;background:#E2E8F0}
        .hp-msrow.on .hp-msrow-ic{background:#1D4ED8}
        .hp-msrow-b{height:7px;border-radius:3px;flex:1;background:#E2E8F0}
        .hp-msrow.on .hp-msrow-b{background:#94a3b8}
        .hp-mmain{flex:1;padding:18px;display:flex;flex-direction:column;gap:14px;overflow:hidden}
        .hp-mmtop{display:flex;align-items:center;justify-content:space-between;gap:10px}
        .hp-mmtitle{height:10px;border-radius:4px;background:#0F172A;width:130px}
        .hp-mmacts{display:flex;gap:6px}
        .hp-mmact{height:24px;width:66px;border-radius:6px;background:#1D4ED8}
        .hp-mmact.s{background:#E2E8F0}
        .hp-mmkpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
        .hp-mmkpi{background:#F8F9FB;border:1px solid #E2E8F0;border-radius:8px;padding:10px}
        .hp-mmkpi-v{height:18px;border-radius:4px;width:55%;margin-bottom:6px}
        .hp-mmkpi-v.bl{background:#1D4ED8}.hp-mmkpi-v.gr{background:#22c55e}.hp-mmkpi-v.am{background:#f59e0b}
        .hp-mmkpi-l{height:7px;border-radius:3px;background:#E2E8F0;width:80%}
        .hp-mmcard{background:#F8F9FB;border:1px solid #E2E8F0;border-radius:8px;padding:12px;flex:1}
        .hp-mmcard-t{height:8px;border-radius:3px;background:#0F172A;width:110px;margin-bottom:12px}
        .hp-mmrow{display:flex;align-items:center;gap:8px;margin-bottom:8px}
        .hp-mmrow:last-child{margin-bottom:0}
        .hp-mmrow-l{height:7px;border-radius:3px;background:#CBD5E1;width:76px;flex-shrink:0}
        .hp-mmtrack{flex:1;height:5px;border-radius:3px;background:#E2E8F0}
        .hp-mmfill{height:100%;border-radius:3px}
        .hp-mmfill.bl{background:linear-gradient(90deg,#1D4ED8,#38bdf8)}
        .hp-mmfill.gr{background:linear-gradient(90deg,#22c55e,#4ade80)}
        .hp-mmfill.pu{background:linear-gradient(90deg,#8b5cf6,#a78bfa)}
        .hp-mmfill.am{background:linear-gradient(90deg,#f59e0b,#fcd34d)}
        .hp-mmpct{font-size:9px;color:#94a3b8;width:28px;text-align:right;flex-shrink:0}
        .hp-mcap{padding:9px 18px;text-align:center;font-size:11px;color:#94a3b8;background:#F8F9FB;border-top:1px solid #E2E8F0}

        /* Floating cards */
        .hp-fc{position:absolute;z-index:2;padding:11px 15px;border-radius:14px;background:rgba(255,255,255,.95);backdrop-filter:blur(14px);border:1px solid rgba(14,30,66,.1);box-shadow:0 12px 40px rgba(10,22,60,.2);display:flex;align-items:center;gap:11px;white-space:nowrap}
        .hp-fc-ic{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:16px;flex-shrink:0}
        .hp-fc strong{display:block;font-size:12.5px;font-weight:700;color:#0a1628}
        .hp-fc span{display:block;font-size:11.5px;color:#7b8ca2;margin-top:1px}
        .hp-fc-1{top:-16px;right:-20px;animation:fc1 6s ease-in-out infinite}
        .hp-fc-2{top:50%;right:-28px;transform:translateY(-50%);animation:fc2 7s ease-in-out 1s infinite}
        .hp-fc-3{bottom:-16px;left:-20px;animation:fc3 5s ease-in-out 2s infinite}
        .hp-ai{position:absolute;bottom:50px;left:-20px;z-index:2;padding:9px 14px;border-radius:12px;background:rgba(124,58,237,.92);backdrop-filter:blur(12px);border:1px solid rgba(167,139,250,.3);display:flex;align-items:center;gap:9px;animation:fc3 6s ease-in-out 0.5s infinite}
        .hp-ai span{font-size:12px;font-weight:700;color:#fff}
        .hp-ai small{display:block;font-size:11px;color:rgba(255,255,255,.65);margin-top:1px}
        @keyframes fc1{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
        @keyframes fc2{0%,100%{transform:translateY(-50%)}50%{transform:translateY(calc(-50% - 8px))}}
        @keyframes fc3{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}

        /* ── Stats ─────────────────────────────────────────────── */
        .hp-stats{background:#fff;border-top:1px solid #e8edf5;border-bottom:1px solid #e8edf5}
        .hp-stats-grid{display:grid;grid-template-columns:repeat(4,1fr)}
        .hp-stat{padding:38px 28px;border-right:1px solid #e8edf5}
        .hp-stat:last-child{border-right:none}
        .hp-stat-top{display:flex;align-items:baseline;gap:5px;margin-bottom:7px}
        .hp-stat-n{font-size:46px;font-weight:900;letter-spacing:-2.5px;color:#0a1628;line-height:1}
        .hp-stat-unit{font-size:14px;font-weight:700;color:#1D4ED8}
        .hp-stat-sub{font-size:13px;color:#7b8ca2;line-height:1.5}

        /* ── Logos ─────────────────────────────────────────────── */
        .hp-logos{background:#f8faff;border-bottom:1px solid #e8edf5;padding:36px 0;overflow:hidden}
        .hp-logos-label{text-align:center;font-size:12px;font-weight:600;letter-spacing:.9px;text-transform:uppercase;color:#aab4c0;margin-bottom:22px}
        .hp-logos-track-wrap{overflow:hidden;mask-image:linear-gradient(90deg,transparent,black 10%,black 90%,transparent)}
        .hp-logos-track{display:flex;gap:12px;animation:logoScroll 28s linear infinite;width:max-content}
        .hp-logos-track:hover{animation-play-state:paused}
        @keyframes logoScroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .hp-logo-name{padding:10px 24px;border-radius:10px;background:#fff;border:1.5px solid #e0eaf5;font-size:13.5px;font-weight:700;color:#526882;white-space:nowrap;transition:border-color .18s,color .18s}
        .hp-logo-name:hover{border-color:#93c5fd;color:#1d4ed8}

        /* ── Section base ──────────────────────────────────────── */
        .hp-section{padding:100px 0}
        .hp-eyebrow{display:inline-block;padding:5px 14px;border-radius:100px;font-size:11.5px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;margin-bottom:18px}
        .hp-eyebrow.blue{background:#eff6ff;color:#1d4ed8;border:1px solid #dbeafe}
        .hp-eyebrow.teal{background:#f0fdfa;color:#0d9488;border:1px solid #ccfbf1}
        .hp-eyebrow.purple{background:#faf5ff;color:#7c3aed;border:1px solid #ede9fe}
        .hp-eyebrow.dark{background:#EFF6FF;color:#1D4ED8;border:1px solid #DBEAFE}
        .hp-h2{font-size:clamp(30px,3.5vw,48px);line-height:1.08;letter-spacing:-1.8px;font-weight:900;margin-bottom:16px}
        .hp-lead{font-size:17px;color:#526882;line-height:1.8;max-width:530px}

        /* ── How it works ──────────────────────────────────────── */
        .hp-how-bg{background:#fff}
        .hp-how-head{text-align:center;margin-bottom:72px}
        .hp-how-head .hp-lead{margin:0 auto}
        .hp-steps{display:grid;grid-template-columns:repeat(3,1fr);position:relative}
        .hp-steps-line{position:absolute;top:40px;left:calc(16.6% + 28px);right:calc(16.6% + 28px);height:2px;background:linear-gradient(90deg,#bfdbfe,#93c5fd,#bfdbfe);z-index:0;pointer-events:none}
        .hp-step{padding:0 36px;text-align:center;position:relative;z-index:1}
        .hp-step-ic{width:56px;height:56px;border-radius:50%;background:#fff;border:2.5px solid #bfdbfe;display:grid;place-items:center;font-size:22px;margin:0 auto 22px;box-shadow:0 0 0 7px #fff;transition:border-color .2s,box-shadow .2s}
        .hp-step:hover .hp-step-ic{border-color:#60a5fa;box-shadow:0 0 0 7px #fff,0 0 0 12px #dbeafe}
        .hp-step-num{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#93c5fd;margin-bottom:10px}
        .hp-step h3{font-size:16px;font-weight:800;color:#0a1628;margin-bottom:10px}
        .hp-step p{font-size:14px;color:#6b7d94;line-height:1.75}

        /* ── Split sections ────────────────────────────────────── */
        .hp-split{display:grid;grid-template-columns:1fr 1fr;align-items:start;gap:80px}
        .hp-split-r{direction:rtl}
        .hp-split-r>*{direction:ltr}
        .hp-alt{background:#f8faff}

        /* Role/stage tabs */
        .hp-role-tabs{display:flex;gap:6px;margin-bottom:24px;flex-wrap:wrap}
        .hp-role-tab{padding:8px 18px;border-radius:9px;font-size:13.5px;font-weight:700;color:#526882;border:1.5px solid #e0eaf5;background:#fff;transition:all .18s}
        .hp-role-tab.on{background:#1D4ED8;color:#fff;border-color:#1D4ED8}
        .hp-role-tab:hover:not(.on){border-color:#93c5fd;color:#1d4ed8}

        /* Feature rows */
        .hp-feat-rows{display:grid;gap:11px;margin-top:4px}
        .hp-feat-row{display:flex;align-items:flex-start;gap:14px;padding:15px 18px;border-radius:14px;background:#fff;border:1.5px solid #e8edf5;transition:border-color .2s,box-shadow .2s}
        .hp-feat-row:hover{border-color:#bfdbfe;box-shadow:0 4px 20px rgba(8,127,255,.07)}
        .hp-alt .hp-feat-row{background:#f7fbff}
        .hp-feat-check{width:24px;height:24px;border-radius:7px;background:#d1fae5;display:grid;place-items:center;flex-shrink:0;margin-top:1px;font-size:12px;font-weight:700;color:#059669}
        .hp-feat-title{font-size:14px;font-weight:700;color:#0a1628}
        .hp-feat-desc{font-size:13px;color:#6b7d94;margin-top:3px;line-height:1.6}
        .hp-split-actions{margin-top:32px;display:flex;gap:12px;flex-wrap:wrap}

        /* Product card */
        .hp-pcard{border-radius:22px;overflow:hidden;border:1.5px solid #e0eaf6;box-shadow:0 20px 60px rgba(10,22,60,.1),0 4px 12px rgba(10,22,60,.06);transition:box-shadow .3s}
        .hp-pcard:hover{box-shadow:0 30px 80px rgba(10,22,60,.15),0 8px 20px rgba(10,22,60,.08)}
        .hp-pcard-top{padding:18px 22px;background:linear-gradient(135deg,#1D4ED8,#1E40AF);display:flex;align-items:center;gap:12px}
        .hp-pcard-ic{width:38px;height:38px;border-radius:10px;background:rgba(255,255,255,.12);display:grid;place-items:center;font-size:18px;flex-shrink:0}
        .hp-pcard-title{font-size:14px;font-weight:700;color:#fff}
        .hp-pcard-sub{font-size:12px;color:rgba(255,255,255,.5);margin-top:2px}
        .hp-pcard-body{padding:18px 20px;background:#fff;display:grid;gap:9px;min-height:220px}
        .hp-prow{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:11px;border:1px solid #edf2f9;background:#f8fbff;transition:border-color .18s,background .18s}
        .hp-prow:hover{border-color:#bfdbfe;background:#f0f7ff}
        .hp-prow-ic{width:32px;height:32px;border-radius:8px;background:#eff6ff;display:grid;place-items:center;font-size:15px;flex-shrink:0}
        .hp-prow-title{font-size:13px;font-weight:700;color:#0a1628}
        .hp-prow-meta{font-size:12px;color:#8898ac;margin-top:2px}
        .hp-badge{margin-left:auto;flex-shrink:0;padding:4px 12px;border-radius:100px;font-size:11px;font-weight:700}
        .bc-green{background:#d1fae5;color:#065f46}
        .bc-blue{background:#dbeafe;color:#1e40af}
        .bc-amber{background:#fef3c7;color:#92400e}

        /* Stage steps */
        .hp-stages{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:24px}
        .hp-stage-btn{display:flex;align-items:center;gap:8px;padding:9px 16px;border-radius:10px;font-size:13.5px;font-weight:700;color:#526882;border:1.5px solid #e0eaf5;background:#fff;transition:all .18s}
        .hp-stage-btn.on{background:#1D4ED8;color:#fff;border-color:#1D4ED8}
        .hp-stage-btn:hover:not(.on){border-color:#93c5fd;color:#1d4ed8}
        .hp-stage-num{width:20px;height:20px;border-radius:50%;background:#EFF6FF;display:grid;place-items:center;font-size:10px;font-weight:800;flex-shrink:0}
        .hp-stage-btn.on .hp-stage-num{background:rgba(255,255,255,.25)}

        /* ── Feature bento ─────────────────────────────────────── */
        .hp-bento-bg{background:#f8faff}
        .hp-bento-head{text-align:center;margin-bottom:56px}
        .hp-bento-head .hp-lead{margin:0 auto}
        .hp-bento{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:auto auto;gap:22px}
        .hp-bcard{padding:28px;border-radius:20px;background:#fff;border:1.5px solid #e8edf5;transition:transform .2s,box-shadow .2s}
        .hp-bcard:hover{transform:translateY(-5px);box-shadow:0 20px 56px rgba(8,127,255,.1)}
        .hp-bcard.large{grid-column:span 2;display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:center}
        .hp-bcard-ic{width:52px;height:52px;border-radius:15px;display:grid;place-items:center;font-size:24px;margin-bottom:18px;flex-shrink:0}
        .hp-bcard.large .hp-bcard-ic{margin-bottom:0;width:64px;height:64px;font-size:28px;border-radius:18px}
        .hp-bcard-tag{display:inline-block;padding:3px 10px;border-radius:100px;font-size:11px;font-weight:700;background:#eff6ff;color:#1d4ed8;margin-bottom:10px}
        .hp-bcard h3{font-size:17px;font-weight:800;margin-bottom:9px}
        .hp-bcard.large h3{font-size:22px;margin-bottom:12px}
        .hp-bcard p{font-size:13.5px;color:#6b7d94;line-height:1.75}
        .hp-bcard.large p{font-size:15px;line-height:1.8}
        .hp-bar-demo{margin-top:16px;display:grid;gap:8px}
        .hp-bar-row{display:flex;align-items:center;gap:10px;font-size:12px;color:#8898ac}
        .hp-bar-track{flex:1;height:6px;border-radius:3px;background:#e8edf5;overflow:hidden}
        .hp-bar-fill{height:100%;border-radius:3px;background:linear-gradient(90deg,#1D4ED8,#38bdf8);transform-origin:left;animation:barFill 1.8s ease forwards;animation-play-state:paused}
        .revealed .hp-bar-fill{animation-play-state:running}
        @keyframes barFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}

        /* ── Testimonials ──────────────────────────────────────── */
        .hp-testi{background:#F8F9FB;padding:108px 0;position:relative;overflow:hidden}
        .hp-testi::before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse 80% 60% at 50% 0%,rgba(29,78,216,.04) 0%,transparent 70%);pointer-events:none}
        .hp-testi-head{text-align:center;margin-bottom:56px;position:relative;z-index:1}
        .hp-testi-head h2{font-size:clamp(30px,3.5vw,46px);font-weight:900;letter-spacing:-1.8px;color:#0F172A;margin-bottom:14px}
        .hp-testi-head p{font-size:16px;color:#475569;max-width:440px;margin:0 auto;line-height:1.75}
        .hp-testi-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;position:relative;z-index:1}
        .hp-tcard{padding:34px;border-radius:22px;background:#FFFFFF;border:1.5px solid #E2E8F0;transition:border-color .25s,transform .25s}
        .hp-tcard:hover{border-color:#BFDBFE;transform:translateY(-5px)}
        .hp-tcard-qs{font-size:36px;color:#60a5fa;line-height:1;margin-bottom:14px;font-family:Georgia,serif}
        .hp-tcard-q{font-size:15px;color:#374151;line-height:1.8;margin-bottom:28px;font-style:italic}
        .hp-tcard-author{display:flex;align-items:center;gap:13px}
        .hp-tcard-av{width:44px;height:44px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;border:2px solid #E2E8F0}
        .hp-tcard-name{font-size:14px;font-weight:700;color:#0F172A}
        .hp-tcard-role{font-size:12px;color:#475569;margin-top:3px}

        /* ── Product tour ──────────────────────────────────────── */
        .hp-tour-bg{background:#fff}
        .hp-tour-head{text-align:center;margin-bottom:48px}
        .hp-tour-head .hp-lead{margin:0 auto}
        .hp-tour-tabs{display:flex;justify-content:center;margin-top:28px}
        .hp-tour-tabbar{display:flex;gap:4px;padding:5px;background:#f1f5fb;border-radius:14px;border:1px solid #e0e9f5}
        .hp-tour-tab{padding:11px 30px;border-radius:10px;font-size:14.5px;font-weight:700;color:#526882;transition:all .2s}
        .hp-tour-tab[aria-selected="true"]{background:#fff;color:#0a1628;box-shadow:0 2px 8px rgba(10,22,60,.12),0 1px 2px rgba(10,22,60,.08)}
        .hp-tour-tab:hover:not([aria-selected="true"]){color:#1D4ED8}
        .hp-tour-panel{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;animation:fadeIn .25s ease}
        @keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        .hp-rcard{padding:28px;border-radius:18px;border:1.5px solid #e8edf5;background:#fff;transition:border-color .2s,box-shadow .2s}
        .hp-rcard:hover{border-color:#bfdbfe;box-shadow:0 10px 36px rgba(8,127,255,.1)}
        .hp-rcard-ic{width:52px;height:52px;border-radius:14px;background:#eff6ff;display:grid;place-items:center;font-size:24px;margin-bottom:18px}
        .hp-rcard h3{font-size:17px;font-weight:800;margin-bottom:7px}
        .hp-rcard>p{font-size:13.5px;color:#6b7d94;margin-bottom:18px;line-height:1.6}
        .hp-rcard-feats{display:grid;gap:9px}
        .hp-rcard-feats li{display:flex;align-items:flex-start;gap:10px;font-size:13.5px;color:#3d566e;line-height:1.5}
        .hp-rcard-feats li::before{content:"";display:block;width:17px;height:17px;border-radius:50%;background:#dbeafe url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231d4ed8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center/10px no-repeat;flex-shrink:0;margin-top:2px}

        /* ── FAQ ───────────────────────────────────────────────── */
        .hp-faq-bg{background:#f8faff}
        .hp-faq-layout{display:grid;grid-template-columns:380px 1fr;gap:84px;align-items:start}
        .hp-faq-sticky{position:sticky;top:90px}
        .hp-faq-list{display:grid;gap:11px}
        .hp-faq-item{border-radius:16px;border:1.5px solid #e0eaf5;background:#fff;overflow:hidden;transition:border-color .2s,box-shadow .2s}
        .hp-faq-item.open{border-color:#93c5fd;box-shadow:0 4px 20px rgba(8,127,255,.08)}
        .hp-faq-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:19px 22px;font-size:15px;font-weight:700;color:#0a1628;text-align:left;background:none;border:none;cursor:pointer;transition:background .15s}
        .hp-faq-item.open .hp-faq-btn{background:#f4f9ff}
        .hp-faq-chevron{width:28px;height:28px;border-radius:50%;background:#eff6ff;display:grid;place-items:center;flex-shrink:0;transition:transform .25s,background .2s}
        .hp-faq-item.open .hp-faq-chevron{transform:rotate(180deg);background:#1D4ED8}
        .hp-faq-item.open .hp-faq-chevron svg{stroke:#fff}
        .hp-faq-body{padding:0 22px 20px;font-size:14px;color:#526882;line-height:1.85;background:#f4f9ff}

        /* ── Trust strip ───────────────────────────────────────── */
        .hp-trust{background:#fff;border-top:1px solid #e8edf5;border-bottom:1px solid #e8edf5;padding:40px 0}
        .hp-trust-grid{display:flex;align-items:flex-start;flex-wrap:wrap}
        .hp-trust-item{flex:1;min-width:140px;display:flex;flex-direction:column;align-items:center;text-align:center;padding:20px 16px;gap:9px;border-right:1px solid #e8edf5;transition:background .18s}
        .hp-trust-item:hover{background:#f8faff}
        .hp-trust-item:last-child{border-right:none}
        .hp-trust-ic{font-size:26px}
        .hp-trust-label{font-size:13px;font-weight:700;color:#0a1628}
        .hp-trust-desc{font-size:12px;color:#8898ac;line-height:1.6}

        /* ── CTA ───────────────────────────────────────────────── */
        .hp-cta{background:#1D4ED8;padding:116px 0;text-align:center;position:relative;overflow:hidden}
        .hp-cta::before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse 80% 70% at 50% 0%,rgba(255,255,255,.08) 0%,transparent 70%);pointer-events:none}
        .hp-cta-inner{position:relative;z-index:1}
        .hp-cta h2{font-size:clamp(34px,4vw,56px);line-height:1.06;letter-spacing:-2.2px;font-weight:900;color:#fff;margin-bottom:18px}
        .hp-cta p{font-size:17px;color:rgba(255,255,255,.8);max-width:440px;margin:0 auto 42px;line-height:1.75}
        .hp-cta-note{display:block;margin-top:22px;font-size:13px;color:rgba(255,255,255,.65)}
        .hp-cta-actions{display:flex;gap:14px;justify-content:center;flex-wrap:wrap}

        /* ── Footer ────────────────────────────────────────────── */
        .hp-footer{background:#fff;border-top:1px solid #e8edf5}
        .hp-footer-top{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:48px;padding:60px 0 48px}
        .hp-footer-brand p{font-size:13.5px;color:#8898ac;margin-top:12px;max-width:260px;line-height:1.75}
        .hp-footer-col h4{font-size:12px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#0a1628;margin-bottom:16px}
        .hp-footer-col ul{display:grid;gap:10px}
        .hp-footer-col a{font-size:14px;color:#526882;transition:color .15s}
        .hp-footer-col a:hover{color:#1D4ED8}
        .hp-footer-bottom{padding:20px 0;border-top:1px solid #e8edf5;display:flex;align-items:center;justify-content:space-between;gap:16px}
        .hp-footer-bottom p{font-size:12.5px;color:#aab4c0}
        .hp-footer-bottom nav{display:flex;gap:20px}
        .hp-footer-bottom a{font-size:12.5px;color:#8898ac;transition:color .15s}
        .hp-footer-bottom a:hover{color:#1D4ED8}

        /* ── Feature cards (3-col after hero) ─────────────────── */
        .hp-fcards{background:#f8faff;padding:72px 0;border-bottom:1px solid #e8edf5}
        .hp-fcards-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}
        .hp-fcard{border-radius:22px;padding:36px 32px;border:1.5px solid #e0eaf5;background:#fff;position:relative;overflow:hidden;transition:transform .22s,box-shadow .22s}
        .hp-fcard:hover{transform:translateY(-6px);box-shadow:0 24px 64px rgba(10,22,60,.12)}
        .hp-fcard.accent{background:linear-gradient(145deg,#1D4ED8,#1E40AF);border-color:#1D4ED8;transform:translateY(-12px);box-shadow:0 32px 80px rgba(8,30,80,.35)}
        .hp-fcard.accent:hover{transform:translateY(-18px);box-shadow:0 40px 100px rgba(8,30,80,.45)}
        .hp-fcard.dark{background:#F8F9FB;border-color:#E2E8F0}
        .hp-fcard.dark:hover{box-shadow:0 24px 64px rgba(15,23,42,.08)}
        .hp-fcard-ic{width:52px;height:52px;border-radius:16px;display:grid;place-items:center;font-size:24px;margin-bottom:22px}
        .hp-fcard h3{font-size:19px;font-weight:800;margin-bottom:10px;color:#0a1628}
        .hp-fcard.accent h3,.hp-fcard.dark h3{color:#0a1628}
        .hp-fcard p{font-size:14px;color:#526882;line-height:1.75;margin-bottom:22px}
        .hp-fcard.accent p{color:rgba(255,255,255,.65)}
        .hp-fcard.dark p{color:#526882}
        .hp-fcard-link{font-size:13.5px;font-weight:700;color:#1D4ED8;display:inline-flex;align-items:center;gap:5px;transition:gap .15s}
        .hp-fcard.accent .hp-fcard-link,.hp-fcard.dark .hp-fcard-link{color:#1D4ED8}
        .hp-fcard-link:hover{gap:9px}
        .hp-fcard-badge{position:absolute;top:20px;right:20px;padding:4px 11px;border-radius:100px;font-size:11px;font-weight:700;background:#EFF6FF;color:#1D4ED8;border:1px solid #DBEAFE}

        /* ── Collage + intro ───────────────────────────────────── */
        .hp-collage-section{background:#fff;padding:100px 0}
        .hp-collage-grid{display:grid;grid-template-columns:1fr 1fr;gap:80px;align-items:center}
        .hp-collage{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto auto;gap:14px}
        .hp-ctile{border-radius:18px;overflow:hidden;border:1.5px solid #e0eaf5}
        .hp-ctile-1{background:linear-gradient(145deg,#1D4ED8,#1E40AF);padding:24px;min-height:180px;display:flex;flex-direction:column;justify-content:space-between}
        .hp-ctile-1-t{font-size:13px;font-weight:700;color:rgba(255,255,255,.5);text-transform:uppercase;letter-spacing:.7px;margin-bottom:8px}
        .hp-ctile-1-v{font-size:36px;font-weight:900;color:#fff;letter-spacing:-1.5px;line-height:1}
        .hp-ctile-1-l{font-size:12px;color:rgba(255,255,255,.4);margin-top:4px}
        .hp-ctile-2{background:#f8faff;padding:22px;min-height:180px;display:flex;flex-direction:column;gap:10px;justify-content:center}
        .hp-ctile-2-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:#fff;border:1px solid #e8edf5;font-size:12.5px;font-weight:600;color:#3d566e}
        .hp-ctile-2-ic{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;font-size:14px;flex-shrink:0}
        .hp-ctile-3{background:#F8F9FB;padding:24px;min-height:140px;display:flex;flex-direction:column;justify-content:space-between}
        .hp-ctile-3-label{font-size:12px;font-weight:700;color:#94a3b8;margin-bottom:12px}
        .hp-ctile-3-bars{display:flex;flex-direction:column;gap:7px}
        .hp-ctile-3-bar-row{display:flex;align-items:center;gap:8px;font-size:11px;color:#94a3b8}
        .hp-ctile-3-track{flex:1;height:5px;border-radius:3px;background:#E2E8F0}
        .hp-ctile-3-fill{height:100%;border-radius:3px;background:linear-gradient(90deg,#1D4ED8,#38bdf8)}
        .hp-ctile-4{background:#f0fdf4;padding:22px;min-height:140px;display:flex;flex-direction:column;justify-content:center;gap:8px}
        .hp-ctile-4-t{font-size:12px;font-weight:700;color:#065f46;text-transform:uppercase;letter-spacing:.6px}
        .hp-ctile-4-num{font-size:32px;font-weight:900;color:#059669;letter-spacing:-1.2px;line-height:1}
        .hp-ctile-4-s{font-size:12px;color:#34d399;margin-top:2px}
        .hp-collage-text .hp-lead{max-width:420px;margin-bottom:36px}
        .hp-collage-stats{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:32px}
        .hp-cstat{padding:16px 18px;border-radius:14px;background:#f8faff;border:1.5px solid #e8edf5}
        .hp-cstat-n{font-size:28px;font-weight:900;color:#0a1628;letter-spacing:-1px;line-height:1;margin-bottom:4px}
        .hp-cstat-l{font-size:12.5px;color:#8898ac}
        .hp-skill-tags{display:flex;flex-wrap:wrap;gap:9px}
        .hp-skill-tag{padding:6px 14px;border-radius:100px;font-size:12.5px;font-weight:600;background:#eff6ff;color:#1d4ed8;border:1px solid #dbeafe;transition:background .15s,color .15s}
        .hp-skill-tag:hover{background:#dbeafe;color:#1e3a8a}

        /* ── Services ──────────────────────────────────────────── */
        .hp-services{background:#f8faff;padding:100px 0}
        .hp-services-head{text-align:center;margin-bottom:60px}
        .hp-services-head .hp-lead{margin:0 auto;max-width:500px}
        .hp-svc-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:18px}
        .hp-svc-card{padding:30px 24px;border-radius:20px;background:#fff;border:1.5px solid #e0eaf5;text-align:center;transition:transform .2s,box-shadow .2s,border-color .2s}
        .hp-svc-card:hover{transform:translateY(-5px);box-shadow:0 16px 48px rgba(8,127,255,.1);border-color:#93c5fd}
        .hp-svc-ic{width:56px;height:56px;border-radius:18px;display:grid;place-items:center;font-size:26px;margin:0 auto 16px}
        .hp-svc-card h3{font-size:14.5px;font-weight:800;color:#0a1628;margin-bottom:8px}
        .hp-svc-card p{font-size:12.5px;color:#8898ac;line-height:1.65}

        /* ── Responsive ────────────────────────────────────────── */
        @media(max-width:1080px){
          .hp-hero-grid{grid-template-columns:1fr;gap:60px}
          .hp-mockup-tilt{max-width:580px;margin:0 auto}
          .hp-fc-2{display:none}
          .hp-svc-grid{grid-template-columns:repeat(3,1fr)}
        }
        @media(max-width:900px){
          .hp-fcards-grid{grid-template-columns:1fr;gap:16px}
          .hp-fcard.accent{transform:none}
          .hp-collage-grid{grid-template-columns:1fr;gap:48px}
          .hp-svc-grid{grid-template-columns:repeat(2,1fr)}
          .hp-split,.hp-split-r{grid-template-columns:1fr;gap:36px;direction:ltr}
          .hp-steps{grid-template-columns:1fr;gap:36px}
          .hp-steps-line{display:none}
          .hp-step{text-align:left;display:flex;gap:20px;padding:0}
          .hp-step-ic{margin:0;flex-shrink:0}
          .hp-bento{grid-template-columns:repeat(2,1fr)}
          .hp-bcard.large{grid-column:span 2;grid-template-columns:1fr}
          .hp-testi-grid{grid-template-columns:1fr;gap:16px}
          .hp-tour-panel{grid-template-columns:repeat(2,1fr)}
          .hp-faq-layout{grid-template-columns:1fr;gap:36px}
          .hp-faq-sticky{position:static}
          .hp-stats-grid{grid-template-columns:repeat(2,1fr)}
          .hp-stat:nth-child(2){border-right:none}
          .hp-footer-top{grid-template-columns:1fr 1fr;gap:32px}
        }
        @media(max-width:640px){
          .wrap{width:calc(100% - 32px)}
          .hp-nav-links{display:none}
          .hp-svc-grid{grid-template-columns:1fr}
          .hp-collage{grid-template-columns:1fr}
          .hp-collage-stats{grid-template-columns:1fr}
          .hp-hero{padding:80px 0 90px}
          .hp-bento{grid-template-columns:1fr}
          .hp-bcard.large{grid-column:span 1}
          .hp-tour-panel{grid-template-columns:1fr}
          .hp-stats-grid{grid-template-columns:1fr}
          .hp-stat{border-right:none;border-bottom:1px solid #e8edf5}
          .hp-stat:last-child{border-bottom:none}
          .hp-trust-item{border-right:none;border-bottom:1px solid #e8edf5}
          .hp-trust-item:last-child{border-bottom:none}
          .hp-footer-top{grid-template-columns:1fr;gap:28px}
          .hp-section{padding:72px 0}
          .hp-fc-1,.hp-fc-3,.hp-ai{display:none}
        }
      `}</style>

      {/* ═══ ANNOUNCEMENT STRIP ═══ */}
      <div className="hp-announce" role="banner">
        Learning workspaces for companies and institutes.
        <Link href="/login">Sign in →</Link>
      </div>

      {/* ═══ HEADER ═══ */}
      <header className="hp-nav-wrap scrolled">
        <nav className="wrap hp-nav" aria-label="Main navigation">
          <Link href="/" aria-label="Bellora LMS home"><Logo /></Link>
          <div className="hp-nav-links">
            <a href="#companies">For companies</a>
            <a href="#institutes">For institutes</a>
            <a href="#tour">Product tour</a>
            <a href="#faq">FAQ</a>
          </div>
          <Link href="/login" className="btn btn-primary">Sign in →</Link>
        </nav>
      </header>

      {/* ═══ HERO ═══ */}
      <section className="hp-hero" aria-labelledby="hero-h">
        <div className="hp-hero-orbs" aria-hidden="true" />
        <div className="wrap hp-hero-grid">

          {/* Left */}
          <div>
            <div className="hp-pill">
              <span className="hp-pill-dot" />
              The learning platform for teams and institutes
            </div>
            <h1 id="hero-h">
              One platform.<br /><span className="g">Every learning journey.</span>
            </h1>
            <p className="hp-hero-sub">
              Bellora unites company training and institute education in a single platform — with a tailored workspace for every role, from employees to students.
            </p>
            <div className="hp-hero-actions">
              <Link href="/login" className="btn btn-primary btn-lg">
                Sign in to your workspace
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </Link>
              <a href="#companies" className="btn btn-glass btn-lg">Explore Bellora</a>
            </div>
            <div className="hp-checks">
              {["No setup required","Works on any device","Role-based dashboards","Invite-only access"].map(c => (
                <span key={c} className="hp-check">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
                  {c}
                </span>
              ))}
            </div>
          </div>

          {/* Right — 3D tilt dashboard */}
          <div
            className="hp-hero-visual"
            ref={heroVisualRef}
            onMouseMove={onHeroMove}
            onMouseLeave={onHeroLeave}
          >
            <div className="hp-glow" aria-hidden="true" />
            <div
              className="hp-mockup-tilt"
              style={{ transform: `perspective(1200px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
            >
              <div className="hp-mockup" role="img" aria-label="Bellora company LMS dashboard illustration — fictional sample data">
                <div className="hp-mbar">
                  <div className="hp-dots"><i/><i/><i/></div>
                  <div className="hp-murl"><div className="hp-murl-dot"/><div className="hp-murl-bar"/></div>
                </div>
                <div className="hp-mbody">
                  <div className="hp-mside">
                    <div className="hp-msbrand"><div className="hp-msbrand-ic"/><div className="hp-msbrand-b"/></div>
                    {[true,false,false,false,false,false].map((on,i)=>(
                      <div key={i} className={`hp-msrow${on?" on":""}`}>
                        <div className="hp-msrow-ic"/><div className="hp-msrow-b"/>
                      </div>
                    ))}
                  </div>
                  <div className="hp-mmain">
                    <div className="hp-mmtop">
                      <div className="hp-mmtitle"/>
                      <div className="hp-mmacts"><div className="hp-mmact s"/><div className="hp-mmact"/></div>
                    </div>
                    <div className="hp-mmkpis">
                      <div className="hp-mmkpi"><div className="hp-mmkpi-v bl"/><div className="hp-mmkpi-l"/></div>
                      <div className="hp-mmkpi"><div className="hp-mmkpi-v gr"/><div className="hp-mmkpi-l"/></div>
                      <div className="hp-mmkpi"><div className="hp-mmkpi-v am"/><div className="hp-mmkpi-l"/></div>
                    </div>
                    <div className="hp-mmcard">
                      <div className="hp-mmcard-t"/>
                      {([["bl",78],["gr",100],["pu",45],["am",62]] as [string,number][]).map(([c,p],i)=>(
                        <div key={i} className="hp-mmrow">
                          <div className="hp-mmrow-l"/>
                          <div className="hp-mmtrack"><div className={`hp-mmfill ${c}`} style={{width:`${p}%`}}/></div>
                          <span className="hp-mmpct">{p}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="hp-mcap">Sample company workspace — fictional data</div>
              </div>

              {/* Floating cards */}
              <div className="hp-fc hp-fc-1" aria-hidden="true">
                <div className="hp-fc-ic" style={{background:"#d1fae5"}}><Ico n="checkmark" s={18} c="#059669"/></div>
                <div><strong>Course completed</strong><span>Leadership Foundations · Just now</span></div>
              </div>
              <div className="hp-fc hp-fc-2" aria-hidden="true">
                <div className="hp-fc-ic" style={{background:"#dbeafe"}}><Ico n="chart" s={18} c="#1d4ed8"/></div>
                <div><strong>Team at 84%</strong><span>12 of 14 members on track</span></div>
              </div>
              <div className="hp-fc hp-fc-3" aria-hidden="true">
                <div className="hp-fc-ic" style={{background:"#fef3c7"}}><Ico n="alert" s={18} c="#b45309"/></div>
                <div><strong>Assignment due</strong><span>Compliance Training · 2 days</span></div>
              </div>
              {/* AskBellora AI badge */}
              <div className="hp-ai" aria-hidden="true">
                <Ico n="sparkle" s={18} c="#c4b5fd"/>
                <div><span>AskBellora AI</span><small>Ask me anything about your courses</small></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══ STATS ═══ */}
      <div className="hp-stats">
        <div className="wrap hp-stats-grid">
          {STATS.map(({number,label,sub},i)=>(
            <div key={label} className="hp-stat" data-reveal data-d={String(i+1)}>
              <div className="hp-stat-top">
                <span className="hp-stat-n">{number}</span>
                <span className="hp-stat-unit">{label}</span>
              </div>
              <span className="hp-stat-sub">{sub}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ═══ LOGOS ═══ */}
      <div className="hp-logos" aria-label="Organisations using Bellora">
        <p className="hp-logos-label">Trusted by organisations like</p>
        <div className="hp-logos-track-wrap">
          <div className="hp-logos-track" aria-hidden="true">
            {[...LOGOS,...LOGOS].map((n,i)=>(
              <span key={i} className="hp-logo-name">{n}</span>
            ))}
          </div>
        </div>
      </div>

      {/* ═══ FEATURE CARDS ═══ */}
      <section className="hp-fcards" aria-labelledby="fcards-h">
        <div className="wrap">
          <div className="hp-fcards-grid">
            {/* Company LMS */}
            <div className="hp-fcard" data-reveal data-d="1">
              <div className="hp-fcard-ic" style={{background:"#eff6ff"}}><Ico n="building" s={26} c="#1d4ed8"/></div>
              <h3 id="fcards-h">Company Learning</h3>
              <p>A complete training workspace for employees, managers, and admins. Assign courses, track progress, and report on compliance — all from one place.</p>
              <a href="#companies" className="hp-fcard-link">Explore Company LMS <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg></a>
            </div>
            {/* Institute LMS — accent */}
            <div className="hp-fcard accent" data-reveal data-d="2">
              <div className="hp-fcard-badge">Most popular</div>
              <div className="hp-fcard-ic" style={{background:"rgba(255,255,255,.12)"}}><Ico n="school" s={26} c="#93c5fd"/></div>
              <h3>Institute Learning</h3>
              <p>Purpose-built for academic institutes. Manage batches, assign teachers, run assessments, and issue certificates with zero overhead.</p>
              <a href="#institutes" className="hp-fcard-link">Explore Institute LMS <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg></a>
            </div>
            {/* Bellora AI */}
            <div className="hp-fcard dark" data-reveal data-d="3">
              <div className="hp-fcard-ic" style={{background:"rgba(167,139,250,.18)"}}><Ico n="sparkle" s={26} c="#c4b5fd"/></div>
              <h3>Bellora AI</h3>
              <p>AskBellora is your AI assistant, available inside every workspace. Get answers about your courses, assignments, and progress instantly.</p>
              <a href="#tour" className="hp-fcard-link">See it in action <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg></a>
            </div>
          </div>
        </div>
      </section>

      {/* ═══ COLLAGE + INTRO ═══ */}
      <section className="hp-collage-section" aria-labelledby="collage-h">
        <div className="wrap hp-collage-grid">
          {/* Left — 2×2 tile collage */}
          <div className="hp-collage">
            {/* Tile 1 — big stat */}
            <div className="hp-ctile hp-ctile-1">
              <div>
                <div className="hp-ctile-1-t">Active learners</div>
                <div className="hp-ctile-1-v">12,400+</div>
                <div className="hp-ctile-1-l">Across companies &amp; institutes</div>
              </div>
              <div style={{display:"flex",gap:6}}>
                {["#1D4ED8","#38bdf8","#8b5cf6"].map(c=>(
                  <div key={c} style={{flex:1,height:5,borderRadius:3,background:c,opacity:.7}}/>
                ))}
              </div>
            </div>
            {/* Tile 2 — feature list */}
            <div className="hp-ctile hp-ctile-2">
              {[{ic:"folder",bg:"#eff6ff",t:"Knowledge Library"},{ic:"chart",bg:"#f0fdf4",t:"Progress Reports"},{ic:"medal",bg:"#faf5ff",t:"Certificates"}].map(x=>(
                <div key={x.t} className="hp-ctile-2-row">
                  <div className="hp-ctile-2-ic" style={{background:x.bg}}><Ico n={x.ic} s={16} c="#1d4ed8"/></div>
                  {x.t}
                </div>
              ))}
            </div>
            {/* Tile 3 — progress bars */}
            <div className="hp-ctile hp-ctile-3">
              <div className="hp-ctile-3-label">Team completion</div>
              <div className="hp-ctile-3-bars">
                {[["Module A",84],["Module B",67],["Module C",100]].map(([l,p])=>(
                  <div key={l as string} className="hp-ctile-3-bar-row">
                    <span style={{width:60,flexShrink:0}}>{l}</span>
                    <div className="hp-ctile-3-track"><div className="hp-ctile-3-fill" style={{width:`${p}%`}}/></div>
                    <span style={{width:30,textAlign:"right"}}>{p}%</span>
                  </div>
                ))}
              </div>
            </div>
            {/* Tile 4 — certificate */}
            <div className="hp-ctile hp-ctile-4">
              <div className="hp-ctile-4-t">Certificates issued</div>
              <div className="hp-ctile-4-num">3,850</div>
              <div className="hp-ctile-4-s">↑ 24% this semester</div>
            </div>
          </div>

          {/* Right — text */}
          <div className="hp-collage-text">
            <span className="hp-eyebrow blue">The full picture</span>
            <h2 className="hp-h2" id="collage-h">A comprehensive solution<br />for every learner.</h2>
            <p className="hp-lead">Whether you're a corporate L&amp;D team or an academic institute, Bellora gives you the tools to deliver, track, and certify learning at scale.</p>
            <div className="hp-collage-stats">
              {[{n:"6",l:"Role dashboards"},{n:"2",l:"Platforms in one"},{n:"0",l:"Setup required"},{n:"∞",l:"Learners supported"}].map(x=>(
                <div key={x.l} className="hp-cstat">
                  <div className="hp-cstat-n">{x.n}</div>
                  <div className="hp-cstat-l">{x.l}</div>
                </div>
              ))}
            </div>
            <div className="hp-skill-tags">
              {["Knowledge Library","Batch Management","Certificates","Progress Reports","Assignments","Assessments","Role Dashboards","AI Assistant"].map(t=>(
                <span key={t} className="hp-skill-tag">{t}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ═══ SERVICES ═══ */}
      <section className="hp-services" aria-labelledby="services-h">
        <div className="wrap">
          <div className="hp-services-head">
            <span className="hp-eyebrow blue">Our Features</span>
            <h2 className="hp-h2" id="services-h">Everything your learning<br />programme needs.</h2>
            <p className="hp-lead">Five core capabilities, built into every Bellora workspace.</p>
          </div>
          <div className="hp-svc-grid">
            {[
              {ic:"folder",bg:"#eff6ff",t:"Knowledge Library",d:"Centralise all training resources in a searchable, organised library — courses, modules, and documents in one place."},
              {ic:"library",bg:"#f0f9ff",t:"Courses & Batches",d:"Publish structured courses for companies and manage student batches for institutes, all from the same platform."},
              {ic:"clipboard",bg:"#fff7ed",t:"Assignments & Assessments",d:"Assign learning tasks, collect submissions, run assessments, and manage approval workflows end to end."},
              {ic:"chart",bg:"#f0fdf4",t:"Reports",d:"Real-time dashboards show completion rates, scores, and learning trends — for individuals, teams, and cohorts."},
              {ic:"medal",bg:"#faf5ff",t:"Certificates",d:"Automatically issue certificates when learners complete courses or pass assessments."},
            ].map(({ic,bg,t,d},i)=>(
              <div key={t} className="hp-svc-card" data-reveal data-d={String(i+1)}>
                <div className="hp-svc-ic" style={{background:bg}}><Ico n={ic} s={28} c="#1d4ed8"/></div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ HOW IT WORKS ═══ */}
      <section className="hp-section hp-how-bg" aria-labelledby="how-h">
        <div className="wrap">
          <div className="hp-how-head">
            <span className="hp-eyebrow blue">How it works</span>
            <h2 className="hp-h2" id="how-h">Up and running<br />in three steps.</h2>
            <p className="hp-lead">No lengthy onboarding. No configuration. Sign in and your workspace is ready.</p>
          </div>
          <div className="hp-steps">
            <div className="hp-steps-line" aria-hidden="true"/>
            {STEPS.map(({num,icon,title,desc},i)=>(
              <div key={num} className="hp-step" data-reveal data-d={String(i+1)}>
                <div className="hp-step-ic"><Ico n={icon} s={24} c="#1D4ED8"/></div>
                <div className="hp-step-num">Step {num}</div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ FOR COMPANIES ═══ */}
      <section id="companies" className="hp-section hp-alt" aria-labelledby="co-h">
        <div className="wrap hp-split">
          <div>
            <span className="hp-eyebrow blue">Workplace learning</span>
            <h2 className="hp-h2" id="co-h">Built for how<br />companies grow.</h2>
            <p className="hp-lead">Give every employee, manager, and administrator a workspace that fits their role.</p>

            <div className="hp-role-tabs" role="tablist" aria-label="Choose company role">
              {companyRoles.map(r=>(
                <button
                  key={r} role="tab"
                  aria-selected={companyRole===r}
                  className={`hp-role-tab${companyRole===r?" on":""}`}
                  onClick={()=>setCompanyRole(r)}
                >
                  <Ico n={CO_ROLES[r].icon} s={15} c="currentColor"/> {CO_ROLES[r].label}
                </button>
              ))}
            </div>

            <p style={{fontSize:14,color:"#6b7d94",marginBottom:18,lineHeight:1.6}}>{coData.desc}</p>

            <div className="hp-feat-rows">
              {coData.features.map(f=>(
                <div key={f} className="hp-feat-row">
                  <div className="hp-feat-check" aria-hidden="true"><Ico n="checkmark" s={12} c="#059669"/></div>
                  <div className="hp-feat-title">{f}</div>
                </div>
              ))}
            </div>
            <div className="hp-split-actions">
              <a href="#tour" className="btn btn-primary">See product tour</a>
              <Link href="/login" className="btn btn-outline">Sign in →</Link>
            </div>
          </div>

          <div>
            <div className="hp-pcard" aria-hidden="true">
              <div className="hp-pcard-top">
                <div className="hp-pcard-ic"><Ico n="building" s={22}/></div>
                <div>
                  <div className="hp-pcard-title">Acme Corp · {coData.label} workspace</div>
                  <div className="hp-pcard-sub">Company LMS · {coData.label} dashboard</div>
                </div>
              </div>
              <div className="hp-pcard-body">
                {coData.rows.map(({icon,title,meta,badge,bc})=>(
                  <div key={title} className="hp-prow">
                    <div className="hp-prow-ic"><Ico n={icon} s={18} c="#1d4ed8"/></div>
                    <div>
                      <div className="hp-prow-title">{title}</div>
                      <div className="hp-prow-meta">{meta}</div>
                    </div>
                    <span className={`hp-badge ${bc}`}>{badge}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══ FOR INSTITUTES ═══ */}
      <section id="institutes" className="hp-section" aria-labelledby="in-h">
        <div className="wrap hp-split hp-split-r">
          <div>
            <div className="hp-pcard" aria-hidden="true">
              <div className="hp-pcard-top">
                <div className="hp-pcard-ic"><Ico n="school" s={22}/></div>
                <div>
                  <div className="hp-pcard-title">Greenfield Academy · {inData.label}</div>
                  <div className="hp-pcard-sub">Institute LMS · Student workspace</div>
                </div>
              </div>
              <div className="hp-pcard-body">
                {inData.rows.map(({icon,title,meta,badge,bc})=>(
                  <div key={title} className="hp-prow">
                    <div className="hp-prow-ic"><Ico n={icon} s={18} c="#1d4ed8"/></div>
                    <div>
                      <div className="hp-prow-title">{title}</div>
                      <div className="hp-prow-meta">{meta}</div>
                    </div>
                    <span className={`hp-badge ${bc}`}>{badge}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="hp-eyebrow teal">Structured education</span>
            <h2 className="hp-h2" id="in-h">From enrollment<br />to graduation.</h2>
            <p className="hp-lead">Support every step of structured learning — students, teachers, and administrators in one platform.</p>

            <div className="hp-stages" role="tablist" aria-label="Institute learning journey">
              {IN_STAGES.map(({label,icon},i)=>(
                <button
                  key={i} role="tab"
                  aria-selected={instStage===i}
                  className={`hp-stage-btn${instStage===i?" on":""}`}
                  onClick={()=>setInstStage(i)}
                >
                  <span className="hp-stage-num">{String(i+1).padStart(2,"0")}</span>
                  <Ico n={icon} s={15} c="currentColor"/> {label}
                </button>
              ))}
            </div>

            <p style={{fontSize:14,color:"#6b7d94",marginBottom:16,lineHeight:1.6}}>{inData.desc}</p>
            <div className="hp-split-actions">
              <a href="#tour" className="btn btn-primary">See product tour</a>
              <Link href="/login" className="btn btn-outline">Sign in →</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ═══ FEATURES BENTO ═══ */}
      <section className="hp-section hp-bento-bg" aria-labelledby="feat-h">
        <div className="wrap">
          <div className="hp-bento-head">
            <span className="hp-eyebrow purple">Everything you need</span>
            <h2 className="hp-h2" id="feat-h">Every feature,<br />every role.</h2>
            <p className="hp-lead">Bellora is designed from the ground up for the way people actually learn at work and in institutions.</p>
          </div>
          <div className="hp-bento">
            {FEATURES.map(({large,icon,bg,tag,title,desc,hasBar},i)=>(
              <div key={title} className={`hp-bcard${large?" large":""}`} data-reveal data-d={String(i+1)}>
                {large ? (
                  <>
                    <div>
                      <div className="hp-bcard-ic" style={{background:bg}}><Ico n={icon} s={32} c="#1d4ed8"/></div>
                      <span className="hp-bcard-tag">{tag}</span>
                      <h3>{title}</h3>
                      <p>{desc}</p>
                    </div>
                    <div style={{background:"#f8faff",borderRadius:14,padding:20}}>
                      <p style={{fontSize:12,fontWeight:700,color:"#8898ac",marginBottom:12,letterSpacing:".5px",textTransform:"uppercase"}}>Usage this week</p>
                      {[["Mon",65],["Tue",80],["Wed",55],["Thu",90],["Fri",72]].map(([d,h])=>(
                        <div key={d as string} style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
                          <span style={{fontSize:11,color:"#8898ac",width:28,flexShrink:0}}>{d as string}</span>
                          <div style={{flex:1,height:8,borderRadius:4,background:"#e8edf5",overflow:"hidden"}}>
                            <div style={{height:"100%",width:`${h as number}%`,background:"linear-gradient(90deg,#1D4ED8,#38bdf8)",borderRadius:4}}/>
                          </div>
                          <span style={{fontSize:11,color:"#8898ac",width:28,textAlign:"right",flexShrink:0}}>{h as number}%</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="hp-bcard-ic" style={{background:bg}}><Ico n={icon} s={28} c="#1d4ed8"/></div>
                    <span className="hp-bcard-tag">{tag}</span>
                    <h3>{title}</h3>
                    <p>{desc}</p>
                    {hasBar && (
                      <div className="hp-bar-demo" aria-hidden="true">
                        {[["Team completion","76%",76],["On track","84%",84],["Avg score","91%",91]].map(([l,v,w])=>(
                          <div key={l as string} className="hp-bar-row">
                            <span style={{width:110,flexShrink:0}}>{l as string} <strong style={{color:"#0a1628"}}>{v as string}</strong></span>
                            <div className="hp-bar-track">
                              <div className="hp-bar-fill" style={{"--w":`${w as number}%`} as React.CSSProperties}/>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ TESTIMONIALS ═══ */}
      <section className="hp-testi" aria-labelledby="testi-h">
        <div className="wrap">
          <div className="hp-testi-head">
            <span className="hp-eyebrow dark">What people say</span>
            <h2 id="testi-h">Loved by learners<br />and administrators.</h2>
            <p>From employees completing training to institute admins managing thousands of students.</p>
          </div>
          <div className="hp-testi-grid">
            {TESTIMONIALS.map(({quote,name,title,org,avatar,bg},i)=>(
              <div key={name} className="hp-tcard" data-reveal data-d={String(i+1)}>
                <div className="hp-tcard-qs" aria-hidden="true">"</div>
                <p className="hp-tcard-q">{quote}</p>
                <div className="hp-tcard-author">
                  <div className="hp-tcard-av" style={{background:bg}}>{avatar}</div>
                  <div>
                    <div className="hp-tcard-name">{name}</div>
                    <div className="hp-tcard-role">{title} · {org}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ PRODUCT TOUR ═══ */}
      <section id="tour" className="hp-section hp-tour-bg" aria-labelledby="tour-h">
        <div className="wrap">
          <div className="hp-tour-head">
            <span className="hp-eyebrow blue">Product tour</span>
            <h2 className="hp-h2" id="tour-h">Every role has its<br />own workspace.</h2>
            <p className="hp-lead">Bellora adapts to who you are. Explore the dashboards built for each role across both platforms.</p>
            <div className="hp-tour-tabs">
              <div role="tablist" aria-label="Choose platform to explore" className="hp-tour-tabbar">
                {tabs.map((tab,idx)=>(
                  <button
                    key={tab} role="tab"
                    id={`tab-${tab}`}
                    aria-selected={tourTab===tab}
                    aria-controls={`tabpanel-${tab}`}
                    className="hp-tour-tab"
                    ref={el=>{tabRefs.current[idx]=el}}
                    onClick={()=>setTourTab(tab)}
                    onKeyDown={e=>handleTabKey(e,idx)}
                    tabIndex={tourTab===tab?0:-1}
                  >
                    <Ico n={tab==="company"?"building":"school"} s={16}/>{tab==="company"?" Company LMS":" Institute LMS"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {tabs.map(tab=>(
            <div
              key={tab} role="tabpanel"
              id={`tabpanel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              hidden={tourTab!==tab}
              className="hp-tour-panel"
            >
              {(tab==="company"
                ? (["employee","manager","admin"] as CompanyRole[]).map(r=>({role:CO_ROLES[r].label,icon:CO_ROLES[r].icon,desc:CO_ROLES[r].desc,features:CO_ROLES[r].features}))
                : IN_STAGES.map(s=>({role:s.label,icon:s.icon,desc:s.desc,features:s.rows.map(r=>r.title)}))
              ).map(({role,icon,desc,features})=>(
                <article key={role} className="hp-rcard">
                  <div className="hp-rcard-ic"><Ico n={icon} s={28} c="#1D4ED8"/></div>
                  <h3>{role}</h3>
                  <p>{desc}</p>
                  <ul className="hp-rcard-feats" aria-label={`${role} features`}>
                    {features.map(f=><li key={f}>{f}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* ═══ FAQ ═══ */}
      <section id="faq" className="hp-section hp-faq-bg" aria-labelledby="faq-h">
        <div className="wrap hp-faq-layout">
          <div className="hp-faq-sticky">
            <span className="hp-eyebrow blue">FAQ</span>
            <h2 className="hp-h2" id="faq-h">Common<br />questions.</h2>
            <p className="hp-lead" style={{marginTop:16}}>Everything you need to know before signing in for the first time.</p>
            <div style={{marginTop:32,display:"flex",flexDirection:"column",gap:12}}>
              <Link href="/login" className="btn btn-primary" style={{alignSelf:"flex-start"}}>Sign in now →</Link>
              <a href="mailto:support@bellora.app" style={{fontSize:14,color:"#526882",display:"flex",alignItems:"center",gap:7}}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 7 10-7"/></svg>
                Contact support
              </a>
            </div>
          </div>

          <div className="hp-faq-list">
            {FAQS.map(({q,a},i)=>(
              <div key={q} className={`hp-faq-item${openFaq===i?" open":""}`} data-reveal data-d={String(Math.min(i+1,5))}>
                <button
                  className="hp-faq-btn"
                  aria-expanded={openFaq===i}
                  onClick={()=>setOpenFaq(openFaq===i?null:i)}
                >
                  {q}
                  <span className="hp-faq-chevron" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                  </span>
                </button>
                {openFaq===i && <div className="hp-faq-body">{a}</div>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ TRUST STRIP ═══ */}
      <div className="hp-trust" role="list" aria-label="Security and reliability">
        <div className="wrap hp-trust-grid">
          {TRUST.map(({icon,label,desc})=>(
            <div key={label} className="hp-trust-item" role="listitem">
              <span className="hp-trust-ic" aria-hidden="true"><Ico n={icon} s={28} c="#1D4ED8"/></span>
              <span className="hp-trust-label">{label}</span>
              <span className="hp-trust-desc">{desc}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ═══ CTA ═══ */}
      <section className="hp-cta" aria-labelledby="cta-h">
        <div className="wrap hp-cta-inner">
          <h2 id="cta-h">Already have<br />an invitation?</h2>
          <p>Sign in to your workspace — your courses, assignments, and team are waiting.</p>
          <div className="hp-cta-actions">
            <Link href="/login" className="btn btn-white btn-lg">Sign in to Bellora →</Link>
            <a href="#companies" className="btn btn-glass btn-lg">Explore the platform</a>
          </div>
          <span className="hp-cta-note">
            No invitation yet? Ask your company or institute administrator to get you set up.
          </span>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="hp-footer">
        <div className="wrap hp-footer-top">
          <div className="hp-footer-brand">
            <Link href="/"><Logo /></Link>
            <p>One platform for employee training and institute learning. Built for every role.</p>
          </div>
          <div className="hp-footer-col">
            <h4>Platform</h4>
            <ul>
              <li><a href="#companies">For companies</a></li>
              <li><a href="#institutes">For institutes</a></li>
              <li><a href="#tour">Product tour</a></li>
              <li><a href="#faq">FAQ</a></li>
            </ul>
          </div>
          <div className="hp-footer-col">
            <h4>Workspaces</h4>
            <ul>
              <li><Link href="/login">Sign in</Link></li>
              <li><Link href="/company">Company LMS</Link></li>
              <li><Link href="/institute">Institute LMS</Link></li>
              <li><Link href="/dashboard">My dashboard</Link></li>
            </ul>
          </div>
          <div className="hp-footer-col">
            <h4>Support</h4>
            <ul>
              <li><a href="mailto:support@bellora.app">Contact support</a></li>
              <li><Link href="/account/password">Reset password</Link></li>
              <li><Link href="/login">Sign in</Link></li>
            </ul>
          </div>
        </div>
        <div className="wrap hp-footer-bottom">
          <p>© {new Date().getFullYear()} Bellora LMS. All rights reserved.</p>
          <nav aria-label="Legal">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
