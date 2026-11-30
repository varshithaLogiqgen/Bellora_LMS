"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;
const ATT_API = `${API_BASE}/auth`;

type Workspace = { organization_id: string; organization_type: string; role: string };
type Batch = { id: string; name: string };
type SessionRow = {
  id: string;
  title: string;
  scheduled_at: string;
  batch_id: string;
  batch_name: string;
  course_title: string;
  present_count: number;
  late_count: number;
  absent_count: number;
  excused_count: number;
  not_marked_count: number;
  roster_size: number;
};

const statusColor: Record<string, string> = {
  present: "#16a34a",
  late: "#a16207",
  absent: "#dc2626",
  excused: "#1d4ed8",
  not_marked: "#64748b",
};
const statusBg: Record<string, string> = {
  present: "#dcfce7",
  late: "#fef9c3",
  absent: "#fee2e2",
  excused: "#dbeafe",
  not_marked: "#f1f5f9",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function AdminAttendancePage() {
  const [orgId, setOrgId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [batches, setBatches] = useState<Batch[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [fetching, setFetching] = useState(false);

  const [batchFilter, setBatchFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  useEffect(() => {
    fetch(`${ATT_API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { memberships?: Workspace[] }) => {
        const ws = (d.memberships ?? []).find(
          (m) => m.organization_type === "institute" && m.role === "institute_admin",
        );
        if (ws) setOrgId(ws.organization_id);
        else setError("Institute Admin access is required.");
      })
      .catch(() => setError("Could not load workspace."))
      .finally(() => setLoading(false));
  }, []);

  const load = useCallback(() => {
    if (!orgId) return;
    setFetching(true);
    const params = new URLSearchParams();
    if (batchFilter) params.set("batchId", batchFilter);
    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    fetch(`${API}/${orgId}/admin/attendance-overview?${params}`, {
      credentials: "include", cache: "no-store",
    })
      .then((r) => r.json())
      .then((d: { sessions?: SessionRow[]; batches?: Batch[] }) => {
        setSessions(d.sessions ?? []);
        if (d.batches) setBatches(d.batches);
      })
      .catch(() => setError("Could not load attendance data."))
      .finally(() => setFetching(false));
  }, [orgId, batchFilter, dateFrom, dateTo]);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error) return <div style={{ padding: 24, color: "#dc2626" }}>{error}</div>;

  const totalSessions = sessions.length;
  const unmarked = sessions.filter((s) => Number(s.not_marked_count) > 0).length;
  const totalPresent = sessions.reduce((a, s) => a + Number(s.present_count), 0);
  const totalRoster = sessions.reduce((a, s) => a + Number(s.roster_size), 0);
  const attendanceRate = totalRoster > 0 ? Math.round((totalPresent / totalRoster) * 100) : null;

  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Attendance Overview</h1>
          <p>Institute-wide class attendance across all batches.</p>
        </div>
      </div>

      {/* Stats row */}
      <div className={styles.statsRow} style={{ marginBottom: 24 }}>
        {[
          { label: "Total Sessions", value: totalSessions },
          { label: "Unmarked Sessions", value: unmarked, color: unmarked > 0 ? "#dc2626" : undefined },
          { label: "Overall Attendance", value: attendanceRate !== null ? `${attendanceRate}%` : "—" },
        ].map((s) => (
          <div key={s.label} className={styles.statCard}>
            <div className={styles.statValue} style={s.color ? { color: s.color } : {}}>{s.value}</div>
            <div className={styles.statLabel}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className={styles.panel} style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ flex: 1, minWidth: 160, fontSize: 13, fontWeight: 600, color: "#31425e" }}>
            Batch
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              style={{ display: "block", width: "100%", marginTop: 6, padding: "9px 12px", borderRadius: 8, border: "1px solid #d4e0ef", fontSize: 13, background: "#fff" }}
            >
              <option value="">All batches</option>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label style={{ flex: 1, minWidth: 140, fontSize: 13, fontWeight: 600, color: "#31425e" }}>
            From date
            <input
              type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
              style={{ display: "block", width: "100%", marginTop: 6, padding: "9px 12px", borderRadius: 8, border: "1px solid #d4e0ef", fontSize: 13 }}
            />
          </label>
          <label style={{ flex: 1, minWidth: 140, fontSize: 13, fontWeight: 600, color: "#31425e" }}>
            To date
            <input
              type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
              style={{ display: "block", width: "100%", marginTop: 6, padding: "9px 12px", borderRadius: 8, border: "1px solid #d4e0ef", fontSize: 13 }}
            />
          </label>
          <button onClick={load} disabled={fetching} className={styles.primaryButton}>
            {fetching ? "Loading…" : "Apply"}
          </button>
          <button onClick={() => { setBatchFilter(""); setDateFrom(""); setDateTo(""); }} className={styles.outlineButton}>
            Clear
          </button>
        </div>
      </div>

      {/* Sessions table */}
      <div className={styles.panel}>
        {fetching ? (
          <div style={{ textAlign: "center", color: "#6b7f9a", padding: 40 }}>Loading attendance data…</div>
        ) : sessions.length === 0 ? (
          <div style={{ textAlign: "center", color: "#6b7f9a", padding: 40 }}>
            No sessions found for the selected filters.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Batch / Course</th>
                  <th>Date</th>
                  <th>Present</th>
                  <th>Late</th>
                  <th>Absent</th>
                  <th>Excused</th>
                  <th>Not Marked</th>
                  <th>Roster</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600, fontSize: 13 }}>{s.title}</td>
                    <td>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{s.batch_name}</div>
                      <div style={{ fontSize: 11, color: "#6b7f9a" }}>{s.course_title}</div>
                    </td>
                    <td style={{ fontSize: 12, color: "#475569", whiteSpace: "nowrap" }}>{formatDate(s.scheduled_at)}</td>
                    {(["present", "late", "absent", "excused", "not_marked"] as const).map((st) => {
                      const count = Number(s[`${st}_count` as keyof SessionRow]);
                      return (
                        <td key={st}>
                          {count > 0 ? (
                            <span style={{ background: statusBg[st], color: statusColor[st], padding: "3px 8px", borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
                              {count}
                            </span>
                          ) : (
                            <span style={{ color: "#cbd5e1", fontSize: 12 }}>0</span>
                          )}
                        </td>
                      );
                    })}
                    <td style={{ fontSize: 12, color: "#64748b" }}>{s.roster_size}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Coordinator management link */}
      <div className={styles.panel} style={{ marginTop: 20 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12, color: "#0f172a" }}>Manage Coordinators</h3>
        <p style={{ fontSize: 13, color: "#475569", marginBottom: 16 }}>
          Add or manage batch coordinators and their batch assignments from the Users page.
        </p>
        <a
          href="/institute/admin/people"
          className={styles.outlineButton}
          style={{ display: "inline-flex", textDecoration: "none" }}
        >
          Go to Users page →
        </a>
      </div>
    </>
  );
}
