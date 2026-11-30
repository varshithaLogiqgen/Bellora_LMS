"use client";

import { useState } from "react";
import InstituteCareerProjectIdeas from "./InstituteCareerProjectIdeas";
import InstituteCareerRoadmaps from "./InstituteCareerRoadmaps";
import InstituteCareerResumeBuilder from "./InstituteCareerResumeBuilder";

type Tab = "projects" | "roadmaps" | "resume";

const TABS: { key: Tab; label: string; icon: string; desc: string; meta: string }[] = [
  {
    key: "projects",
    label: "Project Ideas",
    icon: "💡",
    desc: "Browse curated project briefs. Save, track progress, and add your own work.",
    meta: "5 curated projects",
  },
  {
    key: "roadmaps",
    label: "Learning Roadmaps",
    icon: "🗺",
    desc: "Follow step-by-step learning paths with exercises and progress tracking.",
    meta: "3 learning tracks",
  },
  {
    key: "resume",
    label: "Resume Builder",
    icon: "📄",
    desc: "Build a downloadable résumé. Import completed projects and export as PDF.",
    meta: "2 clean templates",
  },
];

export default function InstituteCareerToolkit({ orgId }: { orgId: string }) {
  const [tab, setTab] = useState<Tab>("projects");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
      {/* Tab selector cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 12,
          marginBottom: 28,
        }}
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              background: tab === t.key ? "#F1F6FF" : "#ffffff",
              border: `1.5px solid ${tab === t.key ? "#1D4ED8" : "#E2E8F0"}`,
              borderRadius: 14,
              padding: "18px 20px",
              textAlign: "left",
              cursor: "pointer",
              transition: "border-color .15s, background .15s, box-shadow .15s",
              boxShadow: tab === t.key
                ? "0 0 0 3px rgba(29,78,216,.08), 0 2px 8px rgba(29,78,216,.08)"
                : "0 1px 2px rgba(15,23,42,.04)",
            }}
          >
            <div style={{ fontSize: 24, marginBottom: 8, lineHeight: 1 }}>{t.icon}</div>
            <div
              style={{
                fontWeight: 700,
                fontSize: 15,
                color: tab === t.key ? "#1D4ED8" : "#0F172A",
                marginBottom: 4,
              }}
            >
              {t.label}
            </div>
            <div style={{ fontSize: 12.5, color: "#475569", lineHeight: 1.4, marginBottom: 10 }}>
              {t.desc}
            </div>
            <span
              style={{
                display: "inline-block",
                padding: "2px 8px",
                borderRadius: 20,
                fontSize: 11,
                fontWeight: 600,
                background: tab === t.key ? "#DBEAFE" : "#EFF6FF",
                color: tab === t.key ? "#1D4ED8" : "#475569",
              }}
            >
              {t.meta}
            </span>
          </button>
        ))}
      </div>

      {/* Content */}
      {tab === "projects"  && <InstituteCareerProjectIdeas orgId={orgId} />}
      {tab === "roadmaps"  && <InstituteCareerRoadmaps orgId={orgId} />}
      {tab === "resume"    && <InstituteCareerResumeBuilder orgId={orgId} />}
    </div>
  );
}
