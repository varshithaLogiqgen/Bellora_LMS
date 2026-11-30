"use client";
import NotificationBell from "./NotificationBell";
import { useCompanyAccount } from "./CompanyAccount";
import KnowledgeLibrary from "./KnowledgeLibrary";
import LearningAssignments from "./LearningAssignments";
import LearningAssessments from "./LearningAssessments";
import Approvals from "./Approvals";
import React, { useEffect, useState, type ReactNode } from "react";
import styles from "./BelloraDashboard.module.css";
import { usePathname, useRouter } from "next/navigation";
import Contributions from "./Contributions";
import CompanyUserManagement from "./CompanyUserManagement";
import CompanyReports from "./CompanyReports";
import { fetchMe } from "../../_lib/meCache";
import AskBellora from "../../_components/AskBellora";
import WelcomeToast from "../../_components/WelcomeToast";
import AvatarUploader from "../../_components/AvatarUploader";
import { API_BASE } from "../../_lib/api";
import {
    LayoutDashboard, Contact, Network, BookOpen, ClipboardList,
    UsersRound, ClipboardCheck, ShieldCheck, GraduationCap, ScanSearch,
    Library, Upload, FileBarChart2, BadgeCheck, CalendarDays,
    Settings, PanelLeftClose, PanelLeftOpen, type LucideProps,
} from "lucide-react";

type Role = "admin" | "manager" | "employee";
type DashboardReport = {
    role: "admin" | "manager" | "employee";
    summary: {
        employees: number;
        managers: number;
        assigned: number;
        completed: number;
        overdue: number;
        pendingApprovals: number;
        completionPercent: number;
    };
    team: {
        membership_id: string;
        full_name: string;
        department_name: string | null;
        assigned: number;
        completed: number;
        overdue: number;
        completion_percent: number;
        last_activity_at: string | null;
    }[];
    departments: {
        department_id: string | null;
        department_name: string;
        employees: number;
        assigned: number;
        completed: number;
        completion_percent: number;
    }[];
    assignments: {
        id: string;
        resource_title: string;
        employee_name: string;
        department_name: string | null;
        status: string;
        progress_percent: number;
        due_at: string | null;
        overdue: boolean;
        occurred_at: string;
    }[];
    overdueAssignments: {
        id: string;
        resource_title: string;
        employee_name: string;
        due_at: string;
    }[];
    activity: {
        id: string;
        title: string;
        detail: string;
        actor_name: string;
        occurred_at: string;
    }[];
    submissions: {
        id: string;
        title: string;
        status: string;
        submitted_at: string | null;
        updated_at: string;
    }[];
    approvals: {
        id: string;
        title: string;
        status: string;
        author_name: string;
        submitted_at: string | null;
    }[];
};

const AUTH_API = `${API_BASE}/auth`;

async function dashboardRequest<T>(url: string, signal: AbortSignal): Promise<T> {
    const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        signal,
    });
    const data = await response.json().catch(() => null);

    if (!response.ok) {
        throw new Error(data?.message ?? `Request failed (${response.status})`);
    }

    return data as T;
}

const navigation: Record<Role, string[]> = {
    admin: [
        "Dashboard",
        "Employees",
        "Managers",
        "Courses",
        "Assignments",
        "Knowledge Library",
        "My contributions",
        "Reports",
        "Settings",
    ],
    manager: [
        "Dashboard",
        "My team",
        "Learning assignments",
        "Approvals",
        "Knowledge Library",
        "My contributions",
        "Reports",
        "Settings",
    ],
    employee: [
        "Dashboard",
        "My learning",
        "Course catalog",
        "Assessments",
        "Knowledge Library",
        "My contributions",
        "Certificates",
        "Calendar",
        "Settings",
    ],
};
const learning = [
    {
        title: "Data Analytics Foundations",
        description:
            "Learn core analytics concepts, tools, and practical applications for better decisions.",
        progress: 65,
        lessons: "8 of 12 lessons",
        time: "4h 30m remaining",
    },
    {
        title: "Leadership Essentials",
        description:
            "Build the skills to collaborate, influence, and lead with confidence.",
        progress: 40,
        lessons: "4 of 10 lessons",
        time: "3h remaining",
    },
    {
        title: "Excel for Business",
        description:
            "Master practical Excel skills for analysis, reporting, and everyday business.",
        progress: 80,
        lessons: "8 of 10 lessons",
        time: "1h remaining",
    },
];

function Icon({ name = "book" }: { name?: string }) {
    const paths: Record<string, ReactNode> = {
        home: (
            <>
                <path d="m3 10 9-7 9 7" />
                <path d="M5 9v12h5v-7h4v7h5V9" />
            </>
        ),
        users: (
            <>
                <circle cx="9" cy="8" r="3" />
                <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" />
            </>
        ),
        book: (
            <>
                <path d="M12 5v16M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2Z" />
            </>
        ),
        chart: <path d="M5 21V12M12 21V4M19 21V8" />,
        check: (
            <>
                <rect x="4" y="4" width="16" height="17" rx="2" />
                <path d="m8 12 3 3 5-6" />
            </>
        ),
        search: (
            <>
                <circle cx="10" cy="10" r="6" />
                <path d="m15 15 6 6" />
            </>
        ),
        bell: (
            <>
                <path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5ZM10 21h4" />
            </>
        ),
        clock: (
            <>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 6v6l4 2" />
            </>
        ),
        calendar: (
            <>
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M7 2v6M17 2v6M3 11h18" />
            </>
        ),
        layers: (
            <path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5" />
        ),
        menu: <path d="M3 5h18M3 12h18M3 19h18" />,
        plus: <path d="M12 4v16M4 12h16" />,
        target: (
            <>
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" />
                <circle cx="12" cy="12" r="1" />
            </>
        ),
    };

    return (
        <svg
            width="23"
            height="23"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {paths[name] ?? paths.book}
        </svg>
    );
}

const SIDEBAR_ICONS: Record<string, React.ComponentType<LucideProps>> = {
    "Dashboard":            LayoutDashboard,
    "Employees":            Contact,
    "Managers":             Network,
    "Courses":              BookOpen,
    "Assignments":          ClipboardList,
    "My team":              UsersRound,
    "Learning assignments": ClipboardList,
    "Approvals":            ShieldCheck,
    "My learning":          GraduationCap,
    "Course catalog":       ScanSearch,
    "Assessments":          ClipboardCheck,
    "Knowledge Library":    Library,
    "My contributions":     Upload,
    "Reports":              FileBarChart2,
    "Certificates":         BadgeCheck,
    "Calendar":             CalendarDays,
    "Settings":             Settings,
};

function SidebarIcon({ label }: { label: string }) {
    const LucideIcon = SIDEBAR_ICONS[label] ?? BookOpen;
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

function Avatar({ name }: { name: string }) {
    return (
        <span className={styles.avatar}>
            {name
                .split(" ")
                .map((part) => part[0])
                .join("")}
        </span>
    );
}

function Badge({
    children,
    tone = "blue",
}: {
    children: ReactNode;
    tone?: string;
}) {
    return (
        <span className={`${styles.badge} ${styles[tone]}`}>
            {children}
        </span>
    );
}

function Progress({ value }: { value: number }) {
    return (
        <div
            className={styles.progress}
            role="progressbar"
            aria-valuenow={value}
            aria-valuemin={0}
            aria-valuemax={100}
        >
            <span style={{ width: `${value}%` }} />
        </div>
    );
}

function Panel({
    title,
    subtitle,
    action,
    children,
}: {
    title: string;
    subtitle?: string;
    action?: ReactNode;
    children: ReactNode;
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

function Stat({
    title,
    value,
    icon,
    change,
    tone = "blue",
    onClick,
}: {
    title: string;
    value: string;
    icon: string;
    change?: string;
    tone?: string;
    onClick?: () => void;
}) {
    const content = (
        <>
            <span className={`${styles.statIcon} ${styles[tone]}`}>
                <Icon name={icon} />
            </span>
            <div>
                <p>{title}</p>
                <strong>{value}</strong>
                {change && (
                    <small className={tone === "red" ? styles.redText : styles.greenText}>
                        {change}
                    </small>
                )}
            </div>
        </>
    );

    return onClick ? (
        <button type="button" className={`${styles.stat} ${styles.statAction}`} onClick={onClick}>
            {content}
        </button>
    ) : (
        <div className={styles.stat}>{content}</div>
    );
}

function fmtLastSignIn(iso: string | null): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    const diffMs = Date.now() - d.getTime();
    const diffMins = Math.floor(diffMs / 60_000);
    const diffHours = Math.floor(diffMs / 3_600_000);
    const diffDays = Math.floor(diffMs / 86_400_000);
    const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago · ${time}`;
    if (diffHours < 24) return `${diffHours}h ago · ${time}`;
    if (diffDays === 1) return `Yesterday · ${time}`;
    return `${date} · ${time}`;
}

function fmtDate(value: string | null | undefined): string {
    if (!value) return "—";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fmtDateTime(value: string | null | undefined): string {
    if (!value) return "—";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return (
        d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) +
        " · " +
        d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    );
}

function daysOverdue(dateStr: string): string {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
    if (days <= 0) return "Due today";
    return days === 1 ? "1 day overdue" : `${days} days overdue`;
}

function tileMonth(dateStr: string): string {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-US", { month: "short" });
}

function tileDay(dateStr: string): string {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "—";
    return String(d.getDate());
}

export default function BelloraDashboard({ role }: { role: Role }) {
    const { account, organizationName, signingOut, signOut } = useCompanyAccount();

    const displayName = account.full_name.trim() || "Learner";
    const firstName = displayName.split(/\s+/)[0];

    const accountInitials = displayName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase();
    const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);
    const userAvatarUrl = avatarOverride !== undefined ? avatarOverride : (account.avatar_url ?? null);
    const router = useRouter();
    const pathname = usePathname();

    const sectionSlug = pathname.split("/")[3] ?? "";

    const active =
        navigation[role].find(
            (label) =>
                label.toLowerCase().replaceAll(" ", "-") === sectionSlug,
        ) ?? "Dashboard";
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState("All members");
    const [mobileOpen, setMobileOpen] = useState(false);
    const [collapsed, setCollapsed] = useState(false);

    useEffect(() => {
      try {
        setCollapsed(localStorage.getItem("bellora_sidebar_collapsed") === "1");
      } catch {}
    }, []);

    function toggleCollapsed() {
      setCollapsed((prev) => {
        const next = !prev;
        try { localStorage.setItem("bellora_sidebar_collapsed", next ? "1" : "0"); } catch {}
        return next;
      });
    }
    const [notice, setNotice] = useState("");
    const [report, setReport] = useState<DashboardReport | null>(null);
    const [reportLoading, setReportLoading] = useState(true);
    const [reportError, setReportError] = useState("");
    const [lastSignedInAt, setLastSignedInAt] = useState<string | null>(null);
    const [prevLoginAt, setPrevLoginAt] = useState<string | null | undefined>(undefined);

    const isAdmin = role === "admin";
    const isEmployee = role === "employee";
    const roleLabel = role[0].toUpperCase() + role.slice(1);

    useEffect(() => {
        const controller = new AbortController();

        async function loadReport() {
            setReportLoading(true);
            setReportError("");
            try {
                const accountData = await fetchMe(controller.signal);
                const requiredRole = role === "admin" ? "company_admin" : role;
                const membership = accountData.memberships.find((item) =>
                    item.organization_type === "company" && item.role === requiredRole,
                );

                if (!membership) {
                    throw new Error("No active company membership for this role.");
                }

                // Set popup timestamp immediately from session data — no extra round trip
                if (!controller.signal.aborted) {
                    setPrevLoginAt(accountData.user.last_signed_in_at ?? null);
                }

                // Track per-workspace visit time (drives the dashboard "last active" display)
                const orgId = membership.organization_id;
                const sessionKey = `wt_shown_${orgId}`;
                if (!sessionStorage.getItem(sessionKey)) {
                    sessionStorage.setItem(sessionKey, "1");
                    fetch(`${API_BASE}/auth/workspace-enter`, {
                        method: "POST",
                        credentials: "include",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ organizationId: orgId }),
                    })
                        .then((r) => r.json())
                        .then((d: { prevSignedInAt?: string | null }) => {
                            if (!controller.signal.aborted && d.prevSignedInAt) {
                                setLastSignedInAt(d.prevSignedInAt);
                            }
                        })
                        .catch(() => {});
                }

                const dashboard = await dashboardRequest<DashboardReport>(
                    `${AUTH_API}/learning-assignments/${encodeURIComponent(membership.organization_id)}/dashboard?role=${role}`,
                    controller.signal,
                );
                if (!controller.signal.aborted) setReport(dashboard);
            } catch (failure) {
                if (!controller.signal.aborted) {
                    setReportError(
                        failure instanceof Error
                            ? failure.message
                            : "Could not load dashboard data.",
                    );
                }
            } finally {
                if (!controller.signal.aborted) setReportLoading(false);
            }
        }

        void loadReport();
        return () => controller.abort();
    }, [role]);

    function navigate(label: string) {
        setSearch("");
        setMobileOpen(false);
        setNotice("");

        const destination =
            label === "Dashboard"
                ? `/company/${role}`
                : `/company/${role}/${label.toLowerCase().replaceAll(" ", "-")}`;

        router.push(destination);
    }
    function preview(action: string) {
        setNotice(`${action} selected. This is a frontend preview using sample data.`);
    }

    function viewLink(label: string, destination: string) {
        return (
            <button
                className={styles.textButton}
                onClick={() => navigate(destination)}
            >
                {label} →
            </button>
        );
    }

    const matchingTeam = (report?.team ?? []).filter((member) => {
        const matchesSearch =
            `${member.full_name} ${member.department_name ?? ""}`
                .toLowerCase()
                .includes(search.toLowerCase());

        const matchesFilter =
            filter === "All members" ||
            (filter === "At risk"
                ? member.overdue > 0
                : member.overdue === 0);

        return matchesSearch && matchesFilter;
    });

    function teamTable() {
        return (
            <div className={styles.tableWrap}>
                <table>
                    <thead>
                        <tr>
                            <th>Team member</th>
                            <th>Assigned</th>
                            <th>Completion</th>
                            <th>Status</th>
                            <th>Last activity</th>
                        </tr>
                    </thead>
                    <tbody>
                        {matchingTeam.map((member) => (
                            <tr key={member.membership_id}>
                                <td>
                                    <div className={styles.person}>
                                        <Avatar name={member.full_name} />
                                        <div>
                                            <b>{member.full_name}</b>
                                            <small>{member.department_name ?? "No department"}</small>
                                        </div>
                                    </div>
                                </td>
                                <td>{member.assigned}</td>
                                <td>
                                    <div className={styles.progressCell}>
                                        <Progress value={member.completion_percent} />
                                        <b>{member.completion_percent}%</b>
                                    </div>
                                </td>
                                <td>
                                    <Badge tone={member.overdue > 0 ? "red" : "green"}>
                                        {member.overdue > 0
                                            ? `${member.overdue} overdue`
                                            : "On track"}
                                    </Badge>
                                </td>
                                <td style={{ whiteSpace: "nowrap" }}>
                                    {member.last_activity_at
                                        ? fmtDateTime(member.last_activity_at)
                                        : "No activity"}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {matchingTeam.length === 0 && (
                    <p className={styles.empty}>No matching team members.</p>
                )}
            </div>
        );
    }

    function enrollmentTable() {
        return (
            <div className={styles.tableWrap}>
                <table>
                    <thead>
                        <tr>
                            <th>Employee</th>
                            <th>Department</th>
                            <th>Learning resource</th>
                            <th>Last activity</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {(report?.assignments ?? [])
                            .filter((assignment) =>
                                `${assignment.employee_name} ${assignment.department_name ?? ""} ${assignment.resource_title}`
                                    .toLowerCase().includes(search.toLowerCase()),
                            )
                            .map((assignment) => (
                                <tr key={assignment.id}>
                                    <td>
                                        <div className={styles.person}>
                                            <Avatar name={assignment.employee_name} />
                                            <b>{assignment.employee_name}</b>
                                        </div>
                                    </td>
                                    <td>{assignment.department_name ?? "—"}</td>
                                    <td>{assignment.resource_title}</td>
                                    <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(assignment.occurred_at)}</td>
                                    <td>
                                        <Badge tone={assignment.status === "completed" ? "green" : assignment.overdue ? "red" : "blue"}>
                                            {assignment.status === "completed"
                                                ? "Completed"
                                                : assignment.overdue
                                                    ? "Overdue"
                                                    : assignment.status === "in_progress"
                                                        ? "In progress"
                                                        : "Not started"}
                                        </Badge>
                                    </td>
                                </tr>
                            ))}
                    </tbody>
                </table>
                {!reportLoading && (report?.assignments.length ?? 0) === 0 && (
                    <p className={styles.empty}>No learning assignments recorded yet.</p>
                )}
            </div>
        );
    }

    function deadlines() {
        return (
            <div className={styles.list}>
                {(report?.overdueAssignments ?? []).map((assignment) => (
                    <div className={styles.listRow} key={assignment.id}>
                        <span className={`${styles.dateTile} ${styles.red}`}>
                            <small>{tileMonth(assignment.due_at)}</small>
                            <b>{tileDay(assignment.due_at)}</b>
                        </span>
                        <span className={styles.rowText}>
                            <b>{assignment.resource_title}</b>
                            <small>{assignment.employee_name} · {daysOverdue(assignment.due_at)}</small>
                        </span>
                        <Badge tone="red">Overdue</Badge>
                    </div>
                ))}
                {!reportLoading && (report?.overdueAssignments.length ?? 0) === 0 && (
                    <p className={styles.empty}>No overdue assignments.</p>
                )}
            </div>
        );
    }

    function courseCards() {
        return (
            <div className={styles.courseGrid}>
                {learning
                    .filter((course) =>
                        course.title.toLowerCase().includes(search.toLowerCase()),
                    )
                    .map((course, index) => (
                        <article
                            key={course.title}
                            className={`${styles.courseCard} ${index === 0 ? styles.featuredCourse : ""
                                }`}
                        >
                            <div className={styles.courseArt}>
                                <svg
                                    width="180"
                                    height="110"
                                    viewBox="0 0 180 110"
                                    aria-hidden="true"
                                >
                                    <rect
                                        x="20"
                                        y="10"
                                        width="140"
                                        height="86"
                                        rx="6"
                                        fill="#254969"
                                    />
                                    <rect
                                        x="27"
                                        y="17"
                                        width="126"
                                        height="70"
                                        rx="3"
                                        fill="#f5fbff"
                                    />
                                    {[26, 42, 33, 55, 47].map((height, bar) => (
                                        <rect
                                            key={bar}
                                            x={43 + bar * 20}
                                            y={77 - height}
                                            width="12"
                                            height={height}
                                            rx="2"
                                            fill={bar % 2 ? "#55b8f0" : "#1D4ED8"}
                                        />
                                    ))}
                                    <path d="M9 97h162l-12 9H21Z" fill="#718ba3" />
                                </svg>
                            </div>

                            <div className={styles.courseInfo}>
                                <Badge>In progress</Badge>
                                <h3>{course.title}</h3>
                                <p>{course.description}</p>
                                <div className={styles.progressCell}>
                                    <Progress value={course.progress} />
                                    <span>{course.progress}%</span>
                                </div>
                                <div className={styles.courseBottom}>
                                    <small>
                                        {course.lessons} · {course.time}
                                    </small>
                                    <button
                                        className={styles.primaryButton}
                                        onClick={() => preview(`Resume ${course.title}`)}
                                    >
                                        Resume →
                                    </button>
                                </div>
                            </div>
                        </article>
                    ))}
            </div>
        );
    }

    function upcomingSessions() {
        return (
            <div className={styles.list}>
                {[
                    "Effective Communication at Work",
                    "Data Storytelling with Charts",
                ].map((title, index) => (
                    <button
                        key={title}
                        className={styles.listRow}
                        onClick={() => preview(title)}
                    >
                        <span className={`${styles.statIcon} ${styles.blue}`}>
                            <Icon name="calendar" />
                        </span>
                        <span className={styles.rowText}>
                            <b>{title}</b>
                            <small>
                                {index === 0
                                    ? "Wed, Jan 22 · 2:00 PM – 3:00 PM"
                                    : "Fri, Jan 24 · 11:00 AM – 12:00 PM"}
                            </small>
                        </span>
                        <Badge>Live session</Badge>
                    </button>
                ))}
            </div>
        );
    }

    function recentActivity() {
        if (reportLoading) return <p role="status">Loading recent activity…</p>;
        if (reportError) return <p role="alert">{reportError}</p>;
        if (!report?.activity.length) {
            return <p className={styles.empty}>No recent activity has been recorded.</p>;
        }

        return (
            <div className={styles.list}>
                {report.activity.map((item) => (
                    <div className={styles.listRow} key={item.id}>
                        <span
                            className={`${styles.statIcon} ${styles.blue}`}
                        >
                            <Icon name="clock" />
                        </span>
                        <span className={styles.rowText}>
                            <b>{item.title}</b>
                            <small>{item.detail} · {item.actor_name} · {fmtDateTime(item.occurred_at)}</small>
                        </span>
                    </div>
                ))}
            </div>
        );
    }

    function submissionsList() {
        if (reportLoading) return <p role="status">Loading submissions…</p>;
        if (reportError) return <p role="alert">{reportError}</p>;
        if (!report?.submissions.length) {
            return <p className={styles.empty}>No submissions recorded yet.</p>;
        }

        return (
            <div className={styles.list}>
                {report.submissions.map((submission) => (
                    <div className={styles.listRow} key={submission.id}>
                        <span className={styles.rowText}>
                            <b>{submission.title}</b>
                            <small>Updated {fmtDateTime(submission.updated_at)}</small>
                        </span>
                        <Badge tone={submission.status === "published" ? "green" : submission.status === "rejected" ? "red" : "blue"}>
                            {submission.status.replaceAll("_", " ")}
                        </Badge>
                    </div>
                ))}
            </div>
        );
    }

    function learningSummary() {
        if (reportLoading) return <p role="status">Loading learning summary…</p>;
        if (reportError || !report) {
            return <p role="alert">{reportError || "Dashboard data is unavailable."}</p>;
        }

        return (
            <div className={styles.list}>
                <div className={styles.listRow}>
                    <span className={styles.rowText}>
                        <b>{report.summary.completed} of {report.summary.assigned} assignments completed</b>
                        <small>Current completion across the records available to you</small>
                    </span>
                    <b>{report.summary.completionPercent}%</b>
                </div>
                <Progress value={report.summary.completionPercent} />
                <div className={styles.listRow}>
                    <span className={styles.rowText}>
                        <b>{report.summary.overdue} overdue</b>
                        <small>Incomplete assignments with deadlines in the past</small>
                    </span>
                    {!isEmployee && (
                        <Badge>{report.summary.pendingApprovals} pending approvals</Badge>
                    )}
                </div>
            </div>
        );
    }

    function employeeLearning() {
        if (reportLoading) return <p role="status">Loading your assignments…</p>;
        if (reportError) return <p role="alert">{reportError}</p>;
        const assignments = report?.assignments.filter((item) => item.status !== "completed") ?? [];

        if (assignments.length === 0) {
            return <p className={styles.empty}>No learning assignments in progress.</p>;
        }

        return (
            <div className={styles.list}>
                {assignments.slice(0, 5).map((assignment) => (
                    <div className={styles.listRow} key={assignment.id}>
                        <span className={styles.rowText}>
                            <b>{assignment.resource_title}</b>
                            <small>{assignment.progress_percent}% complete</small>
                        </span>
                        <Badge tone={assignment.overdue ? "red" : assignment.status === "in_progress" ? "blue" : "gray"}>
                            {assignment.overdue
                                ? "Overdue"
                                : assignment.status === "in_progress"
                                    ? "In progress"
                                    : "Not started"}
                        </Badge>
                    </div>
                ))}
                <button className={styles.textButton} onClick={() => navigate("My learning")}>
                    View all assignments →
                </button>
            </div>
        );
    }

    function approvalsList() {
        if (reportLoading) return <p role="status">Loading approvals…</p>;
        if (reportError) return <p role="alert">{reportError}</p>;
        if (!report?.approvals.length) {
            return <p className={styles.empty}>No submissions are waiting for review.</p>;
        }

        return (
            <div className={styles.list}>
                {report.approvals.map((approval) => (
                    <div className={styles.listRow} key={approval.id}>
                        <span className={styles.rowText}>
                            <b>{approval.title}</b>
                            <small>{approval.author_name} · {approval.submitted_at
                                ? fmtDateTime(approval.submitted_at)
                                : "Submission date unavailable"}</small>
                        </span>
                        <Badge tone="amber">{approval.status.replaceAll("_", " ")}</Badge>
                    </div>
                ))}
            </div>
        );
    }

    function additionalView() {
        if (["Employees", "Managers", "My team"].includes(active)) {
            if (isAdmin && active !== "My team") {
                const roleFilter = active === "Employees" ? "employee" : "manager";
                return (
                    <Panel
                        title={active}
                        subtitle={active === "Employees"
                            ? "Add, edit, and manage your company's employees."
                            : "Add, edit, and manage your company's managers."}
                    >
                        <CompanyUserManagement roleFilter={roleFilter} />
                    </Panel>
                );
            }
            return (
                <Panel
                    title={active}
                    subtitle="People and learning progress from your active company records."
                    action={
                        <div className={styles.tableTools}>
                            <select
                                aria-label="Filter team"
                                value={filter}
                                onChange={(event) => setFilter(event.target.value)}
                            >
                                <option>All members</option>
                                <option>On track</option>
                                <option>At risk</option>
                            </select>
                            <input
                                aria-label="Search team members"
                                placeholder="Search name or department…"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                        </div>
                    }
                >
                    {teamTable()}
                </Panel>
            );
        }

        if (
            active === "Assignments" ||
            active === "Learning assignments" ||
            active === "My learning"
        ) {
            return (
                <Panel
                    title={active}
                    subtitle={
                        isEmployee
                            ? "Open your assigned resources and track your progress."
                            : "Assign published resources and track Employee progress."
                    }
                >
                    <LearningAssignments role={role} />
                    {!isEmployee && <LearningAssessments role={role} view="manage" />}
                </Panel>
            );
        }

        if (["Courses", "Course catalog"].includes(active)) {
            if (isAdmin) {
                // Build per-course stats from assignments data
                const courseMap = new Map<string, { title: string; total: number; completed: number; overdue: number }>();
                for (const a of report?.assignments ?? []) {
                    const existing = courseMap.get(a.id) ?? { title: a.resource_title, total: 0, completed: 0, overdue: 0 };
                    existing.total += 1;
                    if (a.status === "completed") existing.completed += 1;
                    if (a.overdue) existing.overdue += 1;
                    courseMap.set(a.id, existing);
                }
                const courses = Array.from(courseMap.values());
                return (
                    <>
                        <div className={styles.stats} style={{ marginBottom: "20px" }}>
                            <Stat title="Published resources" value={reportLoading ? "…" : String(courses.length)} icon="book" />
                            <Stat title="Total enrollments" value={reportLoading ? "…" : String(report?.assignments.length ?? 0)} icon="users" />
                            <Stat title="Overall completion" value={reportLoading ? "…" : `${report?.summary.completionPercent ?? 0}%`} icon="check" tone="green" />
                            <Stat title="Overdue" value={reportLoading ? "…" : String(report?.summary.overdue ?? 0)} icon="target"
                                tone={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "green" : "red"} />
                        </div>
                        {courses.length > 0 && (
                            <Panel title="Course enrollment overview" subtitle="Completion stats per learning resource from recent assignments.">
                                <div className={styles.tableWrap}>
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>Course</th>
                                                <th>Enrolled</th>
                                                <th>Completed</th>
                                                <th>Completion</th>
                                                <th>Overdue</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {courses.map((c, i) => {
                                                const pct = c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0;
                                                return (
                                                    <tr key={`${c.title}-${i}`}>
                                                        <td><b>{c.title}</b></td>
                                                        <td>{c.total}</td>
                                                        <td>{c.completed}</td>
                                                        <td>
                                                            <div className={styles.progressCell}>
                                                                <Progress value={pct} />
                                                                <b>{pct}%</b>
                                                            </div>
                                                        </td>
                                                        <td>
                                                            {c.overdue > 0
                                                                ? <Badge tone="red">{c.overdue} overdue</Badge>
                                                                : <Badge tone="green">On track</Badge>}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                                {!reportLoading && courses.length === 0 && (
                                    <p className={styles.empty}>No assignments recorded yet.</p>
                                )}
                            </Panel>
                        )}
                        <Panel
                            title="Knowledge library"
                            subtitle="Browse, upload, and manage your company's published learning resources."
                            action={
                                <button className={styles.primaryButton} onClick={() => navigate("My contributions")}>
                                    <Icon name="plus" /> Upload resource
                                </button>
                            }
                        >
                            <KnowledgeLibrary />
                        </Panel>
                    </>
                );
            }
            return (
                <Panel
                    title="Course catalog"
                    subtitle="Discover your company's available learning resources."
                >
                    <KnowledgeLibrary />
                </Panel>
            );
        }

        if (active === "Reports") {
            if (isAdmin) {
                return <CompanyReports />;
            }

            const reportCourseMap = new Map<string, { title: string; total: number; completed: number; overdue: number }>();
            for (const a of report?.assignments ?? []) {
                const existing = reportCourseMap.get(a.resource_title) ?? { title: a.resource_title, total: 0, completed: 0, overdue: 0 };
                existing.total += 1;
                if (a.status === "completed") existing.completed += 1;
                if (a.overdue) existing.overdue += 1;
                reportCourseMap.set(a.resource_title, existing);
            }
            const reportCourses = Array.from(reportCourseMap.values());

            const filteredTeam = (report?.team ?? []).filter((member) =>
                `${member.full_name} ${member.department_name ?? ""}`.toLowerCase().includes(search.toLowerCase()),
            );

            return (
                <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                    <div className={styles.stats}>
                        <Stat title="Team members" value={reportLoading ? "…" : String(report?.summary.employees ?? 0)} icon="users" />
                        <Stat title="Assigned" value={reportLoading ? "…" : String(report?.summary.assigned ?? 0)} icon="book" />
                        <Stat
                            title="Completed"
                            value={reportLoading ? "…" : `${report?.summary.completionPercent ?? 0}%`}
                            icon="check"
                            tone="green"
                            change={reportLoading ? undefined : `${report?.summary.completed ?? 0} of ${report?.summary.assigned ?? 0}`}
                        />
                        <Stat
                            title="Overdue"
                            value={reportLoading ? "…" : String(report?.summary.overdue ?? 0)}
                            icon="target"
                            tone={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "green" : "red"}
                            change={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "All on track" : undefined}
                        />
                    </div>

                    <Panel
                        title="Team performance"
                        subtitle="Completion and overdue totals for each member of your team."
                        action={
                            <input
                                aria-label="Search team"
                                placeholder="Search name…"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                style={{ padding: "7px 12px", borderRadius: "8px", border: "1px solid #cad7e8", fontSize: "13px", minWidth: "180px" }}
                            />
                        }
                    >
                        {reportLoading ? (
                            <p role="status">Loading team data…</p>
                        ) : reportError ? (
                            <p role="alert">{reportError}</p>
                        ) : (
                            <div className={styles.tableWrap}>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Team member</th>
                                            <th>Assigned</th>
                                            <th>Completion</th>
                                            <th>Status</th>
                                            <th>Last activity</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredTeam.map((member) => (
                                            <tr key={member.membership_id}>
                                                <td>
                                                    <div className={styles.person}>
                                                        <Avatar name={member.full_name} />
                                                        <div>
                                                            <b>{member.full_name}</b>
                                                            <small>{member.department_name ?? "No department"}</small>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>{member.assigned}</td>
                                                <td>
                                                    <div className={styles.progressCell}>
                                                        <Progress value={member.completion_percent} />
                                                        <b>{member.completion_percent}%</b>
                                                    </div>
                                                </td>
                                                <td>
                                                    <Badge tone={member.overdue > 0 ? "red" : "green"}>
                                                        {member.overdue > 0 ? `${member.overdue} overdue` : "On track"}
                                                    </Badge>
                                                </td>
                                                <td style={{ whiteSpace: "nowrap" }}>
                                                    {member.last_activity_at
                                                        ? fmtDateTime(member.last_activity_at)
                                                        : "No activity"}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {filteredTeam.length === 0 && (
                                    <p className={styles.empty}>No matching team members.</p>
                                )}
                            </div>
                        )}
                    </Panel>

                    {reportCourses.length > 0 && (
                        <Panel
                            title="Course breakdown"
                            subtitle="Completion per learning resource across your team."
                        >
                            <div className={styles.tableWrap}>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Course</th>
                                            <th>Assigned</th>
                                            <th>Completed</th>
                                            <th>Completion</th>
                                            <th>Overdue</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {reportCourses.map((course) => {
                                            const pct = course.total > 0 ? Math.round((course.completed / course.total) * 100) : 0;
                                            return (
                                                <tr key={course.title}>
                                                    <td><b>{course.title}</b></td>
                                                    <td>{course.total}</td>
                                                    <td>{course.completed}</td>
                                                    <td>
                                                        <div className={styles.progressCell}>
                                                            <Progress value={pct} />
                                                            <b>{pct}%</b>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        {course.overdue > 0
                                                            ? <Badge tone="red">{course.overdue} overdue</Badge>
                                                            : <Badge tone="green">On track</Badge>}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </Panel>
                    )}

                    {(report?.overdueAssignments.length ?? 0) > 0 && (
                        <Panel
                            title="Overdue assignments"
                            subtitle="Incomplete assignments with deadlines in the past."
                        >
                            {deadlines()}
                        </Panel>
                    )}

                    <Panel
                        title="Recent activity"
                        subtitle="Latest learning events across your team."
                    >
                        {recentActivity()}
                    </Panel>
                </div>
            );
        }
        if (active === "Knowledge Library") {
            return (
                <Panel
                    title="Knowledge Library"
                    subtitle="Explore your company’s published resources and save useful learning materials."
                >
                    <KnowledgeLibrary />
                </Panel>
            );
        }

        if (active === "My contributions") {
            const contribTitle = isAdmin ? "All Contributions" : role === "manager" ? "Team Contributions" : "My Contributions";
            const contribSubtitle = isAdmin
                ? "View and manage all contributions across your company."
                : role === "manager"
                    ? "View your team's uploads and your own contributions."
                    : "Upload documents or videos, save drafts, and track your submissions.";
            return (
                <Panel title={contribTitle} subtitle={contribSubtitle}>
                    <Contributions role={role} />
                </Panel>
            );
        }

        if (active === "Approvals") {
            return (
                <Panel
                    title="Manager approvals"
                    subtitle="Review Employee submissions assigned to you."
                >
                    <Approvals />
                </Panel>
            );
        }

        if (active === "Certificates") {
            return (
                <Panel title="Certificates">
                    <LearningAssessments role={role} view="certificates" />
                </Panel>
            );
        }

        if (active === "Settings") {
            return (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px", alignItems: "start" }}>
                    <Panel title="Account" subtitle="Your personal account information.">
                        <div style={{ marginBottom: 20 }}>
                            <AvatarUploader
                                name={displayName}
                                avatarUrl={userAvatarUrl}
                                onSaved={(url) => setAvatarOverride(url)}
                                size={72}
                            />
                        </div>
                        <div className={styles.list}>
                            <div className={styles.listRow}>
                                <span className={styles.rowText}>
                                    <b>{displayName}</b>
                                    <small>{account.email}</small>
                                </span>
                                <Badge>{roleLabel}</Badge>
                            </div>
                        </div>
                        <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
                            <a href="/account/password" className={styles.primaryButton}>
                                Change password
                            </a>
                            <button onClick={signOut} disabled={signingOut} className={styles.outlineButton}>
                                {signingOut ? "Signing out…" : "Sign out"}
                            </button>
                        </div>
                    </Panel>
                    <Panel title="Workspace" subtitle="Your company workspace links and quick actions.">
                        <div className={styles.list}>
                            {(isAdmin ? [
                                { label: "Dashboard", desc: "Return to the admin overview", dest: "Dashboard" },
                                { label: "Employees", desc: "Manage employee accounts", dest: "Employees" },
                                { label: "Managers", desc: "Manage manager accounts", dest: "Managers" },
                                { label: "Reports", desc: "View learning reports and activity", dest: "Reports" },
                            ] : isEmployee ? [
                                { label: "Dashboard", desc: "Return to your learning home", dest: "Dashboard" },
                                { label: "My learning", desc: "View your assigned courses", dest: "My learning" },
                                { label: "Knowledge Library", desc: "Browse company resources", dest: "Knowledge Library" },
                                { label: "Certificates", desc: "View your earned certificates", dest: "Certificates" },
                            ] : [
                                { label: "Dashboard", desc: "Return to the manager overview", dest: "Dashboard" },
                                { label: "My team", desc: "View your team's learning progress", dest: "My team" },
                                { label: "Learning assignments", desc: "Assign courses and track progress", dest: "Learning assignments" },
                                { label: "Reports", desc: "View team learning reports", dest: "Reports" },
                            ]).map((link) => (
                                <button key={link.dest} className={styles.listRow} onClick={() => navigate(link.dest)}>
                                    <span className={`${styles.statIcon} ${styles.blue}`} style={{ width: "36px", height: "36px", borderRadius: "9px", flexShrink: 0 }}>
                                        <SidebarIcon label={link.label} />
                                    </span>
                                    <span className={styles.rowText}>
                                        <b>{link.label}</b>
                                        <small>{link.desc}</small>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </Panel>
                </div>
            );
        }

        if (active === "Assessments") {
            return (
                <Panel title="Assessments">
                    <LearningAssessments role={role} view="assessments" />
                </Panel>
            );
        }

        if (active === "Calendar") {
            const now = Date.now();
            const allAssignments = report?.assignments ?? [];
            const upcoming = allAssignments
                .filter((a) => a.due_at && !a.overdue && a.status !== "completed")
                .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime());
            const overdue = allAssignments.filter((a) => a.overdue);
            const noDue = allAssignments.filter(
                (a) => !a.due_at && a.status !== "completed",
            );

            return (
                <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                    {reportLoading && <p role="status">Loading your calendar…</p>}
                    {reportError && <p role="alert">{reportError}</p>}

                    {!reportLoading && !reportError && overdue.length > 0 && (
                        <Panel title="Overdue" subtitle="These assignments are past their deadline.">
                            <div className={styles.list}>
                                {overdue.map((a) => (
                                    <div className={styles.listRow} key={a.id}>
                                        <span className={`${styles.dateTile} ${styles.red}`}>
                                            <small>{tileMonth(a.due_at!)}</small>
                                            <b>{tileDay(a.due_at!)}</b>
                                        </span>
                                        <span className={styles.rowText}>
                                            <b>{a.resource_title}</b>
                                            <small>{daysOverdue(a.due_at!)} · {a.progress_percent}% complete</small>
                                        </span>
                                        <Badge tone="red">Overdue</Badge>
                                    </div>
                                ))}
                            </div>
                        </Panel>
                    )}

                    {!reportLoading && !reportError && (
                        <Panel title="Upcoming deadlines" subtitle="Assignments with a due date that you have not yet completed.">
                            <div className={styles.list}>
                                {upcoming.map((a) => {
                                    const daysLeft = Math.ceil(
                                        (new Date(a.due_at!).getTime() - now) / 86_400_000,
                                    );
                                    const tone = daysLeft <= 3 ? "amber" : "blue";
                                    return (
                                        <div className={styles.listRow} key={a.id}>
                                            <span className={`${styles.dateTile} ${styles[tone] ?? ""}`}>
                                                <small>{tileMonth(a.due_at!)}</small>
                                                <b>{tileDay(a.due_at!)}</b>
                                            </span>
                                            <span className={styles.rowText}>
                                                <b>{a.resource_title}</b>
                                                <small>
                                                    Due {fmtDate(a.due_at)} ·{" "}
                                                    {daysLeft === 0
                                                        ? "Due today"
                                                        : daysLeft === 1
                                                            ? "1 day left"
                                                            : `${daysLeft} days left`}
                                                </small>
                                            </span>
                                            <Badge tone={tone}>
                                                {a.status === "in_progress" ? "In progress" : "Not started"}
                                            </Badge>
                                        </div>
                                    );
                                })}
                                {upcoming.length === 0 && (
                                    <p className={styles.empty}>No upcoming deadlines.</p>
                                )}
                            </div>
                        </Panel>
                    )}

                    {!reportLoading && !reportError && noDue.length > 0 && (
                        <Panel title="No deadline" subtitle="Assignments without a due date.">
                            <div className={styles.list}>
                                {noDue.map((a) => (
                                    <div className={styles.listRow} key={a.id}>
                                        <span className={`${styles.statIcon} ${styles.blue}`}>
                                            <Icon name="book" />
                                        </span>
                                        <span className={styles.rowText}>
                                            <b>{a.resource_title}</b>
                                            <small>{a.progress_percent}% complete</small>
                                        </span>
                                        <Badge tone={a.status === "in_progress" ? "blue" : "gray"}>
                                            {a.status === "in_progress" ? "In progress" : "Not started"}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        </Panel>
                    )}

                    {!reportLoading && !reportError && overdue.length === 0 && upcoming.length === 0 && noDue.length === 0 && (
                        <Panel title="Calendar" subtitle="Your learning deadlines and scheduled assignments.">
                            <p className={styles.empty}>No assignments to show on your calendar.</p>
                        </Panel>
                    )}
                </div>
            );
        }

        return (
            <Panel title={active}>
                {isEmployee ? upcomingSessions() : deadlines()}
            </Panel>
        );
    }

    return (
        <div className={styles.app}>
            {mobileOpen && (
                <button
                    className={styles.scrim}
                    aria-label="Close navigation"
                    onClick={() => setMobileOpen(false)}
                />
            )}

            <aside
                className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""} ${collapsed ? styles.sidebarCollapsed : ""}`}
            >
                <nav aria-label={`${roleLabel} navigation`}>
                    {navigation[role].map((label) => (
                        <button
                            key={label}
                            className={active === label ? styles.navActive : ""}
                            onClick={() => navigate(label)}
                            title={collapsed ? label : undefined}
                        >
                            <SidebarIcon label={label} />
                            <span className={styles.navLabel}>{label}</span>
                        </button>
                    ))}
                </nav>

                <button
                    onClick={toggleCollapsed}
                    className={styles.collapseBtn}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                >
                    {collapsed
                        ? <PanelLeftOpen size={18} strokeWidth={1.75} color="currentColor" aria-hidden />
                        : <PanelLeftClose size={18} strokeWidth={1.75} color="currentColor" aria-hidden />}
                </button>

                <div className={styles.sidebarBottom}>
                    <span style={{ fontWeight: 600, color: "#0F172A", fontSize: "13px" }}>{displayName}</span>
                    <small style={{ color: "#475569" }}>{roleLabel} · Company LMS</small>
                    <a href="/company" style={{ color: "#1D4ED8", fontSize: "12px", marginTop: "2px", display: "inline-block" }}>
                        Switch workspace →
                    </a>
                </div>
            </aside>

            <div className={`${styles.workspace} ${collapsed ? styles.workspaceCollapsed : ""}`}>
                <header className={styles.topbar}>
                    <button
                        className={`${styles.iconButton} ${styles.mobileToggle}`}
                        aria-label="Open navigation"
                        onClick={() => setMobileOpen(true)}
                    >
                        <Icon name="menu" />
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

                    {organizationName && (
                        <div className={styles.topbarOrg}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4a6880" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                                <rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                            </svg>
                            <span className={styles.topbarOrgName}>{organizationName}</span>
                            <svg className={styles.topbarOrgChevron} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </div>
                    )}

                    <div className={styles.topActions}>
                        <NotificationBell />
                        <span className={styles.topDivider} />
                        <details style={{ position: "relative", flexShrink: 0 }}>
                            <summary style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", listStyle: "none", padding: "5px 8px", borderRadius: 10 }}>
                                {userAvatarUrl
                                    ? <span className={styles.avatar} style={{ overflow: "hidden" }}><img src={userAvatarUrl} alt={displayName} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} /></span>
                                    : <Avatar name={displayName} />
                                }
                                <span className={styles.profile}>
                                    <b>{displayName}</b>
                                    <span>{roleLabel}</span>
                                </span>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8fa5be" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <polyline points="6 9 12 15 18 9" />
                                </svg>
                                <span className="sr-only">Open account menu</span>
                            </summary>
                            <div style={{ position: "absolute", right: 0, top: "calc(100% + 12px)", width: "260px", maxWidth: "calc(100vw - 32px)", padding: "10px", borderRadius: "14px", border: "1px solid #dce5f2", background: "#ffffff", color: "#173457", boxShadow: "0 12px 36px rgba(16,39,74,0.14)", zIndex: 50 }}>
                                <div style={{ padding: "10px 12px 14px", borderBottom: "1px solid #e8eef6", marginBottom: "6px" }}>
                                    <strong>{displayName}</strong>
                                    <p style={{ marginTop: "4px", fontSize: "12px", color: "#687b93", overflowWrap: "anywhere" }}>{account.email}</p>
                                </div>
                                {[
                                    ["Bellora home", "/"],
                                    ["My workspace", "/company"],
                                    ["Change password", "/account/password"],
                                ].map(([label, href]) => (
                                    <a key={href} href={href} style={{ display: "block", padding: "10px 12px", fontSize: "13px", borderRadius: "8px" }}>{label}</a>
                                ))}
                                <button onClick={signOut} disabled={signingOut} style={{ display: "block", width: "100%", padding: "10px 12px", marginTop: "6px", border: 0, borderRadius: "8px", background: "#fff1f2", color: "#b42336", textAlign: "left", fontSize: "13px" }}>
                                    {signingOut ? "Signing out..." : "Sign out"}
                                </button>
                            </div>
                        </details>
                    </div>
                </header>

                <main className={styles.main}>
                    <div key={active} className={styles.sectionTransition}>
                    <div className={styles.pageHeading}>
                        <div>
                            <h1>
                                {active === "Dashboard"
                                    ? `${roleLabel} Dashboard`
                                    : active}
                            </h1>
                            <p>
                                {isAdmin
                                    ? "Manage people, learning, and performance across your organization."
                                    : isEmployee
                                        ? "Your personal learning home at Bellora LMS"
                                        : "Track progress, manage assignments, and keep your team on schedule."}
                            </p>
                        </div>

                        {isEmployee && active !== "My contributions" && (
                            <div className={styles.headingActions}>
                                <button
                                    className={styles.primaryButton}
                                    onClick={() => navigate("My learning")}
                                >
                                    <Icon name="book" />
                                    My learning
                                </button>
                            </div>
                        )}
                    </div>

                    {notice && (
                        <div className={styles.notice} role="status">
                            {notice}
                        </div>
                    )}

                    {active !== "Dashboard" ? (
                        additionalView()
                    ) : isEmployee ? (
                        <div className={styles.employeeLayout}>
                            <div className={styles.employeeMain}>
                                <section className={styles.welcome}>
                                    <span className={`${styles.avatar} ${styles.avatarLarge}`} style={{ overflow: "hidden" }}>
                                        {userAvatarUrl
                                            ? <img src={userAvatarUrl} alt={displayName} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} />
                                            : accountInitials
                                        }
                                    </span>
                                    <div>
                                        <h2>Welcome back, {firstName}.</h2>
                                        <p>
                                            Keep building your skills and working towards your
                                            learning goals.
                                        </p>
                                        {fmtLastSignIn(lastSignedInAt) && (
                                            <p style={{ fontSize: "12px", color: "#8ca0b8", marginTop: "4px" }}>
                                                Last signed in: {fmtLastSignIn(lastSignedInAt)}
                                            </p>
                                        )}
                                    </div>
                                </section>

                                <div className={styles.stats}>
                                    <Stat
                                        title="To do"
                                        value={reportLoading ? "…" : String(Math.max(0, (report?.summary.assigned ?? 0) - (report?.summary.completed ?? 0)))}
                                        icon="book"
                                        change="In progress or not started"
                                        onClick={() => navigate("My learning")}
                                    />
                                    <Stat
                                        title="Completed"
                                        value={reportLoading ? "…" : String(report?.summary.completed ?? 0)}
                                        icon="check"
                                        tone="green"
                                        change={reportLoading ? undefined : `of ${report?.summary.assigned ?? 0} assigned`}
                                    />
                                    <Stat
                                        title="Overdue"
                                        value={reportLoading ? "…" : String(report?.summary.overdue ?? 0)}
                                        icon="clock"
                                        tone={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "green" : "red"}
                                        change={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "All on track!" : "Past deadline"}
                                    />
                                </div>

                                <Panel
                                    title="Continue learning"
                                    subtitle="Your assigned learning, with progress and deadlines."
                                    action={viewLink("Open My learning", "My learning")}
                                >
                                    {employeeLearning()}
                                </Panel>
                            </div>

                            <div className={styles.employeeSide}>
                                <Panel
                                    title="Learning summary"
                                    subtitle="Current status of your assigned learning."
                                >
                                    {learningSummary()}
                                </Panel>

                                <Panel
                                    title="My submissions"
                                    action={viewLink("View contributions", "My contributions")}
                                >
                                    {submissionsList()}
                                </Panel>

                                <Panel
                                    title="Recent activity"
                                >
                                    {recentActivity()}
                                </Panel>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className={styles.welcomeAdminBanner}>
                                <div>
                                    <h2>Welcome back, {firstName}</h2>
                                    <p>
                                        {isAdmin
                                            ? "Here's what's happening across your organization today."
                                            : "Here's the latest on your team's learning progress."}
                                    </p>
                                    {fmtLastSignIn(lastSignedInAt) && (
                                        <p style={{ fontSize: "12px", color: "#8ca0b8", marginTop: "4px" }}>
                                            Last signed in: {fmtLastSignIn(lastSignedInAt)}
                                        </p>
                                    )}
                                </div>
                                <div className={styles.welcomeAdminActions}>
                                    <button
                                        className={styles.primaryButton}
                                        onClick={() =>
                                            isAdmin
                                                ? navigate("Employees")
                                                : navigate("Learning assignments")
                                        }
                                    >
                                        <Icon name="plus" />
                                        {isAdmin ? "Add employee" : "Assign course"}
                                    </button>
                                    <button
                                        className={styles.outlineButton}
                                        onClick={() =>
                                            isAdmin ? navigate("Courses") : navigate("Reports")
                                        }
                                    >
                                        <Icon name={isAdmin ? "book" : "chart"} />
                                        {isAdmin ? "Manage courses" : "View report"}
                                    </button>
                                </div>
                            </div>

                            <div className={styles.stats}>
                                <Stat
                                    title={isAdmin ? "Total employees" : "Team members"}
                                    value={reportLoading ? "…" : String(report?.summary.employees ?? 0)}
                                    icon="users"
                                />
                                <Stat
                                    title={isAdmin ? "Managers" : "Assigned courses"}
                                    value={reportLoading
                                        ? "…"
                                        : String(isAdmin
                                            ? report?.summary.managers ?? 0
                                            : report?.summary.assigned ?? 0)}
                                    icon="layers"
                                />
                                <Stat
                                    title="Completed"
                                    value={reportLoading ? "…" : `${report?.summary.completionPercent ?? 0}%`}
                                    icon={isAdmin ? "book" : "check"}
                                    tone="green"
                                    change={reportLoading ? undefined : `${report?.summary.completed ?? 0} of ${report?.summary.assigned ?? 0}`}
                                />
                                <Stat
                                    title="Overdue"
                                    value={reportLoading ? "…" : String(report?.summary.overdue ?? 0)}
                                    icon="target"
                                    tone={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "green" : "red"}
                                    change={!reportLoading && (report?.summary.overdue ?? 0) === 0 ? "All on track" : undefined}
                                />
                            </div>

                            <div className={styles.middleGrid}>
                                <Panel
                                    title="Current learning summary"
                                    subtitle="Current completion and overdue totals; historical chart data is not recorded."
                                >
                                    {learningSummary()}
                                </Panel>

                                {isAdmin ? (
                                    <Panel
                                        title="Department Progress"
                                        subtitle="Current assignment completion by department"
                                    >
                                        <div className={styles.departments}>
                                            {(report?.departments ?? []).map((department) => (
                                                <div key={department.department_id ?? department.department_name}>
                                                    <Icon name="users" />
                                                    <span>{department.department_name}</span>
                                                    <Progress value={department.completion_percent} />
                                                    <b>{department.completion_percent}%</b>
                                                </div>
                                            ))}
                                            {!reportLoading && (report?.departments.length ?? 0) === 0 && (
                                                <p className={styles.empty}>No department learning data is available.</p>
                                            )}
                                        </div>
                                    </Panel>
                                ) : (
                                    <Panel
                                        title="Overdue assignments"
                                        action={viewLink("View all", "Learning assignments")}
                                    >
                                        {deadlines()}
                                    </Panel>
                                )}
                            </div>

                            <Panel
                                title={isAdmin ? "Recent assignments" : "Direct reports"}
                                subtitle={
                                    isAdmin
                                        ? "Recent learning assignments across the organization"
                                        : "Learning totals for your direct reports"
                                }
                                action={
                                    isAdmin ? (
                                        viewLink("View all assignments", "Assignments")
                                    ) : (
                                        <div className={styles.tableTools}>
                                            <select
                                                aria-label="Filter team"
                                                value={filter}
                                                onChange={(event) => setFilter(event.target.value)}
                                            >
                                                <option>All members</option>
                                                <option>On track</option>
                                                <option>At risk</option>
                                            </select>
                                            <input
                                                aria-label="Search team"
                                                placeholder="Search team members…"
                                                value={search}
                                                onChange={(event) => setSearch(event.target.value)}
                                            />
                                        </div>
                                    )
                                }
                            >
                                {isAdmin ? enrollmentTable() : teamTable()}
                            </Panel>

                            <div className={styles.middleGrid}>
                                <Panel title="Recent company activity">
                                    {recentActivity()}
                                </Panel>
                                <Panel
                                    title="Pending approvals"
                                    subtitle={isAdmin
                                        ? "Company submissions waiting for review."
                                        : "Submissions assigned to your review queue."}
                                >
                                    {approvalsList()}
                                </Panel>
                            </div>
                        </>
                    )}

                    <footer className={styles.footer}>
                        <span>Bellora LMS · {roleLabel} workspace</span>
                        <span>
                            {active === "My contributions"
                                ? "Your uploads are private to your account"
                                : "Data reflects your current company records"}
                        </span>
                    </footer>
                    </div>{/* end sectionTransition */}
                </main>
            </div>
            <AskBellora dashboardRole={role} section={active} />
            <WelcomeToast name={displayName} prevLoginAt={prevLoginAt} />
        </div>
    );
}