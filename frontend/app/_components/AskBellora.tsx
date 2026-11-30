"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import styles from "./AskBellora.module.css";
import { fetchMe } from "../_lib/meCache";

const API = "http://localhost:4000/api/auth/ask-bellora";
const FILE_API = "http://localhost:4000/api/auth/contributions";
const PDF_API = "http://localhost:4000/api/auth/ask-bellora/pdf-extract";

// ── Types ────────────────────────────────────────────────────────────────────

type Citation = { resourceId: string; resourceTitle: string };

type Message =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; citations: Citation[]; isError?: boolean }
  | { role: "loading" };

export interface AskBelloraProps {
  /** Role string from the parent dashboard (e.g. "employee", "admin", "student") */
  dashboardRole: string;
  /** Active section / page name within the dashboard */
  section?: string;
  /** Organization ID for the current workspace */
  orgId?: string;
  /** Organization name for the context label */
  orgName?: string;
}

// ── Role + section capability map ────────────────────────────────────────────

const LIVE_SECTIONS: Record<string, Set<string>> = {
  employee:        new Set(["Dashboard", "Knowledge Library", "My learning", "Course catalog", "Assessments", "Certificates", "My contributions", "Calendar", "Settings"]),
  manager:         new Set(["Dashboard", "Knowledge Library", "Learning assignments", "Approvals", "Reports", "My team", "My contributions", "Settings"]),
  admin:           new Set(["Dashboard", "Knowledge Library", "Reports", "Employees", "Managers", "Assignments", "Approvals", "Courses", "My contributions", "Settings"]),
  student:         new Set(["Dashboard", "My courses", "Assignments", "Assessments", "Course catalog", "Certificates", "Interview Prep", "1:1 Mentoring", "Profile", "Settings"]),
  teacher:         new Set(["Dashboard", "My batches", "Course content", "Assignments", "Assessments", "Approvals", "1:1 Mentoring", "Profile", "Settings"]),
  institute_admin: new Set(["Dashboard", "Batches", "Reports", "Users", "Courses", "Course catalog", "Settings"]),
  platform_admin:  new Set(["overview", "organizations", "invitations", "activity", ""]),
};

/** Returns true when live AI is available for this role + section combo. */
function isLive(dashboardRole: string, section?: string): boolean {
  if (dashboardRole === "platform_admin") return true;
  if (!section) return false;
  return LIVE_SECTIONS[dashboardRole]?.has(section) ?? false;
}

const roleLabels: Record<string, string> = {
  employee: "Company Employee",
  manager: "Company Manager",
  admin: "Company Admin",
  student: "Student",
  teacher: "Teacher",
  institute_admin: "Institute Admin",
  platform_admin: "Super Admin",
};

const SUGGESTIONS: Record<string, string[]> = {
  "employee:Knowledge Library":    ["What is our onboarding process?", "What are our data security policies?", "What training is required for my role?", "How do I request time off?"],
  "employee:My learning":          ["What courses am I assigned?", "Which assignments are overdue?", "What's my overall progress?", "Which assignments are mandatory?"],
  "manager:Learning assignments":  ["Which team members have overdue assignments?", "What is the team's overall completion rate?", "Who hasn't started their mandatory training?", "Which courses are most assigned?"],
  "manager:Approvals":             ["How many contributions are pending review?", "What was submitted most recently?", "Are there any items in review for a long time?"],
  "manager:Reports":               ["What is the team completion rate?", "How many assignments are overdue?", "Who is making the most progress?"],
  "manager:My team":               ["Who is behind on their learning?", "Which team members have the most overdue items?", "What's the team's completion rate?"],
  "admin:Dashboard":               ["What's the overall learning progress today?", "How many employees have overdue assignments?", "Who are the top learners this month?", "What needs my attention right now?"],
  "admin:Reports":                 ["What is the overall company completion rate?", "How many employees have overdue assignments?", "What are the most assigned courses?"],
  "admin:Employees":               ["How many active employees are there?", "Who are the newest employees?"],
  "admin:Managers":                ["How many managers are in this organization?"],
  "admin:Courses":                 ["Which courses are most enrolled?", "Are there any courses with no assignments?", "Which courses have the lowest completion rate?"],
  "admin:My contributions":        ["What have I contributed recently?", "Are any of my contributions pending review?", "What is the status of my submissions?"],
  "admin:Settings":                ["How do I update organization details?", "What notification settings are available?", "How do I manage integrations?"],
  "manager:Dashboard":             ["Who on my team is behind on learning?", "What assignments are due this week?", "What's my team's overall progress?", "What needs my attention today?"],
  "manager:My contributions":      ["What have I contributed recently?", "Are any of my contributions pending review?", "What is the status of my submissions?"],
  "manager:Settings":              ["How do I manage my notification preferences?", "How do I update my profile?"],
  "employee:Dashboard":            ["What courses am I assigned?", "What's due soon?", "What's my overall learning progress?", "What should I work on next?"],
  "employee:My contributions":     ["What have I contributed recently?", "Are any of my contributions pending review?", "How do I add a new contribution?"],
  "employee:Calendar":             ["What learning events do I have this week?", "Are there any upcoming deadlines?", "What is scheduled for this month?"],
  "employee:Settings":             ["How do I update my profile?", "How do I manage notification preferences?", "How do I change my password?"],
  "student:My courses":            ["How many courses am I enrolled in?", "What is my progress in each course?", "Which batches are ending soon?"],
  "student:Assignments":           ["Which assignments are due soon?", "Have all my submissions been graded?", "What is my average score so far?"],
  "teacher:My batches":            ["How many students are in each batch?", "Which batches have the most chapters published?", "Which course has the most enrolled students?"],
  "teacher:Assessments":           ["Which assignments have the most ungraded submissions?", "How many submissions are still ungraded?", "Which batch has the most pending work?"],
  "teacher:Approvals":             ["What submissions are waiting for grading?", "Which assignments need my review?"],
  "institute_admin:Dashboard":     ["What's the overall institute activity today?", "Which batches need attention?", "How many students are actively learning?", "What should I focus on right now?"],
  "institute_admin:Batches":       ["Which batches have the most students?", "Which batches have ungraded submissions?", "Which courses are most popular?"],
  "institute_admin:Reports":       ["What is the overall student completion rate?", "How many submissions are ungraded?", "Which batch has the most activity?"],
  "institute_admin:Courses":       ["Which courses have the most enrollments?", "Are there courses with no active batches?", "Which courses have the lowest completion rate?"],
  "institute_admin:Course catalog": ["Which courses are available to students?", "Which courses are most popular?", "Are there any unpublished courses?"],
  "institute_admin:Settings":      ["How do I update institute details?", "What notification settings are available?", "How do I manage integrations?"],
  "teacher:Dashboard":             ["Which of my batches needs attention?", "How many submissions are pending grading?", "What's my schedule this week?", "What should I focus on today?"],
  "teacher:1:1 Mentoring":        ["How many session requests are pending?", "Which students have confirmed sessions?", "How do I add a Zoom link to a confirmed session?", "How do I propose a new time for a session?"],
  "teacher:Profile":               ["How do I update my profile information?", "How do I add my qualifications?"],
  "teacher:Settings":              ["How do I manage my notification preferences?", "How do I update my account settings?"],
  "student:Dashboard":             ["What courses am I enrolled in?", "What's due soon?", "What is my overall progress?", "What should I work on next?"],
  "student:Certificates":          ["Which certificates have I earned?", "What do I need to complete to earn my next certificate?", "How do I download my certificates?"],
  "student:Interview Prep":        ["How does the AI interview work?", "Which topics will I be asked about?", "How can I improve my interview score?", "Can I retry a past interview session?"],
  "student:1:1 Mentoring":        ["How do I request a mentoring session?", "Which teachers are available for mentoring?", "What is the status of my session requests?", "How do I join a confirmed session?"],
  "student:Profile":               ["How do I update my profile?", "How do I add a profile picture?"],
  "student:Settings":              ["How do I manage my notification preferences?", "How do I change my password?"],
  "platform_admin:overview":       ["How many organizations are active?", "How many organizations were created this month?", "Which organizations are suspended?"],
  "platform_admin:organizations":  ["How many companies vs institutes are there?", "Which organizations were suspended recently?"],
  "platform_admin:invitations":    ["How many invitations are pending?", "Are there any expired invitations?", "Which organizations are still waiting for a first admin?"],
  "platform_admin:activity":       ["What actions were taken recently?", "Who has been most active on the platform?"],
};

function getSuggestions(dashboardRole: string, section?: string): string[] {
  const key = `${dashboardRole}:${section ?? ""}`;
  return SUGGESTIONS[key] ?? SUGGESTIONS[`${dashboardRole}:`] ?? [
    "What can you help me with here?",
    "Summarize the current data.",
    "What should I focus on?",
  ];
}

function getPlaceholder(dashboardRole: string, section?: string): string {
  if (dashboardRole === "platform_admin") return "Ask about organizations, invitations, or activity…";
  if (section === "Knowledge Library") return "Ask about published company documents…";
  if (section === "My learning" || section === "Learning assignments") return "Ask about assignments and progress…";
  if (section === "Reports") return "Ask about learning reports…";
  if (section === "Approvals") return "Ask about pending approvals…";
  if (section === "My courses" || section === "My batches") return "Ask about your courses…";
  if (section === "Assignments") return "Ask about assignments…";
  if (section === "Assessments") return "Ask about assessments…";
  if (section === "Batches") return "Ask about batches…";
  if (section === "1:1 Mentoring") return "Ask about mentoring sessions…";
  if (section === "Interview Prep") return "Ask about your interview sessions…";
  return "Ask a question…";
}

// ── Component ────────────────────────────────────────────────────────────────

const DEFAULT_W = 384;
const DEFAULT_H = 580;
const MIN_W = 300;
const MIN_H = 380;
const MAX_W = 720;

export default function AskBellora({ dashboardRole, section, orgId: orgIdProp, orgName: orgNameProp }: AskBelloraProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [orgId, setOrgId] = useState<string | undefined>(orgIdProp);
  const [orgName, setOrgName] = useState<string | undefined>(orgNameProp);
  const [pdfContext, setPdfContext] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [panelSize, setPanelSize] = useState({ w: DEFAULT_W, h: DEFAULT_H });
  const [btnPos, setBtnPos] = useState<{ left: number; top: number } | null>(null);
  const resizingRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);
  const dragRef = useRef<{ startMouseX: number; startMouseY: number; startLeft: number; startTop: number } | null>(null);
  const wasDraggedRef = useRef(false);

  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const live = isLive(dashboardRole, section);
  const contextLabel = orgName
    ? `${section ?? roleLabels[dashboardRole] ?? dashboardRole} · ${orgName}`
    : (section ?? roleLabels[dashboardRole] ?? dashboardRole);

  // Resolve orgId from fetchMe when not passed as a prop (company and institute roles)
  useEffect(() => {
    if (!open || orgId || dashboardRole === "platform_admin" || !live) return;
    const ctrl = new AbortController();
    const isInstitute = ["student", "teacher", "institute_admin"].includes(dashboardRole);
    const orgType = isInstitute ? "institute" : "company";
    const requiredRole = dashboardRole === "admin" ? "company_admin" : dashboardRole;
    fetchMe(ctrl.signal).then((me) => {
      const match = me.memberships?.find(
        (m: { organization_type: string; role: string; organization_id: string; organization_name: string }) =>
          m.organization_type === orgType && m.role === requiredRole,
      );
      if (match && !ctrl.signal.aborted) {
        setOrgId(match.organization_id);
        setOrgName(match.organization_name);
      }
    }).catch(() => {/* fetchMe failed — user will see the error when they send */});
    return () => ctrl.abort();
  }, [open, orgId, live, dashboardRole]);

  // Reset conversation when org / role changes
  useEffect(() => {
    setMessages([]);
  }, [orgId, dashboardRole]);

  // Focus input when panel opens
  useEffect(() => {
    if (open && live) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open, live]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [messages]);

  // Escape to close
  useEffect(() => {
    if (!open) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") closePanel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load saved button position from localStorage (skip + clear on fresh login)
  useEffect(() => {
    try {
      if (sessionStorage.getItem("bellora_fresh_login") === "1") {
        sessionStorage.removeItem("bellora_fresh_login");
        localStorage.removeItem("bellora_ai_pos");
        // btnPos stays null → CSS default (bottom-right)
        return;
      }
      const saved = localStorage.getItem("bellora_ai_pos");
      if (saved) {
        const pos = JSON.parse(saved) as { left: number; top: number };
        setBtnPos({
          left: Math.max(8, Math.min(window.innerWidth - 60, pos.left)),
          top: Math.max(8, Math.min(window.innerHeight - 60, pos.top)),
        });
      }
    } catch {}
  }, []);

  // Persist button position to localStorage (debounced)
  useEffect(() => {
    if (!btnPos) return;
    const t = setTimeout(() => {
      try { localStorage.setItem("bellora_ai_pos", JSON.stringify(btnPos)); } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [btnPos]);

  // Drag-to-resize panel + drag-to-move button
  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      // Panel resize
      if (resizingRef.current) {
        const { startX, startY, startW, startH } = resizingRef.current;
        const newW = Math.max(MIN_W, Math.min(MAX_W, startW + (startX - e.clientX)));
        const newH = Math.max(MIN_H, Math.min(window.innerHeight - 120, startH + (startY - e.clientY)));
        setPanelSize({ w: newW, h: newH });
      }
      // Button drag
      if (dragRef.current) {
        const dx = e.clientX - dragRef.current.startMouseX;
        const dy = e.clientY - dragRef.current.startMouseY;
        if (!wasDraggedRef.current && Math.abs(dx) + Math.abs(dy) < 6) return;
        wasDraggedRef.current = true;
        document.body.style.cursor = "grabbing";
        const newLeft = Math.max(8, Math.min(window.innerWidth - 60, dragRef.current.startLeft + dx));
        const newTop = Math.max(8, Math.min(window.innerHeight - 60, dragRef.current.startTop + dy));
        setBtnPos({ left: newLeft, top: newTop });
      }
    }
    function onMouseUp() {
      resizingRef.current = null;
      dragRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    }
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  function onResizeStart(e: React.MouseEvent) {
    e.preventDefault();
    resizingRef.current = { startX: e.clientX, startY: e.clientY, startW: panelSize.w, startH: panelSize.h };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "nw-resize";
  }

  function onBtnMouseDown(e: React.MouseEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    wasDraggedRef.current = false;
    const currentLeft = btnPos?.left ?? (window.innerWidth - 52 - 28);
    const currentTop = btnPos?.top ?? (window.innerHeight - 52 - 28);
    dragRef.current = { startMouseX: e.clientX, startMouseY: e.clientY, startLeft: currentLeft, startTop: currentTop };
    document.body.style.userSelect = "none";
  }

  function getBtnStyle(): React.CSSProperties {
    if (!btnPos) return {};
    return { left: btnPos.left, top: btnPos.top, right: "auto", bottom: "auto" };
  }

  function getPanelStyle(): React.CSSProperties {
    const base: React.CSSProperties = { width: panelSize.w, maxHeight: panelSize.h };
    if (!btnPos) return base;
    const GAP = 10;
    const btnCenterX = btnPos.left + 26;
    const panelBottom = window.innerHeight - btnPos.top + GAP;
    if (btnCenterX > window.innerWidth / 2) {
      // Button on right half → align panel right edge to button right edge
      return { ...base, bottom: panelBottom, right: Math.max(8, window.innerWidth - btnPos.left - 52), left: "auto", top: "auto" };
    }
    // Button on left half → align panel left edge to button left edge
    return { ...base, bottom: panelBottom, left: Math.max(8, btnPos.left), right: "auto", top: "auto" };
  }

  function openPanel() {
    setOpen(true);
  }

  function closePanel() {
    setOpen(false);
    launcherRef.current?.focus();
  }

  async function handlePdfUpload(file: File) {
    if (!file) return;
    setPdfLoading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch(PDF_API, { method: "POST", credentials: "include", body: form });
      const data = await r.json() as { success: boolean; text?: string; message?: string };
      if (!r.ok || !data.success) {
        setMessages((prev) => [...prev, { role: "assistant", content: data.message ?? "Could not read the PDF.", citations: [], isError: true }]);
        return;
      }
      setPdfContext(data.text ?? "");
      setPdfFileName(file.name);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `PDF loaded: **${file.name}**\n\nI've read this document. You can ask me questions about it, request a summary, or type "quiz me" to get a 5-question test based on the content.`,
          citations: [],
        },
      ]);
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", content: "Failed to upload the PDF. Please try again.", citations: [], isError: true }]);
    } finally {
      setPdfLoading(false);
    }
  }

  function removePdf() {
    setPdfContext(null);
    setPdfFileName(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function copyMessage(content: string, idx: number) {
    navigator.clipboard.writeText(content).then(() => {
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    }).catch(() => {});
  }

  const sendMessage = useCallback(
    async (question: string) => {
      const needsOrg = dashboardRole !== "platform_admin";
      if (!question.trim() || busy || !live || (needsOrg && !orgId)) return;
      const q = question.trim();
      setInput("");
      setMessages((prev) => [...prev, { role: "user", content: q }, { role: "loading" }]);
      setBusy(true);

      try {
        const history = messages
          .filter((m): m is { role: "user"; content: string } | { role: "assistant"; content: string; citations: Citation[]; isError?: boolean } =>
            (m.role === "user" || m.role === "assistant") && !(m.role === "assistant" && m.isError)
          )
          .slice(-6)
          .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

        const r = await fetch(`${API}/ask`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: q,
            role: dashboardRole,
            section: section ?? "",
            ...(orgId ? { organizationId: orgId } : {}),
            ...(pdfContext ? { pdfContext } : {}),
            ...(history.length > 0 ? { history } : {}),
          }),
        });
        const data = await r.json() as {
          success: boolean;
          answer?: string;
          citations?: Citation[];
          message?: string;
          code?: string;
        };

        setMessages((prev) => {
          const next = prev.filter((m) => m.role !== "loading");
          if (!r.ok || !data.success) {
            return [
              ...next,
              {
                role: "assistant",
                content: data.message ?? "Something went wrong. Please try again.",
                citations: [],
                isError: true,
              },
            ];
          }
          return [
            ...next,
            {
              role: "assistant",
              content: data.answer ?? "",
              citations: data.citations ?? [],
            },
          ];
        });
      } catch {
        setMessages((prev) => [
          ...prev.filter((m) => m.role !== "loading"),
          {
            role: "assistant",
            content: "Could not reach the server. Check the backend is running.",
            citations: [],
            isError: true,
          },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [busy, live, orgId, dashboardRole, section, pdfContext],
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  function openFile(resourceId: string) {
    window.open(`${FILE_API}/library/${resourceId}/file`, "_blank", "noopener");
  }

  const hasMessages = messages.some((m) => m.role !== "loading");

  return (
    <>
      {/* Floating launcher */}
      <button
        ref={launcherRef}
        className={`${styles.launcher} ${open ? styles.launcherOpen : ""}`}
        style={getBtnStyle()}
        aria-label={open ? "Close Ask Bellora" : "Open Ask Bellora AI assistant"}
        aria-expanded={open}
        onMouseDown={onBtnMouseDown}
        onClick={() => { if (wasDraggedRef.current) return; if (open) closePanel(); else openPanel(); }}
      >
        {open ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2a10 10 0 0 1 10 10c0 5.52-4.48 10-10 10a9.96 9.96 0 0 1-5.19-1.44L2 22l1.44-4.81A9.96 9.96 0 0 1 2 12 10 10 0 0 1 12 2z" />
            <path d="M9.5 9.5h.01M12 9.5h.01M14.5 9.5h.01" strokeWidth="2.5" />
          </svg>
        )}
      </button>

      {/* Panel */}
      {open && (
        <div
          className={styles.panel}
          role="dialog"
          aria-modal="true"
          aria-label="Ask Bellora AI assistant"
          style={getPanelStyle()}
        >
          {/* Drag-to-resize handle — top-left corner */}
          <div
            className={styles.resizeHandle}
            onMouseDown={onResizeStart}
            aria-hidden="true"
            title="Drag to resize"
          />
          {/* Header */}
          <div className={styles.panelHeader}>
            <div className={styles.panelHeaderInfo}>
              <div className={styles.panelTitle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a10 10 0 0 1 10 10c0 5.52-4.48 10-10 10a9.96 9.96 0 0 1-5.19-1.44L2 22l1.44-4.81A9.96 9.96 0 0 1 2 12 10 10 0 0 1 12 2z" />
                  <path d="M9.5 9.5h.01M12 9.5h.01M14.5 9.5h.01" strokeWidth="2.5" />
                </svg>
                Ask Bellora
                {live && (
                  <span style={{
                    display: "inline-flex", alignItems: "center", gap: 4,
                    background: "rgba(16,185,129,0.2)", color: "#6ee7b7",
                    padding: "1px 7px", borderRadius: 20, fontSize: 10, fontWeight: 600,
                  }}>
                    <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#10b981" }} />
                    Live
                  </span>
                )}
              </div>
              <div className={styles.panelContext} title={contextLabel}>{contextLabel}</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              {hasMessages && (
                <button
                  className={styles.panelClose}
                  onClick={() => setMessages([])}
                  aria-label="Clear conversation"
                  title="Clear chat"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                  </svg>
                </button>
              )}
              <button className={styles.panelClose} onClick={closePanel} aria-label="Close Ask Bellora">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Body */}
          <div className={styles.panelBody} ref={bodyRef}>
            {!live ? (
              /* Section not AI-enabled — tell user where to go */
              <div className={styles.availabilityNotice}>
                <div className={styles.availabilityIcon}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v4M12 16h.01" />
                  </svg>
                </div>
                <div className={styles.availabilityTitle}>Not available here</div>
                <div className={styles.availabilityText}>
                  Ask Bellora is not available on this section.
                  Navigate to a supported section to use AI assistance.
                </div>
              </div>
            ) : !hasMessages ? (
              /* Welcome / capability showcase */
              <>
                <div className={styles.emptyState}>
                  <div className={styles.emptyIcon}>
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 2a10 10 0 0 1 10 10c0 5.52-4.48 10-10 10a9.96 9.96 0 0 1-5.19-1.44L2 22l1.44-4.81A9.96 9.96 0 0 1 2 12 10 10 0 0 1 12 2z" />
                      <path d="M9.5 9.5h.01M12 9.5h.01M14.5 9.5h.01" strokeWidth="2.5" />
                    </svg>
                  </div>
                  <div className={styles.emptyTitle}>Ask Bellora</div>
                  <div className={styles.emptyDesc}>
                    Your AI assistant — answer questions, analyse documents, and generate quizzes.
                  </div>
                </div>

                {/* Capability cards */}
                <div style={{ padding: "0 14px 8px", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: "#8ca0bc", letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 2 }}>What I can do</div>
                  {[
                    {
                      icon: (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                      ),
                      bg: "#dbeeff", title: "Answer your questions",
                      desc: "Ask anything about your courses, assignments, certificates, or progress.",
                    },
                    {
                      icon: (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6251ec" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <polyline points="14 2 14 8 20 8" />
                          <line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                      ),
                      bg: "#ebe6ff", title: "Summarise a PDF",
                      desc: "Upload any PDF — I'll read it and answer questions from its content.",
                    },
                    {
                      icon: (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#078349" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                        </svg>
                      ),
                      bg: "#dbf6e5", title: "Generate a quick quiz",
                      desc: "After uploading a PDF, type \"quiz me\" to get a 5-question test from the document.",
                    },
                    {
                      icon: (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ac6b00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      ),
                      bg: "#fff0c3", title: "Live dashboard data",
                      desc: "Ask about real-time data from your dashboard — I cite sources so you can verify.",
                    },
                  ].map(({ icon, bg, title, desc }) => (
                    <div key={title} style={{
                      display: "flex", alignItems: "flex-start", gap: 10,
                      background: "white", border: "1px solid #e4ebf4", borderRadius: 10,
                      padding: "10px 12px",
                    }}>
                      <span style={{ width: 32, height: 32, borderRadius: 8, background: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {icon}
                      </span>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>{title}</div>
                        <div style={{ fontSize: 11, color: "#6b7f9a", lineHeight: 1.4 }}>{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className={styles.suggestions}>
                  <div className={styles.suggestionsLabel}>Try asking</div>
                  {getSuggestions(dashboardRole, section).map((q) => (
                    <button key={q} className={styles.suggestBtn}
                      onClick={() => void sendMessage(q)}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M12 8v4M12 16h.01" />
                      </svg>
                      {q}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              /* Conversation */
              messages.map((msg, i) => {
                if (msg.role === "loading") {
                  return (
                    <div key={i} className={styles.loadingDots} aria-label="Thinking…">
                      <span /><span /><span />
                    </div>
                  );
                }
                if (msg.role === "user") {
                  return (
                    <div key={i} className={`${styles.message} ${styles.messageUser}`}>
                      <div className={`${styles.messageBubble} ${styles.messageBubbleUser}`}>
                        {msg.content}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={i} className={`${styles.message} ${styles.messageAssistantWrapper}`}>
                    <div className={`${styles.messageBubble} ${msg.isError ? styles.messageBubbleError : styles.messageBubbleAssistant}`}>
                      {msg.content}
                    </div>
                    {!msg.isError && (
                      <button
                        className={`${styles.copyBtn} ${copiedIdx === i ? styles.copyBtnDone : ""}`}
                        onClick={() => copyMessage(msg.content, i)}
                        title={copiedIdx === i ? "Copied!" : "Copy"}
                        aria-label="Copy message"
                      >
                        {copiedIdx === i ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        ) : (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        )}
                        {copiedIdx === i ? "Copied" : "Copy"}
                      </button>
                    )}
                    {msg.citations.length > 0 && (
                      <div className={styles.citations} aria-label="Sources">
                        {msg.citations.map((c) => (
                          <button
                            key={c.resourceId}
                            className={styles.citationChip}
                            onClick={() => openFile(c.resourceId)}
                            title={`Open: ${c.resourceTitle}`}
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none"
                              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                            </svg>
                            {c.resourceTitle}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer — input */}
          <div className={styles.panelFooter} style={{ display: "flex", flexDirection: "column", gap: 0 }}>
            {/* PDF chip */}
            {pdfFileName && (
              <div style={{
                display: "flex", alignItems: "center", gap: 7,
                background: "#ebe6ff", borderRadius: "8px 8px 0 0", padding: "5px 10px 5px 10px",
                fontSize: 11, fontWeight: 600, color: "#6251ec",
                borderBottom: "1px solid #d6ccf7",
              }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pdfFileName}</span>
                <button onClick={removePdf} style={{ background: "none", border: "none", cursor: "pointer", color: "#6251ec", padding: 0, lineHeight: 1 }} aria-label="Remove PDF" title="Remove PDF">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            )}
            <form onSubmit={handleSubmit} style={{ display: "flex", alignItems: "flex-end", gap: 6, padding: "8px 10px 8px", background: "inherit" }}>
              {/* Hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePdfUpload(f);
                }}
              />
              {/* PDF upload button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={!live || pdfLoading}
                title={pdfContext ? "Replace PDF" : "Upload PDF"}
                aria-label="Upload PDF"
                style={{
                  width: 32, height: 32, borderRadius: 8, border: "1px solid #c9d5e7",
                  background: pdfContext ? "#ebe6ff" : "white", color: pdfContext ? "#6251ec" : "#6b7f9a",
                  cursor: !live || pdfLoading ? "not-allowed" : "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0, opacity: !live ? 0.4 : 1,
                }}
              >
                {pdfLoading ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true" style={{ animation: "spin 1s linear infinite" }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                  </svg>
                )}
              </button>
              <textarea
                ref={inputRef}
                className={styles.textInput}
                placeholder={
                  !live ? "AI not available here" :
                  pdfContext ? "Ask about the PDF, or type \"quiz me\"…" :
                  getPlaceholder(dashboardRole, section)
                }
                value={input}
                rows={1}
                disabled={!live || busy}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label="Your question"
                maxLength={500}
                style={{ flex: 1 }}
              />
              <button
                type="submit"
                className={styles.sendBtn}
                disabled={!live || busy || !input.trim()}
                aria-label="Send"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 2 11 13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
