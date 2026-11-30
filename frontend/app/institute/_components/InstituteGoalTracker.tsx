"use client";

import { useEffect, useState, useCallback } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../_lib/meCache";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-goals`;

type Goal = {
  id: string; outcome: string; deadline: string; level: string;
  study_time: string; success_criteria: string; status: string;
  paused_at: string | null; completed_at: string | null;
  created_at: string; updated_at: string;
};
type Milestone = {
  id: string; title: string; due_date: string | null; sort_order: number;
  completed: boolean; completed_at: string | null;
};
type Task = {
  id: string; title: string; milestone_id: string | null;
  estimate_minutes: number | null; due_date: string | null;
  activity_link: string | null; linked_type: string | null;
  linked_id: string | null; sort_order: number;
  completed: boolean; completed_at: string | null;
};
type ProgressSummary = { total: number; done: number; today: number; overdue: number };
type ProgressHistory = { id: string; title: string; completed_at: string; linked_type: string | null };
type CoachMessage = { id: string; role: string; content: string; created_at: string };

const LEVEL_LABELS: Record<string, { label: string; bg: string; color: string }> = {
  beginner:     { label: "Beginner",     bg: "#dcfce7", color: "#16a34a" },
  intermediate: { label: "Intermediate", bg: "#fef9c3", color: "#a16207" },
  advanced:     { label: "Advanced",     bg: "#ebe6ff", color: "#6251ec" },
};

const STATUS_STYLES: Record<string, { label: string; bg: string; color: string }> = {
  active:    { label: "Active",    bg: "#dbeafe", color: "#1d4ed8" },
  paused:    { label: "Paused",    bg: "#fef9c3", color: "#a16207" },
  completed: { label: "Completed", bg: "#dcfce7", color: "#16a34a" },
};

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function daysLeft(deadline: string) {
  const diff = new Date(deadline).getTime() - Date.now();
  const days = Math.ceil(diff / 86400000);
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, color: "#dc2626" };
  if (days === 0) return { text: "Due today", color: "#a16207" };
  if (days <= 3) return { text: `${days}d left`, color: "#a16207" };
  return { text: `${days}d left`, color: "#64748b" };
}

function Badge({ bg, color, children }: { bg: string; color: string; children: React.ReactNode }) {
  return (
    <span style={{ background: bg, color, padding: "2px 10px", borderRadius: 99, fontSize: 12, fontWeight: 500, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

export default function InstituteGoalTracker() {
  const [orgId, setOrgId] = useState("");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [activeGoal, setActiveGoal] = useState<Goal | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [formOutcome, setFormOutcome] = useState("");
  const [formDeadline, setFormDeadline] = useState("");
  const [formLevel, setFormLevel] = useState("beginner");
  const [formStudyTime, setFormStudyTime] = useState("");
  const [formCriteria, setFormCriteria] = useState("");
  const [editingGoal, setEditingGoal] = useState(false);

  // Milestone form
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [msTitle, setMsTitle] = useState("");
  const [msDueDate, setMsDueDate] = useState("");
  const [editingMilestone, setEditingMilestone] = useState<string | null>(null);

  // Task form
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [tTitle, setTTitle] = useState("");
  const [tMilestoneId, setTMilestoneId] = useState("");
  const [tEstimate, setTEstimate] = useState("");
  const [tDueDate, setTDueDate] = useState("");
  const [tLink, setTLink] = useState("");
  const [tLinkedType, setTLinkedType] = useState("");
  const [tLinkedId, setTLinkedId] = useState("");
  const [editingTask, setEditingTask] = useState<string | null>(null);

  // Progress
  const [progressSummary, setProgressSummary] = useState<ProgressSummary | null>(null);
  const [progressHistory, setProgressHistory] = useState<ProgressHistory[]>([]);

  // AI Coach
  const [showCoach, setShowCoach] = useState(false);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [coachReply, setCoachReply] = useState("");
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachDraft, setCoachDraft] = useState<{ task_id: string; title: string; new_date: string }[] | null>(null);

  // Reminders
  const [reminderDismissed, setReminderDismissed] = useState(false);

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

  const loadGoals = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      setGoals(d.goals);
      const current = d.goals.find((g: Goal) => g.status === "active" || g.status === "paused");
      if (current) await loadGoalDetail(current.id);
      else { setActiveGoal(null); setMilestones([]); setTasks([]); }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [orgId]);

  useEffect(() => { loadGoals(); }, [loadGoals]);

  async function loadGoalDetail(goalId: string) {
    const r = await fetch(`${API}/${orgId}/goals/${goalId}`, { credentials: "include", cache: "no-store" });
    const d = await r.json();
    if (!d.success) throw new Error(d.message);
    setActiveGoal(d.goal);
    setMilestones(d.milestones);
    setTasks(d.tasks);
    setReminderDismissed(false);
    loadProgress(goalId);
  }

  async function loadProgress(goalId: string) {
    try {
      const r = await fetch(`${API}/${orgId}/goals/${goalId}/progress`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (d.success) {
        setProgressSummary(d.summary);
        setProgressHistory(d.history);
      }
    } catch {}
  }

  async function coachAction(action: string, message?: string) {
    if (!activeGoal) return;
    setCoachBusy(true);
    setCoachDraft(null);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/coach`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message }),
      });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      setCoachReply(d.reply);
      if (d.draft) setCoachDraft(d.draft);
      loadCoachHistory();
    } catch (e: any) { setCoachReply(`Error: ${e.message}`); }
    finally { setCoachBusy(false); }
  }

  async function loadCoachHistory() {
    if (!activeGoal) return;
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/coach-history`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (d.success) setCoachMessages(d.messages);
    } catch {}
  }

  async function applyScheduleChanges() {
    if (!activeGoal || !coachDraft) return;
    const changes = coachDraft.filter((d) => d.new_date);
    if (changes.length === 0) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/coach`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reschedule", apply_changes: changes.map((c) => ({ task_id: c.task_id, due_date: c.new_date })) }),
      });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      setCoachDraft(null);
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function dismissReminder() {
    if (!activeGoal) return;
    setReminderDismissed(true);
    try {
      await fetch(`${API}/${orgId}/goals/${activeGoal.id}/dismiss-reminder`, { method: "POST", credentials: "include" });
    } catch {}
  }

  async function snoozeReminder(hours: number) {
    if (!activeGoal) return;
    setReminderDismissed(true);
    try {
      await fetch(`${API}/${orgId}/goals/${activeGoal.id}/snooze-reminder`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours }),
      });
    } catch {}
  }

  function resetGoalForm() {
    setFormOutcome(""); setFormDeadline(""); setFormLevel("beginner");
    setFormStudyTime(""); setFormCriteria(""); setEditingGoal(false); setShowForm(false);
  }

  function openEditGoal(g: Goal) {
    setFormOutcome(g.outcome); setFormDeadline(g.deadline.slice(0, 10));
    setFormLevel(g.level); setFormStudyTime(g.study_time);
    setFormCriteria(g.success_criteria); setEditingGoal(true); setShowForm(true);
  }

  async function saveGoal() {
    if (!formOutcome.trim() || !formDeadline) return;
    setBusy(true);
    try {
      const body = { outcome: formOutcome.trim(), deadline: formDeadline, level: formLevel, study_time: formStudyTime.trim(), success_criteria: formCriteria.trim() };
      const url = editingGoal && activeGoal ? `${API}/${orgId}/goals/${activeGoal.id}` : `${API}/${orgId}/goals`;
      const method = editingGoal && activeGoal ? "PUT" : "POST";
      const r = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      resetGoalForm();
      await loadGoals();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function goalAction(action: "pause" | "resume" | "complete" | "delete") {
    if (!activeGoal) return;
    if (action === "delete" && !confirm("Delete this goal and all its milestones and tasks?")) return;
    if (action === "complete" && !confirm("Mark this goal as completed?")) return;
    setBusy(true);
    try {
      const url = action === "delete"
        ? `${API}/${orgId}/goals/${activeGoal.id}`
        : `${API}/${orgId}/goals/${activeGoal.id}/${action}`;
      const r = await fetch(url, { method: action === "delete" ? "DELETE" : "POST", credentials: "include" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      await loadGoals();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  // ── Milestone helpers ────────────────────────────────────────────────────

  function resetMsForm() { setMsTitle(""); setMsDueDate(""); setEditingMilestone(null); setShowMilestoneForm(false); }

  function openEditMilestone(m: Milestone) {
    setMsTitle(m.title); setMsDueDate(m.due_date?.slice(0, 10) ?? "");
    setEditingMilestone(m.id); setShowMilestoneForm(true);
  }

  async function saveMilestone() {
    if (!activeGoal || !msTitle.trim()) return;
    setBusy(true);
    try {
      const body = { title: msTitle.trim(), due_date: msDueDate || null, sort_order: editingMilestone ? undefined : milestones.length };
      const url = editingMilestone
        ? `${API}/${orgId}/goals/${activeGoal.id}/milestones/${editingMilestone}`
        : `${API}/${orgId}/goals/${activeGoal.id}/milestones`;
      const method = editingMilestone ? "PUT" : "POST";
      const r = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      resetMsForm();
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function toggleMilestone(msId: string) {
    if (!activeGoal) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/milestones/${msId}/toggle`, { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function deleteMilestone(msId: string) {
    if (!activeGoal || !confirm("Delete this milestone?")) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/milestones/${msId}`, { method: "DELETE", credentials: "include" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  // ── Task helpers ─────────────────────────────────────────────────────────

  function resetTaskForm() { setTTitle(""); setTMilestoneId(""); setTEstimate(""); setTDueDate(""); setTLink(""); setTLinkedType(""); setTLinkedId(""); setEditingTask(null); setShowTaskForm(false); }

  function openEditTask(t: Task) {
    setTTitle(t.title); setTMilestoneId(t.milestone_id ?? "");
    setTEstimate(t.estimate_minutes != null ? String(t.estimate_minutes) : "");
    setTDueDate(t.due_date?.slice(0, 10) ?? ""); setTLink(t.activity_link ?? "");
    setTLinkedType(t.linked_type ?? ""); setTLinkedId(t.linked_id ?? "");
    setEditingTask(t.id); setShowTaskForm(true);
  }

  async function saveTask() {
    if (!activeGoal || !tTitle.trim()) return;
    setBusy(true);
    try {
      const body = {
        title: tTitle.trim(),
        milestone_id: tMilestoneId || null,
        estimate_minutes: tEstimate ? Number(tEstimate) : null,
        due_date: tDueDate || null,
        activity_link: tLink.trim() || null,
        linked_type: tLinkedType || null,
        linked_id: tLinkedId || null,
        sort_order: editingTask ? undefined : tasks.length,
      };
      const url = editingTask
        ? `${API}/${orgId}/goals/${activeGoal.id}/tasks/${editingTask}`
        : `${API}/${orgId}/goals/${activeGoal.id}/tasks`;
      const method = editingTask ? "PUT" : "POST";
      const r = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      resetTaskForm();
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function toggleTask(taskId: string) {
    if (!activeGoal) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/tasks/${taskId}/toggle`, { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function deleteTask(taskId: string) {
    if (!activeGoal || !confirm("Delete this task?")) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/${orgId}/goals/${activeGoal.id}/tasks/${taskId}`, { method: "DELETE", credentials: "include" });
      const d = await r.json();
      if (!d.success) throw new Error(d.message);
      await loadGoalDetail(activeGoal.id);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  // ── Derived stats ────────────────────────────────────────────────────────

  const completedTasks = tasks.filter((t) => t.completed).length;
  const totalTasks = tasks.length;
  const completedMilestones = milestones.filter((m) => m.completed).length;
  const progressPct = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
  const completedGoals = goals.filter((g) => g.status === "completed");

  // ── Render ───────────────────────────────────────────────────────────────

  const inputStyle: React.CSSProperties = {
    width: "100%", padding: "9px 12px", border: "1px solid #E2E8F0",
    borderRadius: 8, fontSize: 13, color: "#0F172A", background: "#fff", outline: "none",
  };
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 };
  const btnPrimary: React.CSSProperties = {
    padding: "8px 20px", background: "#1D4ED8", color: "#fff", border: "none",
    borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
  };
  const btnOutline: React.CSSProperties = {
    padding: "8px 16px", background: "#fff", color: "#1D4ED8", border: "1px solid #1D4ED8",
    borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer",
  };
  const btnDanger: React.CSSProperties = {
    padding: "8px 16px", background: "#fff", color: "#dc2626", border: "1px solid #fca5a5",
    borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer",
  };
  const btnGhost: React.CSSProperties = {
    padding: "4px 10px", background: "transparent", color: "#64748b", border: "none",
    fontSize: 12, cursor: "pointer",
  };
  const cardStyle: React.CSSProperties = {
    background: "#fff", border: "1px solid #E2E8F0", borderRadius: 12, padding: "20px 24px", marginBottom: 16,
  };

  return (
    <div>
      {loading && <p style={{ color: "#6b7f9a", padding: "24px 0" }}>Loading…</p>}
      {error && <p style={{ color: "#b42336", padding: "12px 0" }}>{error} <button style={btnGhost} onClick={() => setError("")}>Dismiss</button></p>}

      {!loading && !activeGoal && !showForm && (
        <div style={{ textAlign: "center", padding: "48px 0" }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🎯</div>
          <p style={{ fontSize: 16, fontWeight: 600, color: "#0F172A", marginBottom: 4 }}>No active goal</p>
          <p style={{ fontSize: 13, color: "#64748b", marginBottom: 20, maxWidth: 380, margin: "0 auto 20px" }}>
            Set a learning goal to track your progress with milestones and tasks. You can have one active goal at a time.
          </p>
          <button style={btnPrimary} onClick={() => { resetGoalForm(); setShowForm(true); }}>Set a Goal</button>
        </div>
      )}

      {/* ── Goal creation / edit form ─────────────────────────────── */}
      {showForm && (
        <div style={cardStyle}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", marginBottom: 16 }}>
            {editingGoal ? "Edit Goal" : "Set a New Goal"}
          </h3>
          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <label style={labelStyle}>Desired outcome *</label>
              <input style={inputStyle} value={formOutcome} onChange={(e) => setFormOutcome(e.target.value)} placeholder="e.g. Master React fundamentals" maxLength={500} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <div>
                <label style={labelStyle}>Deadline *</label>
                <input type="date" style={inputStyle} value={formDeadline} onChange={(e) => setFormDeadline(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Level</label>
                <select style={inputStyle} value={formLevel} onChange={(e) => setFormLevel(e.target.value)}>
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Study time commitment</label>
                <input style={inputStyle} value={formStudyTime} onChange={(e) => setFormStudyTime(e.target.value)} placeholder="e.g. 2 hrs/day" maxLength={100} />
              </div>
            </div>
            <div>
              <label style={labelStyle}>Success criteria</label>
              <textarea style={{ ...inputStyle, minHeight: 60, resize: "vertical" }} value={formCriteria} onChange={(e) => setFormCriteria(e.target.value)} placeholder="How will you know you've achieved this goal?" maxLength={2000} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button style={btnPrimary} disabled={busy || !formOutcome.trim() || !formDeadline} onClick={saveGoal}>
              {busy ? "Saving…" : editingGoal ? "Update Goal" : "Create Goal"}
            </button>
            <button style={btnOutline} onClick={resetGoalForm}>Cancel</button>
          </div>
        </div>
      )}

      {/* ── Active / paused goal detail ───────────────────────────── */}
      {activeGoal && !showForm && (
        <>
          {/* Goal header card */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <Badge {...STATUS_STYLES[activeGoal.status]}>{STATUS_STYLES[activeGoal.status].label}</Badge>
                  <Badge {...LEVEL_LABELS[activeGoal.level]}>{LEVEL_LABELS[activeGoal.level].label}</Badge>
                  {activeGoal.status !== "completed" && (() => {
                    const dl = daysLeft(activeGoal.deadline);
                    return <span style={{ fontSize: 12, color: dl.color, fontWeight: 500 }}>{dl.text}</span>;
                  })()}
                </div>
                <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0F172A", margin: "4px 0 6px" }}>{activeGoal.outcome}</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, color: "#64748b" }}>
                  <span>Deadline: <strong style={{ color: "#0F172A" }}>{fmtDate(activeGoal.deadline)}</strong></span>
                  {activeGoal.study_time && <span>Study time: <strong style={{ color: "#0F172A" }}>{activeGoal.study_time}</strong></span>}
                </div>
                {activeGoal.success_criteria && (
                  <p style={{ fontSize: 13, color: "#475569", marginTop: 8, lineHeight: 1.5 }}>
                    <strong style={{ color: "#0F172A" }}>Success criteria:</strong> {activeGoal.success_criteria}
                  </p>
                )}
              </div>
              {activeGoal.status !== "completed" && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button style={btnOutline} onClick={() => openEditGoal(activeGoal)}>Edit</button>
                  {activeGoal.status === "active" && (
                    <button style={{ ...btnOutline, color: "#a16207", borderColor: "#fbbf24" }} disabled={busy} onClick={() => goalAction("pause")}>Pause</button>
                  )}
                  {activeGoal.status === "paused" && (
                    <button style={btnOutline} disabled={busy} onClick={() => goalAction("resume")}>Resume</button>
                  )}
                  <button style={{ ...btnPrimary, background: "#16a34a" }} disabled={busy} onClick={() => goalAction("complete")}>Complete Goal</button>
                  <button style={btnDanger} disabled={busy} onClick={() => goalAction("delete")}>Delete</button>
                </div>
              )}
            </div>

            {/* Progress bar */}
            {totalTasks > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#475569", marginBottom: 6 }}>
                  <span>{completedTasks} of {totalTasks} task{totalTasks !== 1 ? "s" : ""} complete</span>
                  <strong>{progressPct}%</strong>
                </div>
                <div style={{ background: "#F1F5F9", borderRadius: 99, height: 8, overflow: "hidden" }}>
                  <div style={{ width: `${progressPct}%`, height: "100%", background: "#1D4ED8", borderRadius: 99, transition: "width 0.4s" }} />
                </div>
              </div>
            )}
          </div>

          {/* ── Overdue reminder banner ───────────────────────────── */}
          {activeGoal.status === "active" && progressSummary && progressSummary.overdue > 0 && !reminderDismissed && (
            <div style={{ ...cardStyle, background: "#FEF2F2", borderColor: "#FECACA", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 18 }}>⚠️</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "#991B1B" }}>
                  {progressSummary.overdue} overdue task{progressSummary.overdue !== 1 ? "s" : ""} need attention
                </span>
              </div>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                <button style={{ ...btnGhost, color: "#991B1B", fontSize: 12 }} onClick={() => snoozeReminder(24)}>Snooze 24h</button>
                <button style={{ ...btnGhost, color: "#991B1B", fontSize: 12 }} onClick={dismissReminder}>Dismiss</button>
              </div>
            </div>
          )}

          {/* ── Progress summary ───────────────────────────────────── */}
          {progressSummary && progressSummary.total > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginBottom: 16 }}>
              {([
                { label: "Completed", value: progressSummary.done, color: "#16a34a" },
                { label: "Total", value: progressSummary.total, color: "#0F172A" },
                { label: "Today", value: progressSummary.today, color: "#1D4ED8" },
                { label: "Overdue", value: progressSummary.overdue, color: progressSummary.overdue > 0 ? "#dc2626" : "#64748b" },
              ] as const).map((s) => (
                <div key={s.label} style={{ background: "#fff", border: "1px solid #E2E8F0", borderRadius: 10, padding: "12px 14px", textAlign: "center" }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{s.label}</div>
                </div>
              ))}
            </div>
          )}

          {/* ── Recent completions ─────────────────────────────────── */}
          {progressHistory.length > 0 && (
            <div style={{ ...cardStyle, paddingTop: 14, paddingBottom: 14 }}>
              <h4 style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Recent progress</h4>
              {progressHistory.slice(0, 5).map((h) => (
                <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 12 }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  <span style={{ color: "#0F172A", fontWeight: 500 }}>{h.title}</span>
                  <span style={{ color: "#94a3b8", fontSize: 11 }}>
                    · {h.linked_type ? (h.linked_type === "material" ? "Verified" : h.linked_type === "assignment" ? "Verified" : "Verified") : "Self-reported"}
                    · {fmtDate(h.completed_at)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* ── AI Learning Coach ──────────────────────────────────── */}
          {activeGoal.status !== "completed" && (
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 16 }}>🤖</span>
                  <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>Learning Coach</h3>
                </div>
                <button style={btnGhost} onClick={() => { setShowCoach(!showCoach); if (!showCoach) loadCoachHistory(); }}>
                  {showCoach ? "Hide" : "Show"}
                </button>
              </div>

              {!showCoach && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {([
                    { action: "next_task", label: "What's next?" },
                    { action: "quick_practice", label: "10-min practice" },
                    { action: "unstuck", label: "I'm stuck" },
                    { action: "week_review", label: "Week review" },
                  ] as const).map(({ action, label }) => (
                    <button key={action} style={{ ...btnOutline, padding: "6px 14px", fontSize: 12 }} disabled={coachBusy} onClick={() => coachAction(action)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {showCoach && (
                <div>
                  {/* Quick actions */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                    {([
                      { action: "next_task", label: "What's next?" },
                      { action: "quick_practice", label: "10-min practice" },
                      { action: "unstuck", label: "I'm stuck" },
                      { action: "reschedule", label: "Reschedule" },
                      { action: "week_review", label: "Week review" },
                    ] as const).map(({ action, label }) => (
                      <button key={action} style={{ ...btnOutline, padding: "5px 12px", fontSize: 11 }} disabled={coachBusy} onClick={() => coachAction(action)}>
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Chat history */}
                  {coachMessages.length > 0 && (
                    <div style={{ maxHeight: 300, overflow: "auto", marginBottom: 12, background: "#F8FAFC", borderRadius: 8, padding: 12, border: "1px solid #E2E8F0" }}>
                      {coachMessages.map((m) => (
                        <div key={m.id} style={{ marginBottom: 8 }}>
                          <div style={{ fontSize: 10, color: "#94a3b8", marginBottom: 2 }}>
                            {m.role === "user" ? "You" : "Coach"} · {new Date(m.created_at).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}
                          </div>
                          <div style={{ fontSize: 12, color: m.role === "user" ? "#475569" : "#0F172A", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                            {m.content}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Custom message */}
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      style={{ ...inputStyle, flex: 1 }}
                      placeholder="Ask your coach anything..."
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !coachBusy) {
                          const val = (e.target as HTMLInputElement).value.trim();
                          if (val) { coachAction("custom", val); (e.target as HTMLInputElement).value = ""; }
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Coach reply */}
              {coachBusy && <p style={{ fontSize: 12, color: "#64748b", marginTop: 8 }}>Thinking…</p>}
              {coachReply && !coachBusy && (
                <div style={{ marginTop: 10, background: "#F0F9FF", border: "1px solid #BAE6FD", borderRadius: 8, padding: "12px 14px" }}>
                  <div style={{ fontSize: 12, color: "#0F172A", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{coachReply}</div>
                  <button style={{ ...btnGhost, marginTop: 6, fontSize: 11 }} onClick={() => setCoachReply("")}>Dismiss</button>
                </div>
              )}

              {/* Reschedule draft — requires approval */}
              {coachDraft && (
                <div style={{ marginTop: 10, background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "12px 14px" }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#92400E", marginBottom: 8 }}>Proposed schedule changes (edit dates before approving)</div>
                  {coachDraft.map((d, i) => (
                    <div key={d.task_id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <span style={{ fontSize: 12, color: "#0F172A", flex: 1 }}>{d.title}</span>
                      <input
                        type="date"
                        style={{ ...inputStyle, width: 140, padding: "4px 8px", fontSize: 11 }}
                        value={d.new_date}
                        onChange={(e) => {
                          const updated = [...coachDraft];
                          updated[i] = { ...d, new_date: e.target.value };
                          setCoachDraft(updated);
                        }}
                      />
                    </div>
                  ))}
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button style={{ ...btnPrimary, padding: "5px 14px", fontSize: 12 }} disabled={busy} onClick={applyScheduleChanges}>
                      Apply changes
                    </button>
                    <button style={{ ...btnGhost, fontSize: 12 }} onClick={() => setCoachDraft(null)}>Discard</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Milestones ──────────────────────────────────────────── */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>
                Milestones <span style={{ fontWeight: 400, color: "#64748b" }}>({completedMilestones}/{milestones.length})</span>
              </h3>
              {activeGoal.status !== "completed" && (
                <button style={btnGhost} onClick={() => { resetMsForm(); setShowMilestoneForm(true); }}>+ Add milestone</button>
              )}
            </div>

            {showMilestoneForm && (
              <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: 14, marginBottom: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 160px", gap: 10 }}>
                  <div>
                    <label style={labelStyle}>Title *</label>
                    <input style={inputStyle} value={msTitle} onChange={(e) => setMsTitle(e.target.value)} placeholder="Milestone title" maxLength={300} />
                  </div>
                  <div>
                    <label style={labelStyle}>Due date</label>
                    <input type="date" style={inputStyle} value={msDueDate} onChange={(e) => setMsDueDate(e.target.value)} />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={{ ...btnPrimary, padding: "6px 16px", fontSize: 12 }} disabled={busy || !msTitle.trim()} onClick={saveMilestone}>
                    {editingMilestone ? "Update" : "Add"}
                  </button>
                  <button style={{ ...btnGhost, fontSize: 12 }} onClick={resetMsForm}>Cancel</button>
                </div>
              </div>
            )}

            {milestones.length === 0 && !showMilestoneForm && (
              <p style={{ fontSize: 13, color: "#94a3b8", padding: "8px 0" }}>No milestones yet. Add milestones to break your goal into phases.</p>
            )}

            {milestones.map((m) => (
              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid #F1F5F9" }}>
                <button
                  onClick={() => toggleMilestone(m.id)}
                  disabled={busy || activeGoal.status === "completed"}
                  style={{ width: 22, height: 22, borderRadius: 6, border: m.completed ? "none" : "2px solid #CBD5E1", background: m.completed ? "#1D4ED8" : "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                >
                  {m.completed && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 500, color: m.completed ? "#94a3b8" : "#0F172A", textDecoration: m.completed ? "line-through" : "none" }}>{m.title}</span>
                  <div style={{ display: "flex", gap: 10, fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                    {m.due_date && <span>Due {fmtDate(m.due_date)}</span>}
                    {m.completed && m.completed_at && <span style={{ color: "#16a34a" }}>Self-reported · {fmtDate(m.completed_at)}</span>}
                  </div>
                </div>
                {activeGoal.status !== "completed" && (
                  <div style={{ display: "flex", gap: 4 }}>
                    <button style={btnGhost} onClick={() => openEditMilestone(m)}>Edit</button>
                    <button style={{ ...btnGhost, color: "#dc2626" }} onClick={() => deleteMilestone(m.id)}>×</button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* ── Tasks ───────────────────────────────────────────────── */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>
                Tasks <span style={{ fontWeight: 400, color: "#64748b" }}>({completedTasks}/{totalTasks})</span>
              </h3>
              {activeGoal.status !== "completed" && (
                <button style={btnGhost} onClick={() => { resetTaskForm(); setShowTaskForm(true); }}>+ Add task</button>
              )}
            </div>

            {showTaskForm && (
              <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: 14, marginBottom: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Title *</label>
                    <input style={inputStyle} value={tTitle} onChange={(e) => setTTitle(e.target.value)} placeholder="Task title" maxLength={300} />
                  </div>
                  <div>
                    <label style={labelStyle}>Milestone (optional)</label>
                    <select style={inputStyle} value={tMilestoneId} onChange={(e) => setTMilestoneId(e.target.value)}>
                      <option value="">No milestone</option>
                      {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>Estimate (minutes)</label>
                    <input type="number" style={inputStyle} value={tEstimate} onChange={(e) => setTEstimate(e.target.value)} min={0} placeholder="e.g. 90" />
                  </div>
                  <div>
                    <label style={labelStyle}>Due date</label>
                    <input type="date" style={inputStyle} value={tDueDate} onChange={(e) => setTDueDate(e.target.value)} />
                  </div>
                  <div>
                    <label style={labelStyle}>Activity link (optional)</label>
                    <input style={inputStyle} value={tLink} onChange={(e) => setTLink(e.target.value)} placeholder="https://..." maxLength={1000} />
                  </div>
                  <div>
                    <label style={labelStyle}>Link to record (optional)</label>
                    <select style={inputStyle} value={tLinkedType} onChange={(e) => setTLinkedType(e.target.value)}>
                      <option value="">None</option>
                      <option value="material">Lesson</option>
                      <option value="assignment">Assignment</option>
                      <option value="quiz">Quiz</option>
                    </select>
                  </div>
                  {tLinkedType && (
                    <div>
                      <label style={labelStyle}>Record ID</label>
                      <input style={inputStyle} value={tLinkedId} onChange={(e) => setTLinkedId(e.target.value)} placeholder="UUID of the record" />
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={{ ...btnPrimary, padding: "6px 16px", fontSize: 12 }} disabled={busy || !tTitle.trim()} onClick={saveTask}>
                    {editingTask ? "Update" : "Add"}
                  </button>
                  <button style={{ ...btnGhost, fontSize: 12 }} onClick={resetTaskForm}>Cancel</button>
                </div>
              </div>
            )}

            {tasks.length === 0 && !showTaskForm && (
              <p style={{ fontSize: 13, color: "#94a3b8", padding: "8px 0" }}>No tasks yet. Break your goal into actionable tasks.</p>
            )}

            {tasks.map((t) => {
              const ms = t.milestone_id ? milestones.find((m) => m.id === t.milestone_id) : null;
              return (
                <div key={t.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 0", borderBottom: "1px solid #F1F5F9" }}>
                  <button
                    onClick={() => toggleTask(t.id)}
                    disabled={busy || activeGoal.status === "completed"}
                    style={{ width: 20, height: 20, borderRadius: 4, border: t.completed ? "none" : "2px solid #CBD5E1", background: t.completed ? "#1D4ED8" : "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}
                  >
                    {t.completed && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, color: t.completed ? "#94a3b8" : "#0F172A", textDecoration: t.completed ? "line-through" : "none" }}>{t.title}</span>
                      {t.activity_link && (
                        <a href={t.activity_link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, color: "#1D4ED8", textDecoration: "none" }}>↗ Link</a>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 10, fontSize: 11, color: "#94a3b8", marginTop: 2, flexWrap: "wrap" }}>
                      {ms && <span style={{ background: "#F1F5F9", padding: "1px 6px", borderRadius: 4 }}>{ms.title}</span>}
                      {t.estimate_minutes != null && <span>{t.estimate_minutes} min</span>}
                      {t.due_date && <span>Due {fmtDate(t.due_date)}</span>}
                      {t.completed && t.completed_at && <span style={{ color: "#16a34a" }}>{t.linked_type ? "Verified" : "Self-reported"} · {fmtDate(t.completed_at)}</span>}
                    </div>
                  </div>
                  {activeGoal.status !== "completed" && (
                    <div style={{ display: "flex", gap: 4 }}>
                      <button style={btnGhost} onClick={() => openEditTask(t)}>Edit</button>
                      <button style={{ ...btnGhost, color: "#dc2626" }} onClick={() => deleteTask(t.id)}>×</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── Completed goals history ───────────────────────────────── */}
      {completedGoals.length > 0 && (
        <div style={{ ...cardStyle, marginTop: 24 }}>
          <h3 style={{ fontSize: 14, fontWeight: 700, color: "#0F172A", marginBottom: 12 }}>Completed Goals</h3>
          {completedGoals.map((g) => (
            <div key={g.id} style={{ padding: "10px 0", borderBottom: "1px solid #F1F5F9", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 500, color: "#0F172A" }}>{g.outcome}</span>
                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                  Completed {fmtDate(g.completed_at)} · {LEVEL_LABELS[g.level]?.label}
                </div>
              </div>
              <button
                style={btnGhost}
                onClick={async () => {
                  try { await loadGoalDetail(g.id); } catch (e: any) { setError(e.message); }
                }}
              >
                View
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
