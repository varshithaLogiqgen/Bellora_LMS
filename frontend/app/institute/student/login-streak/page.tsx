"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../../_lib/meCache";
import FlameDay from "../../_components/FlameDay";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-attendance`;

type LoginDay = { login_date: string; first_login_at: string };

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAY_LABELS = ["MO","TU","WE","TH","FR","SA","SU"];

function getMonthCells(year: number, month: number) {
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7; // Monday-first
  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  return cells;
}

function computeCurrentStreak(loginSet: Set<string>): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  let streak = 0;
  while (true) {
    const dateStr = d.toISOString().slice(0, 10);
    if (loginSet.has(dateStr)) { streak++; d.setDate(d.getDate() - 1); }
    else break;
  }
  return streak;
}

export default function LoginStreakPage() {
  const [orgId, setOrgId] = useState("");
  const [days, setDays] = useState<LoginDay[]>([]);
  const [totalDays, setTotalDays] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());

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
    fetch(`${API}/${orgId}/student/login-streak`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) throw new Error(d.message);
        setDays(d.days);
        setTotalDays(d.totalDays);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [orgId]);

  const loginSet = new Set(days.map((d) => d.login_date));
  const loginMap = new Map(days.map((d) => [d.login_date, d.first_login_at]));
  const currentStreak = computeCurrentStreak(loginSet);

  const cells = getMonthCells(viewYear, viewMonth);
  const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
  const todayNum = today.getDate();

  function prevMonth() {
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
    else setViewMonth((m) => m - 1);
  }
  function nextMonth() {
    if (isCurrentMonth) return;
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
    else setViewMonth((m) => m + 1);
  }

  return (
    <div>
      <div className={styles.pageHeading}>
        <div>
          <h1>Login Streak</h1>
          <p>Each day you open your institute workspace counts as a login day.</p>
        </div>
      </div>

      {loading && <p style={{ color: "#6b7f9a", padding: "24px 0" }}>Loading…</p>}
      {error && <p style={{ color: "#b42336", padding: "12px 0" }}>{error}</p>}

      {!loading && !error && (
        <div style={{ maxWidth: 420 }}>
          {/* Dark streak card */}
          <div style={{ background: "#1a1a2e", borderRadius: 20, padding: "28px 24px", color: "white" }}>

            {/* Month header */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 11, color: "#718096", marginBottom: 3, fontWeight: 500 }}>
                  {viewYear}/{String(viewMonth + 1).padStart(2, "0")}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: "white", letterSpacing: -0.5 }}>
                  {MONTH_NAMES[viewMonth]}
                </div>
                {currentStreak > 0 && (
                  <div style={{ marginTop: 6, display: "inline-flex", alignItems: "center", gap: 5, background: "#2d3748", borderRadius: 20, padding: "4px 10px" }}>
                    <span style={{ fontSize: 12 }} aria-hidden="true">🔥</span>
                    <span style={{ fontSize: 11, color: "#93c5fd", fontWeight: 700 }}>{currentStreak}-day streak</span>
                  </div>
                )}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={prevMonth}
                  style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid #2d3748", background: "#2d3748", color: "white", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, lineHeight: 1 }}
                >
                  ‹
                </button>
                <button
                  onClick={nextMonth}
                  disabled={isCurrentMonth}
                  style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid #2d3748", background: isCurrentMonth ? "#1a1a2e" : "#2d3748", color: isCurrentMonth ? "#2d3748" : "white", cursor: isCurrentMonth ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, lineHeight: 1 }}
                >
                  ›
                </button>
              </div>
            </div>

            {/* Day-of-week headers */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 6 }}>
              {DAY_LABELS.map((d) => (
                <div key={d} style={{ textAlign: "center", fontSize: 10, color: "#4a5568", fontWeight: 700, padding: "2px 0" }}>{d}</div>
              ))}
            </div>

            {/* Calendar grid */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
              {cells.map((day, idx) => {
                if (day === null) return <div key={`blank-${idx}`} style={{ height: 44 }} />;

                const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const hasLogin = loginSet.has(dateStr);
                const isToday = isCurrentMonth && day === todayNum;
                const isFuture = isCurrentMonth && day > todayNum;

                return (
                  <div
                    key={dateStr}
                    style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 44 }}
                  >
                    {hasLogin ? (
                      <FlameDay day={day} dateStr={dateStr} firstLoginAt={loginMap.get(dateStr)} size={40} isToday={isToday} />
                    ) : (
                      <span style={{
                        width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center",
                        borderRadius: "50%",
                        background: isToday ? "#3182ce" : "transparent",
                        fontSize: 12,
                        fontWeight: isToday ? 800 : 400,
                        color: isFuture ? "#2d3748" : isToday ? "white" : "#4a5568",
                      }}>
                        {day}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Bottom streak status */}
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #2d3748", display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 16 }} aria-hidden="true">🔥</span>
              <span style={{ fontSize: 12, color: "#a0aec0", lineHeight: 1.5 }}>
                {currentStreak > 0
                  ? `You are on a ${currentStreak}-day streak and have logged in ${totalDays} day${totalDays !== 1 ? "s" : ""} total.`
                  : totalDays > 0
                  ? `You have logged in ${totalDays} day${totalDays !== 1 ? "s" : ""} total. Log in every day to build a streak!`
                  : "Log in every day to build your streak!"}
              </span>
            </div>
          </div>

          <p style={{ marginTop: 20, fontSize: 13, color: "#64748b", lineHeight: 1.6 }}>
            Class attendance is tracked separately on the{" "}
            <Link href="/institute/student/attendance" style={{ color: "#1D4ED8" }}>My Attendance</Link> page.
            A login day is counted once per calendar day.
          </p>
        </div>
      )}
    </div>
  );
}
