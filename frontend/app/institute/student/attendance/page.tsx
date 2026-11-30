"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../../_lib/meCache";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type AttendanceRecord = {
  status: string;
  saved_at: string | null;
  session_title: string;
  scheduled_at: string;
  batch_name: string;
  course_title: string;
};

type Summary = {
  present: number;
  late: number;
  absent: number;
  excused: number;
  not_marked: number;
  total: number;
};

const STATUS_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  present:    { bg: "#dcfce7", color: "#16a34a", label: "Present" },
  late:       { bg: "#fef9c3", color: "#a16207", label: "Late" },
  absent:     { bg: "#fee2e2", color: "#dc2626", label: "Absent" },
  excused:    { bg: "#dbeafe", color: "#1d4ed8", label: "Excused" },
  not_marked: { bg: "#f1f5f9", color: "#64748b", label: "Not marked" },
};

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function pct(n: number, total: number) {
  if (!total) return "0%";
  return `${Math.round((n / total) * 100)}%`;
}

export default function StudentAttendancePage() {
  const [orgId, setOrgId] = useState("");
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const m = (data.memberships ?? []).find(
          (x: { organization_type: string; role: string }) =>
            x.organization_type === "institute" && x.role === "student",
        );
        if (!m) { setError("No student membership found."); setLoading(false); return; }
        setOrgId(m.organization_id);
      })
      .catch(() => { setError("Could not load workspace."); setLoading(false); });
  }, []);

  useEffect(() => {
    if (!orgId) return;
    setLoading(true);
    fetch(`${API}/${orgId}/student/attendance`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) throw new Error(d.message);
        setRecords(d.records);
        setSummary(d.summary);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [orgId]);

  const attended = summary ? Number(summary.present) + Number(summary.late) : 0;
  const marked = summary ? Number(summary.total) - Number(summary.not_marked) : 0;
  const rate = marked ? Math.round((attended / marked) * 100) : 0;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>My Attendance</h1>
          <p>Your class attendance recorded by your batch coordinator.</p>
        </div>
      </div>

      {loading && <p style={{ color: "#6b7f9a", padding: "24px 0" }}>Loading…</p>}
      {error && <p style={{ color: "#b42336", padding: "12px 0" }}>{error}</p>}

      {!loading && !error && summary && (
        <>
          {/* Summary cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12, marginBottom: 24 }}>
            {(["present", "late", "absent", "excused"] as const).map((key) => {
              const s = STATUS_STYLES[key];
              const count = Number(summary[key]);
              return (
                <div key={key} style={{ background: "#fff", border: "1px solid #E2E8F0", borderRadius: 12, padding: "16px 20px" }}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: s.color }}>{count}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{s.label}</div>
                  <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                    {pct(count, Number(summary.total) - Number(summary.not_marked))} of marked
                  </div>
                </div>
              );
            })}
          </div>

          {/* Attendance rate bar */}
          <div style={{ background: "#fff", border: "1px solid #E2E8F0", borderRadius: 12, padding: "16px 20px", marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 13, color: "#0F172A" }}>
              <span>Attendance rate</span>
              <strong>{rate}%</strong>
            </div>
            <div style={{ background: "#F1F5F9", borderRadius: 99, height: 8, overflow: "hidden" }}>
              <div style={{ width: `${rate}%`, height: "100%", background: rate >= 75 ? "#16a34a" : rate >= 50 ? "#a16207" : "#dc2626", borderRadius: 99, transition: "width 0.4s" }} />
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>
              Based on {marked} marked session{marked !== 1 ? "s" : ""}
            </div>
          </div>

          {/* Records table */}
          {records.length === 0 ? (
            <div style={{ textAlign: "center", padding: "48px 0", color: "#64748b" }}>
              <p style={{ fontSize: 15 }}>No attendance records yet.</p>
              <p style={{ fontSize: 13, marginTop: 6 }}>Attendance will appear here once your coordinator records it.</p>
            </div>
          ) : (
            <div style={{ background: "#fff", border: "1px solid #E2E8F0", borderRadius: 12, overflow: "hidden" }}>
              <table className={styles.table} style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "#F8F9FB" }}>
                    <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12, fontWeight: 600, color: "#64748b", borderBottom: "1px solid #E2E8F0" }}>Session</th>
                    <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12, fontWeight: 600, color: "#64748b", borderBottom: "1px solid #E2E8F0" }}>Batch / Course</th>
                    <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12, fontWeight: 600, color: "#64748b", borderBottom: "1px solid #E2E8F0" }}>Date & Time</th>
                    <th style={{ padding: "12px 16px", textAlign: "left", fontSize: 12, fontWeight: 600, color: "#64748b", borderBottom: "1px solid #E2E8F0" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r, i) => {
                    const s = STATUS_STYLES[r.status] ?? STATUS_STYLES.not_marked;
                    return (
                      <tr key={i} style={{ borderBottom: "1px solid #F1F5F9" }}>
                        <td style={{ padding: "12px 16px", fontSize: 13, fontWeight: 500, color: "#0F172A" }}>{r.session_title}</td>
                        <td style={{ padding: "12px 16px", fontSize: 13 }}>
                          <div style={{ color: "#0F172A" }}>{r.batch_name}</div>
                          <div style={{ color: "#64748b", fontSize: 11, marginTop: 2 }}>{r.course_title}</div>
                        </td>
                        <td style={{ padding: "12px 16px", fontSize: 13, color: "#475569" }}>{fmt(r.scheduled_at)}</td>
                        <td style={{ padding: "12px 16px" }}>
                          <span style={{ background: s.bg, color: s.color, padding: "3px 10px", borderRadius: 99, fontSize: 12, fontWeight: 500 }}>
                            {s.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p style={{ marginTop: 16, fontSize: 12, color: "#94a3b8" }}>
            Class attendance is separate from your login activity.{" "}
            <Link href="/institute/student/login-streak" style={{ color: "#1D4ED8" }}>View login days →</Link>
          </p>
        </>
      )}
    </div>
  );
}
