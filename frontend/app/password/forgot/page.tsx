"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`${API_BASE}/auth/password/forgot`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not request password recovery.");
      setMessage(data.message);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not request password recovery.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={styles.main}>
      <style>{css}</style>
      <div style={styles.card}>
        <Link href="/login" style={styles.back}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
          Back to sign in
        </Link>

        <div style={styles.logoRow}>
          <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
            <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
          </svg>
          <span style={styles.logoText}>Bellora</span>
        </div>

        <h1 style={styles.h1}>Forgot your password?</h1>
        <p style={styles.sub}>Enter your account email and we&apos;ll send reset instructions.</p>

        <form onSubmit={submit} style={styles.form}>
          <label style={styles.fieldLabel} htmlFor="fp-email">
            Email address
            <input
              id="fp-email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
              style={styles.input}
              placeholder="you@example.com"
            />
          </label>
          <button type="submit" disabled={busy} style={styles.btn}>
            {busy ? "Sending…" : "Send reset instructions"}
          </button>
        </form>

        {message && (
          <div role="status" style={styles.success}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
            {message}
          </div>
        )}
        {error && (
          <div role="alert" style={styles.errBox}>{error}</div>
        )}

        <p style={styles.note}>
          No email? Ask your Bellora administrator to reset your password from the user management panel.
        </p>
      </div>
    </main>
  );
}

const css = `
  @media (prefers-color-scheme: dark) {
    .fp-card { background: #0f1e35 !important; border-color: #1e3050 !important; color: #e8f0fb !important; }
    .fp-input { background: #132035 !important; border-color: #2a4068 !important; color: #e8f0fb !important; }
    .fp-main { background: #0d1829 !important; }
  }
`;

const styles: Record<string, React.CSSProperties> = {
  main: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    padding: "40px 24px",
    background: "#FFFFFF",
    fontFamily: "var(--font-inter, 'Inter', 'Segoe UI', system-ui, sans-serif)",
    color: "#101b32",
    lineHeight: 1.5,
    boxSizing: "border-box",
  },
  card: {
    width: "min(440px, 100%)",
    background: "#ffffff",
    border: "1px solid #dce5f2",
    borderRadius: "24px",
    padding: "40px",
    boxShadow: "0 20px 65px rgba(16,39,74,.08)",
    boxSizing: "border-box",
  },
  back: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#1D4ED8",
    textDecoration: "none",
  },
  logoRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    marginTop: "28px",
    marginBottom: "4px",
  },
  logoText: {
    fontSize: "22px",
    fontWeight: 800,
    letterSpacing: "-0.5px",
    color: "#101b32",
  },
  h1: {
    marginTop: "20px",
    fontSize: "26px",
    fontWeight: 800,
    letterSpacing: "-0.5px",
    color: "#101b32",
  },
  sub: {
    marginTop: "8px",
    fontSize: "14px",
    color: "#53647f",
  },
  form: {
    marginTop: "24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  fieldLabel: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#101b32",
  },
  input: {
    display: "block",
    width: "100%",
    minHeight: "48px",
    padding: "11px 14px",
    border: "1px solid #ccd9e8",
    borderRadius: "10px",
    fontSize: "14px",
    color: "#101b32",
    background: "#fff",
    outline: "none",
    boxSizing: "border-box",
  },
  btn: {
    width: "100%",
    minHeight: "48px",
    padding: "12px 20px",
    border: 0,
    borderRadius: "10px",
    background: "#1D4ED8",
    color: "#fff",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
  },
  success: {
    marginTop: "16px",
    padding: "12px 15px",
    borderRadius: "10px",
    background: "#e4f5ec",
    border: "1px solid #bce0cc",
    color: "#176342",
    fontSize: "13px",
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
  },
  errBox: {
    marginTop: "16px",
    padding: "12px 15px",
    borderRadius: "10px",
    background: "#fff3f5",
    border: "1px solid #f3ccd4",
    color: "#a6273d",
    fontSize: "13px",
  },
  note: {
    marginTop: "24px",
    fontSize: "12px",
    color: "#7b8ca2",
    lineHeight: 1.7,
    paddingTop: "18px",
    borderTop: "1px solid #e8edf5",
  },
};
