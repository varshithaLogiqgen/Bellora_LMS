"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth`;

type Stats = {
  enrollments: number;
  completionRate: number;
  overdueAssignments: number;
  certificatesIssued: number;
};
type TimePoint = { day: string; count: number };
type BatchRow = {
  id: string;
  name: string;
  course_name: string;
  course_id: string;
  enrollment_count: number;
  completion_count: number;
  overdue_count: number;
};
type CourseItem = { id: string; title: string };
type BatchItem = { id: string; name: string; course_id: string };
type ReportData = {
  stats: Stats;
  enrollmentsOverTime: TimePoint[];
  batchReport: BatchRow[];
  courses: CourseItem[];
  batches: BatchItem[];
};

const DAY_OPTIONS = [
  { label: "Last 30 days", value: 30 },
  { label: "Last 60 days", value: 60 },
  { label: "Last 90 days", value: 90 },
  { label: "Last year", value: 365 },
];

// --- SVG Line Chart ---
function LineChart({ data, days }: { data: TimePoint[]; days: number }) {
  if (data.length === 0) return <p style={{ fontSize: 12, color: "#6b7f9a", padding: "40px 0", textAlign: "center" }}>No enrollment data for this period.</p>;

  const W = 520, H = 180, PL = 36, PR = 12, PT = 10, PB = 36;
  const plotW = W - PL - PR;
  const plotH = H - PT - PB;

  const maxCount = Math.max(...data.map((d) => d.count), 1);
  const yMax = Math.ceil(maxCount / 5) * 5 || 5;
  const ySteps = 5;

  function xOf(i: number) { return PL + (i / (data.length - 1 || 1)) * plotW; }
  function yOf(v: number) { return PT + plotH - (v / yMax) * plotH; }

  const pts = data.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.count).toFixed(1)}`).join(" ");
  const areaPath = `M${xOf(0).toFixed(1)},${yOf(data[0]!.count).toFixed(1)} ` +
    data.slice(1).map((d, i) => `L${xOf(i + 1).toFixed(1)},${yOf(d.count).toFixed(1)}`).join(" ") +
    ` L${xOf(data.length - 1).toFixed(1)},${(PT + plotH).toFixed(1)} L${xOf(0).toFixed(1)},${(PT + plotH).toFixed(1)} Z`;

  // Show ~6 x-axis labels
  const labelStep = Math.ceil(data.length / 6);
  const xLabels = data.filter((_, i) => i % labelStep === 0 || i === data.length - 1);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block", overflow: "visible" }} aria-label="Enrollments over time chart">
      {/* Y grid lines + labels */}
      {Array.from({ length: ySteps + 1 }, (_, i) => {
        const v = Math.round((yMax / ySteps) * i);
        const y = yOf(v);
        return (
          <g key={i}>
            <line x1={PL} y1={y} x2={W - PR} y2={y} stroke="#e4ebf4" strokeWidth="1" />
            <text x={PL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7f9a">{v}</text>
          </g>
        );
      })}
      {/* Area fill */}
      <path d={areaPath} fill="#1D4ED8" fillOpacity="0.08" />
      {/* Line */}
      <polyline points={pts} fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {/* Dots */}
      {data.map((d, i) => (
        <circle key={i} cx={xOf(i)} cy={yOf(d.count)} r="3.5" fill="white" stroke="#1D4ED8" strokeWidth="2" />
      ))}
      {/* X labels */}
      {xLabels.map((d, i) => {
        const idx = data.indexOf(d);
        const date = new Date(d.day);
        const label = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return (
          <text key={i} x={xOf(idx)} y={H - 4} textAnchor="middle" fontSize="10" fill="#6b7f9a">{label}</text>
        );
      })}
      {/* Y-axis label */}
      <text x={10} y={PT + plotH / 2} textAnchor="middle" fontSize="10" fill="#6b7f9a" transform={`rotate(-90, 10, ${PT + plotH / 2})`}>Enrollments</text>
    </svg>
  );
}

// --- Export CSV ---
function exportCSV(rows: BatchRow[]) {
  const header = ["Batch", "Course", "Enrolled", "Completed", "Completion Rate (%)", "Overdue Assignments"];
  const lines = rows.map((r) => {
    const rate = r.enrollment_count > 0 ? Math.round((r.completion_count / r.enrollment_count) * 100) : 0;
    return [r.name, r.course_name, r.enrollment_count, r.completion_count, rate, r.overdue_count].join(",");
  });
  const csv = [header.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `batch-report-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function InstituteAdminReportsPage() {
  const [orgId, setOrgId] = useState("");
  const [days, setDays] = useState(30);
  const [courseFilter, setCourseFilter] = useState("all");
  const [batchFilter, setBatchFilter] = useState("all");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((json: { memberships: { organization_id: string; organization_type: string; role: string }[] }) => {
        if (!active) return;
        const m = json.memberships.find((x) => x.organization_type === "institute" && x.role === "institute_admin");
        if (m) setOrgId(m.organization_id);
        else setLoading(false);
      })
      .catch(() => { if (active) { setError("Could not load workspace"); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const loadData = useCallback(() => {
    if (!orgId) return;
    setLoading(true); setError("");
    fetch(`${API}/institute-admin-dashboard/${orgId}/reports?days=${days}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((json: ReportData & { success: boolean; message?: string }) => {
        if (!json.success) throw new Error(json.message ?? "Could not load reports");
        setData(json);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load reports"))
      .finally(() => setLoading(false));
  }, [orgId, days]);

  useEffect(() => { loadData(); }, [loadData]);

  // Client-side filtering for course/batch
  const allBatches = data?.batchReport ?? [];
  const filteredBatches = allBatches.filter((r) => {
    if (courseFilter !== "all" && r.course_id !== courseFilter) return false;
    if (batchFilter !== "all" && r.id !== batchFilter) return false;
    return true;
  });

  // Batches available in selected course filter
  const availableBatches = data?.batches.filter((b) => courseFilter === "all" || b.course_id === courseFilter) ?? [];

  const sel: React.CSSProperties = {
    appearance: "none", border: "1px solid #c9d5e7", borderRadius: 8,
    padding: "9px 32px 9px 36px", fontSize: 13, background: "#fff",
    backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7f9a' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat", backgroundPosition: "right 10px center",
    cursor: "pointer", minWidth: 160,
  };

  const topRate = [...filteredBatches]
    .sort((a, b) => {
      const ra = a.enrollment_count > 0 ? a.completion_count / a.enrollment_count : 0;
      const rb = b.enrollment_count > 0 ? b.completion_count / b.enrollment_count : 0;
      return rb - ra;
    })
    .slice(0, 5);

  return (
    <>
      {/* Page header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20, gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: "#15233c", letterSpacing: -0.5, margin: 0 }}>Reports</h1>
          <p style={{ fontSize: 13, color: "#6b7f9a", marginTop: 4 }}>Track enrollment, learning progress, and certificates.</p>
        </div>
        <button
          onClick={() => exportCSV(filteredBatches)}
          disabled={filteredBatches.length === 0}
          style={{ display: "flex", alignItems: "center", gap: 8, background: "#1D4ED8", color: "white", border: "none", borderRadius: 10, padding: "11px 20px", fontWeight: 700, fontSize: 13, cursor: filteredBatches.length === 0 ? "not-allowed" : "pointer", opacity: filteredBatches.length === 0 ? 0.6 : 1 }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        {/* Date range */}
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={sel}>
            {DAY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        {/* Course filter */}
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
          </span>
          <select value={courseFilter} onChange={(e) => { setCourseFilter(e.target.value); setBatchFilter("all"); }} style={sel}>
            <option value="all">All courses</option>
            {(data?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
        {/* Batch filter */}
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" />
            </svg>
          </span>
          <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} style={sel}>
            <option value="all">All batches</option>
            {availableBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <p className={styles.empty}>Loading reports...</p>
      ) : error ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "40px 0" }}>
          <p role="alert" style={{ color: "#dc303a", fontSize: 13 }}>{error}</p>
          <button onClick={loadData} style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "8px 16px", fontSize: 13, cursor: "pointer", background: "white" }}>Retry</button>
        </div>
      ) : data && (
        <>
          {/* Stat tiles */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14, marginBottom: 20 }}>
            {[
              {
                label: "Enrollments", value: data.stats.enrollments,
                sub: `Last ${days} days`,
                iconBg: "#dbeeff", iconColor: "#1D4ED8",
                icon: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" /></>,
              },
              {
                label: "Course completion", value: `${data.stats.completionRate}%`,
                sub: "Overall rate",
                iconBg: "#dbf6e5", iconColor: "#078349",
                icon: <><circle cx="12" cy="12" r="10" /><polyline points="9 12 11 14 15 10" /></>,
              },
              {
                label: "Overdue assignments", value: data.stats.overdueAssignments,
                sub: "Unsubmitted",
                iconBg: "#fff0f0", iconColor: "#dc303a",
                icon: <><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></>,
              },
              {
                label: "Certificates issued", value: data.stats.certificatesIssued,
                sub: "All time",
                iconBg: "#ebe6ff", iconColor: "#6251ec",
                icon: <><circle cx="12" cy="8" r="6" /><path d="M8 14l-2 7 6-3 6 3-2-7" /></>,
              },
            ].map(({ label, value, sub, iconBg, iconColor, icon }) => (
              <div key={label} style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "18px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 4px #1d427108" }}>
                <span style={{ width: 48, height: 48, borderRadius: 12, background: iconBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={iconColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
                </span>
                <div>
                  <p style={{ fontSize: 12, color: "#6b7f9a", marginBottom: 2 }}>{label}</p>
                  <strong style={{ fontSize: 26, fontWeight: 800, color: "#15233c", lineHeight: 1, display: "block" }}>{value}</strong>
                  <span style={{ fontSize: 11, color: "#9db0c8" }}>{sub}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Chart + Batch completion */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: 16, marginBottom: 20 }}>
            {/* Line chart */}
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "20px 24px", boxShadow: "0 1px 4px #1d427108" }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: "#15233c", marginBottom: 16 }}>Enrollments over time</h2>
              <LineChart data={data.enrollmentsOverTime} days={days} />
            </div>

            {/* Batch completion */}
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", padding: "20px 24px", boxShadow: "0 1px 4px #1d427108" }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: "#15233c", marginBottom: 16 }}>Batch completion</h2>
              {topRate.length === 0 ? (
                <p style={{ fontSize: 12, color: "#6b7f9a" }}>No batch data available.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {topRate.map((r) => {
                    const rate = r.enrollment_count > 0 ? Math.round((r.completion_count / r.enrollment_count) * 100) : 0;
                    return (
                      <div key={r.id}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: "#15233c" }}>{r.name}</span>
                          <span style={{ fontSize: 13, fontWeight: 700, color: "#15233c" }}>{rate}%</span>
                        </div>
                        <div style={{ height: 10, background: "#e4ebf4", borderRadius: 100, overflow: "hidden" }}>
                          <div style={{ width: `${rate}%`, height: "100%", background: "#1D4ED8", borderRadius: 100, transition: "width 0.6s ease" }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Batch performance table */}
          <div style={{ background: "white", borderRadius: 12, border: "1px solid #e4ebf4", overflow: "hidden", boxShadow: "0 1px 4px #1d427108" }}>
            <div style={{ padding: "18px 24px 14px", borderBottom: "1px solid #f0f4f9" }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: "#15233c", margin: 0 }}>Batch performance</h2>
            </div>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Course</th>
                    <th style={{ textAlign: "center" }}>Enrolled</th>
                    <th style={{ textAlign: "center" }}>Completed</th>
                    <th style={{ textAlign: "center" }}>Overdue assignments</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.length === 0 ? (
                    <tr><td colSpan={5} className={styles.empty} style={{ padding: "28px 12px" }}>
                      {allBatches.length === 0 ? "No batch data yet." : "No batches match your filters."}
                    </td></tr>
                  ) : (
                    filteredBatches.map((r) => {
                      const rate = r.enrollment_count > 0 ? Math.round((r.completion_count / r.enrollment_count) * 100) : 0;
                      return (
                        <tr key={r.id}>
                          <td style={{ fontWeight: 700 }}>{r.name}</td>
                          <td style={{ color: "#6b7f9a" }}>{r.course_name}</td>
                          <td style={{ textAlign: "center", fontWeight: 600 }}>{r.enrollment_count}</td>
                          <td style={{ textAlign: "center" }}>
                            <span style={{ fontWeight: 600 }}>{r.completion_count}</span>
                            <span style={{ color: "#6b7f9a", fontSize: 12 }}> ({rate}%)</span>
                          </td>
                          <td style={{ textAlign: "center" }}>
                            {r.overdue_count > 0 ? (
                              <span style={{ fontWeight: 700, color: "#dc303a" }}>{r.overdue_count}</span>
                            ) : (
                              <span style={{ color: "#078349", fontWeight: 600 }}>0</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredBatches.length > 0 && (
              <p style={{ padding: "10px 24px", fontSize: 12, color: "#6b7f9a", borderTop: "1px solid #f0f4f9" }}>
                Showing {filteredBatches.length} batch{filteredBatches.length !== 1 ? "es" : ""}
              </p>
            )}
          </div>
        </>
      )}
    </>
  );
}
