"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchMe } from "../../_lib/meCache";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Batch = {
  id: string;
  name: string;
  course_title: string;
  student_count: number;
  session_count: number;
};

export default function CoordinatorDashboardPage() {
  const [orgId, setOrgId] = useState("");
  const [name, setName] = useState("");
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
        if (!ws) { setError("No coordinator workspace found."); setLoading(false); return; }
        setOrgId(ws.organization_id);
        setName(data.user.full_name);
        return fetch(`${API}/${ws.organization_id}/coordinator/batches`, {
          credentials: "include", cache: "no-store",
        }).then((r) => r.json());
      })
      .then((data) => { if (data?.batches) setBatches(data.batches); })
      .catch((e) => setError(e.message ?? "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  const totalStudents = batches.reduce((s, b) => s + Number(b.student_count), 0);

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error) return <div style={{ padding: 24, color: "#b42336" }}>{error}</div>;

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>Welcome, {name || "Coordinator"}</h1>
          <p>Manage attendance, track progress, and support your students.</p>
        </div>
        <div className={styles.headingActions}>
          <Link href="/institute/coordinator/attendance" className={styles.primaryButton}>
            Record Attendance
          </Link>
        </div>
      </div>

      <div className={styles.stats} style={{ marginBottom: 28 }}>
        <div className={styles.statCard ?? ""} style={statStyle}>
          <span style={statNumStyle}>{batches.length}</span>
          <span style={statLabelStyle}>Assigned Batches</span>
        </div>
        <div style={statStyle}>
          <span style={statNumStyle}>{totalStudents}</span>
          <span style={statLabelStyle}>Total Students</span>
        </div>
        <div style={statStyle}>
          <span style={statNumStyle}>{batches.reduce((s, b) => s + Number(b.session_count), 0)}</span>
          <span style={statLabelStyle}>Sessions Created</span>
        </div>
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHeading}>
          <h2>My Batches</h2>
          <p>Your assigned batches — click to record attendance</p>
        </div>
        {batches.length === 0 ? (
          <p style={{ padding: "24px 20px", color: "#6b7f9a", textAlign: "center" }}>
            No batches assigned yet. Ask your institute admin to assign you to a batch.
          </p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 16, padding: "16px 20px" }}>
            {batches.map((b) => (
              <Link
                key={b.id}
                href={`/institute/coordinator/attendance?batchId=${b.id}`}
                style={batchCardStyle}
              >
                <div style={{ fontWeight: 600, fontSize: 15, color: "#0f172a", marginBottom: 4 }}>{b.name}</div>
                <div style={{ fontSize: 12, color: "#475569", marginBottom: 12 }}>{b.course_title}</div>
                <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#64748b" }}>
                  <span>{b.student_count} students</span>
                  <span>{b.session_count} sessions</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const statStyle: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E2E8F0",
  borderRadius: 12,
  padding: "18px 22px",
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minWidth: 140,
};
const statNumStyle: React.CSSProperties = { fontSize: 28, fontWeight: 700, color: "#0f172a" };
const statLabelStyle: React.CSSProperties = { fontSize: 12, color: "#64748b" };
const batchCardStyle: React.CSSProperties = {
  display: "block",
  background: "#f8f9fb",
  border: "1px solid #E2E8F0",
  borderRadius: 12,
  padding: "16px 18px",
  textDecoration: "none",
  transition: "border-color 0.15s, box-shadow 0.15s",
};
