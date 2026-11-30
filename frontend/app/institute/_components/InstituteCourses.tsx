"use client";

import { useEffect, useState, useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { InstituteRole } from "./InstituteWorkspace";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Teacher = {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
};

type Course = {
  id: string;
  organization_id: string;
  title: string;
  description: string;
  prerequisites: string;
  completion_requirements: string;
  status: "draft" | "published";
  total_batches_count?: number;
  active_batches_count?: number;
  teachers?: Teacher[];
  batches?: CourseBatch[];
};

type CourseBatch = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  enrollment_open: boolean;
  enrolled: boolean;
};

type ContentBatch = {
  batch_id: string;
  batch_name: string;
  start_date: string;
  end_date: string;
  total_chapters: number;
  published_chapters: number;
  total_materials: number;
  chapters: { id: string; title: string; status: string; position: number; material_count: number }[];
};

type Draft = {
  title: string;
  description: string;
  prerequisites: string;
  completionRequirements: string;
  teacherMembershipIds: string[];
};

const emptyDraft: Draft = { title: "", description: "", prerequisites: "", completionRequirements: "", teacherMembershipIds: [] };

const bookColors = ["#dff0ff", "#dbf6e5", "#fff0c3", "#ebe6ff", "#fce4ec"];
function bookColor(title: string) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return bookColors[h % bookColors.length];
}

const bookTextColors = ["#0076f6", "#078349", "#ac6b00", "#6251ec", "#c2185b"];
function bookTextColor(title: string) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return bookTextColors[h % bookTextColors.length];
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

function err(e: unknown) {
  return e instanceof Error ? e.message : "Could not complete the request";
}

export default function InstituteCourses({ role }: { role: Extract<InstituteRole, "institute_admin" | "student"> }) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState("");

  // teacher options (admin only)
  const [availableTeachers, setAvailableTeachers] = useState<Teacher[]>([]);

  // filters
  const [search, setSearch] = useState("");
  const [tabStatus, setTabStatus] = useState<"all" | "published" | "draft">("all");

  // create/edit modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // confirm dialogs
  const [confirmEdit, setConfirmEdit] = useState<Course | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Course | null>(null);

  // content review (admin only)
  const [contentReviewCourse, setContentReviewCourse] = useState<string | null>(null);
  const [contentBatches, setContentBatches] = useState<ContentBatch[]>([]);
  const [contentLoading, setContentLoading] = useState(false);
  const [expandedBatch, setExpandedBatch] = useState<string | null>(null);

  // expanded batch enrollment (student view)
  const [expandedCourse, setExpandedCourse] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const publishIntentRef = useRef(false);

  useEffect(() => {
    let active = true;
    request<{ memberships: Workspace[] }>("/me")
      .then((data) => {
        if (!active) return;
        const memberships = data.memberships.filter(
          (m) => m.organization_type === "institute" && m.role === role,
        );
        const unique = Array.from(new Map(memberships.map((m) => [m.organization_id, m])).values());
        setWorkspaces(unique);
        setCoursesLoading(Boolean(unique[0]?.organization_id));
        setOrganizationId(unique[0]?.organization_id ?? "");
      })
      .catch((e: unknown) => { if (active) setPageError(err(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role]);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    request<{ courses: Course[] }>(
      role === "student"
        ? `/institute-enrollments/${organizationId}/catalog`
        : `/institute-courses/${organizationId}`,
    )
      .then((data) => { if (active) setCourses(data.courses); })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof Error && e.message === "Please sign in") { router.replace("/login"); return; }
        setPageError(err(e));
      })
      .finally(() => { if (active) setCoursesLoading(false); });
    return () => { active = false; };
  }, [organizationId, role, router]);

  useEffect(() => {
    if (!organizationId || role !== "institute_admin") return;
    let active = true;
    request<{ teachers: Teacher[] }>(`/institute-courses/${organizationId}/teacher-options`)
      .then((data) => { if (active) setAvailableTeachers(data.teachers); })
      .catch(() => {})
    return () => { active = false; };
  }, [organizationId, role]);

  useEffect(() => {
    if (!showModal) return;
    function handleClick(e: MouseEvent) {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) setShowModal(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showModal]);

  async function refreshCourses() {
    const data = await request<{ courses: Course[] }>(
      role === "student" ? `/institute-enrollments/${organizationId}/catalog` : `/institute-courses/${organizationId}`,
    );
    setCourses(data.courses);
  }

  function openCreate() {
    setEditingId(""); setDraft({ ...emptyDraft }); setFormError(""); setFormSuccess(""); setShowModal(true);
  }

  function openEdit(course: Course) {
    setOpenMenu(null);
    setConfirmEdit(course);
  }

  function confirmAndEdit(course: Course) {
    setConfirmEdit(null);
    setEditingId(course.id);
    setDraft({
      title: course.title,
      description: course.description,
      prerequisites: course.prerequisites,
      completionRequirements: course.completion_requirements,
      teacherMembershipIds: (course.teachers ?? []).map((t) => t.membership_id),
    });
    setFormError(""); setFormSuccess(""); setShowModal(true);
  }

  async function deleteCourse(course: Course) {
    setConfirmDelete(null);
    if (busy || !organizationId) return;
    setBusy(true); setPageError("");
    try {
      await request(`/institute-courses/${organizationId}/${course.id}`, { method: "DELETE" });
      await refreshCourses();
    } catch (e: unknown) { setPageError(err(e)); }
    finally { setBusy(false); }
  }

  async function saveCourse(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !organizationId) return;
    const publishNow = publishIntentRef.current;
    publishIntentRef.current = false;
    setBusy(true); setFormError(""); setFormSuccess("");
    try {
      if (editingId) {
        await request(`/institute-courses/${organizationId}/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: draft.title,
            description: draft.description,
            prerequisites: draft.prerequisites,
            completionRequirements: draft.completionRequirements,
            teacherMembershipIds: draft.teacherMembershipIds,
          }),
        });
        setFormSuccess("Course updated.");
      } else {
        const status = publishNow ? "published" : "draft";
        await request(`/institute-courses/${organizationId}`, {
          method: "POST",
          body: JSON.stringify({ ...draft, status }),
        });
        setFormSuccess(publishNow ? "Course created and published." : "Course saved as draft.");
      }
      await refreshCourses();
    } catch (e: unknown) {
      setFormError(err(e));
    } finally {
      setBusy(false);
    }
  }

  async function openContentReview(course: Course) {
    setOpenMenu(null);
    if (contentReviewCourse === course.id) { setContentReviewCourse(null); return; }
    setContentReviewCourse(course.id);
    setContentBatches([]);
    setExpandedBatch(null);
    setContentLoading(true);
    try {
      const data = await request<{ batches: ContentBatch[] }>(`/institute-courses/${organizationId}/${course.id}/content-review`);
      setContentBatches(data.batches);
    } catch (e: unknown) { setPageError(err(e)); setContentReviewCourse(null); }
    finally { setContentLoading(false); }
  }

  async function publishCourse(course: Course) {
    setBusy(true); setOpenMenu(null); setPageError("");
    try {
      await request(`/institute-courses/${organizationId}/${course.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) });
      await refreshCourses();
    } catch (e: unknown) { setPageError(err(e)); }
    finally { setBusy(false); }
  }

  async function enrollInBatch(batchId: string, courseTitle: string) {
    if (busy || !organizationId) return;
    setBusy(true); setPageError("");
    try {
      await request(`/institute-enrollments/${organizationId}/${batchId}/enrollments`, { method: "POST", body: JSON.stringify({}) });
      setPageError(`Enrolled in "${courseTitle}".`);
      await refreshCourses();
    } catch (e: unknown) { setPageError(err(e)); }
    finally { setBusy(false); }
  }

  function toggleTeacher(id: string) {
    setDraft((d) => ({
      ...d,
      teacherMembershipIds: d.teacherMembershipIds.includes(id)
        ? d.teacherMembershipIds.filter((x) => x !== id)
        : [...d.teacherMembershipIds, id],
    }));
  }

  const filtered = courses.filter((c) => {
    if (tabStatus !== "all" && c.status !== tabStatus) return false;
    if (search.trim() && !c.title.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const inputStyle: React.CSSProperties = {
    width: "100%", border: "1px solid #c9d5e7", borderRadius: 8,
    padding: "10px 14px", fontSize: 13, color: "#15233c", background: "#fbfcff", marginTop: 6,
  };

  const tabs = [
    { key: "all" as const, label: "All courses" },
    { key: "published" as const, label: "Published" },
    { key: "draft" as const, label: "Draft" },
  ];

  const adminColSpan = role === "institute_admin" ? 6 : 3;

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
              <h1>Courses</h1>
              <p>Manage your institute&apos;s course catalog.</p>
            </div>
            <div className={styles.headingActions}>
              {workspaces.length > 1 && (
                <select
                  value={organizationId}
                  onChange={(e) => { setCourses([]); setCoursesLoading(true); setOrganizationId(e.target.value); }}
                  style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px", fontSize: 13 }}
                >
                  {workspaces.map((w) => <option key={w.organization_id} value={w.organization_id}>{w.organization_name}</option>)}
                </select>
              )}
              {role === "institute_admin" && (
                <button className={styles.primaryButton} onClick={openCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  Create course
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

            {/* Search */}
            <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
              <div style={{ flex: 1, position: "relative" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} aria-hidden="true">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses"
                  style={{ width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px 9px 38px", fontSize: 13, background: "#fbfcff", boxSizing: "border-box" }} />
              </div>
            </div>

            {/* Table */}
            {coursesLoading ? (
              <p className={styles.empty}>Loading courses...</p>
            ) : (
              <>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Course</th>
                        {role === "institute_admin" && <th style={{ textAlign: "center" }}>Total batches</th>}
                        {role === "institute_admin" && <th style={{ textAlign: "center" }}>Active batches</th>}
                        {role === "institute_admin" && <th>Teachers</th>}
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={adminColSpan} className={styles.empty} style={{ padding: "24px 12px" }}>
                          {courses.length === 0 ? "No courses yet. Create a course draft to get started." : "No courses match your search."}
                        </td></tr>
                      ) : (
                        filtered.map((course) => (
                          <>
                            <tr key={course.id}>
                              <td>
                                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                  <span style={{ width: 40, height: 40, borderRadius: 10, background: bookColor(course.title), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={bookTextColor(course.title)} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                                      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                                    </svg>
                                  </span>
                                  <div>
                                    <div style={{ fontWeight: 700, fontSize: 13 }}>{course.title}</div>
                                    {course.description && (
                                      <div style={{ fontSize: 11, color: "#6b7f9a", marginTop: 2, maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        {course.description}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              {role === "institute_admin" && <td style={{ textAlign: "center", fontWeight: 600 }}>{course.total_batches_count ?? 0}</td>}
                              {role === "institute_admin" && <td style={{ textAlign: "center", fontWeight: 600 }}>{course.active_batches_count ?? 0}</td>}
                              {role === "institute_admin" && (
                                <td>
                                  {(course.teachers ?? []).length === 0 ? (
                                    <span style={{ color: "#ac6b00", fontSize: 12 }}>Unassigned</span>
                                  ) : (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                      {(course.teachers ?? []).slice(0, 2).map((t) => (
                                        <span key={t.membership_id} style={{ fontSize: 11, background: "#dff0ff", color: "#1D4ED8", borderRadius: 20, padding: "2px 8px", fontWeight: 500 }}>
                                          {t.full_name.split(" ")[0]}
                                        </span>
                                      ))}
                                      {(course.teachers ?? []).length > 2 && (
                                        <span style={{ fontSize: 11, color: "#6b7f9a" }}>+{(course.teachers ?? []).length - 2}</span>
                                      )}
                                    </div>
                                  )}
                                </td>
                              )}
                              <td>
                                <span className={`${styles.badge} ${course.status === "published" ? styles.green : styles.gray}`}>
                                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", display: "inline-block", marginRight: 5 }} />
                                  {course.status === "published" ? "Published" : "Draft"}
                                </span>
                              </td>
                              <td style={{ textAlign: "right", position: "relative" }}>
                                {role === "institute_admin" ? (
                                  <>
                                    <button
                                      onClick={() => setOpenMenu(openMenu === course.id ? null : course.id)}
                                      disabled={busy}
                                      style={{ background: "none", border: "1px solid #d4e0ef", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 15, color: "#6b7f9a", letterSpacing: 1 }}
                                      aria-label="Actions"
                                    >
                                      ···
                                    </button>
                                    {openMenu === course.id && (
                                      <div style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", background: "white", border: "1px solid #d4e0ef", borderRadius: 8, boxShadow: "0 4px 16px #1d427122", zIndex: 20, minWidth: 170, overflow: "hidden" }}>
                                        <button onClick={() => openEdit(course)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#15233c" }}>
                                          Edit
                                        </button>
                                        <button onClick={() => void openContentReview(course)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#1D4ED8" }}>
                                          {contentReviewCourse === course.id ? "Hide content" : "Review content"}
                                        </button>
                                        {course.status === "draft" && (
                                          <button onClick={() => void publishCourse(course)} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#078349" }}>
                                            Publish
                                          </button>
                                        )}
                                        <button onClick={() => { setOpenMenu(null); setConfirmDelete(course); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", fontSize: 13, background: "none", border: "none", cursor: "pointer", color: "#dc303a" }}>
                                          Delete
                                        </button>
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <button
                                    onClick={() => setExpandedCourse(expandedCourse === course.id ? null : course.id)}
                                    className={styles.textButton}
                                    style={{ fontSize: 12 }}
                                  >
                                    {expandedCourse === course.id ? "Hide batches" : "View batches"}
                                  </button>
                                )}
                              </td>
                            </tr>
                            {/* Admin: content review panel */}
                            {role === "institute_admin" && contentReviewCourse === course.id && (
                              <tr key={`${course.id}-content`}>
                                <td colSpan={6} style={{ background: "#FFFFFF", padding: "16px 20px", borderTop: "1px solid #e4ebf4" }}>
                                  <div style={{ fontWeight: 700, fontSize: 13, color: "#0a1628", marginBottom: 12 }}>Content by batch</div>
                                  {contentLoading ? (
                                    <p style={{ fontSize: 12, color: "#6b7f9a" }}>Loading content...</p>
                                  ) : contentBatches.length === 0 ? (
                                    <p style={{ fontSize: 12, color: "#6b7f9a" }}>No batches for this course yet.</p>
                                  ) : (
                                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                      {contentBatches.map((batch) => (
                                        <div key={batch.batch_id} style={{ background: "white", border: "1px solid #d4e0ef", borderRadius: 10, overflow: "hidden" }}>
                                          <button onClick={() => setExpandedBatch(expandedBatch === batch.batch_id ? null : batch.batch_id)}
                                            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
                                            <div>
                                              <div style={{ fontWeight: 600, fontSize: 13, color: "#15233c" }}>{batch.batch_name}</div>
                                              <div style={{ fontSize: 11, color: "#6b7f9a", marginTop: 2 }}>
                                                {batch.start_date.slice(0, 10)} — {batch.end_date.slice(0, 10)}
                                              </div>
                                            </div>
                                            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                              <span style={{ fontSize: 11, background: "#dff0ff", color: "#0076f6", borderRadius: 20, padding: "2px 10px", fontWeight: 600 }}>
                                                {batch.total_chapters} chapter{batch.total_chapters === 1 ? "" : "s"}
                                              </span>
                                              <span style={{ fontSize: 11, background: "#dbf6e5", color: "#078349", borderRadius: 20, padding: "2px 10px", fontWeight: 600 }}>
                                                {batch.total_materials} material{batch.total_materials === 1 ? "" : "s"}
                                              </span>
                                              <span style={{ fontSize: 11, color: "#6b7f9a" }}>{expandedBatch === batch.batch_id ? "▲" : "▼"}</span>
                                            </div>
                                          </button>
                                          {expandedBatch === batch.batch_id && (
                                            <div style={{ borderTop: "1px solid #e4ebf4", padding: "10px 16px 14px" }}>
                                              {batch.chapters.length === 0 ? (
                                                <p style={{ fontSize: 12, color: "#6b7f9a", margin: 0 }}>No chapters added yet.</p>
                                              ) : (
                                                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                                  {batch.chapters.map((ch) => (
                                                    <div key={ch.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", background: "#f4f7fb", borderRadius: 6 }}>
                                                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                                        <span style={{ fontSize: 11, fontWeight: 700, color: "#8898ac", width: 20, textAlign: "right" }}>{ch.position + 1}.</span>
                                                        <span style={{ fontSize: 13, color: "#15233c", fontWeight: 500 }}>{ch.title || "(Untitled chapter)"}</span>
                                                        {ch.status === "draft" && (
                                                          <span style={{ fontSize: 11, background: "#fff0c3", color: "#ac6b00", borderRadius: 20, padding: "1px 8px" }}>Draft</span>
                                                        )}
                                                      </div>
                                                      <span style={{ fontSize: 12, color: "#6b7f9a" }}>{ch.material_count} material{ch.material_count === 1 ? "" : "s"}</span>
                                                    </div>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}

                            {/* Student: expanded batch list */}
                            {role === "student" && expandedCourse === course.id && (
                              <tr key={`${course.id}-batches`}>
                                <td colSpan={3} style={{ background: "#FFFFFF", padding: "12px 16px" }}>
                                  {!course.batches?.length ? (
                                    <p style={{ fontSize: 12, color: "#6b7f9a" }}>No batches available for this course.</p>
                                  ) : (
                                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                      {course.batches.map((batch) => (
                                        <div key={batch.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "white", border: "1px solid #d4e0ef", borderRadius: 8, padding: "10px 14px" }}>
                                          <div>
                                            <div style={{ fontWeight: 600, fontSize: 13 }}>{batch.name}</div>
                                            <div style={{ fontSize: 11, color: "#6b7f9a" }}>{batch.start_date.slice(0, 10)} — {batch.end_date.slice(0, 10)}</div>
                                          </div>
                                          {batch.enrolled ? (
                                            <span className={`${styles.badge} ${styles.green}`}>Enrolled</span>
                                          ) : (
                                            <button
                                              onClick={() => void enrollInBatch(batch.id, course.title)}
                                              disabled={busy || !batch.enrollment_open}
                                              className={styles.primaryButton}
                                              style={{ fontSize: 12, minHeight: 32, padding: "6px 14px", opacity: batch.enrollment_open ? 1 : 0.5 }}
                                            >
                                              {batch.enrollment_open ? "Enroll" : "Closed"}
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {filtered.length > 0 && (
                  <p style={{ marginTop: 14, fontSize: 12, color: "#6b7f9a" }}>Showing {filtered.length} course{filtered.length === 1 ? "" : "s"}</p>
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
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>Edit course?</h3>
                <p style={{ fontSize: 13, color: "#6b7f9a" }}>You&apos;re about to edit <strong style={{ color: "#15233c" }}>{confirmEdit.title}</strong>.</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setConfirmEdit(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
              <button onClick={() => confirmAndEdit(confirmEdit)} style={{ flex: 2, padding: "10px 0", borderRadius: 8, border: "none", background: "#1D4ED8", color: "white", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Yes, edit course</button>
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
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#15233c", marginBottom: 2 }}>Delete course?</h3>
                <p style={{ fontSize: 13, color: "#6b7f9a" }}>This will permanently delete <strong style={{ color: "#15233c" }}>{confirmDelete.title}</strong>. This cannot be undone.</p>
              </div>
            </div>
            {confirmDelete.total_batches_count ? (
              <p style={{ fontSize: 12, color: "#dc303a", background: "#fff0f0", border: "1px solid #ffd4d4", borderRadius: 7, padding: "8px 12px", marginBottom: 12 }}>
                This course has {confirmDelete.total_batches_count} batch{confirmDelete.total_batches_count === 1 ? "" : "es"}. Remove all batches before deleting the course.
              </p>
            ) : null}
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setConfirmDelete(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
              <button
                onClick={() => void deleteCourse(confirmDelete)}
                disabled={!!confirmDelete.total_batches_count || busy}
                style={{ flex: 2, padding: "10px 0", borderRadius: 8, border: "none", background: confirmDelete.total_batches_count ? "#f87171" : "#dc303a", color: "white", fontWeight: 600, fontSize: 13, cursor: confirmDelete.total_batches_count ? "not-allowed" : "pointer", opacity: confirmDelete.total_batches_count ? 0.6 : 1 }}
              >
                Yes, delete course
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit modal */}
      {showModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div ref={modalRef} style={{ background: "white", borderRadius: 14, padding: 28, width: "100%", maxWidth: 520, boxShadow: "0 8px 40px #1d427144", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <h2 style={{ fontSize: 20, fontWeight: 750, letterSpacing: -0.5 }}>{editingId ? "Edit course" : "Create course"}</h2>
              <button onClick={() => setShowModal(false)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#6b7f9a" }} aria-label="Close">×</button>
            </div>
            {formError && <p role="alert" style={{ color: "#dc303a", fontSize: 13, marginBottom: 14, background: "#fff0f0", border: "1px solid #ffd4d4", borderRadius: 7, padding: "10px 12px" }}>{formError}</p>}
            {formSuccess && <p role="status" style={{ color: "#078349", fontSize: 13, marginBottom: 14, background: "#f0fff5", border: "1px solid #c3f0d4", borderRadius: 7, padding: "10px 12px" }}>{formSuccess}</p>}
            <form onSubmit={(e) => void saveCourse(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Title <span style={{ color: "#dc303a" }}>*</span>
                <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={160} disabled={busy} style={inputStyle} />
              </label>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Description
                <textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={10000} rows={3} disabled={busy} style={{ ...inputStyle, resize: "vertical" }} />
              </label>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Prerequisites
                <textarea value={draft.prerequisites} onChange={(e) => setDraft({ ...draft, prerequisites: e.target.value })} maxLength={5000} rows={2} disabled={busy} style={{ ...inputStyle, resize: "vertical" }} />
              </label>
              <label style={{ fontSize: 13, fontWeight: 600, color: "#31425e" }}>
                Completion requirements
                <textarea value={draft.completionRequirements} onChange={(e) => setDraft({ ...draft, completionRequirements: e.target.value })} maxLength={5000} rows={2} disabled={busy} style={{ ...inputStyle, resize: "vertical" }} />
              </label>
              {role === "institute_admin" && (
                <fieldset disabled={busy} style={{ border: "1px solid #d4e0ef", borderRadius: 8, padding: "12px 14px" }}>
                  <legend style={{ fontSize: 13, fontWeight: 600, color: "#31425e", paddingInline: 4 }}>Assign teachers</legend>
                  {availableTeachers.length === 0 ? (
                    <p style={{ fontSize: 12, color: "#6b7f9a", margin: 0 }}>No teachers yet. Add teachers from User management first.</p>
                  ) : (
                    <>
                      <p style={{ fontSize: 11, color: "#6b7f9a", marginBottom: 8, marginTop: 2 }}>Teachers assigned here can add chapters and content to this course.</p>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        {availableTeachers.map((t) => (
                          <label key={t.membership_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
                            <input
                              type="checkbox"
                              checked={draft.teacherMembershipIds.includes(t.membership_id)}
                              onChange={() => toggleTeacher(t.membership_id)}
                            />
                            <span>
                              <span style={{ display: "block", fontWeight: 500 }}>{t.full_name}</span>
                              <span style={{ display: "block", fontSize: 11, color: "#6b7f9a" }}>{t.email}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </fieldset>
              )}
              {editingId ? (
                <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                  <button type="button" onClick={() => setShowModal(false)} style={{ flex: 1, padding: "11px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                  <button type="submit" disabled={busy} className={styles.primaryButton} style={{ flex: 2, opacity: busy ? 0.6 : 1 }}>
                    {busy ? "Saving..." : "Save changes"}
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                  <button type="button" onClick={() => setShowModal(false)} style={{ padding: "11px 16px", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                  <button
                    type="submit"
                    disabled={busy}
                    onClick={() => { publishIntentRef.current = false; }}
                    style={{ flex: 1, padding: "11px 0", borderRadius: 8, border: "1px solid #d4e0ef", background: "white", color: "#31425e", fontWeight: 600, fontSize: 13, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}
                  >
                    Save as draft
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    onClick={() => { publishIntentRef.current = true; }}
                    className={styles.primaryButton}
                    style={{ flex: 2, opacity: busy ? 0.6 : 1 }}
                  >
                    {busy ? "Creating..." : "Create course"}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </>
  );
}
