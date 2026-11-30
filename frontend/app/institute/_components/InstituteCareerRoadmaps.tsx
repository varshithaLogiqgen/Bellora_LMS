"use client";
import React, { useState, useEffect, useCallback } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-career-toolkit`;

// ── Types ─────────────────────────────────────────────────────────────────────

interface RoadmapStep {
  id: string;
  position: number;
  title: string;
  objective: string;
  resource_url: string;
  resource_label: string;
  exercise: string;
  completion_check: string;
  interview_prep_topic?: string;
  status?: "completed" | "skipped";
}

interface Roadmap {
  id: string;
  slug: string;
  title: string;
  description: string;
  topic: string;
  capstone_project_slug?: string;
  steps?: RoadmapStep[];
  total_steps?: number;
  completed_steps?: number;
}

interface AIResource {
  label: string;
  url: string;
  type: "youtube" | "docs" | "article" | "course";
}

interface AIStep {
  title: string;
  objective: string;
  duration: string;
  resources: AIResource[];
  exercise: string;
}

interface AIStage {
  title: string;
  emoji: string;
  color: string;
  weeks: string;
  steps: AIStep[];
}

interface AIRoadmap {
  title: string;
  description: string;
  total_weeks: number;
  stages: AIStage[];
}

// ── Shared styles ─────────────────────────────────────────────────────────────

const card: React.CSSProperties = {
  background: "#fff",
  borderRadius: 14,
  border: "1.5px solid #E8EBF0",
  boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
  overflow: "hidden",
};

const tabBtn = (active: boolean): React.CSSProperties => ({
  padding: "8px 20px",
  borderRadius: 8,
  border: "none",
  cursor: "pointer",
  fontWeight: 600,
  fontSize: 14,
  transition: "all .15s",
  background: active ? "#1D4ED8" : "transparent",
  color: active ? "#fff" : "#64748b",
});

// ── Progress bar ──────────────────────────────────────────────────────────────

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div style={{ background: "#E8EBF0", borderRadius: 999, height: 8, overflow: "hidden" }}>
      <div style={{ background: pct === 100 ? "#059669" : "#1D4ED8", width: `${pct}%`, height: "100%", borderRadius: 999, transition: "width .4s" }} />
    </div>
  );
}

// ── Roadmap card (overview) ───────────────────────────────────────────────────

function RoadmapCard({ roadmap, onOpen }: { roadmap: Roadmap; onOpen: () => void }) {
  const done  = roadmap.completed_steps ?? 0;
  const total = roadmap.total_steps ?? 0;
  const pct   = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div style={{ ...card, cursor: "pointer", transition: "box-shadow .15s" }}
      onClick={onOpen}
      onMouseEnter={e => (e.currentTarget.style.boxShadow = "0 4px 20px rgba(29,78,216,0.12)")}
      onMouseLeave={e => (e.currentTarget.style.boxShadow = "0 2px 8px rgba(0,0,0,0.05)")}>
      <div style={{ background: "linear-gradient(135deg,#1D4ED8,#3B82F6)", padding: "18px 20px 14px", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.75)", textTransform: "uppercase" as const, letterSpacing: 1 }}>{roadmap.topic}</span>
          <div style={{ color: "#fff", fontWeight: 700, fontSize: 17, marginTop: 4 }}>{roadmap.title}</div>
        </div>
        {pct === 100 && <span style={{ fontSize: 22 }}>🏆</span>}
      </div>
      <div style={{ padding: "14px 20px 18px" }}>
        <p style={{ margin: "0 0 12px", color: "#64748b", fontSize: 13.5, lineHeight: 1.5 }}>{roadmap.description}</p>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 12, color: "#94a3b8" }}>
          <span>{done}/{total} steps</span>
          <span style={{ fontWeight: 700, color: pct === 100 ? "#059669" : "#1D4ED8" }}>{pct}%</span>
        </div>
        <ProgressBar pct={pct} />
        <div style={{ marginTop: 14, textAlign: "center" as const }}>
          <span style={{ fontSize: 12.5, color: "#1D4ED8", fontWeight: 600 }}>
            {pct === 0 ? "Start Roadmap →" : pct === 100 ? "Review Completed Roadmap" : "Continue Learning →"}
          </span>
        </div>
      </div>
    </div>
  );
}

// ── Roadmap detail ────────────────────────────────────────────────────────────

function RoadmapDetail({ roadmap, orgId, onBack }: { roadmap: Roadmap; orgId: string; onBack: () => void }) {
  const [steps, setSteps] = useState<RoadmapStep[]>(roadmap.steps ?? []);

  const markStep = useCallback(async (stepId: string, status: "completed" | "skipped" | null) => {
    setSteps(prev => prev.map(s => s.id === stepId ? { ...s, status: status ?? undefined } : s));
    if (status === null) {
      await fetch(`${API}/${orgId}/roadmaps/steps/${stepId}/progress`, { method: "DELETE", credentials: "include" });
    } else {
      await fetch(`${API}/${orgId}/roadmaps/steps/${stepId}/progress`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
    }
  }, [orgId]);

  const done = steps.filter(s => s.status === "completed").length;
  const pct  = steps.length > 0 ? Math.round((done / steps.length) * 100) : 0;

  return (
    <div>
      <button onClick={onBack} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: "#1D4ED8", cursor: "pointer", fontWeight: 600, fontSize: 14, marginBottom: 20, padding: 0 }}>
        ← Back to Roadmaps
      </button>

      <div style={{ background: "linear-gradient(135deg,#1D4ED8,#3B82F6)", borderRadius: 16, padding: "24px 28px", marginBottom: 24, color: "#fff" }}>
        <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.75, textTransform: "uppercase" as const, letterSpacing: 1 }}>{roadmap.topic}</div>
        <h2 style={{ margin: "6px 0 8px", fontSize: 24, fontWeight: 800 }}>{roadmap.title}</h2>
        <p style={{ margin: "0 0 16px", opacity: 0.85, fontSize: 14, lineHeight: 1.6 }}>{roadmap.description}</p>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, background: "rgba(255,255,255,0.25)", borderRadius: 999, height: 10 }}>
            <div style={{ background: "#fff", width: `${pct}%`, height: "100%", borderRadius: 999, transition: "width .4s" }} />
          </div>
          <span style={{ fontSize: 14, fontWeight: 700 }}>{done}/{steps.length} complete</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" as const, gap: 16 }}>
        {steps.map((step, i) => {
          const isDone    = step.status === "completed";
          const isSkipped = step.status === "skipped";
          return (
            <div key={step.id} style={{ ...card, opacity: isSkipped ? 0.65 : 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px 12px" }}>
                <div style={{ width: 36, height: 36, borderRadius: "50%", border: `3px solid ${isDone ? "#059669" : isSkipped ? "#94a3b8" : "#1D4ED8"}`, background: isDone ? "#059669" : isSkipped ? "#F1F5F9" : "#EFF6FF", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontWeight: 800, color: isDone ? "#fff" : isSkipped ? "#94a3b8" : "#1D4ED8", fontSize: 14 }}>
                  {isDone ? "✓" : i + 1}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 15, color: isDone ? "#059669" : "#1E293B", textDecoration: isSkipped ? "line-through" : "none" }}>{step.title}</div>
                  <div style={{ fontSize: 12.5, color: "#64748b", marginTop: 2 }}>{step.objective}</div>
                </div>
              </div>
              <div style={{ padding: "0 20px 16px", display: "flex", flexDirection: "column" as const, gap: 10 }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" as const, letterSpacing: 0.5, paddingTop: 2, minWidth: 70 }}>Resource</span>
                  <a href={step.resource_url} target="_blank" rel="noopener noreferrer" style={{ color: "#1D4ED8", textDecoration: "none", fontSize: 13.5, fontWeight: 600, wordBreak: "break-all" as const }}>
                    🔗 {step.resource_label}
                  </a>
                </div>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" as const, letterSpacing: 0.5, paddingTop: 2, minWidth: 70 }}>Exercise</span>
                  <span style={{ fontSize: 13.5, color: "#334155", lineHeight: 1.5 }}>{step.exercise}</span>
                </div>
                {step.completion_check && (
                  <div style={{ background: "#F0FDF4", borderRadius: 8, padding: "8px 12px", display: "flex", gap: 8 }}>
                    <span style={{ fontSize: 13.5 }}>✅</span>
                    <span style={{ fontSize: 13, color: "#166534", lineHeight: 1.5 }}>{step.completion_check}</span>
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  {!isDone && <button onClick={() => markStep(step.id, "completed")} style={{ padding: "6px 14px", borderRadius: 8, border: "none", background: "#059669", color: "#fff", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>✓ Mark Complete</button>}
                  {isDone && <button onClick={() => markStep(step.id, null)} style={{ padding: "6px 14px", borderRadius: 8, border: "1.5px solid #E2E8F0", background: "#fff", color: "#64748b", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>✗ Unmark</button>}
                  {!isSkipped && !isDone && <button onClick={() => markStep(step.id, "skipped")} style={{ padding: "6px 14px", borderRadius: 8, border: "1.5px solid #E2E8F0", background: "#fff", color: "#64748b", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>Already Know This</button>}
                  {isSkipped && <button onClick={() => markStep(step.id, null)} style={{ padding: "6px 14px", borderRadius: 8, border: "1.5px solid #E2E8F0", background: "#fff", color: "#64748b", fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>Un-skip</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {roadmap.capstone_project_slug && (
        <div style={{ marginTop: 24, background: "linear-gradient(135deg,#059669,#10B981)", borderRadius: 14, padding: "20px 24px", color: "#fff" }}>
          <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.8, textTransform: "uppercase" as const, letterSpacing: 1 }}>Capstone Project</div>
          <div style={{ fontWeight: 800, fontSize: 18, margin: "6px 0 6px" }}>🏆 Build the Full Project</div>
          <p style={{ margin: "0 0 12px", opacity: 0.9, fontSize: 14 }}>You&apos;ve finished the roadmap. Now apply everything by completing the linked capstone project in the Project Ideas tab.</p>
        </div>
      )}
    </div>
  );
}

// ── Curated roadmaps tab ──────────────────────────────────────────────────────

function CuratedRoadmaps({ orgId }: { orgId: string }) {
  const [roadmaps, setRoadmaps] = useState<Roadmap[]>([]);
  const [selected, setSelected] = useState<Roadmap | null>(null);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`${API}/${orgId}/roadmaps`, { credentials: "include" })
      .then(r => r.json())
      .then(d => { if (d.success) setRoadmaps(d.roadmaps); })
      .finally(() => setLoading(false));
  }, [orgId]);

  const openRoadmap = useCallback(async (rm: Roadmap) => {
    if (rm.steps) { setSelected(rm); return; }
    const r = await fetch(`${API}/${orgId}/roadmaps/${rm.id}`, { credentials: "include" });
    const d = await r.json();
    if (d.success) {
      const full: Roadmap = { ...rm, steps: d.steps };
      setRoadmaps(prev => prev.map(x => x.id === rm.id ? { ...x, steps: d.steps } : x));
      setSelected(full);
    }
  }, [orgId]);

  if (loading) return <div style={{ textAlign: "center", padding: 40, color: "#64748b" }}>Loading roadmaps…</div>;
  if (selected) return <RoadmapDetail roadmap={selected} orgId={orgId} onBack={() => setSelected(null)} />;

  return (
    <div>
      <p style={{ margin: "0 0 20px", color: "#64748b", fontSize: 14 }}>Step-by-step learning paths with exercises and resources. Track your progress.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 18 }}>
        {roadmaps.map(rm => <RoadmapCard key={rm.id} roadmap={rm} onOpen={() => openRoadmap(rm)} />)}
      </div>
    </div>
  );
}

// ── AI roadmap generator ──────────────────────────────────────────────────────

function ResourceBadge({ type }: { type: string }) {
  const styles: Record<string, React.CSSProperties> = {
    youtube:  { background: "#FEE2E2", color: "#DC2626" },
    docs:     { background: "#DBEAFE", color: "#1D4ED8" },
    course:   { background: "#F3E8FF", color: "#7C3AED" },
    article:  { background: "#F0FDF4", color: "#059669" },
  };
  const labels: Record<string, string> = { youtube: "▶ YouTube", docs: "📄 Docs", course: "🎓 Course", article: "📝 Article" };
  const s = styles[type] ?? styles.article;
  return <span style={{ ...s, borderRadius: 6, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>{labels[type] ?? "📝 Article"}</span>;
}

function AIRoadmapView({ roadmap }: { roadmap: AIRoadmap }) {
  const [openStages, setOpenStages] = useState<Record<number, boolean>>({});
  const toggle = (i: number) => setOpenStages(prev => ({ ...prev, [i]: prev[i] === false }));

  return (
    <div>
      <div style={{ background: "linear-gradient(135deg,#0F172A,#1E293B)", borderRadius: 16, padding: "24px 28px", marginBottom: 24, color: "#fff" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <span style={{ background: "linear-gradient(135deg,#3B82F6,#8B5CF6)", borderRadius: 8, padding: "4px 12px", fontSize: 12, fontWeight: 700 }}>🤖 AI Generated</span>
          <span style={{ fontSize: 12, color: "#94a3b8" }}>{roadmap.total_weeks} weeks total</span>
        </div>
        <h2 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>{roadmap.title}</h2>
        <p style={{ margin: "0 0 16px", color: "#94a3b8", fontSize: 14, lineHeight: 1.6 }}>{roadmap.description}</p>
        <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8 }}>
          {roadmap.stages.map((s, i) => (
            <span key={i} style={{ background: s.color + "22", color: s.color, border: `1.5px solid ${s.color}44`, borderRadius: 20, padding: "4px 12px", fontSize: 12, fontWeight: 700 }}>
              {s.emoji} {s.title}
            </span>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" as const, gap: 16 }}>
        {roadmap.stages.map((stage, si) => {
          const isOpen = openStages[si] !== false;
          return (
            <div key={si} style={{ borderRadius: 14, border: `2px solid ${stage.color}33`, overflow: "hidden" }}>
              <button onClick={() => toggle(si)}
                style={{ width: "100%", background: `linear-gradient(135deg,${stage.color}18,${stage.color}08)`, border: "none", cursor: "pointer", padding: "16px 20px", display: "flex", alignItems: "center", gap: 12, textAlign: "left" as const }}>
                <div style={{ width: 42, height: 42, borderRadius: 10, background: stage.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
                  {stage.emoji}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 16, color: "#0F172A" }}>{stage.title}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{stage.weeks} · {stage.steps.length} steps</div>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stage.color} strokeWidth="2.5" strokeLinecap="round"
                  style={{ transform: isOpen ? "rotate(180deg)" : undefined, transition: "transform .2s", flexShrink: 0 }}>
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {isOpen && (
                <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column" as const, gap: 12 }}>
                  {stage.steps.map((step, ti) => (
                    <div key={ti} style={{ background: "#fff", borderRadius: 12, border: "1.5px solid #E8EBF0", padding: "14px 16px" }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10 }}>
                        <div style={{ width: 26, height: 26, borderRadius: "50%", background: stage.color + "22", border: `2px solid ${stage.color}66`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, color: stage.color, flexShrink: 0, marginTop: 1 }}>
                          {ti + 1}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 14.5, color: "#1E293B" }}>{step.title}</div>
                          <div style={{ fontSize: 12.5, color: "#64748b", marginTop: 2, lineHeight: 1.5 }}>{step.objective}</div>
                        </div>
                        <span style={{ fontSize: 11.5, color: "#94a3b8", background: "#F1F5F9", borderRadius: 6, padding: "2px 8px", flexShrink: 0, fontWeight: 600 }}>⏱ {step.duration}</span>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column" as const, gap: 6, marginBottom: 10, paddingLeft: 36 }}>
                        {step.resources.map((res, ri) => (
                          <a key={ri} href={res.url} target="_blank" rel="noopener noreferrer"
                            style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", padding: "5px 10px", background: "#F8F9FB", borderRadius: 8, border: "1px solid #E8EBF0" }}>
                            <ResourceBadge type={res.type} />
                            <span style={{ fontSize: 13, color: "#1D4ED8", fontWeight: 600 }}>{res.label}</span>
                          </a>
                        ))}
                      </div>

                      <div style={{ paddingLeft: 36 }}>
                        <div style={{ background: stage.color + "0E", borderLeft: `3px solid ${stage.color}`, borderRadius: "0 8px 8px 0", padding: "8px 12px" }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: stage.color, textTransform: "uppercase" as const, letterSpacing: 0.5, marginBottom: 3 }}>Practice Exercise</div>
                          <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.5 }}>{step.exercise}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 24, background: "linear-gradient(135deg,#0F172A,#1E293B)", borderRadius: 14, padding: "18px 22px", color: "#fff", display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ fontSize: 28 }}>💡</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Ready to build something?</div>
          <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>Head to the Project Ideas tab and find a project that uses these skills.</div>
        </div>
      </div>
    </div>
  );
}

function AIRoadmapGenerator({ orgId }: { orgId: string }) {
  const [technology, setTechnology] = useState("");
  const [loading, setLoading]       = useState(false);
  const [roadmap, setRoadmap]       = useState<AIRoadmap | null>(null);
  const [error, setError]           = useState("");

  const generate = async () => {
    if (!technology.trim()) return;
    setLoading(true);
    setError("");
    setRoadmap(null);
    try {
      const r = await fetch(`${API}/${orgId}/roadmaps/ai-generate`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ technology: technology.trim() }),
      });
      const d = await r.json();
      if (d.success) setRoadmap(d.roadmap);
      else setError(d.message ?? "Failed to generate roadmap.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const suggestions = ["React", "Python", "Data Science", "Node.js", "Machine Learning", "Docker", "SQL", "Flutter", "Java Spring Boot", "DevOps", "TypeScript", "FastAPI"];

  return (
    <div>
      <div style={{ background: "linear-gradient(135deg,#0F172A,#1E293B)", borderRadius: 16, padding: "28px", marginBottom: 28, color: "#fff" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <span style={{ fontSize: 28 }}>🤖</span>
          <div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>AI Roadmap Generator</div>
            <div style={{ fontSize: 13, color: "#94a3b8" }}>Type any technology and get a full personalized learning roadmap instantly</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <input
            value={technology}
            onChange={e => setTechnology(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !loading && generate()}
            placeholder="e.g. React, Machine Learning, Docker, Kubernetes..."
            style={{ flex: 1, padding: "12px 16px", borderRadius: 10, border: "2px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 15, outline: "none" }}
          />
          <button onClick={generate} disabled={loading || !technology.trim()}
            style={{ padding: "12px 24px", borderRadius: 10, border: "none", background: loading ? "#334155" : "linear-gradient(135deg,#3B82F6,#8B5CF6)", color: "#fff", fontWeight: 800, fontSize: 15, cursor: loading ? "not-allowed" : "pointer", whiteSpace: "nowrap" as const }}>
            {loading ? "⏳ Generating…" : "✨ Generate"}
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8, marginTop: 14 }}>
          {suggestions.map(s => (
            <button key={s} onClick={() => setTechnology(s)}
              style={{ padding: "5px 14px", borderRadius: 20, border: "1.5px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#CBD5E1", fontSize: 12.5, cursor: "pointer", fontWeight: 500 }}>
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div style={{ background: "#FEF2F2", border: "1.5px solid #FECACA", borderRadius: 10, padding: "12px 16px", marginBottom: 20, color: "#DC2626", fontSize: 14 }}>
          ⚠️ {error}
        </div>
      )}

      {loading && (
        <div style={{ textAlign: "center" as const, padding: "60px 20px" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>⚙️</div>
          <div style={{ fontWeight: 700, fontSize: 18, color: "#1E293B", marginBottom: 8 }}>Generating your roadmap…</div>
          <div style={{ color: "#64748b", fontSize: 14 }}>AI is crafting a personalized learning path for <strong>{technology}</strong>. This takes about 10–15 seconds.</div>
        </div>
      )}

      {!loading && !roadmap && !error && (
        <div style={{ textAlign: "center" as const, padding: "60px 20px", color: "#64748b" }}>
          <div style={{ fontSize: 56, marginBottom: 16 }}>🗺️</div>
          <div style={{ fontWeight: 700, fontSize: 20, color: "#1E293B", marginBottom: 8 }}>Create Your Learning Roadmap</div>
          <div style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 400, margin: "0 auto" }}>
            Enter any technology above and get a detailed, visual roadmap with YouTube tutorials, documentation links, and hands-on exercises.
          </div>
        </div>
      )}

      {roadmap && !loading && <AIRoadmapView roadmap={roadmap} />}
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────

export default function InstituteCareerRoadmaps({ orgId }: { orgId: string }) {
  const [tab, setTab] = useState<"curated" | "ai">("curated");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "#1E293B" }}>Learning Roadmaps</h2>
          <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 14 }}>Follow curated paths or generate a custom roadmap with AI</p>
        </div>
      </div>

      <div style={{ background: "#F1F5F9", borderRadius: 10, padding: 4, display: "inline-flex", gap: 2, marginBottom: 24 }}>
        <button onClick={() => setTab("curated")} style={tabBtn(tab === "curated")}>📚 Curated Roadmaps</button>
        <button onClick={() => setTab("ai")} style={tabBtn(tab === "ai")}>🤖 Generate with AI</button>
      </div>

      {tab === "curated" ? <CuratedRoadmaps orgId={orgId} /> : <AIRoadmapGenerator orgId={orgId} />}
    </div>
  );
}
