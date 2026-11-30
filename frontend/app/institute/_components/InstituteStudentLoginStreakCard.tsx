"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { fetchMe } from "../../_lib/meCache";
import FlameDay from "./FlameDay";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type LoginDay = { login_date: string; first_login_at: string };

export default function InstituteStudentLoginStreakCard({ orgId }: { orgId?: string }) {
  const [resolvedOrgId, setResolvedOrgId] = useState(orgId ?? "");
  const [days, setDays] = useState<LoginDay[]>([]);
  const [totalDays, setTotalDays] = useState(0);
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
    fetch(`${API}/${resolvedOrgId}/student/login-streak`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        setDays(d.days);
        setTotalDays(d.totalDays);
        setReady(true);
      })
      .catch(() => {});
  }, [resolvedOrgId]);

  if (!ready) return null;

  // Last 10 days relative to today
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const loginSet = new Set(days.map((d) => d.login_date));
  const loginMap = new Map(days.map((d) => [d.login_date, d.first_login_at]));
  const todayStr = today.toISOString().slice(0, 10);
  const last10: { dateStr: string; hasLogin: boolean; day: number }[] = [];
  for (let i = 9; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);
    last10.push({ dateStr, hasLogin: loginSet.has(dateStr), day: d.getDate() });
  }

  return (
    <div style={{ padding: 20, borderRadius: 12, border: "1px solid #E2E8F0", background: "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <CalendarCheck size={18} color="#1D4ED8" strokeWidth={1.75} />
        <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>Login Days</span>
      </div>

      <div style={{ fontSize: 36, fontWeight: 800, color: "#0F172A", lineHeight: 1 }}>
        {totalDays}
      </div>
      <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4, marginBottom: 14 }}>
        total login day{totalDays !== 1 ? "s" : ""}
      </div>

      {/* Last 10 days — flame for active, dot for inactive */}
      <div style={{ display: "flex", gap: 2, marginBottom: 14, alignItems: "center" }}>
        {last10.map(({ dateStr, hasLogin, day }) => (
          <div key={dateStr} style={{ width: 24, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {hasLogin ? (
              <FlameDay day={day} dateStr={dateStr} firstLoginAt={loginMap.get(dateStr)} size={22} isToday={dateStr === todayStr} />
            ) : (
              <span style={{ display: "block", width: 10, height: 10, borderRadius: 2, background: "#E2E8F0" }} />
            )}
          </div>
        ))}
      </div>

      <Link href="/institute/student/login-streak" style={{ fontSize: 12, color: "#1D4ED8", fontWeight: 500 }}>
        View calendar →
      </Link>
    </div>
  );
}
