"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import st from "./StudentSettings.module.css";
import AvatarUploader from "../../../_components/AvatarUploader";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const AUTH = `${BASE}/auth`;

type Tab = "profile" | "security" | "notifications";

type Me = { full_name: string; email: string; avatar_url?: string | null };

export default function StudentSettingsPage() {
  const [activeTab, setActiveTab] = useState<Tab>("profile");

  // User data
  const [me, setMe] = useState<Me | null>(null);
  const [orgId, setOrgId] = useState("");
  const [fullName, setFullName] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState("");
  const [profileError, setProfileError] = useState("");

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Enrollment
  const [studentId, setStudentId] = useState("");
  const [currentBatch, setCurrentBatch] = useState("");

  // Password
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  // Notifications (client-side only)
  const [notifAnnouncements, setNotifAnnouncements] = useState(true);
  const [notifAssignments, setNotifAssignments] = useState(true);
  const [notifGrades, setNotifGrades] = useState(true);
  const [notifCertificates, setNotifCertificates] = useState(true);

  useEffect(() => {
    void fetch(`${AUTH}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { user?: Me; memberships?: { organization_id: string; organization_type: string; role: string }[] }) => {
        if (d.user) {
          setMe(d.user);
          setFullName(d.user.full_name);
          setAvatarUrl(d.user.avatar_url ?? null);
        }
        const m = d.memberships?.find((x) => x.organization_type === "institute" && x.role === "student");
        if (m) setOrgId(m.organization_id);
      });
  }, []);

  useEffect(() => {
    if (!orgId) return;
    void fetch(`${AUTH}/institute-student-dashboard/${orgId}/profile`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success?: boolean; studentId?: string; currentBatch?: string | null }) => {
        if (d.success) {
          setStudentId(d.studentId ?? "");
          setCurrentBatch(d.currentBatch ?? "—");
        }
      });
  }, [orgId]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError(""); setProfileSuccess("");
    if (!fullName.trim()) { setProfileError("Full name cannot be empty"); return; }
    setProfileSaving(true);
    const res = await fetch(`${AUTH}/profile`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: fullName.trim() }),
    });
    const d = await res.json() as { success?: boolean; message?: string; full_name?: string };
    if (res.ok) {
      setProfileSuccess("Profile saved successfully.");
      if (d.full_name) setMe((prev) => prev ? { ...prev, full_name: d.full_name as string } : prev);
    } else {
      setProfileError(d.message ?? "Failed to save profile");
    }
    setProfileSaving(false);
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(""); setPwSuccess("");
    if (newPw.length < 12) { setPwError("New password must be at least 12 characters"); return; }
    if (newPw !== confirmPw) { setPwError("New passwords do not match"); return; }
    setPwSaving(true);
    const res = await fetch(`${AUTH}/password/change`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
    });
    const d = await res.json() as { success?: boolean; message?: string };
    if (res.ok) {
      setPwSuccess("Password updated successfully.");
      setCurrentPw(""); setNewPw(""); setConfirmPw("");
    } else {
      setPwError(d.message ?? "Failed to update password");
    }
    setPwSaving(false);
  }


  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Settings</h1>
          <p>Manage your account and learning preferences.</p>
        </div>
      </div>

      {/* Tab bar */}
      <div className={st.tabBar}>
        {(["profile", "security", "notifications"] as const).map((tab) => (
          <button
            key={tab}
            className={activeTab === tab ? st.tabActive : st.tab}
            onClick={() => setActiveTab(tab)}
          >
            {tab === "profile" && (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
              </svg>
            )}
            {tab === "security" && (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            )}
            {tab === "notifications" && (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            )}
            {tab === "profile" ? "Profile" : tab === "security" ? "Security" : "Notifications"}
          </button>
        ))}
      </div>

      {/* ── Profile tab ── */}
      {activeTab === "profile" && (
        <div className={st.profileLayout}>
          {/* Left column */}
          <div className={st.leftCol}>
            {/* Personal information */}
            <div className={st.card}>
              <div className={st.cardHeader}>
                <h3 className={st.cardTitle}>Personal information</h3>
                <p className={st.cardSubtitle}>Your basic account details used in the LMS.</p>
              </div>
              <div className={st.cardBody}>
              {profileSuccess && <div className={st.successBanner}>{profileSuccess}</div>}
              {profileError && <div className={st.errorBanner}>{profileError}</div>}

              <form onSubmit={(e) => void saveProfile(e)}>
                <div className={st.avatarRow} style={{ marginBottom: 20 }}>
                  <AvatarUploader
                    name={me?.full_name ?? fullName ?? "Student"}
                    avatarUrl={avatarUrl}
                    onSaved={(url) => setAvatarUrl(url)}
                    size={80}
                  />
                </div>

                <div className={st.formFields}>
                  <div className={st.fieldGroup}>
                    <label className={st.label} htmlFor="student-fullname">Full name</label>
                    <input
                      id="student-fullname"
                      className={st.input}
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                      required
                    />
                  </div>
                  <div className={st.fieldGroup}>
                    <label className={st.label} htmlFor="student-email">Email address</label>
                    <div className={st.inputWrap}>
                      <input
                        id="student-email"
                        className={st.inputLocked}
                        type="email"
                        value={me?.email ?? ""}
                        readOnly
                        tabIndex={-1}
                      />
                      <span className={st.lockIcon} aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                      </span>
                    </div>
                    <p className={st.fieldHint}>Contact your institute to update your email.</p>
                  </div>
                </div>

                <div className={st.saveRow} style={{ marginTop: 20 }}>
                  <button type="submit" className={st.primaryBtn} disabled={profileSaving}>
                    {profileSaving ? "Saving…" : "Save profile"}
                  </button>
                </div>
              </form>
              </div>{/* end cardBody */}
            </div>

            {/* Enrollment details */}
            <div className={st.card}>
              <div className={st.cardHeader}>
                <h3 className={st.cardTitle}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "inline-block", verticalAlign: "text-bottom", marginRight: 6 }}>
                    <rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 16 2 2 4-4" />
                  </svg>
                  Enrollment details
                </h3>
                <p className={st.cardSubtitle}>Your enrollment information at Bellora Institute.</p>
              </div>
              <div className={st.cardBody}>
                <div className={st.enrollGrid}>
                  <div className={st.enrollField}>
                    <label className={st.label}>Student ID</label>
                    <input className={st.enrollInput} type="text" value={studentId || "Loading…"} readOnly tabIndex={-1} />
                  </div>
                  <div className={st.enrollField}>
                    <label className={st.label}>Current batch</label>
                    <input className={st.enrollInput} type="text" value={currentBatch || "Loading…"} readOnly tabIndex={-1} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right column — side cards */}
          <div className={st.rightCol}>
            <div className={st.sideCard}>
              <div className={st.sideCardHeader}>
                <span className={st.sideCardIcon} aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <h4 className={st.sideCardTitle}>Security</h4>
              </div>
              <p className={st.sideCardDesc}>Update your password to keep your account secure.</p>
              <button className={st.sideCardLink} onClick={() => setActiveTab("security")}>
                Change password
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </div>

            <div className={st.sideCard}>
              <div className={st.sideCardHeader}>
                <span className={st.sideCardIcon} aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </span>
                <h4 className={st.sideCardTitle}>Notifications</h4>
              </div>
              <p className={st.sideCardDesc}>Batch announcements, assignment reminders, grades, and certificates.</p>
              <button className={st.sideCardLink} onClick={() => setActiveTab("notifications")}>
                Manage preferences
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Security tab ── */}
      {activeTab === "security" && (
        <div className={st.card} style={{ maxWidth: 520 }}>
          <div className={st.cardHeader}>
            <h3 className={st.cardTitle}>Change password</h3>
            <p className={st.cardSubtitle}>Update your password to keep your account secure.</p>
          </div>
          <div className={st.cardBody}>
            <form onSubmit={(e) => void changePassword(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {pwError && <div className={st.errorBanner}>{pwError}</div>}
              {pwSuccess && <div className={st.successBanner}>{pwSuccess}</div>}
              <div className={st.fieldGroup}>
                <label className={st.label} htmlFor="current-pw">Current password</label>
                <input id="current-pw" className={st.input} type="password" value={currentPw} required
                  onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
              </div>
              <div className={st.fieldGroup}>
                <label className={st.label} htmlFor="new-pw">New password</label>
                <input id="new-pw" className={st.input} type="password" value={newPw} required
                  onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
                <span className={st.fieldHint}>Minimum 12 characters</span>
              </div>
              <div className={st.fieldGroup}>
                <label className={st.label} htmlFor="confirm-pw">Confirm new password</label>
                <input id="confirm-pw" className={st.input} type="password" value={confirmPw} required
                  onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
              </div>
              <div>
                <button type="submit" className={st.primaryBtn} disabled={pwSaving}>
                  {pwSaving ? "Updating…" : "Update password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Notifications tab ── */}
      {activeTab === "notifications" && (
        <div className={st.card} style={{ maxWidth: 620 }}>
          <div className={st.cardHeader}>
            <h3 className={st.cardTitle}>Notification preferences</h3>
            <p className={st.cardSubtitle}>Choose which events trigger in-app notifications for you.</p>
          </div>
          <div className={st.cardBody}>
          <div className={st.notifList}>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Batch announcements</span>
                <p className={st.notifDesc}>Receive announcements posted by your teacher or the institute administrator.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifAnnouncements}
                onChange={(e) => setNotifAnnouncements(e.target.checked)} />
            </label>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Assignment reminders</span>
                <p className={st.notifDesc}>Get reminders for upcoming assignment deadlines in your enrolled batches.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifAssignments}
                onChange={(e) => setNotifAssignments(e.target.checked)} />
            </label>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Grade notifications</span>
                <p className={st.notifDesc}>Be notified when your teacher releases a grade for your submission.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifGrades}
                onChange={(e) => setNotifGrades(e.target.checked)} />
            </label>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Certificate issued</span>
                <p className={st.notifDesc}>Receive a notification when you earn a course completion certificate.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifCertificates}
                onChange={(e) => setNotifCertificates(e.target.checked)} />
            </label>
          </div>
          </div>{/* end cardBody */}
        </div>
      )}
    </>
  );
}
