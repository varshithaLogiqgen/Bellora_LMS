"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import UserAvatar from "../../../_components/UserAvatar";
import { fetchMe } from "../../../_lib/meCache";
import { API_BASE } from "../../../_lib/api";

const API = `${API_BASE}/auth/institute-student-profile`;

type ExtraLink = { label: string; url: string };
type FeaturedProject = {
  title: string;
  description: string;
  tools: string;
  repo_url: string;
  demo_url: string;
  career_project_id: string | null;
};
type Education = { degree: string; institution: string; years: string };
type Certificate = { course_name: string; batch_name: string; issued_at: string };

type Profile = {
  headline: string;
  target_role: string;
  about: string;
  skills: string[];
  github_url: string;
  linkedin_url: string;
  portfolio_url: string;
  extra_links: ExtraLink[];
  featured_projects: FeaturedProject[];
  education: Education[];
  updated_at: string | null;
};

type Context = {
  studentId: string;
  batches: string[];
  instituteName: string;
  certificates: Certificate[];
  user: { full_name: string; email: string; avatar_url: string | null };
};

const emptyProfile: Profile = {
  headline: "", target_role: "", about: "", skills: [],
  github_url: "", linkedin_url: "", portfolio_url: "",
  extra_links: [], featured_projects: [], education: [],
  updated_at: null,
};

function ExternalLinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      style={{ flexShrink: 0 }}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

function linkIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes("github")) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
  if (l.includes("linkedin")) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
  if (l.includes("portfolio") || l.includes("website")) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
  if (l.includes("kaggle")) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M18.825 23.859c-.022.092-.117.141-.281.141h-3.139c-.187 0-.351-.082-.492-.248l-5.178-6.589-1.448 1.374v5.111c0 .235-.117.352-.351.352H5.505c-.236 0-.354-.117-.354-.352V.353c0-.233.118-.353.354-.353h2.431c.234 0 .351.12.351.353v14.343l6.203-6.272c.165-.165.33-.246.495-.246h3.239c.144 0 .236.06.281.18.046.149.034.233-.035.281L12.545 14.6l6.316 8.981c.07.117.082.221.035.328l-.071-.05z" />
    </svg>
  );
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

export default function StudentProfilePage() {
  const [orgId, setOrgId] = useState("");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [ctx, setCtx] = useState<Context | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [saveErr, setSaveErr] = useState("");

  // Edit form state
  const [form, setForm] = useState<Profile>(emptyProfile);
  const [newSkill, setNewSkill] = useState("");
  const [newLinkLabel, setNewLinkLabel] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const m = (data.memberships ?? []).find(
          (x: { organization_type: string; role: string }) =>
            x.organization_type === "institute" && x.role === "student",
        );
        if (m) setOrgId(m.organization_id);
        else setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const loadProfile = useCallback(() => {
    if (!orgId) return;
    fetch(`${API}/${orgId}`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success: boolean; profile: Profile; context: Context }) => {
        if (d.success) {
          const p = d.profile;
          setProfile({
            ...p,
            skills: p.skills ?? [],
            extra_links: p.extra_links ?? [],
            featured_projects: p.featured_projects ?? [],
            education: p.education ?? [],
          });
          setCtx(d.context);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  function openEdit() {
    setForm(JSON.parse(JSON.stringify(profile)));
    setSaveMsg("");
    setSaveErr("");
    setNewSkill("");
    setNewLinkLabel("");
    setNewLinkUrl("");
    setEditing(true);
  }

  async function saveProfile() {
    setSaving(true);
    setSaveErr("");
    setSaveMsg("");
    try {
      const res = await fetch(`${API}/${orgId}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await res.json() as { success: boolean; message?: string };
      if (!res.ok || !d.success) {
        setSaveErr(d.message ?? "Failed to save");
        setSaving(false);
        return;
      }
      setSaveMsg("Profile saved!");
      setProfile(form);
      setTimeout(() => {
        setEditing(false);
        loadProfile();
      }, 600);
    } catch {
      setSaveErr("Network error");
    }
    setSaving(false);
  }

  function addSkill() {
    const s = newSkill.trim();
    if (!s || form.skills.includes(s)) return;
    setForm({ ...form, skills: [...form.skills, s] });
    setNewSkill("");
  }

  function removeSkill(i: number) {
    setForm({ ...form, skills: form.skills.filter((_, idx) => idx !== i) });
  }

  function addExtraLink() {
    const label = newLinkLabel.trim();
    const url = newLinkUrl.trim();
    if (!label || !url) return;
    setForm({ ...form, extra_links: [...form.extra_links, { label, url }] });
    setNewLinkLabel("");
    setNewLinkUrl("");
  }

  function removeExtraLink(i: number) {
    setForm({ ...form, extra_links: form.extra_links.filter((_, idx) => idx !== i) });
  }

  function updateProject(i: number, field: keyof FeaturedProject, value: string) {
    const projects = [...form.featured_projects];
    projects[i] = { ...projects[i], [field]: value };
    setForm({ ...form, featured_projects: projects });
  }

  function addProject() {
    if (form.featured_projects.length >= 3) return;
    setForm({
      ...form,
      featured_projects: [
        ...form.featured_projects,
        { title: "", description: "", tools: "", repo_url: "", demo_url: "", career_project_id: null },
      ],
    });
  }

  function removeProject(i: number) {
    setForm({ ...form, featured_projects: form.featured_projects.filter((_, idx) => idx !== i) });
  }

  function updateEducation(i: number, field: keyof Education, value: string) {
    const edu = [...form.education];
    edu[i] = { ...edu[i], [field]: value };
    setForm({ ...form, education: edu });
  }

  function addEducation() {
    if (form.education.length >= 5) return;
    setForm({ ...form, education: [...form.education, { degree: "", institution: "", years: "" }] });
  }

  function removeEducation(i: number) {
    setForm({ ...form, education: form.education.filter((_, idx) => idx !== i) });
  }

  if (loading) return <p className={styles.empty}>Loading profile…</p>;
  if (!ctx) return <p className={styles.empty}>Could not load profile.</p>;

  const { user } = ctx;
  const hasProfile = profile.headline || profile.about || profile.skills.length > 0;

  const allLinks: { label: string; url: string }[] = [];
  if (profile.github_url) allLinks.push({ label: "GitHub", url: profile.github_url });
  if (profile.linkedin_url) allLinks.push({ label: "LinkedIn", url: profile.linkedin_url });
  if (profile.portfolio_url) allLinks.push({ label: "Portfolio", url: profile.portfolio_url });
  for (const lnk of profile.extra_links) {
    if (lnk.url) allLinks.push(lnk);
  }

  // ─── Shared inline styles ───
  const card: React.CSSProperties = {
    background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4",
    boxShadow: "0 1px 3px rgba(26,63,106,0.06)", overflow: "hidden",
  };
  const cardBody: React.CSSProperties = { padding: "20px 24px" };
  const sectionTitle: React.CSSProperties = {
    fontSize: 15, fontWeight: 700, color: "#0F172A", margin: "0 0 14px",
    display: "flex", alignItems: "center", gap: 8,
  };
  const badge: React.CSSProperties = {
    display: "inline-block", padding: "4px 12px", borderRadius: 6,
    fontSize: 13, fontWeight: 500, background: "#f1f5f9", color: "#334155",
    border: "1px solid #e2e8f0",
  };
  const linkRow: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 10, padding: "10px 0",
    borderBottom: "1px solid #f1f5f9", fontSize: 14, color: "#334155",
  };

  const inputStyle: React.CSSProperties = {
    width: "100%", padding: "9px 12px", border: "1.5px solid #e3eaf4",
    borderRadius: 8, fontSize: 14, color: "#374151", background: "#fff",
    boxSizing: "border-box", fontFamily: "inherit", outline: "none",
  };
  const textareaStyle: React.CSSProperties = {
    ...inputStyle, minHeight: 80, resize: "vertical" as const,
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 13, fontWeight: 500, color: "#374151", marginBottom: 4, display: "block",
  };
  const btnPrimary: React.CSSProperties = {
    padding: "9px 22px", background: "#1D4ED8", color: "#fff",
    border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600,
    cursor: "pointer", fontFamily: "inherit",
  };
  const btnOutline: React.CSSProperties = {
    padding: "9px 22px", background: "#fff", color: "#1D4ED8",
    border: "1.5px solid #1D4ED8", borderRadius: 8, fontSize: 14,
    fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
  };

  return (
    <>
      {/* Page heading */}
      <div className={styles.pageHeading}>
        <div>
          <h1>My Profile</h1>
          <p>Your professional profile and institute record.</p>
        </div>
      </div>

      {/* ─── Hero card ─── */}
      <div style={{ ...card, marginBottom: 20, padding: "28px 32px", display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
        <UserAvatar
          name={user.full_name}
          avatarUrl={user.avatar_url}
          size={80}
          style={{ background: "#1D4ED8", color: "#fff", fontSize: 28, fontWeight: 700, letterSpacing: "0.03em" }}
        />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: "#0F172A", margin: 0, lineHeight: 1.3 }}>
            {user.full_name}
          </h2>
          {profile.headline && (
            <p style={{ fontSize: 14, color: "#475569", margin: "4px 0 0" }}>{profile.headline}</p>
          )}
          {ctx.batches.length > 0 && (
            <p style={{ fontSize: 13, color: "#6b7f9a", margin: "4px 0 0" }}>
              {ctx.batches.join(", ")}
            </p>
          )}
          {/* Quick link pills */}
          {allLinks.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              {allLinks.slice(0, 4).map((lnk, i) => (
                <a key={i} href={lnk.url} target="_blank" rel="noopener noreferrer"
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 6,
                    padding: "6px 14px", borderRadius: 8, border: "1px solid #e2e8f0",
                    background: "#fff", fontSize: 13, fontWeight: 500, color: "#334155",
                    textDecoration: "none",
                  }}>
                  {linkIcon(lnk.label)}
                  {lnk.label}
                  <ExternalLinkIcon />
                </a>
              ))}
            </div>
          )}
        </div>
        <button onClick={openEdit} style={{
          ...btnPrimary, display: "inline-flex", alignItems: "center", gap: 8,
          alignSelf: "flex-start", whiteSpace: "nowrap",
        }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
          Edit Professional Profile
        </button>
      </div>

      {/* ─── Two-column layout ─── */}
      <div className="profile-two-col" style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 20, alignItems: "start" }}>
        {/* Left column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* About */}
          <div style={card}>
            <div style={cardBody}>
              <h3 style={sectionTitle}>About</h3>
              {profile.about ? (
                <p style={{ fontSize: 14, color: "#334155", lineHeight: 1.65, margin: 0, whiteSpace: "pre-wrap" }}>
                  {profile.about}
                </p>
              ) : (
                <p style={{ fontSize: 14, color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                  Tell recruiters and mentors about yourself, your interests, and what you&apos;re working on.
                </p>
              )}
              {/* Skills */}
              <h3 style={{ ...sectionTitle, marginTop: 20 }}>Skills</h3>
              {profile.skills.length > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {profile.skills.map((s, i) => (
                    <span key={i} style={badge}>{s}</span>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 14, color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                  Add skills like SQL, Python, Power BI to show what you know.
                </p>
              )}
            </div>
          </div>

          {/* Featured Work */}
          <div style={card}>
            <div style={cardBody}>
              <h3 style={sectionTitle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                  <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                </svg>
                Featured Work
              </h3>
              {profile.featured_projects.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  {profile.featured_projects.map((p, i) => (
                    <div key={i} style={{
                      padding: 16, borderRadius: 10, border: "1px solid #e4ebf4",
                      background: "#fafbfc",
                    }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                        <span style={{
                          width: 40, height: 40, borderRadius: 10, background: "#f1f5f9",
                          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                        }}>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569"
                            strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                            <line x1="8" y1="21" x2="16" y2="21" />
                            <line x1="12" y1="17" x2="12" y2="21" />
                          </svg>
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ fontSize: 15, color: "#0F172A" }}>{p.title}</strong>
                          <p style={{ fontSize: 13, color: "#475569", margin: "4px 0 0", lineHeight: 1.5 }}>
                            {p.description}
                          </p>
                          {p.tools && (
                            <p style={{ fontSize: 12, color: "#6b7f9a", margin: "6px 0 0" }}>
                              Tools: {p.tools}
                            </p>
                          )}
                          {(p.repo_url || p.demo_url) && (
                            <div style={{ display: "flex", gap: 16, marginTop: 10 }}>
                              {p.repo_url && (
                                <a href={p.repo_url} target="_blank" rel="noopener noreferrer"
                                  style={{ fontSize: 13, color: "#1D4ED8", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none" }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" />
                                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                                  </svg>
                                  View repository
                                  <ExternalLinkIcon />
                                </a>
                              )}
                              {p.demo_url && (
                                <a href={p.demo_url} target="_blank" rel="noopener noreferrer"
                                  style={{ fontSize: 13, color: "#dc2626", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none" }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <polygon points="5 3 19 12 5 21 5 3" />
                                  </svg>
                                  Live demo
                                  <ExternalLinkIcon />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 14, color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                  Showcase up to 3 projects you&apos;ve built. Add a title, what you did, and links.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Online Profiles */}
          <div style={card}>
            <div style={cardBody}>
              <h3 style={sectionTitle}>Online Profiles</h3>
              {allLinks.length > 0 ? (
                <div>
                  {allLinks.map((lnk, i) => (
                    <div key={i} style={{ ...linkRow, borderBottom: i < allLinks.length - 1 ? "1px solid #f1f5f9" : "none" }}>
                      <span style={{ color: "#475569" }}>{linkIcon(lnk.label)}</span>
                      <span style={{ flex: 1 }}>{lnk.label}</span>
                      <a href={lnk.url} target="_blank" rel="noopener noreferrer"
                        style={{ color: "#1D4ED8", display: "flex" }}>
                        <ExternalLinkIcon />
                      </a>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 13, color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                  Add your GitHub or portfolio link.
                </p>
              )}
            </div>
          </div>

          {/* Education & Credentials */}
          <div style={card}>
            <div style={cardBody}>
              <h3 style={sectionTitle}>Education &amp; Credentials</h3>
              {profile.education.length > 0 && profile.education.map((e, i) => (
                <div key={i} style={{
                  display: "flex", alignItems: "flex-start", gap: 10,
                  padding: "10px 0",
                  borderBottom: i < profile.education.length - 1 ? "1px solid #f1f5f9" : "none",
                }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8"
                    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
                    aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                    <path d="M6 12v5c3 3 9 3 12 0v-5" />
                  </svg>
                  <div>
                    <strong style={{ fontSize: 14, color: "#0F172A" }}>{e.degree}</strong>
                    <p style={{ fontSize: 13, color: "#475569", margin: "2px 0 0" }}>{e.institution}</p>
                    {e.years && <p style={{ fontSize: 12, color: "#6b7f9a", margin: "2px 0 0" }}>{e.years}</p>}
                  </div>
                </div>
              ))}
              {profile.education.length === 0 && (
                <p style={{ fontSize: 13, color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                  Add your education details.
                </p>
              )}
              {/* Bellora certificates */}
              {ctx.certificates.length > 0 && (
                <>
                  <h4 style={{ fontSize: 13, fontWeight: 600, color: "#475569", margin: "16px 0 8px" }}>
                    Bellora Certificates
                  </h4>
                  {ctx.certificates.map((c, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 13, color: "#334155" }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#16a34a"
                        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                        <polyline points="22 4 12 14.01 9 11.01" />
                      </svg>
                      {c.course_name}
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          {/* Institute Record */}
          <div style={card}>
            <div style={cardBody}>
              <h3 style={sectionTitle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
                Institute Record
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <span style={{ fontSize: 12, color: "#6b7f9a" }}>Student</span>
                  <p style={{ fontSize: 14, fontWeight: 600, color: "#0F172A", margin: "2px 0 0" }}>
                    {user.full_name}
                  </p>
                </div>
                <div>
                  <span style={{ fontSize: 12, color: "#6b7f9a" }}>Batch</span>
                  <p style={{ fontSize: 14, fontWeight: 600, color: "#0F172A", margin: "2px 0 0" }}>
                    {ctx.batches[0] ?? "—"}
                  </p>
                </div>
              </div>
              {ctx.studentId && (
                <p style={{ fontSize: 12, color: "#6b7f9a", marginTop: 8 }}>
                  ID: {ctx.studentId}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ─── Edit modal ─── */}
      {editing && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 1000,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "rgba(15,23,42,0.5)", padding: 16,
        }} onClick={(e) => { if (e.target === e.currentTarget) setEditing(false); }}>
          <div style={{
            background: "#fff", borderRadius: 16, width: "100%", maxWidth: 680,
            maxHeight: "90vh", overflow: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
          }}>
            {/* Modal header */}
            <div style={{
              padding: "20px 28px 16px", borderBottom: "1px solid #e4ebf4",
              display: "flex", alignItems: "center", justifyContent: "space-between",
              position: "sticky", top: 0, background: "#fff", zIndex: 1, borderRadius: "16px 16px 0 0",
            }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0F172A", margin: 0 }}>
                Edit Professional Profile
              </h2>
              <button onClick={() => setEditing(false)} aria-label="Close"
                style={{ background: "none", border: "none", cursor: "pointer", padding: 4, color: "#64748b" }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div style={{ padding: "20px 28px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
              {saveErr && (
                <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "10px 16px", fontSize: 14 }}>
                  {saveErr}
                </div>
              )}
              {saveMsg && (
                <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", borderRadius: 8, padding: "10px 16px", fontSize: 14 }}>
                  {saveMsg}
                </div>
              )}

              {/* Headline & Target role */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <label style={labelStyle}>Professional headline</label>
                  <input style={inputStyle} placeholder="e.g. Aspiring Data Analyst"
                    value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })}
                    maxLength={200} />
                </div>
                <div>
                  <label style={labelStyle}>Target role</label>
                  <input style={inputStyle} placeholder="e.g. Data Analyst"
                    value={form.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })}
                    maxLength={200} />
                </div>
              </div>

              {/* About */}
              <div>
                <label style={labelStyle}>About</label>
                <textarea style={textareaStyle} placeholder="A short summary about yourself…"
                  value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })}
                  maxLength={2000} />
              </div>

              {/* Skills */}
              <div>
                <label style={labelStyle}>Skills</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                  {form.skills.map((s, i) => (
                    <span key={i} style={{
                      ...badge, display: "inline-flex", alignItems: "center", gap: 4,
                    }}>
                      {s}
                      <button onClick={() => removeSkill(i)} aria-label={`Remove ${s}`}
                        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: "#94a3b8", lineHeight: 1, fontSize: 16 }}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input style={{ ...inputStyle, flex: 1 }} placeholder="Add a skill…"
                    value={newSkill} onChange={(e) => setNewSkill(e.target.value)}
                    maxLength={50}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSkill(); } }} />
                  <button onClick={addSkill} type="button" style={btnOutline}>Add</button>
                </div>
              </div>

              {/* Online profiles */}
              <div>
                <label style={labelStyle}>Online profiles</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 10px", alignItems: "center" }}>
                    <span style={{ fontSize: 13, color: "#475569", fontWeight: 500 }}>GitHub</span>
                    <input style={inputStyle} placeholder="https://github.com/username"
                      value={form.github_url} onChange={(e) => setForm({ ...form, github_url: e.target.value })} />
                    <span style={{ fontSize: 13, color: "#475569", fontWeight: 500 }}>LinkedIn</span>
                    <input style={inputStyle} placeholder="https://linkedin.com/in/username"
                      value={form.linkedin_url} onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })} />
                    <span style={{ fontSize: 13, color: "#475569", fontWeight: 500 }}>Portfolio</span>
                    <input style={inputStyle} placeholder="https://yourportfolio.com"
                      value={form.portfolio_url} onChange={(e) => setForm({ ...form, portfolio_url: e.target.value })} />
                  </div>
                  {form.extra_links.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {form.extra_links.map((lnk, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 13, color: "#475569", minWidth: 60 }}>{lnk.label}</span>
                          <span style={{ fontSize: 13, color: "#64748b", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {lnk.url}
                          </span>
                          <button onClick={() => removeExtraLink(i)} aria-label={`Remove ${lnk.label}`}
                            style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 15, padding: 2 }}>
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input style={{ ...inputStyle, width: 120 }} placeholder="Label"
                      value={newLinkLabel} onChange={(e) => setNewLinkLabel(e.target.value)} maxLength={50} />
                    <input style={{ ...inputStyle, flex: 1 }} placeholder="https://…"
                      value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} />
                    <button onClick={addExtraLink} type="button" style={btnOutline}>Add</button>
                  </div>
                </div>
              </div>

              {/* Featured projects */}
              <div>
                <label style={labelStyle}>Featured projects (up to 3)</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {form.featured_projects.map((p, i) => (
                    <div key={i} style={{
                      padding: 14, borderRadius: 10, border: "1px solid #e4ebf4",
                      background: "#fafbfc", position: "relative",
                    }}>
                      <button onClick={() => removeProject(i)} aria-label="Remove project"
                        style={{
                          position: "absolute", top: 8, right: 8, background: "none",
                          border: "none", cursor: "pointer", color: "#dc2626", fontSize: 16,
                        }}>×</button>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <input style={inputStyle} placeholder="Project title"
                          value={p.title} onChange={(e) => updateProject(i, "title", e.target.value)} maxLength={200} />
                        <textarea style={{ ...textareaStyle, minHeight: 60 }} placeholder="What you built and your role"
                          value={p.description} onChange={(e) => updateProject(i, "description", e.target.value)} maxLength={1000} />
                        <input style={inputStyle} placeholder="Tools used (e.g. Python, Pandas, PostgreSQL)"
                          value={p.tools} onChange={(e) => updateProject(i, "tools", e.target.value)} maxLength={500} />
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                          <input style={inputStyle} placeholder="Repository URL"
                            value={p.repo_url} onChange={(e) => updateProject(i, "repo_url", e.target.value)} />
                          <input style={inputStyle} placeholder="Live demo URL"
                            value={p.demo_url} onChange={(e) => updateProject(i, "demo_url", e.target.value)} />
                        </div>
                      </div>
                    </div>
                  ))}
                  {form.featured_projects.length < 3 && (
                    <button onClick={addProject} type="button"
                      style={{ ...btnOutline, alignSelf: "flex-start", fontSize: 13, padding: "7px 16px" }}>
                      + Add project
                    </button>
                  )}
                </div>
              </div>

              {/* Education */}
              <div>
                <label style={labelStyle}>Education</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {form.education.map((e, i) => (
                    <div key={i} style={{
                      padding: 14, borderRadius: 10, border: "1px solid #e4ebf4",
                      background: "#fafbfc", position: "relative",
                    }}>
                      <button onClick={() => removeEducation(i)} aria-label="Remove education"
                        style={{
                          position: "absolute", top: 8, right: 8, background: "none",
                          border: "none", cursor: "pointer", color: "#dc2626", fontSize: 16,
                        }}>×</button>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <input style={inputStyle} placeholder="Degree (e.g. B.Tech in CSE)"
                          value={e.degree} onChange={(ev) => updateEducation(i, "degree", ev.target.value)} maxLength={200} />
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                          <input style={inputStyle} placeholder="Institution"
                            value={e.institution} onChange={(ev) => updateEducation(i, "institution", ev.target.value)} maxLength={200} />
                          <input style={inputStyle} placeholder="Years (e.g. 2021 – 2025)"
                            value={e.years} onChange={(ev) => updateEducation(i, "years", ev.target.value)} maxLength={50} />
                        </div>
                      </div>
                    </div>
                  ))}
                  {form.education.length < 5 && (
                    <button onClick={addEducation} type="button"
                      style={{ ...btnOutline, alignSelf: "flex-start", fontSize: 13, padding: "7px 16px" }}>
                      + Add education
                    </button>
                  )}
                </div>
              </div>

              {/* Save / Cancel */}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, borderTop: "1px solid #e4ebf4", paddingTop: 16 }}>
                <button onClick={() => setEditing(false)} style={btnOutline}>Cancel</button>
                <button onClick={() => void saveProfile()} disabled={saving} style={{
                  ...btnPrimary, opacity: saving ? 0.6 : 1,
                }}>
                  {saving ? "Saving…" : "Save profile"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Responsive override */}
      <style>{`
        @media (max-width: 768px) {
          .profile-two-col {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </>
  );
}
