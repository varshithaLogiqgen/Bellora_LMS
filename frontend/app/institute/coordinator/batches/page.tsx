"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchMe } from "../../../_lib/meCache";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Batch = {
  id: string;
  name: string;
  course_title: string;
  student_count: number;
  session_count: number;
  start_date: string;
  end_date: string;
};

function fmt(d: string) {
  return new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default function CoordinatorBatchesPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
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
      .then((data) => { if (data?.batches) setBatches(data.batches); })
      .catch((e) => setError(e.message ?? "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error) return <div style={{ padding: 24, color: "#b42336" }}>{error}</div>;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>My Batches</h1>
          <p>All batches assigned to you by the institute admin.</p>
        </div>
      </div>

      {batches.length === 0 ? (
        <div className={styles.panel} style={{ padding: "40px 20px", textAlign: "center", color: "#6b7f9a" }}>
          No batches assigned yet. Contact your institute admin.
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Batch</th>
                <th>Course</th>
                <th>Students</th>
                <th>Sessions</th>
                <th>Dates</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td style={{ fontWeight: 600 }}>{b.name}</td>
                  <td>{b.course_title}</td>
                  <td>{b.student_count}</td>
                  <td>{b.session_count}</td>
                  <td style={{ fontSize: 12, color: "#475569" }}>
                    {b.start_date ? fmt(b.start_date) : "—"} → {b.end_date ? fmt(b.end_date) : "—"}
                  </td>
                  <td>
                    <Link
                      href={`/institute/coordinator/attendance?batchId=${b.id}`}
                      className={styles.outlineButton}
                      style={{ fontSize: 12, padding: "5px 12px" }}
                    >
                      Attendance
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
