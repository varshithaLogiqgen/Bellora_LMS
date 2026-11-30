"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { fetchMe } from "../../_lib/meCache";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type Summary = {
  present: number;
  late: number;
  absent: number;
  excused: number;
  not_marked: number;
  total: number;
};

export default function InstituteStudentAttendanceCard({ orgId }: { orgId?: string }) {
  const [resolvedOrgId, setResolvedOrgId] = useState(orgId ?? "");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (orgId) { setResolvedOrgId(orgId); return; }
    fetchMe()
      .then((data) => {
        const m = (data.memberships ?? []).find(
          (x: { organization_type: string; role: string }) =>
            x.organization_type === "institute" && x.role === "student",
        );
        if (m) setResolvedOrgId(m.organization_id);
      })
      .catch(() => {});
  }, [orgId]);

  useEffect(() => {
    if (!resolvedOrgId) return;
    fetch(`${API}/${resolvedOrgId}/student/attendance`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        setSummary(d.summary);
        setReady(true);
      })
      .catch(() => {});
  }, [resolvedOrgId]);

  if (!ready || !summary) return null;

  const present = Number(summary.present);
  const late = Number(summary.late);
  const absent = Number(summary.absent);
  const marked = Number(summary.total) - Number(summary.not_marked);
  const attended = present + late;
  const rate = marked > 0 ? Math.round((attended / marked) * 100) : 0;
  const rateColor = rate >= 75 ? "#16a34a" : rate >= 50 ? "#a16207" : "#dc2626";

  return (
    <div style={{ padding: 20, borderRadius: 12, border: "1px solid #E2E8F0", background: "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <CalendarCheck size={18} color="#1D4ED8" strokeWidth={1.75} />
        <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>Class Attendance</span>
      </div>

      <div style={{ fontSize: 24, fontWeight: 800, color: rateColor, lineHeight: 1 }}>
        {rate}%
      </div>
      <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4, marginBottom: 10 }}>
        attendance rate
      </div>

      <div style={{ fontSize: 12, color: "#475569", marginBottom: 12 }}>
        <span style={{ color: "#16a34a", fontWeight: 600 }}>{present} Present</span>
        {" · "}
        <span style={{ color: "#dc2626", fontWeight: 600 }}>{absent} Absent</span>
        {" · "}
        <span style={{ color: "#a16207", fontWeight: 600 }}>{late} Late</span>
      </div>

      {/* Rate bar */}
      <div style={{ background: "#F1F5F9", borderRadius: 99, height: 6, marginBottom: 14, overflow: "hidden" }}>
        <div
          style={{
            width: `${rate}%`,
            height: "100%",
            background: rateColor,
            borderRadius: 99,
            transition: "width 0.4s",
          }}
        />
      </div>

      <Link href="/institute/student/attendance" style={{ fontSize: 12, color: "#1D4ED8", fontWeight: 500 }}>
        View attendance →
      </Link>
    </div>
  );
}
