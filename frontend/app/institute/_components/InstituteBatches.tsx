"use client";

import { Fragment, useEffect, useState, useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { InstituteRole } from "./InstituteWorkspace";
import InstituteChapterManager from "./InstituteChapterManager";
import InstituteAssignments from "./InstituteAssignments";
import InstituteQuizzes from "./InstituteQuizzes";
import InstituteCompletionSettings from "./InstituteCompletionSettings";
import InstituteAnnouncementPanel from "./InstituteAnnouncementPanel";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = { organization_id: string; organization_name: string; organization_type: string; role: string };
type Course = { id: string; title: string };
type Teacher = { membership_id: string; user_id: string; full_name: string; email: string };
type Student = { membership_id: string; user_id: string; full_name: string; email: string };
type Batch = {
  id: string; organization_id: string; name: string; course_id: string; course_title: string;
  start_date: string; end_date: string; enrollment_open: boolean; teachers: Teacher[]; students: Student[];
};
type Draft = { name: string; courseId: string; startDate: string; endDate: string; enrollmentOpen: boolean; teacherMembershipIds: string[] };

const emptyDraft: Draft = { name: "", courseId: "", startDate: "", endDate: "", enrollmentOpen: false, teacherMembershipIds: [] };

function batchStatus(batch: Batch): "active" | "upcoming" | "completed" {
  const now = Date.now();
  const start = new Date(batch.start_date).getTime();
  const end = new Date(batch.end_date).getTime();
  if (end < now) return "completed";
  if (start > now) return "upcoming";
  return "active";
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

const avatarBg = ["#dff0ff", "#dbf6e5", "#fff0c3", "#ebe6ff", "#fce4ec"];
function avatarBackground(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return avatarBg[h % avatarBg.length];
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    ...options, credentials: "include", cache: "no-store",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data as { message?: string }).message ?? "Request failed");
  return data as T;
}

function err(e: unknown) { return e instanceof Error ? e.message : "Could not complete the request"; }

export default function InstituteBatches({ role }: { role: Extract<InstituteRole, "institute_admin" | "teacher"> }) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState("");

  // filters
  const [search, setSearch] = useState("");
  const [tabStatus, setTabStatus] = useState<"all" | "active" | "upcoming" | "completed">("all");
  const [courseFilter, setCourseFilter] = useState("all");

  // expanded batch (for teacher content, enrollment, etc.)
  const [expandedBatch, setExpandedBatch] = useState<string | null>(null);
  const [studentsExpanded, setStudentsExpanded] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [selectedStudents, setSelectedStudents] = useState<Record<string, string>>({});

  // modal (create/edit)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const modalRef = useRef<HTMLDivElement>(null);

  // confirm dialogs
  const [confirmEdit, setConfirmEdit] = useState<Batch | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Batch | null>(null);

  useEffect(() => {
    let active = true;
    request<{ memberships: Workspace[] }>("/me")
      .then((data) => {
        if (!active) return;
        const memberships = data.memberships.filter((m) => m.organization_type === "institute" && m.role === role);
        const unique = Array.from(new Map(memberships.map((m) => [m.organization_id, m])).values());
        setWorkspaces(unique);
        setBatchesLoading(Boolean(unique[0]?.organization_id));
        setOrganizationId(unique[0]?.organization_id ?? "");
      })
      .catch((e: unknown) => { if (active) setPageError(err(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role]);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    const batchReq = request<{ batches: Batch[] }>(`/institute-batches/${organizationId}`);
    const optReq = role === "institute_admin"
      ? request<{ courses: Course[]; teachers: Teacher[]; students: Student[] }>(`/institute-batches/${organizationId}/options`)
      : Promise.resolve({ courses: [], teachers: [], students: [] });
    Promise.all([batchReq, optReq])
      .then(([bd, od]) => {
        if (!active) return;
        setBatches(bd.batches); setCourses(od.courses); setTeachers(od.teachers); setStudents(od.students);
      })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof Error && e.message === "Please sign in") { router.replace("/login"); return; }
        setPageError(err(e));
      })
      .finally(() => { if (active) setBatchesLoading(false); });
    return () => { active = false; };
  }, [organizationId, role, router]);

  useEffect(() => {
    if (!showModal) return;
    function handleClick(e: MouseEvent) {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) setShowModal(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showModal]);

  async function refreshBatches() {
    const data = await request<{ batches: Batch[] }>(`/institute-batches/${organizationId}`);
    setBatches(data.batches);
  }

  function openCreate() {
    setEditingId(""); setDraft({ ...emptyDraft }); setFormError(""); setFormSuccess(""); setShowModal(true);
  }

  function openEdit(batch: Batch) {
    setOpenMenu(null);
    setConfirmEdit(batch);
  }

  function confirmAndEdit(batch: Batch) {
    setConfirmEdit(null);
    setEditingId(batch.id);
    setDraft({ name: batch.name, courseId: batch.course_id, startDate: batch.start_date.slice(0, 10), endDate: batch.end_date.slice(0, 10), enrollmentOpen: batch.enrollment_open, teacherMembershipIds: batch.teachers.map((t) => t.membership_id) });
    setFormError(""); setFormSuccess(""); setShowModal(true);
  }

  async function deleteBatch(batch: Batch) {
    setConfirmDelete(null);
    if (busy || !organizationId) return;
    setBusy(true); setPageError("");
    try {
      await request(`/institute-batches/${organizationId}/${batch.id}`, { method: "DELETE" });
      await refreshBatches();
    } catch (e: unknown) { setPageError(err(e)); }
    finally { setBusy(false); }
  }

  function toggleTeacher(id: string) {
    setDraft((d) => ({ ...d, teacherMembershipIds: d.teacherMembershipIds.includes(id) ? d.teacherMembershipIds.filter((x) => x !== id) : [...d.teacherMembershipIds, id] }));
  }

  async function saveBatch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !organizationId) return;
    setBusy(true); setFormError(""); setFormSuccess("");
    try {
      const path = editingId ? `/institute-batches/${organizationId}/${editingId}` : `/institute-batches/${organizationId}`;
      await request(path, { method: editingId ? "PATCH" : "POST", body: JSON.stringify(draft) });
      setFormSuccess(editingId ? "Batch updated." : "Batch created.");
      await refreshBatches();
    } catch (e: unknown) { setFormError(err(e)); }
    finally { setBusy(false); }
  }

  async function enrollStudent(batchId: string) {
    const studentMembershipId = selectedStudents[batchId];
    if (busy || !organizationId || !studentMembershipId) return;
    setBusy(true); setPageError("");
    try {
      await request(`/institute-enrollments/${organizationId}/${batchId}/enrollments`, { method: "POST", body: JSON.stringify({ studentMembershipId }) });
      setSelectedStudents((s) => ({ ...s, [batchId]: "" }));
      await refreshBatches();
    } catch (e: unknown) { setPageError(err(e)); }
    finally { setBusy(false); }
  }

  const courseOptions = Array.from(new Map(batches.map((b) => [b.course_id, b.course_title])).entries());

  const filtered = batches.filter((b) => {
    if (tabStatus !== "all" && batchStatus(b) !== tabStatus) return false;
    if (courseFilter !== "all" && b.course_id !== courseFilter) return false;
    if (search.trim() && !b.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const statusBadge = (b: Batch) => {
    const s = batchStatus(b);
    if (s === "active") return <span className={`${styles.badge} ${styles.green}`}>Active</span>;
    if (s === "upcoming") return <span className={`${styles.badge} ${styles.amber}`}>Upcoming</span>;
    return <span className={`${styles.badge} ${styles.gray}`}>Completed</span>;
  };

  const inputStyle: React.CSSProperties = { width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "#15233c", background: "#fbfcff", marginTop: 6 };
  const tabs = [
    { key: "all" as const, label: "All batches" },
    { key: "upcoming" as const, label: "Upcoming" },
    { key: "active" as const, label: "Active" },
    { key: "completed" as const, label: "Completed" },
  ];

  return (
    <>
      {pageError && (
        <p role="alert" style={{ color: "#dc303a", marginBottom: 12, fontSize: 13 }}>{pageError}</p>
      )}

      {loading ? (
        <p className={styles.empty}>Loading...</p>
      ) : workspaces.length === 0 ? (
        <p className={styles.empty}>An active Institute membership is required.</p>
      ) : (
        <>
          <div className={styles.pageHeading}>
            <div>
              <h1>Batches</h1>
              <p>Organize course cohorts and assign teachers.</p>
            </div>
            <div className={styles.headingActions}>
              {workspaces.length > 1 && (
                <select value={organizationId} onChange={(e) => { setBatches([]); setCourses([]); setTeachers([]); setStudents([]); setBatchesLoading(true); setOrganizationId(e.target.value); }}
                  style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px", fontSize: 13 }}>
                  {workspaces.map((w) => <option key={w.organization_id} value={w.organization_id}>{w.organization_name}</option>)}
                </select>
              )}
              {role === "institute_admin" && (
                <button className={styles.primaryButton} onClick={openCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  Create batch
                </button>
              )}
            </div>
          </div>

          <div className={styles.panel}>
            {/* Tabs */}
            <div style={{ display: "flex", borderBottom: "1px solid #e4ebf4", marginBottom: 16 }}>
              {tabs.map((t) => (
                <button key={t.key} onClick={() => setTabStatus(t.key)} style={{
                  padding: "10px 18px", fontSize: 13, fontWeight: 600, background: "none", border: "none",
                  borderBottom: tabStatus === t.key ? "2px solid #1D4ED8" : "2px solid transparent",
                  color: tabStatus === t.key ? "#1D4ED8" : "#6b7f9a", cursor: "pointer", marginBottom: -1,
                }}>
                  {t.label}
                </button>
              ))}
            </div>

            {/* Filters */}
            <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} aria-hidden="true">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by batch name"
                  style={{ width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px 9px 38px", fontSize: 13, background: "#fbfcff", boxSizing: "border-box" }} />
              </div>
              {courseOptions.length > 0 && (
                <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}
                  style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 36px 9px 12px", fontSize: 13, background: "#fbfcff", minWidth: 160, appearance: "none", backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7f9a' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 10px center" }}>
                  <option value="all">All courses</option>
                  {courseOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                </select>
              )}
            </div>

            {/* Table */}
            {batchesLoading ? (
              <p className={styles.empty}>Loading batches...</p>
            ) : (
              <>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Batch</th>
                        <th>Course</th>
                        <th>Assigned teacher</th>
                        <th style={{ textAlign: "center" }}>Students</th>
                        <th>Start date</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={7} className={styles.empty} style={{ padding: "24px 12px" }}>
                          {batches.length === 0 ? (role === "teacher" ? "No batches assigned to you yet." : "No batches yet. Create a batch to get started.") : "No batches match your filters."}
                        </td></tr>
                      ) : (
                        filtered.map((batch) => {
                          const firstTeacher = batch.teachers[0];
                          return (
                            <Fragment key={batch.id}>
                              <tr>
                                <td>
                                  <button
                                    onClick={() => {
                                      if (role === "teacher") {
                                        setStudentsExpanded(studentsExpanded === batch.id ? null : batch.id);
                                      } else {
                                        setExpandedBatch(expandedBatch === batch.id ? null : batch.id);
                                      }
                                    }}
                                    style={{ background: "none", border: "none", cursor: "pointer", color: "#1D4ED8", fontWeight: 700, fontSize: 13, padding: 0, display: "flex", alignItems: "center", gap: 6 }}
                                  >
                                    {batch.name}
                                    {role === "teacher" && (
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transition: "transform 0.15s", transform: studentsExpanded === batch.id ? "rotate(180deg)" : "none", color: "#7aabf9" }} aria-hidden="true">
                                        <polyline points="6 9 12 15 18 9" />
                                      </svg>
                                    )}
                                  </button>
                                </td>
                                <td style={{ fontSize: 12 }}>{batch.course_title}</td>
                                <td>
                                  {firstTeacher ? (
                                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                      <span className={styles.avatar} style={{ background: avatarBackground(firstTeacher.full_name), color: "#1762ab", width: 30, height: 30, fontSize: 10 }}>
                                        {initials(firstTeacher.full_name)}
                                      </span>
                                      <span style={{ fontSize: 13 }}>{firstTeacher.full_name}</span>
                                    </div>
                                  ) : (
                                    <span style={{ color: "#ac6b00", fontSize: 12 }}>Unassigned</span>
                                  )}
                                </td>
                                <td style={{ textAlign: "center", fontWeight: 600 }}>{batch.students.length}</td>
                                <td style={{ fontSize: 12 }}>{formatDate(batch.start_date)}</td>
                                <td>{statusBadge(batch)}</td>
                                <td style={{ textAlign: "right", position: "relative" }}>
                                  <button
                                    onClick={() => setOpenMenu(openMenu === batch.id ? null : batch.id)}
                                    disabled={busy}
                                    style={{ background: "none", border: "1px solid #d4e0ef", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 15, color: "#6b7f9a", letterSpacing: 1 }}
                                    aria-label="Actions"
                                  >
                                    ···
                                  </button>
                                  {openMenu === batch.id && (
                                    <div style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", background: "white", border: "1px solid #d4e0ef", borderRadius: 8, boxShadow: "0 4px 16px #1d427122", zIndex: 20, minWidth: 160, overflow: "hidden" }}>
                                      {role === "institute_admin" && (
                                        <button onClick={() => openEdit(batch)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#15233c" }}>
                                          Edit batch
                                        </button>
                                      )}
                                      {role === "teacher" && (
                                        <button
                                          onClick={() => { setStudentsExpanded(studentsExpanded === batch.id ? null : batch.id); setOpenMenu(null); }}
                                          style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#15233c" }}
                                        >
                                          {studentsExpanded === batch.id ? "Hide students" : "View students"}
                                        </button>
                                      )}
                                      <button
                                        onClick={() => { setExpandedBatch(expandedBatch === batch.id ? null : batch.id); setOpenMenu(null); }}
                                        style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#15233c" }}
                                      >
                                        {role === "teacher"
                                          ? (expandedBatch === batch.id ? "Hide content" : "Manage content")
                                          : (expandedBatch === batch.id ? "Hide details" : "View details")}
                                      </button>
                                      {role === "institute_admin" && (
                                        <button onClick={() => { setOpenMenu(null); setConfirmDelete(batch); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#dc303a" }}>
                                          Delete batch
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>

                              {/* Students panel (teacher click on batch name) */}
                              {studentsExpanded === batch.id && (
                                <tr key={`${batch.id}-students`}>
                                  <td colSpan={7} style={{ background: "#f4f8ff", padding: "20px 24px", borderBottom: "1px solid #e4ebf4" }}>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                          <circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3" /><circle cx="17" cy="10" r="2" /><path d="M21 20v-2a4 4 0 0 0-3-3.87" />
                                        </svg>
                                        <span style={{ fontSize: 14, fontWeight: 700, color: "#0f1f3d" }}>Enrolled students</span>
                                        <span style={{ fontSize: 12, fontWeight: 500, color: "#3b82f6", background: "#dbeafe", padding: "2px 9px", borderRadius: 10 }}>
                                          {batch.students.length}
                                        </span>
                                      </div>
                                    </div>
                                    {batch.students.length === 0 ? (
                                      <p style={{ fontSize: 13, color: "#8fa5be", margin: 0 }}>No students enrolled in this batch yet.</p>
                                    ) : (
                                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 10 }}>
                                        {batch.students.map((s) => (
                                          <div key={s.membership_id} style={{ display: "flex", alignItems: "center", gap: 12, background: "white", border: "1px solid #dce8fb", borderRadius: 10, padding: "12px 14px" }}>
                                            <span
                                              className={styles.avatar}
                                              style={{ background: avatarBackground(s.full_name), color: "#1762ab", width: 38, height: 38, fontSize: 13, flexShrink: 0 }}
                                            >
                                              {initials(s.full_name)}
                                            </span>
                                            <div style={{ minWidth: 0 }}>
                                              <div style={{ fontSize: 13, fontWeight: 600, color: "#15233c", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                {s.full_name}
                                              </div>
                                              <div style={{ fontSize: 11, color: "#6b7f9a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                {s.email}
                                              </div>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}

                              {/* Expanded batch details */}
                              {expandedBatch === batch.id && (
                                <tr key={`${batch.id}-details`}>
                                  <td colSpan={7} style={{ background: "#FFFFFF", padding: "16px 20px", borderBottom: "1px solid #e4ebf4" }}>
                                    {role === "institute_admin" && (
                                      <>
                                        <InstituteCompletionSettings
                                          key={`completion:${organizationId}:${batch.id}`}
                                          organizationId={organizationId}
                                          batchId={batch.id}
                                        />
                                        <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid #e4ebf4" }}>
                                          <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Enroll a student</h4>
                                          {!batch.enrollment_open ? (
                                            <p style={{ fontSize: 12, color: "#ac6b00" }}>Enrollment is currently closed for this batch.</p>
                                          ) : (
                                            <form style={{ display: "flex", gap: 10, alignItems: "flex-end" }}
                                              onSubmit={(e) => { e.preventDefault(); void enrollStudent(batch.id); }}>
                                              <select value={selectedStudents[batch.id] ?? ""} onChange={(e) => setSelectedStudents((s) => ({ ...s, [batch.id]: e.target.value }))}
                                                disabled={busy}
                                                style={{ flex: 1, border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px", fontSize: 13, background: "#fbfcff" }}>
                                                <option value="">Select a student</option>
                                                {students.filter((s) => !batch.students.some((en) => en.membership_id === s.membership_id))
                                                  .map((s) => <option key={s.membership_id} value={s.membership_id}>{s.full_name} ({s.email})</option>)}
                                              </select>
                                              <button type="submit" disabled={busy || !selectedStudents[batch.id]} className={styles.primaryButton} style={{ whiteSpace: "nowrap" }}>
                                                Enroll
                                              </button>
                                            </form>
                                          )}
                                        </div>
                                        {batch.students.length > 0 && (
                                          <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid #e4ebf4" }}>
                                            <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Enrolled students ({batch.students.length})</h4>
                                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                              {batch.students.map((s) => (
                                                <span key={s.membership_id} style={{ display: "flex", alignItems: "center", gap: 6, background: "white", border: "1px solid #d4e0ef", borderRadius: 20, padding: "4px 10px", fontSize: 12 }}>
                                                  <span className={styles.avatar} style={{ background: avatarBackground(s.full_name), color: "#1762ab", width: 22, height: 22, fontSize: 9 }}>{initials(s.full_name)}</span>
                                                  {s.full_name}
                                                </span>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </>
                                    )}
                                    {role === "teacher" && (
                                      <>
                                        <InstituteAnnouncementPanel key={`announcements:${organizationId}:${batch.id}`} organizationId={organizationId} batchId={batch.id} role="teacher" />
                                        <InstituteChapterManager key={`chapters:${organizationId}:${batch.id}`} organizationId={organizationId} batchId={batch.id} />
                                        <InstituteAssignments key={`assignments:${organizationId}:${batch.id}`} organizationId={organizationId} batchId={batch.id} />
                                        <InstituteQuizzes key={`quizzes:${organizationId}:${batch.id}`} organizationId={organizationId} batchId={batch.id} />
                                      </>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filtered.length > 0 && (
                  <p style={{ marginTop: 14, fontSize: 12, color: "#6b7f9a" }}>Showing {filtered.length} batch{filtered.length === 1 ? "" : "es"}</p>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Confirm edit dialog */}
      {confirmEdit && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 420, boxShadow: "0 8px 40px #1d427144" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16 }}>
              <span style={{ width: 44, height: 44, borderRadius: 10, background: "#fffbeb", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
              </span>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>Edit batch?</h3>
                <p style={{ fontSize: 13, color: "#6b7f9a" }}>You&apos;re about to edit <strong style={{ color: "#15233c" }}>{confirmEdit.name}</strong>.</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setConfirmEdit(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
              <button onClick={() => confirmAndEdit(confirmEdit)} style={{ flex: 2, padding: "10px 0", borderRadius: 8, border: "none", background: "#1D4ED8", color: "white", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Yes, edit batch</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm delete dialog */}
      {confirmDelete && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 420, boxShadow: "0 8px 40px #1d427144" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16 }}>
              <span style={{ width: 44, height: 44, borderRadius: 10, background: "#fff0f0", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#dc303a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
                </svg>
              </span>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>Delete batch?</h3>
                <p style={{ fontSize: 13, color: "#6b7f9a" }}>This will permanently delete <strong style={{ color: "#15233c" }}>{confirmDelete.name}</strong> and remove all enrollments. This cannot be undone.</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setConfirmDelete(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
              <button
                onClick={() => void deleteBatch(confirmDelete)}
                disabled={busy}
                style={{ flex: 2, padding: "10px 0", borderRadius: 8, border: "none", background: "#dc303a", color: "white", fontWeight: 600, fontSize: 13, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}
              >
                Yes, delete batch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit batch modal */}
      {showModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div ref={modalRef} style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 540, boxShadow: "0 8px 40px #1d427144", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <h2 style={{ fontSize: 20, fontWeight: 750, letterSpacing: -0.5 }}>{editingId ? "Edit batch" : "Create batch"}</h2>
              <button onClick={() => setShowModal(false)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#6b7f9a" }} aria-label="Close">×</button>
            </div>
            {formError && <p role="alert" style={{ color: "#dc303a", fontSize: 13, marginBottom: 14, background: "#fff0f0", border: "1px solid #ffd4d4", borderRadius: 7, padding: "10px 12px" }}>{formError}</p>}
            {formSuccess && <p role="status" style={{ color: "#078349", fontSize: 13, marginBottom: 14, background: "#f0fff5", border: "1px solid #c3f0d4", borderRadius: 7, padding: "10px 12px" }}>{formSuccess}</p>}
            <form onSubmit={(e) => void saveBatch(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Batch name <span style={{ color: "#dc303a" }}>*</span>
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required maxLength={160} disabled={busy} style={inputStyle} />
              </label>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Course <span style={{ color: "#dc303a" }}>*</span>
                <select value={draft.courseId} onChange={(e) => setDraft({ ...draft, courseId: e.target.value })} required disabled={busy || courses.length === 0} style={inputStyle}>
                  <option value="">Select a course</option>
                  {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                {courses.length === 0 && <span style={{ fontSize: 11, color: "#ac6b00" }}>Create a course before creating a batch.</span>}
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                  Start date <span style={{ color: "#dc303a" }}>*</span>
                  <input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} required disabled={busy} style={inputStyle} />
                </label>
                <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                  End date <span style={{ color: "#dc303a" }}>*</span>
                  <input type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} required disabled={busy} style={inputStyle} />
                </label>
              </div>
              <label style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13, border: "1px solid #d4e0ef", borderRadius: 8, padding: "12px 14px", cursor: "pointer" }}>
                <input type="checkbox" checked={draft.enrollmentOpen} onChange={(e) => setDraft({ ...draft, enrollmentOpen: e.target.checked })} disabled={busy} style={{ marginTop: 1 }} />
                <span>
                  <span style={{ fontWeight: 600, display: "block" }}>Open for enrollment</span>
                  <span style={{ color: "#6b7f9a", fontSize: 12 }}>Students can self-enroll while this is enabled.</span>
                </span>
              </label>
              {teachers.length > 0 && (
                <fieldset disabled={busy} style={{ border: "1px solid #d4e0ef", borderRadius: 8, padding: "12px 14px" }}>
                  <legend style={{ fontSize: 13, fontWeight: 600, color: "#31425e", paddingInline: 4 }}>Assign teachers</legend>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                    {teachers.map((t) => (
                      <label key={t.membership_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
                        <input type="checkbox" checked={draft.teacherMembershipIds.includes(t.membership_id)} onChange={() => toggleTeacher(t.membership_id)} />
                        <span>
                          <span style={{ display: "block", fontWeight: 500 }}>{t.full_name}</span>
                          <span style={{ display: "block", fontSize: 11, color: "#6b7f9a" }}>{t.email}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button type="button" onClick={() => setShowModal(false)} style={{ flex: 1, padding: "11px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={busy || courses.length === 0} className={styles.primaryButton} style={{ flex: 2, opacity: busy ? 0.6 : 1 }}>
                  {busy ? "Saving..." : editingId ? "Save changes" : "Create batch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
