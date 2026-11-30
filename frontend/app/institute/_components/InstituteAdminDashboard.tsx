"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Stat = { total: number; growth: number };
type Batch = {
  id: string;
  name: string;
  course_name: string;
  teacher_name: string | null;
  student_count: number;
};
type Enrollment = {
  student_name: string;
  course_name: string;
  enrolled_at: string;
};
type BatchReport = {
  id: string;
  name: string;
  course_name: string;
  enrollment_count: number;
  completion_count: number;
};
type Dashboard = {
  stats: {
    activeStudents: Stat;
    teachers: Stat;
    courses: Stat;
    activeBatches: Stat;
  };
  activeBatches: Batch[];
  needsAttention: Batch[];
  recentEnrollments: Enrollment[];
  batchReport: BatchReport[];
};

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const avatarBg = ["#dff0ff", "#dbf6e5", "#fff0c3", "#ebe6ff", "#fce4ec"];
function avatarBackground(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return avatarBg[h % avatarBg.length];
}

export default function InstituteAdminDashboard() {
  const [orgId, setOrgId] = useState("");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then(
        (json: {
          memberships: {
            organization_id: string;
            organization_type: string;
            role: string;
          }[];
        }) => {
          if (!active) return;
          const m = json.memberships.find(
            (x) => x.organization_type === "institute" && x.role === "institute_admin",
          );
          if (m) {
            setOrgId(m.organization_id);
          } else {
            setLoading(false);
          }
        },
      )
      .catch(() => {
        if (active) {
          setError("Could not load workspace");
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    fetch(`${API}/institute-admin-dashboard/${orgId}/dashboard`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((r) => r.json())
      .then(
        (json: Dashboard & { success: boolean; message?: string }) => {
          if (!active) return;
          if (!json.success) throw new Error(json.message ?? "Could not load dashboard");
          setData(json);
        },
      )
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : "Could not load dashboard");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [orgId]);

  if (loading) return <p className={styles.empty}>Loading dashboard...</p>;
  if (error) return <p role="alert" className={styles.empty} style={{ color: "#dc303a" }}>{error}</p>;
  if (!data) return null;

  const { stats, activeBatches, needsAttention, recentEnrollments, batchReport } = data;

  return (
    <>
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="9" cy="8" r="3" />
              <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" />
            </svg>
          </span>
          <div>
            <p>Active students</p>
            <strong>{stats.activeStudents.total}</strong>
            <small className={stats.activeStudents.growth > 0 ? styles.greenText : styles.muted}>
              {stats.activeStudents.growth > 0
                ? `↑ +${stats.activeStudents.growth}% vs. last 30 days`
                : "No change in 30 days"}
            </small>
          </div>
        </div>

        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
              <path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
          </span>
          <div>
            <p>Teachers</p>
            <strong>{stats.teachers.total}</strong>
            <small className={stats.teachers.growth > 0 ? styles.greenText : styles.muted}>
              {stats.teachers.growth > 0
                ? `↑ +${stats.teachers.growth}% vs. last 30 days`
                : "No change in 30 days"}
            </small>
          </div>
        </div>

        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
          </span>
          <div>
            <p>Courses</p>
            <strong>{stats.courses.total}</strong>
            <small className={stats.courses.growth > 0 ? styles.greenText : styles.muted}>
              {stats.courses.growth > 0
                ? `↑ +${stats.courses.growth}% vs. last 30 days`
                : "No change in 30 days"}
            </small>
          </div>
        </div>

        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="12 2 2 7 12 12 22 7 12 2" />
              <polyline points="2 17 12 22 22 17" />
              <polyline points="2 12 12 17 22 12" />
            </svg>
          </span>
          <div>
            <p>Active batches</p>
            <strong>{stats.activeBatches.total}</strong>
            <small className={stats.activeBatches.growth > 0 ? styles.greenText : styles.muted}>
              {stats.activeBatches.growth > 0
                ? `↑ +${stats.activeBatches.growth}% vs. last 30 days`
                : "No change in 30 days"}
            </small>
          </div>
        </div>
      </div>

      <div className={styles.middleGrid}>
        <div className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h2>Active batches</h2>
              <p>All currently active batches across courses.</p>
            </div>
          </div>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Course</th>
                  <th>Assigned teacher</th>
                  <th>Students</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {activeBatches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={styles.empty}>No active batches</td>
                  </tr>
                ) : (
                  activeBatches.map((batch) => (
                    <tr key={batch.id}>
                      <td>
                        <Link
                          href="/institute/admin/batches"
                          style={{ color: "#1D4ED8", fontWeight: 600 }}
                        >
                          {batch.name}
                        </Link>
                      </td>
                      <td>{batch.course_name}</td>
                      <td>
                        {batch.teacher_name ?? (
                          <span style={{ color: "#ac6b00" }}>Unassigned</span>
                        )}
                      </td>
                      <td>{batch.student_count}</td>
                      <td>
                        <span className={`${styles.badge} ${styles.green}`}>Active</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <div>
                <h2>Needs attention</h2>
                <p>Batches that require your action.</p>
              </div>
              <span
                className={`${styles.statIcon} ${styles.amber}`}
                style={{ width: 42, height: 42, flexShrink: 0 }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
                  <path d="M12 9v4" />
                  <path d="M12 17h.01" />
                </svg>
              </span>
            </div>
            {needsAttention.length === 0 ? (
              <p className={styles.empty}>All active batches have teachers assigned.</p>
            ) : (
              <div className={styles.list}>
                {needsAttention.map((batch) => (
                  <div key={batch.id} className={styles.listRow}>
                    <div className={styles.rowText} style={{ minWidth: 0 }}>
                      <b style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {batch.name}
                        <span className={`${styles.badge} ${styles.amber}`}>
                          Awaiting teacher assignment
                        </span>
                      </b>
                      <small>
                        Course: {batch.course_name} · Students: {batch.student_count}
                      </small>
                    </div>
                    <Link href="/institute/admin/batches" className={styles.textButton}>
                      Assign teacher →
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <div>
                <h2>Recent enrollments</h2>
                <p>Latest students who enrolled in a course.</p>
              </div>
            </div>
            {recentEnrollments.length === 0 ? (
              <p className={styles.empty}>No enrollments yet.</p>
            ) : (
              <div className={styles.list}>
                {recentEnrollments.map((enrollment, i) => (
                  <div key={i} className={styles.listRow}>
                    <span
                      className={styles.avatar}
                      style={{ background: avatarBackground(enrollment.student_name) }}
                    >
                      {initials(enrollment.student_name)}
                    </span>
                    <div className={styles.rowText}>
                      <b>{enrollment.student_name}</b>
                      <small>{enrollment.course_name}</small>
                    </div>
                    <span className={styles.muted} style={{ whiteSpace: "nowrap" }}>
                      {timeAgo(enrollment.enrolled_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Link
              href="/institute/admin/batches"
              className={styles.textButton}
              style={{ marginTop: 12, display: "inline-flex" }}
            >
              View all enrollments →
            </Link>
          </div>
        </div>
      </div>

      <div className={styles.panel} style={{ marginTop: 16 }}>
        <div className={styles.panelHeading}>
          <div>
            <h2>Batch report</h2>
            <p>Enrollments and completions per batch.</p>
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Batch</th>
                <th>Course</th>
                <th>Enrolled</th>
                <th>Completed</th>
                <th>Completion rate</th>
              </tr>
            </thead>
            <tbody>
              {(batchReport ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className={styles.empty}>No batches found</td>
                </tr>
              ) : (
                (batchReport ?? []).map((row) => {
                  const rate = row.enrollment_count > 0
                    ? Math.round((row.completion_count / row.enrollment_count) * 100)
                    : 0;
                  return (
                    <tr key={row.id}>
                      <td style={{ fontWeight: 600 }}>{row.name}</td>
                      <td>{row.course_name}</td>
                      <td>{row.enrollment_count}</td>
                      <td>{row.completion_count}</td>
                      <td>
                        <div className={styles.progressCell}>
                          <div className={styles.progress}>
                            <span style={{ width: `${rate}%` }} />
                          </div>
                          <span>{rate}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
