"use client";

import { useEffect, useState } from "react";
import { fetchMe } from "../../../_lib/meCache";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Batch = { id: string; name: string; course_title: string };
type StudentProgress = {
  membership_id: string;
  full_name: string;
  email: string;
  chapters_done: number;
  chapters_total: number;
  overdue_assignments: number;
  latest_quiz_score: number | null;
};

export default function ProgressPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [students, setStudents] = useState<StudentProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [progressLoading, setProgressLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const ws = data.memberships.find(
          (m) => m.organization_type === "institute" &&
            (m.role === "coordinator" || m.role === "institute_admin"),
        );
        if (!ws) throw new Error("No coordinator workspace found.");
        setOrgId(ws.organization_id);
        return fetch(`${API}/${ws.organization_id}/coordinator/batches`, {
          credentials: "include", cache: "no-store",
        }).then((r) => r.json());
      })
      .then((d) => { if (d?.batches) setBatches(d.batches); })
      .catch((e) => setError(e.message ?? "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  function handleBatchChange(batchId: string) {
    setSelectedBatchId(batchId);
    setStudents([]);
    if (!batchId) return;
    setProgressLoading(true);
    fetch(`${API}/${orgId}/coordinator/batches/${batchId}/progress`, {
      credentials: "include", cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => setStudents(d.students ?? []))
      .catch((e) => setError(e.message))
      .finally(() => setProgressLoading(false));
  }

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error) return <div style={{ padding: 24, color: "#b42336" }}>{error}</div>;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>Learning Progress</h1>
          <p>Chapter completion, overdue assignments, and assessment results per student.</p>
        </div>
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHeading}>
          <h2>Select Batch</h2>
        </div>
        <div style={{ padding: "12px 20px 20px" }}>
          <select
            value={selectedBatchId}
            onChange={(e) => handleBatchChange(e.target.value)}
            style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, minWidth: 240 }}
          >
            <option value="">— Choose a batch —</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>{b.name} ({b.course_title})</option>
            ))}
          </select>
        </div>

        {progressLoading && (
          <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>Loading progress…</p>
        )}

        {!progressLoading && selectedBatchId && students.length === 0 && (
          <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>No students enrolled in this batch yet.</p>
        )}

        {!progressLoading && students.length > 0 && (
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Chapters Completed</th>
                  <th>Overdue Assignments</th>
                  <th>Latest Quiz Score</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const done = Number(s.chapters_done) || 0;
                  const total = Number(s.chapters_total) || 0;
                  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                  const overdue = Number(s.overdue_assignments) || 0;
                  return (
                    <tr key={s.membership_id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.full_name}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{s.email}</div>
                      </td>
                      <td>
                        {total > 0 ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ width: 100, height: 6, background: "#e2e8f0", borderRadius: 3, overflow: "hidden" }}>
                              <div style={{ width: `${pct}%`, height: "100%", background: pct === 100 ? "#16a34a" : "#1D4ED8", borderRadius: 3 }} />
                            </div>
                            <span style={{ fontSize: 12, color: "#475569" }}>{done}/{total}</span>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: "#94a3b8" }}>No data yet</span>
                        )}
                      </td>
                      <td>
                        {overdue > 0 ? (
                          <span style={{ display: "inline-block", padding: "2px 10px", borderRadius: 20, background: "#fee2e2", color: "#991b1b", fontSize: 12, fontWeight: 600 }}>
                            {overdue} overdue
                          </span>
                        ) : (
                          <span style={{ fontSize: 12, color: "#16a34a", fontWeight: 500 }}>All on track</span>
                        )}
                      </td>
                      <td>
                        {s.latest_quiz_score != null ? (
                          <span style={{ fontSize: 13, fontWeight: 600 }}>{s.latest_quiz_score}%</span>
                        ) : (
                          <span style={{ fontSize: 12, color: "#94a3b8" }}>No data yet</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
