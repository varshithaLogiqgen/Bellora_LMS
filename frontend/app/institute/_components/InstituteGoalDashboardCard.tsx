"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-goals`;

type DashboardGoal = {
  id: string; outcome: string; deadline: string; level: string;
  status: string; study_time: string;
  reminder_dismissed_at: string | null; reminder_snoozed_until: string | null;
};
type Stats = { total: number; done: number; overdue: number };
type NextTask = { id: string; title: string; estimate_minutes: number | null; activity_link: string | null } | null;
type VerifiedEntry = { title: string; linked_type: string; completed_at: string };

const GREETINGS = [
  "Keep building momentum",
  "One step at a time",
  "Stay focused and consistent",
  "Great things take patience",
  "Progress over perfection",
  "You're on the right track",
];

function stableGreeting(dateStr: string): string {
  let h = 0;
  for (const c of dateStr) h = (h * 31 + c.charCodeAt(0)) & 0x7fffffff;
  return GREETINGS[h % GREETINGS.length];
}

function daysLeft(deadline: string) {
  const diff = new Date(deadline).getTime() - new Date(new Date().toDateString()).getTime();
  const days = Math.ceil(diff / 86400000);
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, color: "#dc2626" };
  if (days === 0) return { text: "Due today", color: "#a16207" };
  if (days <= 3) return { text: `${days}d left`, color: "#a16207" };
  return { text: `${days}d left`, color: "#64748b" };
}

export default function InstituteGoalDashboardCard({ orgId }: { orgId: string }) {
  const [goal, setGoal] = useState<DashboardGoal | null | undefined>(undefined);
  const [stats, setStats] = useState<Stats | null>(null);
  const [nextTask, setNextTask] = useState<NextTask>(null);
  const [recentVerified, setRecentVerified] = useState<VerifiedEntry[]>([]);

  useEffect(() => {
    if (!orgId) return;
    fetch(`${API}/${orgId}/goals/dashboard-summary`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        setGoal(d.goal ?? null);
        setStats(d.stats ?? null);
        setNextTask(d.nextTask ?? null);
        setRecentVerified(d.recentVerified ?? []);
      })
      .catch(() => setGoal(null));
  }, [orgId]);

  if (goal === undefined) return null;

  const today = new Date().toISOString().slice(0, 10);
  const greeting = stableGreeting(today);

  // No goal — show CTA
  if (goal === null) {
    return (
      <div style={{
        background: "white", borderRadius: 14, border: "1px solid #e4ebf4",
        padding: "20px 24px", boxShadow: "0 1px 4px #1d427108",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span style={{ fontSize: 20 }}>🎯</span>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>Goal Tracker</h3>
            </div>
            <p style={{ fontSize: 12, color: "#64748b" }}>Set a learning goal to track your progress with milestones and tasks.</p>
          </div>
          <Link href="/institute/student/goals" style={{
            display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0,
            background: "#1D4ED8", color: "white", fontWeight: 600, fontSize: 12,
            borderRadius: 8, padding: "8px 16px", textDecoration: "none",
          }}>
            Set a Goal
          </Link>
        </div>
      </div>
    );
  }

  const dl = daysLeft(goal.deadline);
  const pct = stats && stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;

  return (
    <div style={{
      background: "white", borderRadius: 14, border: "1px solid #e4ebf4",
      padding: "18px 22px", boxShadow: "0 1px 4px #1d427108",
    }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 16 }}>🎯</span>
            <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {goal.outcome}
            </h3>
          </div>
          <p style={{ fontSize: 11, color: "#64748b", fontStyle: "italic" }}>{greeting}.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <span style={{
            fontSize: 11, fontWeight: 500, color: dl.color,
            background: dl.color === "#dc2626" ? "#fee2e2" : dl.color === "#a16207" ? "#fef9c3" : "#F1F5F9",
            padding: "2px 8px", borderRadius: 99,
          }}>
            {dl.text}
          </span>
          {goal.status === "paused" && (
            <span style={{ fontSize: 11, fontWeight: 500, color: "#a16207", background: "#fef9c3", padding: "2px 8px", borderRadius: 99 }}>Paused</span>
          )}
        </div>
      </div>

      {/* Progress */}
      {stats && stats.total > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#475569", marginBottom: 4 }}>
            <span>{stats.done}/{stats.total} tasks</span>
            <strong>{pct}%</strong>
          </div>
          <div style={{ background: "#F1F5F9", borderRadius: 99, height: 6, overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: "#1D4ED8", borderRadius: 99, transition: "width 0.4s" }} />
          </div>
        </div>
      )}

      {/* Stats row */}
      {stats && stats.overdue > 0 && (
        <div style={{ fontSize: 11, color: "#dc2626", fontWeight: 500, marginBottom: 8 }}>
          {stats.overdue} overdue task{stats.overdue !== 1 ? "s" : ""}
        </div>
      )}

      {/* Recent verified progress */}
      {recentVerified.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          {recentVerified.slice(0, 2).map((v, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#16a34a", marginBottom: 2 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              <span>{v.title}</span>
              <span style={{ color: "#94a3b8" }}>· {v.linked_type === "material" ? "Lesson" : v.linked_type === "assignment" ? "Assignment" : "Quiz"}</span>
            </div>
          ))}
        </div>
      )}

      {/* Next task */}
      {nextTask && (
        <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: "10px 12px", marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: "#64748b", marginBottom: 2 }}>Up next</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#0F172A" }}>{nextTask.title}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {nextTask.estimate_minutes && (
                <span style={{ fontSize: 10, color: "#64748b" }}>~{nextTask.estimate_minutes} min</span>
              )}
              {nextTask.activity_link && (
                <a href={nextTask.activity_link} target="_blank" rel="noopener noreferrer" style={{
                  fontSize: 11, fontWeight: 600, color: "#1D4ED8", textDecoration: "none",
                  background: "#dbeafe", padding: "3px 10px", borderRadius: 6,
                }}>
                  Continue
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Footer link */}
      <Link href="/institute/student/goals" style={{
        display: "block", fontSize: 12, fontWeight: 600, color: "#1D4ED8", textDecoration: "none",
      }}>
        View Goal →
      </Link>
    </div>
  );
}
