"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { API_BASE } from "../../_lib/api";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f0f5fc" }}>
        <p style={{ color: "#53647f", fontSize: "14px" }}>Loading reset link…</p>
      </main>
    }>
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`${API_BASE}/auth/password/reset`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not reset your password.");
      setMessage(data.message);
      setPassword("");
      setConfirmation("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not reset your password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={s.main}>
      <div style={s.card}>
        <Link href="/login" style={s.back}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
          Back to sign in
        </Link>

        <div style={s.logoRow}>
          <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
            <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
          </svg>
          <span style={s.logoText}>Bellora</span>
        </div>

        <h1 style={s.h1}>Reset your password</h1>

        {!token ? (
          <div role="alert" style={s.errBox}>
            This reset link is missing or invalid. Please request a new one.
          </div>
        ) : (
          <form onSubmit={submit} style={s.form}>
            <label style={s.fieldLabel} htmlFor="rp-password">
              New password
              <input
                id="rp-password"
                type="password"
                required
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                value={password}
                disabled={busy}
                onChange={(event) => setPassword(event.target.value)}
                style={s.input}
                placeholder="At least 12 characters"
              />
              <span style={s.hint}>Use at least 12 characters.</span>
            </label>

            <label style={s.fieldLabel} htmlFor="rp-confirm">
              Confirm new password
              <input
                id="rp-confirm"
                type="password"
                required
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                value={confirmation}
                disabled={busy}
                onChange={(event) => setConfirmation(event.target.value)}
                style={s.input}
                placeholder="Repeat your password"
              />
            </label>

            <button type="submit" disabled={busy} style={s.btn}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}

        {message && (
          <div role="status" style={s.success}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
            {message}{" "}
            <Link href="/login" style={{ color: "#176342", fontWeight: 700, textDecoration: "underline" }}>Sign in</Link>
          </div>
        )}
        {error && (
          <div role="alert" style={s.errBox}>{error}</div>
        )}
      </div>
    </main>
  );
}

const s: Record<string, React.CSSProperties> = {
  main: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    padding: "40px 24px",
    background: "radial-gradient(circle at 15% 20%, #dbeeff, transparent 35%), radial-gradient(circle at 85% 85%, #e6e8ff, transparent 30%), #f0f5fc",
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
  form: {
    marginTop: "24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  fieldLabel: {
    display: "flex",
    flexDirection: "column",
    gap: "7px",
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
  hint: {
    fontSize: "11px",
    color: "#7b8ca2",
    marginTop: "2px",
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
    flexWrap: "wrap",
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
};
