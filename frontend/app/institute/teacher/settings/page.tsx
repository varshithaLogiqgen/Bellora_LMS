"use client";

import { useEffect, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import cc from "../course-content/CourseContent.module.css";
import st from "./Settings.module.css";
import AvatarUploader from "../../../_components/AvatarUploader";

type Me = {
  full_name: string;
  email: string;
  avatar_url?: string | null;
};

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

export default function TeacherSettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"account" | "password" | "notifications">("account");

  // Password change
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  // Notification preferences (stored client-side only as a demo)
  const [notifAssignment, setNotifAssignment] = useState(true);
  const [notifGrade, setNotifGrade] = useState(true);
  const [notifAnnouncement, setNotifAnnouncement] = useState(true);

  useEffect(() => {
    void fetch(`${BASE}/auth/me`, { credentials: "include" })
      .then(r => r.json())
      .then(d => { if (d.user) { setMe(d.user); setAvatarUrl(d.user.avatar_url ?? null); } });
  }, []);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(""); setPwSuccess("");
    if (newPw.length < 12) { setPwError("New password must be at least 12 characters"); return; }
    if (newPw !== confirmPw) { setPwError("New passwords do not match"); return; }
    setPwSaving(true);
    const res = await fetch(`${API}/password/change`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
    });
    const d = await res.json();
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
          <p>Manage your account, security, and preferences.</p>
        </div>
      </div>

      <div className={st.tabBar}>
        {(["account", "password", "notifications"] as const).map(t => (
          <button key={t} className={activeTab === t ? st.tabActive : st.tab}
            onClick={() => setActiveTab(t)}>
            {t === "account" ? "My account" : t === "password" ? "Change password" : "Notifications"}
          </button>
        ))}
      </div>

      {activeTab === "account" && (
        <div className={cc.card}>
          <h3 className={cc.cardTitle}>Account information</h3>
          <div style={{ marginBottom: 24 }}>
            <AvatarUploader
              name={me?.full_name ?? "Teacher"}
              avatarUrl={avatarUrl}
              onSaved={(url) => setAvatarUrl(url)}
              size={80}
            />
          </div>
          {me ? (
            <div className={st.infoGrid}>
              <div className={st.infoItem}>
                <span className={st.infoLabel}>Full name</span>
                <span className={st.infoValue}>{me.full_name}</span>
              </div>
              <div className={st.infoItem}>
                <span className={st.infoLabel}>Email address</span>
                <span className={st.infoValue}>{me.email}</span>
              </div>
              <div className={st.infoItem}>
                <span className={st.infoLabel}>Role</span>
                <span className={st.infoValue}>
                  <span className={st.roleBadge}>Teacher</span>
                </span>
              </div>
            </div>
          ) : (
            <p className={cc.muted}>Loading…</p>
          )}
          <p className={st.hint}>
            To update your name or email, contact your institute administrator.
          </p>
        </div>
      )}

      {activeTab === "password" && (
        <div className={cc.card}>
          <h3 className={cc.cardTitle}>Change password</h3>
          <form onSubmit={e => void changePassword(e)} className={cc.form} style={{ maxWidth: 400 }}>
            {pwError && <div className={cc.errorBanner}>{pwError}</div>}
            {pwSuccess && <div className={st.successBanner}>{pwSuccess}</div>}
            <div className={st.fieldGroup}>
              <label className={st.label}>Current password</label>
              <input className={cc.input} type="password" value={currentPw} required
                onChange={e => setCurrentPw(e.target.value)} autoComplete="current-password" />
            </div>
            <div className={st.fieldGroup}>
              <label className={st.label}>New password</label>
              <input className={cc.input} type="password" value={newPw} required
                onChange={e => setNewPw(e.target.value)} autoComplete="new-password" />
              <span className={st.fieldHint}>Minimum 12 characters</span>
            </div>
            <div className={st.fieldGroup}>
              <label className={st.label}>Confirm new password</label>
              <input className={cc.input} type="password" value={confirmPw} required
                onChange={e => setConfirmPw(e.target.value)} autoComplete="new-password" />
            </div>
            <div className={cc.formRow}>
              <button type="submit" className={styles.primaryButton} disabled={pwSaving}>
                {pwSaving ? "Updating…" : "Update password"}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === "notifications" && (
        <div className={cc.card}>
          <h3 className={cc.cardTitle}>Notification preferences</h3>
          <p className={cc.muted} style={{ marginBottom: 20 }}>
            Choose which events trigger in-app notifications for you.
          </p>
          <div className={st.notifList}>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>New student submission</span>
                <p className={st.notifDesc}>Notify when a student submits an assignment or assessment in your batch.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifAssignment}
                onChange={e => setNotifAssignment(e.target.checked)} />
            </label>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Grade released</span>
                <p className={st.notifDesc}>Confirm when your grade is successfully released to a student.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifGrade}
                onChange={e => setNotifGrade(e.target.checked)} />
            </label>
            <label className={st.notifItem}>
              <div>
                <span className={st.notifTitle}>Announcements</span>
                <p className={st.notifDesc}>Receive announcements posted by the institute administrator.</p>
              </div>
              <input type="checkbox" className={st.toggle} checked={notifAnnouncement}
                onChange={e => setNotifAnnouncement(e.target.checked)} />
            </label>
          </div>
        </div>
      )}
    </>
  );
}
