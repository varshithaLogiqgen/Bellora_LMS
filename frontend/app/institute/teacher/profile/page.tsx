"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchMe } from "../../../_lib/meCache";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import p from "./TeacherProfile.module.css";

const API = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api"}/auth`;

type Certification = { name: string; issuer: string; year: string };

type ProfileData = {
  bio: string;
  teaching_summary: string;
  years_experience: number | null;
  qualification: string;
  specializations: string[];
  certifications: Certification[];
  linkedin_url: string;
  website_url: string;
};

const empty: ProfileData = {
  bio: "",
  teaching_summary: "",
  years_experience: null,
  qualification: "",
  specializations: [],
  certifications: [],
  linkedin_url: "",
  website_url: "",
};

function emptyCert(): Certification {
  return { name: "", issuer: "", year: "" };
}

export default function TeacherProfilePage() {
  const router = useRouter();
  const [orgId, setOrgId] = useState("");
  const [profile, setProfile] = useState<ProfileData>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  // Specialization tag input
  const [specInput, setSpecInput] = useState("");
  // New certification row (before adding)
  const [newCert, setNewCert] = useState<Certification>(emptyCert());

  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const me = await fetchMe();
        const inst = me.memberships.find(
          (m) => m.organization_type === "institute" && m.role === "teacher",
        );
        if (!inst) { router.replace("/dashboard"); return; }
        if (!active) return;
        setOrgId(inst.organization_id);

        const res = await fetch(`${API}/institute-teacher-profile/${inst.organization_id}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error("Could not load profile");
        const data = await res.json();
        if (active) {
          setProfile({ ...empty, ...data.profile });
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load");
          setLoading(false);
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  async function save() {
    if (!orgId || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`${API}/institute-teacher-profile/${orgId}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Save failed");
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function addSpec() {
    const tag = specInput.trim().toLowerCase();
    if (!tag || profile.specializations.includes(tag)) { setSpecInput(""); return; }
    setProfile((p) => ({ ...p, specializations: [...p.specializations, tag] }));
    setSpecInput("");
  }

  function removeSpec(tag: string) {
    setProfile((p) => ({ ...p, specializations: p.specializations.filter((s) => s !== tag) }));
  }

  function addCert() {
    if (!newCert.name.trim()) return;
    setProfile((p) => ({ ...p, certifications: [...p.certifications, { ...newCert }] }));
    setNewCert(emptyCert());
  }

  function removeCert(idx: number) {
    setProfile((p) => ({ ...p, certifications: p.certifications.filter((_, i) => i !== idx) }));
  }

  if (loading) {
    return (
      <div className={styles.panel}>
        <p className={styles.empty}>Loading profile…</p>
      </div>
    );
  }

  return (
    <div className={p.page}>
      {/* Header */}
      <div className={p.header}>
        <div className={p.headerText}>
          <h2>Tutor Profile</h2>
          <p>Manage your professional profile</p>
        </div>
        <span className={`${styles.badge} ${styles.green}`}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          Verified
        </span>
      </div>

      {error && <div className={p.errorBanner}>{error}</div>}

      {/* About */}
      <section className={p.section}>
        <h3 className={p.sectionTitle}>About</h3>

        <div className={p.field}>
          <label className={p.label}>
            Bio <span className={p.required}>*</span>
          </label>
          <div className={p.textareaWrap}>
            <textarea
              className={p.textarea}
              rows={4}
              maxLength={2000}
              placeholder="Tell students about your background and experience…"
              value={profile.bio}
              onChange={(e) => setProfile((v) => ({ ...v, bio: e.target.value }))}
            />
            <span className={p.charCount}>{profile.bio.length}/2000</span>
          </div>
        </div>

        <div className={p.field}>
          <label className={p.label}>
            Teaching summary <span className={p.optional}>Optional</span>
          </label>
          <textarea
            className={p.textarea}
            rows={3}
            maxLength={1000}
            placeholder="Brief summary of your teaching approach"
            value={profile.teaching_summary}
            onChange={(e) => setProfile((v) => ({ ...v, teaching_summary: e.target.value }))}
          />
        </div>
      </section>

      {/* Credentials */}
      <section className={p.section}>
        <h3 className={p.sectionTitle}>Credentials</h3>

        <div className={p.row}>
          <div className={p.field}>
            <label className={p.label}>
              Years of experience <span className={p.required}>*</span>
            </label>
            <input
              className={p.input}
              type="number"
              min={0}
              max={80}
              placeholder="e.g. 4"
              value={profile.years_experience ?? ""}
              onChange={(e) =>
                setProfile((v) => ({
                  ...v,
                  years_experience: e.target.value === "" ? null : Number(e.target.value),
                }))
              }
            />
          </div>

          <div className={p.field}>
            <label className={p.label}>
              Qualification <span className={p.required}>*</span>
            </label>
            <input
              className={p.input}
              type="text"
              placeholder="e.g. MSc Computer Science"
              value={profile.qualification}
              onChange={(e) => setProfile((v) => ({ ...v, qualification: e.target.value }))}
            />
          </div>
        </div>

        <div className={p.field}>
          <label className={p.label}>
            Specializations <span className={p.required}>*</span>
          </label>
          <div className={p.tagInputRow}>
            <input
              className={p.input}
              type="text"
              placeholder="e.g. Python, React, ML"
              value={specInput}
              onChange={(e) => setSpecInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addSpec(); }
              }}
            />
            <button className={p.addBtn} type="button" onClick={addSpec}>Add</button>
          </div>
          {profile.specializations.length > 0 && (
            <div className={p.tagList}>
              {profile.specializations.map((tag) => (
                <span key={tag} className={p.tag}>
                  {tag}
                  <button
                    type="button"
                    className={p.tagRemove}
                    aria-label={`Remove ${tag}`}
                    onClick={() => removeSpec(tag)}
                  >×</button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Certifications */}
        <div className={p.field}>
          <label className={p.label}>
            Certifications <span className={p.optional}>Optional</span>
          </label>
          <p className={p.hint}>Add your professional certifications</p>

          <div className={p.certInputGrid}>
            <input
              className={p.input}
              type="text"
              placeholder="Name"
              value={newCert.name}
              onChange={(e) => setNewCert((c) => ({ ...c, name: e.target.value }))}
            />
            <input
              className={p.input}
              type="text"
              placeholder="Issuer"
              value={newCert.issuer}
              onChange={(e) => setNewCert((c) => ({ ...c, issuer: e.target.value }))}
            />
            <input
              className={p.input}
              type="text"
              placeholder="Year"
              value={newCert.year}
              onChange={(e) => setNewCert((c) => ({ ...c, year: e.target.value }))}
            />
            <button className={p.addBtn} type="button" onClick={addCert}>Add</button>
          </div>

          {profile.certifications.length > 0 && (
            <ul className={p.certList}>
              {profile.certifications.map((cert, i) => (
                <li key={i} className={p.certItem}>
                  <span className={p.certLabel}>
                    <strong>{cert.name}</strong>
                    {cert.issuer && <> — <span>{cert.issuer}</span></>}
                    {cert.year && <> <span className={p.certYear}>({cert.year})</span></>}
                  </span>
                  <button
                    type="button"
                    className={p.removeBtn}
                    onClick={() => removeCert(i)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Links */}
      <section className={p.section}>
        <h3 className={p.sectionTitle}>Links</h3>

        <div className={p.field}>
          <label className={p.label}>LinkedIn</label>
          <div className={p.inputWithPrefix}>
            <span className={p.inputPrefix}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
                <rect x="2" y="9" width="4" height="12" />
                <circle cx="4" cy="4" r="2" />
              </svg>
            </span>
            <input
              className={`${p.input} ${p.inputPrefixed}`}
              type="url"
              placeholder="https://linkedin.com/in/..."
              value={profile.linkedin_url}
              onChange={(e) => setProfile((v) => ({ ...v, linkedin_url: e.target.value }))}
            />
          </div>
        </div>

        <div className={p.field}>
          <label className={p.label}>Website</label>
          <div className={p.inputWithPrefix}>
            <span className={p.inputPrefix}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            </span>
            <input
              className={`${p.input} ${p.inputPrefixed}`}
              type="url"
              placeholder="https://..."
              value={profile.website_url}
              onChange={(e) => setProfile((v) => ({ ...v, website_url: e.target.value }))}
            />
          </div>
        </div>
      </section>

      {/* Save */}
      <div className={p.actions}>
        {saved && (
          <span className={p.savedMsg}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            Profile saved
          </span>
        )}
        <button
          className={styles.primaryButton}
          type="button"
          onClick={save}
          disabled={saving || !orgId}
        >
          {saving ? "Saving…" : "Save profile"}
        </button>
      </div>
    </div>
  );
}
