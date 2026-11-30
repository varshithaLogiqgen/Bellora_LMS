"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../_lib/meCache";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type BatchStat = {
  id: string;
  name: string;
  course_name: string;
  course_id: string;
  start_date: string | null;
  end_date: string | null;
  enrollment_open: boolean;
  student_count: number;
  materials_total: number;
  materials_completed: number;
  submissions_pending: number;
};

type GradingItem = {
  assignment_id: string;
  title: string;
  batch_name: string;
  ungraded_count: number;
};

type UpcomingQuiz = {
  id: string;
  title: string;
  batch_name: string;
  course_name: string;
  created_at: string;
};

type ChapterMaterial = {
  id: string;
  kind: "document" | "video";
  original_filename: string;
  file_size: number;
};

type CourseChapter = {
  id: string;
  title: string;
  position: number;
  batch_id: string;
  batch_name: string;
  course_name: string;
  materials: ChapterMaterial[];
};

type DashboardData = {
  batches: BatchStat[];
  gradingQueue: GradingItem[];
  upcomingQuizzes: UpcomingQuiz[];
  courseChapters: CourseChapter[];
};

function formatFileSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${bytes} B`;
}

function BatchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3" />
      <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" />
    </svg>
  );
}

function AssignmentIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function CalendarIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 2v6M17 2v6M3 11h18" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function VideoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <polygon points="10 8 16 12 10 16 10 8" />
    </svg>
  );
}

function PdfIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e53e3e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "none" }}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

export default function InstituteTeacherDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [expandedChapter, setExpandedChapter] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const me = await fetchMe();
        const membership = me.memberships.find(
          (m) => m.organization_type === "institute" && m.role === "teacher",
        );
        if (!membership) {
          setError("No active teacher membership found.");
          setLoading(false);
          return;
        }

        const res = await fetch(
          `${API}/institute-teacher-dashboard/${membership.organization_id}/dashboard`,
          { credentials: "include", cache: "no-store" },
        );
        const json = await res.json() as { success: boolean; message?: string } & DashboardData;
        if (!active) return;
        if (!json.success) throw new Error(json.message ?? "Could not load dashboard");
        setData(json);
        if (json.courseChapters.length > 0) {
          setExpandedChapter(json.courseChapters[0].id);
        }
      } catch (e: unknown) {
        if (active) setError(e instanceof Error ? e.message : "Could not load dashboard");
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => { active = false; };
  }, []);

  if (loading) {
    return (
      <div style={{ display: "grid", gap: 16 }}>
        <div className={styles.stats}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={styles.stat} style={{ opacity: 0.4, minHeight: 90 }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.panel} style={{ color: "#dc303a", textAlign: "center" }}>
        <p role="alert">{error}</p>
      </div>
    );
  }

  const { batches = [], gradingQueue = [], upcomingQuizzes = [], courseChapters = [] } = data ?? {};

  const totalStudents = batches.reduce((s, b) => s + b.student_count, 0);
  const totalToGrade = gradingQueue.reduce((s, g) => s + g.ungraded_count, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* Stat tiles */}
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <BatchIcon />
          </span>
          <div>
            <p>Assigned batches</p>
            <strong>{batches.length}</strong>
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
            <p>Students</p>
            <strong>{totalStudents}</strong>
          </div>
        </div>

        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${totalToGrade > 0 ? styles.amber : styles.blue}`}>
            <AssignmentIcon size={22} />
          </span>
          <div>
            <p>To grade</p>
            <strong>{totalToGrade}</strong>
          </div>
        </div>

        <div className={styles.stat}>
          <span className={`${styles.statIcon} ${styles.blue}`}>
            <CalendarIcon size={22} />
          </span>
          <div>
            <p>Upcoming assessments</p>
            <strong>{upcomingQuizzes.length}</strong>
          </div>
        </div>
      </div>

      {/* Two-column body */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 360px", gap: 20, alignItems: "start" }}>

        {/* LEFT column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

          {/* My batches */}
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <h2>My batches</h2>
            </div>
            {batches.length === 0 ? (
              <p className={styles.empty}>You have not been assigned to any batches yet.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Batch</th>
                      <th>Course</th>
                      <th>Students</th>
                      <th>Progress</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((batch) => {
                      const pct = batch.materials_total > 0
                        ? Math.min(Math.round((batch.materials_completed / (batch.materials_total * Math.max(batch.student_count, 1))) * 100), 100)
                        : 0;
                      return (
                        <tr key={batch.id}>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 30, height: 30, borderRadius: 8, background: "#dbeeff", color: "#1D4ED8", flexShrink: 0 }}>
                                <BatchIcon />
                              </span>
                              <span style={{ fontWeight: 600, color: "#1D4ED8" }}>{batch.name}</span>
                            </div>
                          </td>
                          <td style={{ color: "#53647f" }}>{batch.course_name}</td>
                          <td style={{ textAlign: "center" }}>{batch.student_count}</td>
                          <td style={{ minWidth: 160 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ fontWeight: 600, fontSize: 13, minWidth: 36 }}>{pct}%</span>
                              <div className={styles.progress} style={{ flex: 1 }}>
                                <span style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          </td>
                          <td>
                            <Link
                              href="/institute/teacher/batches"
                              className={styles.outlineButton}
                              style={{ padding: "6px 12px", fontSize: 12, minHeight: "auto", gap: 6 }}
                            >
                              <ExternalLinkIcon />
                              Open batch
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Course content */}
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <h2>Course content</h2>
              <Link href="/institute/teacher/batches" className={styles.outlineButton} style={{ padding: "7px 14px", fontSize: 12, minHeight: "auto", gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
                Add content
              </Link>
            </div>
            {courseChapters.length === 0 ? (
              <p className={styles.empty}>No published chapters yet. Add content via your batches.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {courseChapters.map((chapter) => {
                  const isOpen = expandedChapter === chapter.id;
                  return (
                    <div key={chapter.id} style={{ border: "1px solid #e8eef6", borderRadius: 10, overflow: "hidden" }}>
                      <button
                        type="button"
                        onClick={() => setExpandedChapter(isOpen ? null : chapter.id)}
                        style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "14px 16px", background: isOpen ? "#f4f8ff" : "white", border: 0, cursor: "pointer", textAlign: "left" }}
                      >
                        <span style={{ color: "#1D4ED8", flexShrink: 0 }}>
                          <FolderIcon />
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>{chapter.title}</span>
                          <span style={{ display: "block", fontSize: 12, color: "#53647f", marginTop: 2 }}>
                            {chapter.course_name} ({chapter.batch_name}) · {chapter.materials.length} item{chapter.materials.length !== 1 ? "s" : ""}
                          </span>
                        </span>
                        <span style={{ color: "#7a93b0", flexShrink: 0 }}>
                          <ChevronIcon open={isOpen} />
                        </span>
                      </button>
                      {isOpen && chapter.materials.length > 0 && (
                        <div style={{ borderTop: "1px solid #e8eef6" }}>
                          {chapter.materials.map((mat) => (
                            <div key={mat.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px 12px 48px", borderBottom: "1px solid #f0f4fa" }}>
                              <span style={{ flexShrink: 0 }}>
                                {mat.kind === "video" ? <VideoIcon /> : <PdfIcon />}
                              </span>
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: "block", fontSize: 13, fontWeight: 500 }}>{mat.original_filename}</span>
                                <span style={{ display: "block", fontSize: 11, color: "#7a93b0", marginTop: 2 }}>
                                  {mat.kind === "video" ? "Video lesson" : "PDF resource"} · {formatFileSize(mat.file_size)}
                                </span>
                              </span>
                              <button type="button" style={{ background: "none", border: 0, color: "#7a93b0", cursor: "pointer", padding: 4, fontSize: 18, lineHeight: 1 }}>···</button>
                            </div>
                          ))}
                        </div>
                      )}
                      {isOpen && chapter.materials.length === 0 && (
                        <p style={{ padding: "12px 16px 12px 48px", fontSize: 12, color: "#7a93b0", borderTop: "1px solid #e8eef6" }}>No materials in this chapter yet.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Grading queue */}
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <h2>Grading queue</h2>
            </div>
            {gradingQueue.length === 0 ? (
              <p className={styles.empty} style={{ padding: "12px 0" }}>All caught up — no pending grades.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", padding: "8px 0 10px", borderBottom: "1px solid #e8eef6" }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "#7a93b0", textTransform: "uppercase", letterSpacing: "0.3px" }}>Item</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "#7a93b0", textTransform: "uppercase", letterSpacing: "0.3px" }}>Submissions</span>
                </div>
                {gradingQueue.map((item) => (
                  <Link
                    key={item.assignment_id}
                    href="/institute/teacher/batches"
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 0", borderBottom: "1px solid #f0f4fa", textDecoration: "none", color: "inherit" }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, borderRadius: 8, background: "#f0f5ff", color: "#1D4ED8", flexShrink: 0 }}>
                      <AssignmentIcon size={16} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 600, fontSize: 13 }}>{item.title}</span>
                      <span style={{ display: "block", fontSize: 11, color: "#7a93b0", marginTop: 2 }}>Assignment · {item.batch_name}</span>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 28, height: 28, borderRadius: 20, background: "#f0f5ff", color: "#1D4ED8", fontWeight: 700, fontSize: 13, padding: "0 8px" }}>
                      {item.ungraded_count}
                    </span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#b0bfcc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming assessments */}
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <h2>Upcoming assessments</h2>
            </div>
            {upcomingQuizzes.length === 0 ? (
              <p className={styles.empty} style={{ padding: "12px 0" }}>No published assessments yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                {upcomingQuizzes.map((quiz) => {
                  const d = new Date(quiz.created_at);
                  const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                  const timeStr = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
                  return (
                    <div key={quiz.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 0", borderBottom: "1px solid #f0f4fa" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, borderRadius: 8, background: "#f0f5ff", color: "#1D4ED8", flexShrink: 0 }}>
                        <CalendarIcon size={16} />
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontWeight: 600, fontSize: 13 }}>{quiz.batch_name} — {quiz.title}</span>
                        <span style={{ display: "block", fontSize: 11, color: "#7a93b0", marginTop: 2 }}>Quiz · {quiz.course_name} ({quiz.batch_name})</span>
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, flexShrink: 0 }}>
                        <span style={{ display: "inline-block", background: "#dbeeff", color: "#0d4a9e", fontSize: 11, fontWeight: 600, borderRadius: 20, padding: "2px 10px" }}>{dateStr}</span>
                        <span style={{ fontSize: 11, color: "#7a93b0" }}>{timeStr}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
