"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = { organization_id: string; organization_name: string; organization_type: string; role: string };
type Teacher = { membership_id: string; full_name: string; email: string };
type Course = {
  id: string;
  title: string;
  description: string;
  prerequisites: string;
  completion_requirements: string;
  status: "draft" | "published";
  total_batches_count?: number;
  active_batches_count?: number;
  teachers?: Teacher[];
};

const cardColors = ["#dff0ff", "#dbf6e5", "#fff0c3", "#ebe6ff", "#fce4ec", "#fce8d6"];
const cardTextColors = ["#0076f6", "#078349", "#ac6b00", "#6251ec", "#c2185b", "#c05000"];
function cardColor(title: string) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return cardColors[h % cardColors.length];
}
function cardText(title: string) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return cardTextColors[h % cardTextColors.length];
}

async function request<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { credentials: "include", cache: "no-store" });
  const data = await r.json();
  if (!r.ok) throw new Error((data as { message?: string }).message ?? "Request failed");
  return data as T;
}

export default function AdminCourseCatalogPage() {
  const [organizationId, setOrganizationId] = useState("");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [pageError, setPageError] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    request<{ memberships: Workspace[] }>("/me")
      .then((d) => {
        if (!active) return;
        const admins = Array.from(
          new Map(
            d.memberships
              .filter((m) => m.organization_type === "institute" && m.role === "institute_admin")
              .map((m) => [m.organization_id, m]),
          ).values(),
        );
        setWorkspaces(admins);
        setOrganizationId(admins[0]?.organization_id ?? "");
      })
      .catch((e: unknown) => { if (active) setPageError(e instanceof Error ? e.message : "Could not load"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!organizationId) { setCourses([]); return; }
    let active = true;
    request<{ courses: Course[] }>(`/institute-courses/${organizationId}`)
      .then((d) => { if (active) setCourses(d.courses.filter((c) => c.status === "published")); })
      .catch((e: unknown) => { if (active) setPageError(e instanceof Error ? e.message : "Could not load courses"); });
    return () => { active = false; };
  }, [organizationId]);

  const filtered = courses.filter((c) =>
    !search.trim() || c.title.toLowerCase().includes(search.trim().toLowerCase()) ||
    c.description.toLowerCase().includes(search.trim().toLowerCase()),
  );

  if (loading) return <p className={styles.empty}>Loading...</p>;
  if (workspaces.length === 0) return <p className={styles.empty}>An active Institute Admin membership is required.</p>;

  return (
    <>
      {pageError && <p role="alert" style={{ color: "#dc303a", marginBottom: 12, fontSize: 13 }}>{pageError}</p>}

      <div className={styles.pageHeading}>
        <div>
          <h1>Course catalog</h1>
          <p>All published courses available in this institute.</p>
        </div>
        <div className={styles.headingActions}>
          {workspaces.length > 1 && (
            <select value={organizationId} onChange={(e) => { setCourses([]); setOrganizationId(e.target.value); }}
              style={{ border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px", fontSize: 13 }}>
              {workspaces.map((w) => <option key={w.organization_id} value={w.organization_id}>{w.organization_name}</option>)}
            </select>
          )}
        </div>
      </div>

      <div className={styles.panel}>
        {/* Search bar */}
        <div style={{ marginBottom: 20, position: "relative" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7f9a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses by title or description"
            style={{ width: "100%", border: "1px solid #c9d5e7", borderRadius: 8, padding: "9px 12px 9px 38px", fontSize: 13, background: "#fbfcff", boxSizing: "border-box" }} />
        </div>

        {filtered.length === 0 ? (
          <p className={styles.empty}>
            {courses.length === 0 ? "No published courses yet. Publish a course from the Courses section." : "No courses match your search."}
          </p>
        ) : (
          <>
            <p style={{ fontSize: 12, color: "#6b7f9a", marginBottom: 16 }}>{filtered.length} published course{filtered.length === 1 ? "" : "s"}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
              {filtered.map((course) => (
                <div key={course.id} style={{ border: "1.5px solid #e0eaf5", borderRadius: 14, overflow: "hidden", background: "#fff", display: "flex", flexDirection: "column" }}>
                  {/* Card header */}
                  <div style={{ background: cardColor(course.title), padding: "20px 20px 16px", display: "flex", alignItems: "center", gap: 14 }}>
                    <span style={{ width: 48, height: 48, borderRadius: 12, background: "white", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 2px 8px #0001" }}>
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={cardText(course.title)} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                      </svg>
                    </span>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15, color: "#0a1628", lineHeight: 1.3 }}>{course.title}</div>
                      <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 11, background: "white", color: "#526882", borderRadius: 20, padding: "2px 10px", fontWeight: 600 }}>
                          {course.total_batches_count ?? 0} batch{(course.total_batches_count ?? 0) === 1 ? "" : "es"}
                        </span>
                        {(course.active_batches_count ?? 0) > 0 && (
                          <span style={{ fontSize: 11, background: "#d1fae5", color: "#065f46", borderRadius: 20, padding: "2px 10px", fontWeight: 600 }}>
                            {course.active_batches_count} active
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card body */}
                  <div style={{ padding: "16px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
                    {course.description ? (
                      <p style={{ fontSize: 13, color: "#526882", lineHeight: 1.5, margin: 0 }}>
                        {expandedId === course.id ? course.description : course.description.length > 120 ? course.description.slice(0, 120) + "…" : course.description}
                        {course.description.length > 120 && (
                          <button onClick={() => setExpandedId(expandedId === course.id ? null : course.id)}
                            style={{ background: "none", border: "none", color: "#1D4ED8", cursor: "pointer", fontSize: 12, fontWeight: 600, padding: "0 4px" }}>
                            {expandedId === course.id ? "less" : "more"}
                          </button>
                        )}
                      </p>
                    ) : (
                      <p style={{ fontSize: 13, color: "#b0bcc8", fontStyle: "italic", margin: 0 }}>No description provided.</p>
                    )}

                    {course.prerequisites && (
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#8898ac", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>Prerequisites</div>
                        <p style={{ fontSize: 12, color: "#526882", margin: 0, lineHeight: 1.5 }}>{course.prerequisites}</p>
                      </div>
                    )}

                    {course.completion_requirements && (
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#8898ac", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>Completion requirements</div>
                        <p style={{ fontSize: 12, color: "#526882", margin: 0, lineHeight: 1.5 }}>{course.completion_requirements}</p>
                      </div>
                    )}

                    {/* Teachers */}
                    {(course.teachers ?? []).length > 0 && (
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#8898ac", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Teachers</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {(course.teachers ?? []).map((t) => (
                            <span key={t.membership_id} style={{ fontSize: 12, background: "#f0f5ff", color: "#2d5be3", borderRadius: 20, padding: "3px 10px", fontWeight: 500, border: "1px solid #dce8ff" }}>
                              {t.full_name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {(course.teachers ?? []).length === 0 && (
                      <span style={{ fontSize: 12, color: "#ac6b00", fontStyle: "italic" }}>No teacher assigned</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
