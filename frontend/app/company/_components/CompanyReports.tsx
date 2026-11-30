"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "./BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type RangeKey = "7d" | "30d" | "90d" | "1y" | "all";

const RANGES: { value: RangeKey; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "1y", label: "This year" },
  { value: "all", label: "All time" },
];

type FilterOption = { id: string; name?: string; title?: string };

type Summary = {
  total_assigned: number;
  total_completed: number;
  completion_rate: number;
  total_overdue: number;
};

type DeptRow = {
  department_name: string;
  department_id: string | null;
  assigned: number;
  completed: number;
  completion_rate: number;
  overdue: number;
};

type OverdueRow = {
  employee_name: string;
  department_name: string;
  assignment_title: string;
  due_at: string;
  employee_membership_id: string;
};

type ReportData = {
  summary: Summary;
  departments: DeptRow[];
  overdue: OverdueRow[];
  filters: {
    departments: FilterOption[];
    assignments: (FilterOption & { title: string })[];
  };
};

async function apiFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    credentials: "include",
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function daysOverdueLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Due today";
  return days === 1 ? "1 day overdue" : `${days} days overdue`;
}

function buildQuery(
  departmentId: string,
  assignmentId: string,
  range: RangeKey,
): string {
  const params = new URLSearchParams();
  if (departmentId) params.set("department", departmentId);
  if (assignmentId) params.set("assignment", assignmentId);
  params.set("range", range);
  return params.toString();
}

export default function CompanyReports() {
  const [organizationId, setOrganizationId] = useState("");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [departmentId, setDepartmentId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [range, setRange] = useState<RangeKey>("30d");

  // Fetch org ID once
  useEffect(() => {
    let active = true;
    apiFetch<{ user: { id: string }; memberships: { organization_id: string; organization_type: string; role: string }[] }>("/me")
      .then((me) => {
        if (!active) return;
        const org = me.memberships.find(
          (m) => m.organization_type === "company" && m.role === "company_admin",
        );
        if (org) setOrganizationId(org.organization_id);
        else setError("No company admin access found.");
      })
      .catch((e) => { if (active) setError(e.message ?? "Could not load workspace."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const fetchReport = useCallback(() => {
    if (!organizationId) return;
    setLoading(true);
    setError("");
    const qs = buildQuery(departmentId, assignmentId, range);
    apiFetch<ReportData & { success: boolean }>(`/company-reports/${organizationId}?${qs}`)
      .then((d) => setData(d))
      .catch((e) => setError(e.message ?? "Could not load report."))
      .finally(() => setLoading(false));
  }, [organizationId, departmentId, assignmentId, range]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  function handleExport() {
    const qs = buildQuery(departmentId, assignmentId, range);
    window.open(`${API}/company-reports/${organizationId}/export?${qs}`, "_blank");
  }

  const deptOptions = data?.filters.departments ?? [];
  const assignOptions = data?.filters.assignments ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header row */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "28px", fontWeight: 700, color: "#0f1c2e", lineHeight: 1.2 }}>
            Learning reports
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#53647f" }}>
            Track completion and overdue learning across departments.
          </p>
        </div>
        <button
          className={styles.primaryButton}
          onClick={handleExport}
          disabled={!organizationId || loading}
          style={{ whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: "7px" }}
        >
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
            <path d="M7.5 10.5L3.5 6.5M7.5 10.5L11.5 6.5M7.5 10.5V1.5M2 13.5H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <FilterSelect
          icon={
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.5" stroke="#53647f" strokeWidth="1.3"/><path d="M5 8h6M5 5.5h6M5 10.5h4" stroke="#53647f" strokeWidth="1.3" strokeLinecap="round"/></svg>
          }
          value={departmentId}
          onChange={setDepartmentId}
          placeholder="All departments"
          options={deptOptions.map((d) => ({ value: d.id, label: d.name ?? d.title ?? d.id }))}
        />
        <FilterSelect
          icon={
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="12" height="12" rx="2" stroke="#53647f" strokeWidth="1.3"/><path d="M5 6h6M5 9h4" stroke="#53647f" strokeWidth="1.3" strokeLinecap="round"/></svg>
          }
          value={assignmentId}
          onChange={setAssignmentId}
          placeholder="All assignments"
          options={assignOptions.map((a) => ({ value: a.id, label: a.title ?? a.name ?? a.id }))}
        />
        <FilterSelect
          icon={
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2" y="3" width="12" height="11" rx="1.5" stroke="#53647f" strokeWidth="1.3"/><path d="M5 1.5V4M11 1.5V4M2 7h12" stroke="#53647f" strokeWidth="1.3" strokeLinecap="round"/></svg>
          }
          value={range}
          onChange={(v) => setRange(v as RangeKey)}
          placeholder=""
          options={RANGES.map((r) => ({ value: r.value, label: r.label }))}
        />
      </div>

      {/* Error */}
      {error && (
        <div className={styles.notice} style={{ color: "#c0392b" }} role="alert">
          {error}
        </div>
      )}

      {/* Summary cards */}
      {data && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
          <StatCard
            icon={
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 2a8 8 0 1 0 0 16A8 8 0 0 0 10 2ZM7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
            }
            tone="blue"
            label="Assigned learning"
            value={data.summary.total_assigned}
          />
          <StatCard
            icon={
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6"/><path d="M6.5 10l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
            }
            tone="green"
            label="Completed"
            value={data.summary.total_completed}
            sub={`${data.summary.completion_rate}%`}
          />
          <StatCard
            icon={
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6"/><path d="M10 6v5M10 13.5v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
            }
            tone="red"
            label="Overdue"
            value={data.summary.total_overdue}
          />
        </div>
      )}

      {loading && !data && (
        <div className={styles.empty}>Loading report…</div>
      )}

      {/* Department performance */}
      {data && data.departments.length > 0 && (
        <div className={styles.panel}>
          <div className={styles.panelHeading}>
            <span>Department performance</span>
          </div>
          <div className={styles.tableWrap}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "#f0f5fc" }}>
                  {["Department", "Assigned", "Completed", "Completion rate", "Overdue", ""].map((h) => (
                    <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: "12px", fontWeight: 600, color: "#53647f", textTransform: "uppercase", letterSpacing: ".04em", whiteSpace: "nowrap" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.departments.map((dept, i) => (
                  <tr key={dept.department_id ?? i} style={{ borderTop: "1px solid #e5ecf5" }}>
                    <td style={{ padding: "13px 14px", fontWeight: 600, color: "#0f1c2e", fontSize: "14px" }}>
                      {dept.department_name}
                    </td>
                    <td style={{ padding: "13px 14px", color: "#2d3f56", fontSize: "14px" }}>
                      {dept.assigned}
                    </td>
                    <td style={{ padding: "13px 14px", color: "#2d3f56", fontSize: "14px" }}>
                      {dept.completed}
                    </td>
                    <td style={{ padding: "13px 14px", minWidth: "180px" }}>
                      <div className={styles.progressCell}>
                        <div className={styles.progress} style={{ flex: 1 }}>
                          <span style={{ width: `${dept.completion_rate}%` }} />
                        </div>
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#2d3f56", minWidth: "38px", textAlign: "right" }}>
                          {dept.completion_rate}%
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: "13px 14px", fontWeight: 600, color: dept.overdue > 0 ? "#c0392b" : "#2d3f56", fontSize: "14px" }}>
                      {dept.overdue}
                    </td>
                    <td style={{ padding: "13px 14px" }}>
                      <button
                        className={styles.outlineButton}
                        onClick={() => {
                          if (dept.department_id) setDepartmentId(dept.department_id);
                        }}
                        style={{ fontSize: "13px", padding: "5px 12px" }}
                      >
                        View employees
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Overdue learning */}
      {data && data.overdue.length > 0 && (
        <div className={styles.panel}>
          <div className={styles.panelHeading}>
            <span>Overdue learning</span>
          </div>
          <div className={styles.tableWrap}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "#f0f5fc" }}>
                  {["Employee", "Department", "Assignment", "Due date", "Overdue by"].map((h) => (
                    <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: "12px", fontWeight: 600, color: "#53647f", textTransform: "uppercase", letterSpacing: ".04em" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.overdue.map((row, i) => (
                  <tr key={i} style={{ borderTop: "1px solid #e5ecf5" }}>
                    <td style={{ padding: "12px 14px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <span className={styles.avatar}>{initials(row.employee_name)}</span>
                        <span style={{ fontWeight: 500, color: "#0f1c2e", fontSize: "14px" }}>{row.employee_name}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 14px", color: "#53647f", fontSize: "14px" }}>
                      {row.department_name}
                    </td>
                    <td style={{ padding: "12px 14px", color: "#2d3f56", fontSize: "14px" }}>
                      {row.assignment_title}
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: 600, color: "#c0392b", fontSize: "14px", whiteSpace: "nowrap" }}>
                      {formatDate(row.due_at)}
                    </td>
                    <td style={{ padding: "12px 14px", fontSize: "13px", color: "#c0392b", whiteSpace: "nowrap" }}>
                      {daysOverdueLabel(row.due_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && data.overdue.length === 0 && data.departments.length > 0 && (
        <div className={styles.empty}>
          No overdue assignments for the selected filters.
        </div>
      )}

      {data && data.summary.total_assigned === 0 && (
        <div className={styles.empty}>
          No learning assignments found for the selected filters.
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  tone: "blue" | "green" | "red";
  label: string;
  value: number;
  sub?: string;
}) {
  return (
    <div className={styles.stat}>
      <span className={`${styles.statIcon} ${styles[tone]}`}>{icon}</span>
      <span>
        <small>{label}</small>
        <strong>
          {value.toLocaleString()}
          {sub && (
            <span style={{ fontSize: "14px", fontWeight: 500, color: "#53647f", marginLeft: "6px" }}>
              ({sub})
            </span>
          )}
        </strong>
      </span>
    </div>
  );
}

function FilterSelect({
  icon,
  value,
  onChange,
  placeholder,
  options,
}: {
  icon: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
}) {
  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: "8px",
      border: "1.5px solid #d0dbe8",
      borderRadius: "8px",
      padding: "0 12px",
      background: "#fff",
      minWidth: "180px",
      height: "42px",
    }}>
      <span style={{ display: "flex", flexShrink: 0 }}>{icon}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          border: "none",
          outline: "none",
          background: "transparent",
          fontSize: "14px",
          color: "#2d3f56",
          flex: 1,
          cursor: "pointer",
          appearance: "none",
          WebkitAppearance: "none",
        }}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ flexShrink: 0 }}>
        <path d="M2 4l4 4 4-4" stroke="#8ca0b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </div>
  );
}
