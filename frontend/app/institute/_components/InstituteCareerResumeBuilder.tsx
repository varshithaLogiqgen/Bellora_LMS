"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-career-toolkit`;

// ── Types ────────────────────────────────────────────────────────────────────

type Template = "fresher" | "technical";

interface Contact { name: string; email: string; phone: string; location: string; linkedin: string; github: string; portfolio: string; }
interface Education { id: string; institution: string; degree: string; field: string; year: string; cgpa: string; }
interface SkillGroup { id: string; category: string; items: string; }
interface Project { id: string; title: string; tools: string; repo_url: string; demo_url: string; description: string; imported_project_id?: string; }
interface Experience { id: string; company: string; role: string; duration: string; description: string; }
interface Certification { id: string; name: string; issuer: string; year: string; }

interface ResumeData {
  contact: Contact;
  objective: string;
  education: Education[];
  skills: SkillGroup[];
  projects: Project[];
  experience: Experience[];
  certifications: Certification[];
  achievements: string;
}

interface Draft { id: string; name: string; template: Template; data: ResumeData; updated_at: string; }

function uid() { return Math.random().toString(36).slice(2); }

const EMPTY_DATA: ResumeData = {
  contact: { name: "", email: "", phone: "", location: "", linkedin: "", github: "", portfolio: "" },
  objective: "",
  education: [],
  skills: [],
  projects: [],
  experience: [],
  certifications: [],
  achievements: "",
};

// ── PDF / Preview HTML builder ────────────────────────────────────────────────

function buildResumeHTML(data: ResumeData, template: Template): string {
  const c = data.contact;
  const hasContact = c.name || c.email || c.phone;
  const contactLine = [c.email, c.phone, c.location].filter(Boolean).join("  ·  ");
  const linksLine   = [
    c.linkedin  ? `<a href="${c.linkedin}">${c.linkedin}</a>`   : "",
    c.github    ? `<a href="${c.github}">${c.github}</a>`       : "",
    c.portfolio ? `<a href="${c.portfolio}">${c.portfolio}</a>` : "",
  ].filter(Boolean).join("  ·  ");

  function section(title: string, body: string) {
    if (!body.trim()) return "";
    return `<div class="section"><div class="sec-title">${title}</div>${body}</div>`;
  }

  const educationHTML = data.education.map((e) => {
    if (!e.institution && !e.degree) return "";
    return `<div class="item"><div class="item-row"><span class="item-title">${e.institution}</span><span class="item-meta">${e.year}</span></div><div class="item-sub">${[e.degree, e.field].filter(Boolean).join(" in ")}${e.cgpa ? ` · CGPA: ${e.cgpa}` : ""}</div></div>`;
  }).filter(Boolean).join("");

  const skillsHTML = data.skills.map((sg) => {
    if (!sg.items.trim()) return "";
    return `<div class="skill-row"><b>${sg.category}:</b> ${sg.items}</div>`;
  }).filter(Boolean).join("");

  const projectsHTMLFull = data.projects.map((p) => {
    if (!p.title) return "";
    const links = [p.repo_url ? `<a href="${p.repo_url}">Repository ↗</a>` : "", p.demo_url ? `<a href="${p.demo_url}">Demo ↗</a>` : ""].filter(Boolean).join("  ");
    return `<div class="item"><div class="item-row"><span class="item-title">${p.title}</span><span class="item-meta tools">${p.tools}</span></div>${p.description ? `<div class="item-sub">${p.description}</div>` : ""}${links ? `<div class="item-links">${links}</div>` : ""}</div>`;
  }).filter(Boolean).join("");

  const projectsHTMLBrief = data.projects.map((p) => {
    if (!p.title) return "";
    const links = [p.repo_url ? `<a href="${p.repo_url}">Repo ↗</a>` : "", p.demo_url ? `<a href="${p.demo_url}">Demo ↗</a>` : ""].filter(Boolean).join(" ");
    return `<div class="item"><div class="item-row"><span class="item-title">${p.title}</span><span class="item-meta">${p.tools}</span></div>${p.description ? `<div class="item-sub">${p.description}</div>` : ""}${links ? `<div class="item-links">${links}</div>` : ""}</div>`;
  }).filter(Boolean).join("");

  const expHTML = data.experience.map((e) => {
    if (!e.company && !e.role) return "";
    return `<div class="item"><div class="item-row"><span class="item-title">${e.role}${e.company ? `, ${e.company}` : ""}</span><span class="item-meta">${e.duration}</span></div>${e.description ? `<div class="item-sub">${e.description}</div>` : ""}</div>`;
  }).filter(Boolean).join("");

  const certHTML = data.certifications.map((c) => {
    if (!c.name) return "";
    return `<div class="item"><div class="item-row"><span class="item-title">${c.name}</span><span class="item-meta">${c.year}</span></div><div class="item-sub">${c.issuer}</div></div>`;
  }).filter(Boolean).join("");

  const achieveLines = data.achievements.split("\n").filter((l) => l.trim());
  const achieveHTML  = achieveLines.length > 0 ? `<ul>${achieveLines.map((l) => `<li>${l}</li>`).join("")}</ul>` : "";

  const fresherBody = `
    ${hasContact ? `<div class="header"><div class="name">${c.name || "Your Name"}</div>${contactLine ? `<div class="contact-line">${contactLine}</div>` : ""}${linksLine ? `<div class="contact-line">${linksLine}</div>` : ""}</div>` : ""}
    ${section("Objective", `<p>${data.objective}</p>`)}
    ${section("Education", educationHTML)}
    ${section("Skills", `<div class="skills-block">${skillsHTML}</div>`)}
    ${section("Projects", projectsHTMLBrief)}
    ${section("Experience", expHTML)}
    ${section("Certifications", certHTML)}
    ${section("Achievements", achieveHTML)}
  `;

  const technicalBody = `
    ${hasContact ? `<div class="header tech"><div class="name">${c.name || "Your Name"}</div>${contactLine ? `<div class="contact-line">${contactLine}</div>` : ""}${linksLine ? `<div class="contact-line links-line">${linksLine}</div>` : ""}</div>` : ""}
    ${section("Technical Skills", `<div class="skills-block">${skillsHTML}</div>`)}
    ${section("Projects", projectsHTMLFull)}
    ${section("Experience", expHTML)}
    ${section("Education", educationHTML)}
    ${section("Certifications", certHTML)}
    ${section("Achievements", achieveHTML)}
  `;

  const css = template === "fresher" ? `
    body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #0F172A; margin: 0; padding: 32px 36px; max-width: 740px; }
    @media print { @page { margin: 0.7in; size: A4; } body { padding: 0; } }
    .header { border-bottom: 2.5px solid #1D4ED8; padding-bottom: 10px; margin-bottom: 14px; }
    .name { font-size: 22pt; font-weight: 700; color: #0F172A; letter-spacing: -.01em; }
    .contact-line { font-size: 9.5pt; color: #475569; margin-top: 4px; }
    .contact-line a { color: #1D4ED8; }
    .section { margin-bottom: 14px; }
    .sec-title { font-size: 9pt; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: #1D4ED8; border-bottom: 1px solid #E2E8F0; padding-bottom: 2px; margin-bottom: 8px; }
    .item { margin-bottom: 9px; }
    .item-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .item-title { font-weight: 600; font-size: 10.5pt; }
    .item-meta { font-size: 9.5pt; color: #475569; white-space: nowrap; }
    .item-sub { font-size: 9.5pt; color: #475569; margin-top: 2px; }
    .item-links { font-size: 9pt; margin-top: 3px; }
    .item-links a { color: #1D4ED8; margin-right: 10px; }
    .skills-block { }
    .skill-row { font-size: 10pt; margin-bottom: 4px; }
    .skill-row b { color: #0F172A; }
    p { margin: 0; }
    ul { margin: 2px 0; padding-left: 18px; }
    li { font-size: 9.5pt; margin-bottom: 1px; }
    a { color: #1D4ED8; }
  ` : `
    body { font-family: 'Arial', sans-serif; font-size: 10pt; color: #0F172A; margin: 0; padding: 32px 36px; max-width: 740px; }
    @media print { @page { margin: 0.7in; size: A4; } body { padding: 0; } }
    .header.tech { background: #0F172A; color: #fff; margin: -32px -36px 20px; padding: 24px 36px 18px; }
    @media print { .header.tech { margin: -0.7in -0.7in 20px; padding: 20px 0.7in 16px; } }
    .header.tech .name { font-size: 22pt; font-weight: 700; color: #fff; }
    .header.tech .contact-line { color: #94a3b8; font-size: 9.5pt; margin-top: 4px; }
    .header.tech .links-line a { color: #93c5fd; }
    .section { margin-bottom: 16px; }
    .sec-title { font-size: 9pt; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: #1D4ED8; border-bottom: 1.5px solid #E2E8F0; padding-bottom: 3px; margin-bottom: 10px; }
    .item { margin-bottom: 12px; }
    .item-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .item-title { font-weight: 700; font-size: 10.5pt; }
    .item-meta { font-size: 9.5pt; color: #475569; white-space: nowrap; }
    .item-meta.tools { font-weight: 600; color: #1D4ED8; }
    .item-sub { font-size: 9.5pt; color: #475569; margin-top: 3px; line-height: 1.5; }
    .item-links { font-size: 9pt; margin-top: 4px; }
    .item-links a { color: #1D4ED8; margin-right: 12px; font-weight: 600; }
    .skills-block { }
    .skill-row { font-size: 10pt; margin-bottom: 5px; }
    .skill-row b { color: #0F172A; }
    p { margin: 0; }
    ul { margin: 2px 0; padding-left: 18px; }
    li { font-size: 9.5pt; margin-bottom: 2px; }
    a { color: #1D4ED8; }
  `;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${c.name || "Resume"} — Resume</title><style>${css}</style></head><body>${template === "fresher" ? fresherBody : technicalBody}</body></html>`;
}

// ── Import Project Modal ──────────────────────────────────────────────────────

type CompletedProject = { id: string; title: string; suggested_tools: string[]; repo_url?: string; demo_url?: string; student_description?: string; };

function ImportProjectModal({ orgId, onImport, onClose }: { orgId: string; onImport: (p: CompletedProject) => void; onClose: () => void; }) {
  const [projects, setProjects] = useState<CompletedProject[]>([]);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    fetch(`${API}/${orgId}/completed-projects`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.success) setProjects(d.projects); })
      .finally(() => setLoading(false));
  }, [orgId]);

  return (
    <div role="dialog" aria-modal="true"
      style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(15,23,42,.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: "#fff", borderRadius: 18, width: "100%", maxWidth: 480, padding: "24px 24px 20px", boxShadow: "0 24px 64px rgba(16,39,74,.18)" }}>
        <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700, color: "#0F172A" }}>Import Completed Project</h3>
        {loading ? (
          <p style={{ color: "#6b7f9a", fontSize: 13 }}>Loading…</p>
        ) : projects.length === 0 ? (
          <p style={{ color: "#475569", fontSize: 13 }}>No completed projects yet. Mark a project as Completed in Project Ideas first.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {projects.map((p) => (
              <button key={p.id} onClick={() => onImport(p)}
                style={{ textAlign: "left", padding: "12px 14px", borderRadius: 10, border: "1px solid #E2E8F0", background: "#F8F9FB", cursor: "pointer", fontSize: 13 }}>
                <div style={{ fontWeight: 600, color: "#0F172A" }}>{p.title}</div>
                <div style={{ color: "#475569", marginTop: 2, fontSize: 12 }}>{p.suggested_tools?.join(", ")}</div>
              </button>
            ))}
          </div>
        )}
        <button onClick={onClose} style={{ marginTop: 16, padding: "8px 18px", borderRadius: 8, border: "1px solid #E2E8F0", background: "#fff", cursor: "pointer", fontSize: 13, color: "#475569" }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ── Shared form helpers ───────────────────────────────────────────────────────

const field: React.CSSProperties = { width: "100%", padding: "7px 10px", borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 13, color: "#0F172A", background: "#fff", outline: "none", boxSizing: "border-box" };
const fLabel: React.CSSProperties = { fontSize: 11.5, fontWeight: 600, color: "#475569", display: "block", marginBottom: 3 };
const addBtn: React.CSSProperties = { padding: "5px 12px", borderRadius: 7, border: "1.5px dashed #CBD5E1", background: "#F8F9FB", color: "#475569", cursor: "pointer", fontSize: 12.5, fontWeight: 600 };
const removeBtn: React.CSSProperties = { padding: "3px 8px", borderRadius: 6, border: "none", background: "#ffe2e5", color: "#b42336", cursor: "pointer", fontSize: 11.5, fontWeight: 700, flexShrink: 0 };
const sectionCard: React.CSSProperties = { background: "#fff", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden" };
const sectionHeaderBtn = (open: boolean): React.CSSProperties => ({
  width: "100%", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center",
  background: open ? "#F1F6FF" : "#F8F9FB", border: "none", cursor: "pointer", fontSize: 13.5, fontWeight: 700, color: "#0F172A", textAlign: "left",
});
const sectionBody: React.CSSProperties = { padding: "14px 16px 16px", display: "flex", flexDirection: "column", gap: 12 };

// Defined at MODULE level so React never remounts it on parent re-renders (cursor-jump fix)
function SectionCard({ k, label, badge, isOpen, onToggle, children }: {
  k: string; label: string; badge?: number;
  isOpen: boolean; onToggle: (k: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div style={sectionCard}>
      <button style={sectionHeaderBtn(isOpen)} onClick={() => onToggle(k)}>
        <span>{label}{badge !== undefined && badge > 0 ? ` (${badge})` : ""}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round"
          style={{ transform: isOpen ? "rotate(180deg)" : undefined, transition: "transform .2s" }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {isOpen && <div style={sectionBody}>{children}</div>}
    </div>
  );
}
const twoCol: React.CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 };

// ── Resume Editor ─────────────────────────────────────────────────────────────

function ResumeEditor({ data, onChange, orgId, template }: { data: ResumeData; onChange: (d: ResumeData) => void; orgId: string; template: Template; }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ contact: true });
  const [showImport, setShowImport] = useState(false);
  const toggle = (k: string) => setOpen((p) => ({ ...p, [k]: !p[k] }));

  function setContact(field: keyof Contact, val: string) {
    onChange({ ...data, contact: { ...data.contact, [field]: val } });
  }
  function addEdu() { onChange({ ...data, education: [...data.education, { id: uid(), institution: "", degree: "", field: "", year: "", cgpa: "" }] }); }
  function setEdu(id: string, f: keyof Education, v: string) { onChange({ ...data, education: data.education.map((e) => e.id === id ? { ...e, [f]: v } : e) }); }
  function delEdu(id: string) { onChange({ ...data, education: data.education.filter((e) => e.id !== id) }); }
  function addSkill() { onChange({ ...data, skills: [...data.skills, { id: uid(), category: "", items: "" }] }); }
  function setSkill(id: string, f: keyof SkillGroup, v: string) { onChange({ ...data, skills: data.skills.map((s) => s.id === id ? { ...s, [f]: v } : s) }); }
  function delSkill(id: string) { onChange({ ...data, skills: data.skills.filter((s) => s.id !== id) }); }
  function addProject() { onChange({ ...data, projects: [...data.projects, { id: uid(), title: "", tools: "", repo_url: "", demo_url: "", description: "" }] }); }
  function setProject(id: string, f: keyof Project, v: string) { onChange({ ...data, projects: data.projects.map((p) => p.id === id ? { ...p, [f]: v } : p) }); }
  function delProject(id: string) { onChange({ ...data, projects: data.projects.filter((p) => p.id !== id) }); }
  function addExp() { onChange({ ...data, experience: [...data.experience, { id: uid(), company: "", role: "", duration: "", description: "" }] }); }
  function setExp(id: string, f: keyof Experience, v: string) { onChange({ ...data, experience: data.experience.map((e) => e.id === id ? { ...e, [f]: v } : e) }); }
  function delExp(id: string) { onChange({ ...data, experience: data.experience.filter((e) => e.id !== id) }); }
  function addCert() { onChange({ ...data, certifications: [...data.certifications, { id: uid(), name: "", issuer: "", year: "" }] }); }
  function setCert(id: string, f: keyof Certification, v: string) { onChange({ ...data, certifications: data.certifications.map((c) => c.id === id ? { ...c, [f]: v } : c) }); }
  function delCert(id: string) { onChange({ ...data, certifications: data.certifications.filter((c) => c.id !== id) }); }

  function importProject(p: CompletedProject) {
    const proj: Project = {
      id: uid(),
      title: p.title,
      tools: p.suggested_tools?.join(", ") ?? "",
      repo_url: p.repo_url ?? "",
      demo_url: p.demo_url ?? "",
      description: p.student_description ?? "",
      imported_project_id: p.id,
    };
    onChange({ ...data, projects: [...data.projects, proj] });
    setShowImport(false);
    setOpen((o) => ({ ...o, projects: true }));
  }

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <SectionCard k="contact" label="Contact" isOpen={!!open["contact"]} onToggle={toggle}>
          <div style={twoCol}>
            <label><span style={fLabel}>Full Name</span><input style={field} value={data.contact.name} onChange={(e) => setContact("name", e.target.value)} placeholder="Priya Sharma" /></label>
            <label><span style={fLabel}>Email</span><input style={field} type="email" value={data.contact.email} onChange={(e) => setContact("email", e.target.value)} placeholder="priya@example.com" /></label>
            <label><span style={fLabel}>Phone</span><input style={field} value={data.contact.phone} onChange={(e) => setContact("phone", e.target.value)} placeholder="+91 98765 43210" /></label>
            <label><span style={fLabel}>Location</span><input style={field} value={data.contact.location} onChange={(e) => setContact("location", e.target.value)} placeholder="Hyderabad, India" /></label>
          </div>
          <label><span style={fLabel}>LinkedIn URL</span><input style={field} type="url" value={data.contact.linkedin} onChange={(e) => setContact("linkedin", e.target.value)} placeholder="https://linkedin.com/in/you" /></label>
          <label><span style={fLabel}>GitHub URL</span><input style={field} type="url" value={data.contact.github} onChange={(e) => setContact("github", e.target.value)} placeholder="https://github.com/you" /></label>
          <label><span style={fLabel}>Portfolio URL (optional)</span><input style={field} type="url" value={data.contact.portfolio} onChange={(e) => setContact("portfolio", e.target.value)} placeholder="https://your-portfolio.com" /></label>
        </SectionCard>

        <SectionCard k="objective" label={template === "fresher" ? "Objective / Summary" : "Professional Summary"} isOpen={!!open["objective"]} onToggle={toggle}>
          <textarea
            rows={3} style={{ ...field, resize: "vertical" }}
            value={data.objective} onChange={(e) => onChange({ ...data, objective: e.target.value })}
            placeholder="A motivated Computer Science graduate seeking a data analyst role…"
          />
        </SectionCard>

        <SectionCard k="education" label="Education" badge={data.education.length} isOpen={!!open["education"]} onToggle={toggle}>
          {data.education.map((e) => (
            <div key={e.id} style={{ background: "#F8F9FB", borderRadius: 10, padding: "12px 12px 10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Institution</span>
                <button style={removeBtn} onClick={() => delEdu(e.id)}>Remove</button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <input style={field} value={e.institution} onChange={(ev) => setEdu(e.id, "institution", ev.target.value)} placeholder="JNTU Hyderabad" />
                <div style={twoCol}>
                  <input style={field} value={e.degree} onChange={(ev) => setEdu(e.id, "degree", ev.target.value)} placeholder="B.Tech" />
                  <input style={field} value={e.field} onChange={(ev) => setEdu(e.id, "field", ev.target.value)} placeholder="Computer Science" />
                  <input style={field} value={e.year} onChange={(ev) => setEdu(e.id, "year", ev.target.value)} placeholder="2020 – 2024" />
                  <input style={field} value={e.cgpa} onChange={(ev) => setEdu(e.id, "cgpa", ev.target.value)} placeholder="CGPA: 8.4" />
                </div>
              </div>
            </div>
          ))}
          <button style={addBtn} onClick={addEdu}>+ Add Education</button>
        </SectionCard>

        <SectionCard k="skills" label="Skills" badge={data.skills.length} isOpen={!!open["skills"]} onToggle={toggle}>
          {data.skills.map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input style={{ ...field, flex: "0 0 140px" }} value={s.category} onChange={(e) => setSkill(s.id, "category", e.target.value)} placeholder="Languages" />
              <input style={{ ...field, flex: 1 }} value={s.items} onChange={(e) => setSkill(s.id, "items", e.target.value)} placeholder="Python, SQL, Java" />
              <button style={removeBtn} onClick={() => delSkill(s.id)}>✕</button>
            </div>
          ))}
          <button style={addBtn} onClick={addSkill}>+ Add Skill Group</button>
        </SectionCard>

        <SectionCard k="projects" label="Projects" badge={data.projects.length} isOpen={!!open["projects"]} onToggle={toggle}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button onClick={() => setShowImport(true)} style={{ padding: "5px 12px", borderRadius: 7, border: "1.5px solid #DBEAFE", background: "#EFF6FF", color: "#1D4ED8", cursor: "pointer", fontSize: 12.5, fontWeight: 600 }}>
              ↓ Import Completed Project
            </button>
          </div>
          {data.projects.map((p) => (
            <div key={p.id} style={{ background: "#F8F9FB", borderRadius: 10, padding: "12px 12px 10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Project</span>
                <button style={removeBtn} onClick={() => delProject(p.id)}>Remove</button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={twoCol}>
                  <input style={field} value={p.title} onChange={(e) => setProject(p.id, "title", e.target.value)} placeholder="Campus Placement Tracker" />
                  <input style={field} value={p.tools} onChange={(e) => setProject(p.id, "tools", e.target.value)} placeholder="Python, PostgreSQL" />
                </div>
                <div style={twoCol}>
                  <input style={field} type="url" value={p.repo_url} onChange={(e) => setProject(p.id, "repo_url", e.target.value)} placeholder="Repository URL" />
                  <input style={field} type="url" value={p.demo_url} onChange={(e) => setProject(p.id, "demo_url", e.target.value)} placeholder="Demo URL" />
                </div>
                <textarea rows={2} style={{ ...field, resize: "vertical" }} value={p.description} onChange={(e) => setProject(p.id, "description", e.target.value)} placeholder="What did you build and what did you learn?" />
              </div>
            </div>
          ))}
          <button style={addBtn} onClick={addProject}>+ Add Project</button>
        </SectionCard>

        <SectionCard k="experience" label="Experience (optional)" badge={data.experience.length} isOpen={!!open["experience"]} onToggle={toggle}>
          {data.experience.map((e) => (
            <div key={e.id} style={{ background: "#F8F9FB", borderRadius: 10, padding: "12px 12px 10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Role</span>
                <button style={removeBtn} onClick={() => delExp(e.id)}>Remove</button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={twoCol}>
                  <input style={field} value={e.company} onChange={(ev) => setExp(e.id, "company", ev.target.value)} placeholder="Infosys" />
                  <input style={field} value={e.role} onChange={(ev) => setExp(e.id, "role", ev.target.value)} placeholder="Data Analyst Intern" />
                  <input style={field} value={e.duration} onChange={(ev) => setExp(e.id, "duration", ev.target.value)} placeholder="May – Aug 2024" />
                </div>
                <textarea rows={2} style={{ ...field, resize: "vertical" }} value={e.description} onChange={(ev) => setExp(e.id, "description", ev.target.value)} placeholder="What you did and what you achieved…" />
              </div>
            </div>
          ))}
          <button style={addBtn} onClick={addExp}>+ Add Experience</button>
        </SectionCard>

        <SectionCard k="certifications" label="Certifications" badge={data.certifications.length} isOpen={!!open["certifications"]} onToggle={toggle}>
          {data.certifications.map((c) => (
            <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input style={{ ...field, flex: "2 1 0" }} value={c.name} onChange={(e) => setCert(c.id, "name", e.target.value)} placeholder="Google Data Analytics" />
              <input style={{ ...field, flex: "1 1 0" }} value={c.issuer} onChange={(e) => setCert(c.id, "issuer", e.target.value)} placeholder="Coursera" />
              <input style={{ ...field, flex: "0 0 72px" }} value={c.year} onChange={(e) => setCert(c.id, "year", e.target.value)} placeholder="2024" />
              <button style={removeBtn} onClick={() => delCert(c.id)}>✕</button>
            </div>
          ))}
          <button style={addBtn} onClick={addCert}>+ Add Certification</button>
        </SectionCard>

        <SectionCard k="achievements" label="Achievements (optional)" isOpen={!!open["achievements"]} onToggle={toggle}>
          <label><span style={fLabel}>One achievement per line</span>
            <textarea rows={3} style={{ ...field, resize: "vertical" }} value={data.achievements} onChange={(e) => onChange({ ...data, achievements: e.target.value })} placeholder={"Won 1st place at HackFest 2024\nDean's List — 3 consecutive semesters"} />
          </label>
        </SectionCard>
      </div>

      {showImport && <ImportProjectModal orgId={orgId} onImport={importProject} onClose={() => setShowImport(false)} />}
    </>
  );
}

// ── Preview pane ──────────────────────────────────────────────────────────────

function ResumePreview({ data, template }: { data: ResumeData; template: Template }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(buildResumeHTML(data, template));
    doc.close();
  });
  return (
    <iframe
      ref={iframeRef}
      title="Resume preview"
      style={{ width: "100%", height: "100%", border: "none", borderRadius: 2 }}
    />
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function InstituteCareerResumeBuilder({ orgId }: { orgId: string }) {
  const [drafts, setDrafts]         = useState<{ id: string; name: string; template: Template; updated_at: string }[]>([]);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [draftName, setDraftName]   = useState("My Resume");
  const [template, setTemplate]     = useState<Template>("fresher");
  const [data, setData]             = useState<ResumeData>(EMPTY_DATA);
  const [saving, setSaving]         = useState(false);
  const [saveMsg, setSaveMsg]       = useState("");
  const [mobileTab, setMobileTab]   = useState<"edit" | "preview">("edit");
  const [showDraftList, setShowDraftList] = useState(false);
  const autoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch(`${API}/${orgId}/resume-drafts`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.success) setDrafts(d.drafts); })
      .finally(() => setDraftsLoaded(true));
  }, [orgId]);

  const triggerAutoSave = useCallback((d: ResumeData, t: Template, name: string, draftId: string | null) => {
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    autoSaveRef.current = setTimeout(() => void doSave(d, t, name, draftId), 2500);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleDataChange(d: ResumeData) {
    setData(d);
    triggerAutoSave(d, template, draftName, activeDraftId);
  }
  function handleTemplateChange(t: Template) {
    setTemplate(t);
    triggerAutoSave(data, t, draftName, activeDraftId);
  }

  async function doSave(d: ResumeData, t: Template, name: string, draftId: string | null) {
    setSaving(true);
    try {
      if (draftId) {
        const r = await fetch(`${API}/${orgId}/resume-drafts/${draftId}`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, template: t, data: d }),
        });
        const res = await r.json();
        if (res.success) {
          setDrafts((prev) => prev.map((dr) => dr.id === draftId ? { ...dr, name, template: t, updated_at: res.draft.updated_at } : dr));
          setSaveMsg("Saved");
          setTimeout(() => setSaveMsg(""), 2000);
        }
      } else {
        const r = await fetch(`${API}/${orgId}/resume-drafts`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, template: t, data: d }),
        });
        const res = await r.json();
        if (res.success) {
          setActiveDraftId(res.draft.id);
          setDrafts((prev) => [{ id: res.draft.id, name, template: t, updated_at: res.draft.updated_at }, ...prev]);
          setSaveMsg("Saved");
          setTimeout(() => setSaveMsg(""), 2000);
        }
      }
    } finally { setSaving(false); }
  }

  async function loadDraft(id: string) {
    const r = await fetch(`${API}/${orgId}/resume-drafts/${id}`, { credentials: "include" });
    const d = await r.json();
    if (d.success) {
      setActiveDraftId(d.draft.id);
      setDraftName(d.draft.name);
      setTemplate(d.draft.template);
      setData(d.draft.data ?? EMPTY_DATA);
      setShowDraftList(false);
    }
  }

  async function newDraft() {
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    setActiveDraftId(null);
    setDraftName("My Resume");
    setTemplate("fresher");
    setData(EMPTY_DATA);
    setShowDraftList(false);
  }

  async function deleteDraft(id: string) {
    await fetch(`${API}/${orgId}/resume-drafts/${id}`, { method: "DELETE", credentials: "include" });
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    if (activeDraftId === id) newDraft();
  }

  function downloadPDF() {
    const html = buildResumeHTML(data, template);
    const win  = window.open("", "_blank", "width=900,height=1200");
    if (!win) { alert("Please allow pop-ups for this site to download the PDF."); return; }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.addEventListener("load", () => { win.focus(); win.print(); });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0, minHeight: 0 }}>
      {/* Top bar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16, alignItems: "center" }}>
        {/* Draft name */}
        <input
          value={draftName}
          onChange={(e) => { setDraftName(e.target.value); triggerAutoSave(data, template, e.target.value, activeDraftId); }}
          style={{ flex: "1 1 150px", padding: "7px 12px", borderRadius: 9, border: "1px solid #E2E8F0", fontSize: 13.5, fontWeight: 600, color: "#0F172A", background: "#fff", outline: "none" }}
        />

        {/* Template toggle */}
        <div style={{ display: "flex", borderRadius: 9, border: "1px solid #E2E8F0", overflow: "hidden" }}>
          {(["fresher", "technical"] as Template[]).map((t) => (
            <button key={t} onClick={() => handleTemplateChange(t)}
              style={{ padding: "7px 14px", border: "none", fontSize: 12.5, fontWeight: 600, cursor: "pointer", background: template === t ? "#1D4ED8" : "#fff", color: template === t ? "#fff" : "#475569", transition: "all .12s" }}>
              {t === "fresher" ? "Fresher" : "Technical"}
            </button>
          ))}
        </div>

        {/* Draft list dropdown */}
        <div style={{ position: "relative" }}>
          <button onClick={() => setShowDraftList(!showDraftList)}
            style={{ padding: "7px 14px", borderRadius: 9, border: "1px solid #E2E8F0", background: "#fff", cursor: "pointer", fontSize: 12.5, fontWeight: 600, color: "#475569" }}>
            Drafts {drafts.length > 0 ? `(${drafts.length})` : ""}
          </button>
          {showDraftList && (
            <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, minWidth: 240, background: "#fff", borderRadius: 12, border: "1px solid #E2E8F0", boxShadow: "0 12px 36px rgba(16,39,74,.14)", zIndex: 100, padding: 8 }}>
              <button onClick={newDraft} style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1.5px dashed #CBD5E1", background: "#F8F9FB", cursor: "pointer", fontSize: 12.5, fontWeight: 600, color: "#1D4ED8", marginBottom: 6 }}>
                + New Draft
              </button>
              {drafts.map((d) => (
                <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 2px" }}>
                  <button onClick={() => loadDraft(d.id)}
                    style={{ flex: 1, textAlign: "left", padding: "7px 10px", borderRadius: 7, border: "none", background: activeDraftId === d.id ? "#EFF6FF" : "#F8F9FB", cursor: "pointer", fontSize: 12.5, color: "#0F172A", fontWeight: activeDraftId === d.id ? 700 : 400 }}>
                    {d.name}
                  </button>
                  <button onClick={() => deleteDraft(d.id)} style={{ padding: "5px 8px", border: "none", background: "none", cursor: "pointer", color: "#94a3b8", fontSize: 13, flexShrink: 0 }}>✕</button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Save status + PDF */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: "auto" }}>
          {saving && <span style={{ fontSize: 12, color: "#94a3b8" }}>Saving…</span>}
          {saveMsg && <span style={{ fontSize: 12, color: "#0a7040", fontWeight: 600 }}>✓ {saveMsg}</span>}
          <button
            onClick={() => void doSave(data, template, draftName, activeDraftId)}
            disabled={saving}
            style={{ padding: "7px 16px", borderRadius: 9, border: "1px solid #E2E8F0", background: "#fff", cursor: "pointer", fontSize: 12.5, fontWeight: 600, color: "#475569" }}>
            Save
          </button>
          <button onClick={downloadPDF}
            style={{ padding: "7px 18px", borderRadius: 9, border: "none", background: "#1D4ED8", color: "#fff", fontWeight: 600, fontSize: 12.5, cursor: "pointer", boxShadow: "0 1px 3px rgba(29,78,216,.2)", display: "flex", alignItems: "center", gap: 6 }}>
            ↓ Download PDF
          </button>
        </div>
      </div>

      {/* Mobile tab toggle */}
      <div style={{ display: "none", gap: 0, marginBottom: 12, borderRadius: 9, border: "1px solid #E2E8F0", overflow: "hidden", width: "fit-content" }} className="resume-mobile-tabs">
        {(["edit", "preview"] as const).map((t) => (
          <button key={t} onClick={() => setMobileTab(t)}
            style={{ padding: "7px 20px", border: "none", fontSize: 12.5, fontWeight: 600, cursor: "pointer", background: mobileTab === t ? "#1D4ED8" : "#fff", color: mobileTab === t ? "#fff" : "#475569" }}>
            {t === "edit" ? "Edit" : "Preview"}
          </button>
        ))}
      </div>

      <style>{`
        @media (max-width: 700px) {
          .resume-mobile-tabs { display: flex !important; }
          .resume-pane-editor { display: ${mobileTab === "edit"    ? "flex" : "none"} !important; }
          .resume-pane-preview { display: ${mobileTab === "preview" ? "block" : "none"} !important; }
          .resume-split { flex-direction: column !important; }
        }
      `}</style>

      {/* Split layout */}
      <div className="resume-split" style={{ display: "flex", gap: 20, alignItems: "flex-start", minHeight: 0 }}>
        {/* Editor */}
        <div className="resume-pane-editor" style={{ flex: "0 0 42%", minWidth: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 0 }}>
          <ResumeEditor data={data} onChange={handleDataChange} orgId={orgId} template={template} />
        </div>

        {/* Preview */}
        <div className="resume-pane-preview" style={{ flex: "1 1 58%", minWidth: 0, position: "sticky", top: 0 }}>
          <div style={{ background: "#F1F5F9", borderRadius: 14, padding: 12, height: "calc(100vh - 220px)", minHeight: 500 }}>
            <div style={{ background: "#fff", borderRadius: 8, height: "100%", overflow: "auto", boxShadow: "0 2px 8px rgba(15,23,42,.08)" }}>
              <ResumePreview data={data} template={template} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
