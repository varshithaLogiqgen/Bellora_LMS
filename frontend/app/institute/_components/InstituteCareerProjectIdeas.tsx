"use client";

import { useEffect, useState, useRef } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-career-toolkit`;

type Link = { label: string; url: string; type: string };
type Milestone = { position: number; title: string; description: string };

type Project = {
  id: string;
  slug: string;
  title: string;
  topics: string[];
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  estimated_hours: string;
  description: string;
  problem?: string;
  prerequisites?: string[];
  suggested_tools?: string[];
  milestones?: Milestone[];
  what_you_demonstrate?: string;
  links?: Link[];
  linked_roadmap_slug?: string | null;
  roadmap_title?: string | null;
  my_status?: "saved" | "in_progress" | "completed" | null;
  my_repo_url?: string | null;
  my_demo_url?: string | null;
  my_description?: string | null;
};

const DIFFICULTY_COLORS: Record<string, { bg: string; text: string }> = {
  Beginner:     { bg: "#d6f5e3", text: "#0a7040" },
  Intermediate: { bg: "#DBEAFE", text: "#1D4ED8" },
  Advanced:     { bg: "#fff3cc", text: "#9a5e00" },
};

const STATUS_META: Record<string, { label: string; bg: string; text: string }> = {
  saved:       { label: "Saved",       bg: "#eaeff6", text: "#475f7b" },
  in_progress: { label: "In Progress", bg: "#fff3cc", text: "#9a5e00" },
  completed:   { label: "Completed",   bg: "#d6f5e3", text: "#0a7040" },
};

function TopicChip({ label }: { label: string }) {
  return (
    <span style={{ display: "inline-block", padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #DBEAFE" }}>
      {label}
    </span>
  );
}

function ProgressModal({ project, orgId, onClose, onSaved }: {
  project: Project; orgId: string; onClose: () => void; onSaved: (p: Project) => void;
}) {
  const [status, setStatus]       = useState<string>(project.my_status ?? "saved");
  const [repoUrl, setRepoUrl]     = useState(project.my_repo_url ?? "");
  const [demoUrl, setDemoUrl]     = useState(project.my_demo_url ?? "");
  const [desc, setDesc]           = useState(project.my_description ?? "");
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState("");

  async function save() {
    setSaving(true); setError("");
    try {
      const r = await fetch(`${API}/${orgId}/projects/${project.id}/progress`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, repo_url: repoUrl || null, demo_url: demoUrl || null, student_description: desc || null }),
      });
      const d = await r.json();
      if (!d.success) { setError(d.message); return; }
      onSaved({ ...project, my_status: status as Project["my_status"], my_repo_url: repoUrl || null, my_demo_url: demoUrl || null, my_description: desc || null });
    } catch { setError("Could not save. Please try again."); }
    finally { setSaving(false); }
  }

  const statuses = [
    { key: "saved",       label: "Saved — I want to do this" },
    { key: "in_progress", label: "In Progress — I am working on it" },
    { key: "completed",   label: "Completed — I built this" },
  ];

  return (
    <div
      role="dialog" aria-modal="true"
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,23,42,.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: "#fff", borderRadius: 18, width: "100%", maxWidth: 480, padding: "28px 28px 24px", boxShadow: "0 24px 64px rgba(16,39,74,.18)" }}>
        <h2 style={{ margin: "0 0 20px", fontSize: 17, fontWeight: 700, color: "#0F172A" }}>Update Progress</h2>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".04em" }}>Status</div>
            {statuses.map((s) => (
              <label key={s.key} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, cursor: "pointer", fontSize: 14, color: "#0F172A" }}>
                <input type="radio" name="status" value={s.key} checked={status === s.key} onChange={() => setStatus(s.key)} />
                {s.label}
              </label>
            ))}
          </div>

          {(status === "in_progress" || status === "completed") && (
            <>
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#475569" }}>
                Your repository URL (optional)
                <input
                  type="url" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/you/project"
                  style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", outline: "none" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#475569" }}>
                Demo / deployed URL (optional)
                <input
                  type="url" value={demoUrl} onChange={(e) => setDemoUrl(e.target.value)} placeholder="https://your-project.vercel.app"
                  style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", outline: "none" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, fontWeight: 600, color: "#475569" }}>
                What did you build? (optional)
                <textarea
                  rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Briefly describe what you built and what you learned..."
                  style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", resize: "vertical", outline: "none" }}
                />
              </label>
            </>
          )}
        </div>

        {error && <p style={{ marginTop: 12, color: "#b42336", fontSize: 13 }}>{error}</p>}

        <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid #E2E8F0", background: "#fff", cursor: "pointer", fontSize: 13, color: "#475569" }}>Cancel</button>
          <button onClick={save} disabled={saving} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: "#1D4ED8", color: "#fff", cursor: saving ? "not-allowed" : "pointer", fontSize: 13, fontWeight: 600, opacity: saving ? .7 : 1 }}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ProjectDetailModal({ project, orgId, onClose, onProgressUpdate }: {
  project: Project; orgId: string; onClose: () => void; onProgressUpdate: (p: Project) => void;
}) {
  const [detail, setDetail]           = useState<Project | null>(null);
  const [loading, setLoading]         = useState(true);
  const [showProgress, setShowProgress] = useState(false);

  useEffect(() => {
    fetch(`${API}/${orgId}/projects/${project.id}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.success) setDetail(d.project); })
      .finally(() => setLoading(false));
  }, [project.id, orgId]);

  const p = detail ?? project;
  const statusMeta = p.my_status ? STATUS_META[p.my_status] : null;

  return (
    <>
      <div
        role="dialog" aria-modal="true"
        style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(15,23,42,.4)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "32px 16px", overflowY: "auto" }}
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <div style={{ background: "#fff", borderRadius: 20, width: "100%", maxWidth: 680, boxShadow: "0 24px 64px rgba(16,39,74,.18)", marginBottom: 32 }}>
          {/* Header */}
          <div style={{ padding: "24px 28px 20px", borderBottom: "1px solid #E2E8F0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#0F172A" }}>{p.title}</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {p.topics.map((t) => <TopicChip key={t} label={t} />)}
                  <span style={{ display: "inline-block", padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: DIFFICULTY_COLORS[p.difficulty]?.bg, color: DIFFICULTY_COLORS[p.difficulty]?.text }}>
                    {p.difficulty}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: "#F8F9FB", color: "#475569", border: "1px solid #E2E8F0" }}>
                    🕐 {p.estimated_hours}
                  </span>
                  {statusMeta && (
                    <span style={{ padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: statusMeta.bg, color: statusMeta.text }}>
                      {statusMeta.label}
                    </span>
                  )}
                </div>
              </div>
              <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", fontSize: 20, lineHeight: 1, flexShrink: 0 }} aria-label="Close">✕</button>
            </div>
          </div>

          {loading ? (
            <div style={{ padding: "32px 28px", color: "#6b7f9a", textAlign: "center" }}>Loading…</div>
          ) : (
            <div style={{ padding: "24px 28px", display: "flex", flexDirection: "column", gap: 22 }}>
              <div>
                <h3 style={sectionHead}>The Problem</h3>
                <p style={bodyText}>{p.problem}</p>
              </div>

              {p.prerequisites && p.prerequisites.length > 0 && (
                <div>
                  <h3 style={sectionHead}>Prerequisites</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                    {p.prerequisites.map((pr) => (
                      <span key={pr} style={{ padding: "3px 10px", borderRadius: 20, fontSize: 12, background: "#F8F9FB", color: "#475569", border: "1px solid #E2E8F0" }}>
                        {pr}
                      </span>
                    ))}
                  </div>
                  {p.roadmap_title && (
                    <p style={{ marginTop: 10, fontSize: 13, color: "#1D4ED8" }}>
                      📚 Follow the <strong>{p.roadmap_title}</strong> roadmap to build these skills.
                    </p>
                  )}
                </div>
              )}

              {p.suggested_tools && p.suggested_tools.length > 0 && (
                <div>
                  <h3 style={sectionHead}>Suggested Tools</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                    {p.suggested_tools.map((t) => (
                      <span key={t} style={{ padding: "3px 10px", borderRadius: 20, fontSize: 12, background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #DBEAFE" }}>{t}</span>
                    ))}
                  </div>
                </div>
              )}

              {p.milestones && p.milestones.length > 0 && (
                <div>
                  <h3 style={sectionHead}>Milestones</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
                    {p.milestones.map((m) => (
                      <div key={m.position} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                        <span style={{ flexShrink: 0, width: 24, height: 24, borderRadius: "50%", background: "#1D4ED8", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {m.position}
                        </span>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13.5, color: "#0F172A" }}>{m.title}</div>
                          <div style={{ fontSize: 13, color: "#475569", marginTop: 2 }}>{m.description}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {p.what_you_demonstrate && (
                <div>
                  <h3 style={sectionHead}>What You Will Demonstrate</h3>
                  <p style={bodyText}>{p.what_you_demonstrate}</p>
                </div>
              )}

              {p.links && p.links.length > 0 && (
                <div>
                  <h3 style={sectionHead}>Resources</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
                    {p.links.map((l) => (
                      <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer"
                        style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#1D4ED8", textDecoration: "none" }}>
                        <span style={{ flexShrink: 0, padding: "1px 7px", borderRadius: 4, fontSize: 10, fontWeight: 600, background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #DBEAFE" }}>
                          {l.type}
                        </span>
                        {l.label} ↗
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {p.my_status === "completed" && (p.my_repo_url || p.my_demo_url || p.my_description) && (
                <div style={{ background: "#d6f5e3", borderRadius: 10, padding: "14px 16px" }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#0a7040", marginBottom: 6 }}>✅ Your completed work</div>
                  {p.my_description && <p style={{ margin: "0 0 6px", fontSize: 13, color: "#0a7040" }}>{p.my_description}</p>}
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {p.my_repo_url && <a href={p.my_repo_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#0a7040", fontWeight: 600 }}>Repository ↗</a>}
                    {p.my_demo_url && <a href={p.my_demo_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#0a7040", fontWeight: 600 }}>Live Demo ↗</a>}
                  </div>
                </div>
              )}

              <button
                onClick={() => setShowProgress(true)}
                style={{ alignSelf: "flex-end", padding: "10px 24px", borderRadius: 10, border: "none", background: "#1D4ED8", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer", boxShadow: "0 1px 3px rgba(29,78,216,.2)" }}
              >
                {p.my_status ? "Update Progress" : "Save Project"}
              </button>
            </div>
          )}
        </div>
      </div>

      {showProgress && (
        <ProgressModal
          project={p}
          orgId={orgId}
          onClose={() => setShowProgress(false)}
          onSaved={(updated) => {
            setDetail((prev) => prev ? { ...prev, ...updated } : updated);
            onProgressUpdate(updated);
            setShowProgress(false);
          }}
        />
      )}
    </>
  );
}

const sectionHead: React.CSSProperties = { margin: "0 0 4px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".06em", color: "#94a3b8" };
const bodyText:    React.CSSProperties = { margin: 0, fontSize: 13.5, color: "#334155", lineHeight: 1.65 };

export default function InstituteCareerProjectIdeas({ orgId }: { orgId: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [search, setSearch]     = useState("");
  const [topic, setTopic]       = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const [selected, setSelected] = useState<Project | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function load(s = search, t = topic, d = difficulty) {
    const params = new URLSearchParams();
    if (s)      params.set("search", s);
    if (t !== "all") params.set("topic", t);
    if (d !== "all") params.set("difficulty", d);

    fetch(`${API}/${orgId}/projects?${params}`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => { if (data.success) setProjects(data.projects); else setError(data.message); })
      .catch(() => setError("Could not load projects"))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function onSearchChange(val: string) {
    setSearch(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => load(val, topic, difficulty), 300);
  }

  function onTopicChange(val: string) { setTopic(val); load(search, val, difficulty); }
  function onDifficultyChange(val: string) { setDifficulty(val); load(search, topic, val); }

  const allTopics = Array.from(new Set(projects.flatMap((p) => p.topics)));

  const diffs = ["all", "Beginner", "Intermediate", "Advanced"];

  if (error) return <div style={{ padding: "20px 0", color: "#b42336", fontSize: 14 }}>{error}</div>;

  return (
    <>
      {/* Filter bar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 20, alignItems: "center" }}>
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search projects…"
          style={{ flex: "1 1 180px", padding: "8px 14px", borderRadius: 10, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", background: "#fff", outline: "none" }}
        />

        <select
          value={topic}
          onChange={(e) => onTopicChange(e.target.value)}
          style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", background: "#fff", cursor: "pointer" }}
        >
          <option value="all">All topics</option>
          {allTopics.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>

        <div style={{ display: "flex", gap: 6 }}>
          {diffs.map((d) => (
            <button
              key={d}
              onClick={() => onDifficultyChange(d)}
              style={{
                padding: "6px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: "pointer",
                border: difficulty === d ? "1.5px solid #1D4ED8" : "1px solid #E2E8F0",
                background: difficulty === d ? "#1D4ED8" : "#fff",
                color: difficulty === d ? "#fff" : "#475569",
                transition: "all .12s",
              }}
            >
              {d === "all" ? "All levels" : d}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div style={{ padding: "40px 0", textAlign: "center", color: "#6b7f9a", fontSize: 14 }}>Loading projects…</div>
      ) : projects.length === 0 ? (
        <div style={{ padding: "48px 0", textAlign: "center" }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>💡</div>
          <div style={{ fontSize: 15, fontWeight: 600, color: "#0F172A", marginBottom: 4 }}>No projects match your filters</div>
          <div style={{ fontSize: 13, color: "#475569" }}>Try adjusting the topic or difficulty filter.</div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
          {projects.map((p) => {
            const diff   = DIFFICULTY_COLORS[p.difficulty];
            const status = p.my_status ? STATUS_META[p.my_status] : null;
            return (
              <div
                key={p.id}
                style={{
                  background: "#fff",
                  borderRadius: 14,
                  border: "1px solid #E2E8F0",
                  padding: "20px 20px 16px",
                  boxShadow: "0 1px 2px rgba(15,23,42,.04), 0 4px 16px rgba(15,23,42,.04)",
                  display: "flex", flexDirection: "column", gap: 0,
                  transition: "box-shadow .15s",
                  cursor: "pointer",
                }}
                onClick={() => setSelected(p)}
              >
                {/* Title + status */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: 15.5, color: "#0F172A", lineHeight: 1.3 }}>{p.title}</div>
                  {status && (
                    <span style={{ flexShrink: 0, padding: "2px 8px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: status.bg, color: status.text }}>
                      {status.label}
                    </span>
                  )}
                </div>

                {/* Tags row */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
                  {p.topics.map((t) => <TopicChip key={t} label={t} />)}
                  <span style={{ padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: diff.bg, color: diff.text }}>
                    {p.difficulty}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 9px", borderRadius: 20, fontSize: 11, background: "#F8F9FB", color: "#475569", border: "1px solid #E2E8F0" }}>
                    🕐 {p.estimated_hours}
                  </span>
                </div>

                {/* Description */}
                <p style={{ margin: "0 0 16px", fontSize: 13, color: "#475569", lineHeight: 1.55, flex: 1,
                  display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                  {p.description}
                </p>

                {/* Action row */}
                <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                  <button
                    onClick={(e) => { e.stopPropagation(); setSelected(p); }}
                    style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: "1px solid #E2E8F0", background: "#fff", fontSize: 12.5, fontWeight: 600, color: "#1D4ED8", cursor: "pointer" }}
                  >
                    View Details
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      // Open progress modal directly
                      setSelected(p);
                    }}
                    style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: "none", background: "#1D4ED8", fontSize: 12.5, fontWeight: 600, color: "#fff", cursor: "pointer" }}
                  >
                    {p.my_status ? "Update" : "Save Project"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <ProjectDetailModal
          project={selected}
          orgId={orgId}
          onClose={() => setSelected(null)}
          onProgressUpdate={(updated) => {
            setProjects((prev) => prev.map((p) => p.id === updated.id ? { ...p, ...updated } : p));
            setSelected((prev) => prev ? { ...prev, ...updated } : prev);
          }}
        />
      )}
    </>
  );
}
