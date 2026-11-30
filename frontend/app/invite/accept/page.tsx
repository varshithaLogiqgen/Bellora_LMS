"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { API_BASE } from "../../_lib/api";

type Invitation = {
  email: string;
  role: string;
  organizationName: string;
  expiresAt: string;
  accountExists: boolean;
  signedInMatches: boolean;
};

const API = `${API_BASE}/auth`;

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f0f5fc" }}>
        <p style={{ color: "#53647f", fontSize: "14px" }}>Loading invitation…</p>
      </main>
    }>
      <InvitationAcceptance />
    </Suspense>
  );
}

function InvitationAcceptance() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const isPlatform = searchParams.get("type") === "platform";
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    let active = true;
    const endpoint = isPlatform
      ? `${API}/platform-invitations/${encodeURIComponent(token)}`
      : `${API}/invitations/${encodeURIComponent(token)}`;
    fetch(endpoint, { credentials: "include", cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not load invitation.");
        if (active) setInvitation(data.invitation);
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load invitation.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, isPlatform]);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !invitation) return;
    setBusy(true);
    setError("");
    try {
      const endpoint = isPlatform ? `${API}/platform-invitations/accept` : `${API}/invitations/accept`;
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...(!invitation.accountExists ? { fullName, password } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not accept invitation.");
      router.replace(invitation.signedInMatches ? "/dashboard" : "/login");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not accept invitation.");
      setBusy(false);
    }
  }

  const typeParam = isPlatform ? "&type=platform" : "";
  const returnTo = `/invite/accept?token=${encodeURIComponent(token)}${typeParam}`;
  const roleLabel = invitation?.role.replaceAll("_", " ") ?? "";

  return (
    <main style={s.main}>
      <div style={s.card}>
        <Link href="/login" style={s.back}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
          Sign in
        </Link>

        <div style={s.logoRow}>
          <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
            <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
          </svg>
          <span style={s.logoText}>Bellora</span>
        </div>

        <h1 style={s.h1}>
          {isPlatform ? "Platform invitation" : "You've been invited"}
        </h1>

        {!token && (
          <div role="alert" style={s.errBox}>
            This invitation link is missing or invalid.{" "}
            <Link href="/login" style={{ color: "#a6273d", fontWeight: 700 }}>Return to sign in</Link>
          </div>
        )}

        {token && loading && (
          <div style={s.loadRow} role="status">
            <span style={s.spinner} aria-hidden="true" />
            Loading your invitation…
          </div>
        )}

        {invitation && (
          <>
            <div style={s.inviteCard}>
              <div style={s.inviteOrg}>
                <span style={s.inviteOrgIcon}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                </span>
                <div>
                  <strong style={{ display: "block", fontSize: "15px", fontWeight: 700, color: "#101b32" }}>{invitation.organizationName}</strong>
                  <span style={{ fontSize: "13px", color: "#53647f", textTransform: "capitalize" }}>{roleLabel}</span>
                </div>
              </div>
              <div style={s.inviteMeta}>
                <span>Invited: <b>{invitation.email}</b></span>
                <span style={{ marginLeft: "auto", color: "#8daac8" }}>
                  Expires {new Date(invitation.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </span>
              </div>
            </div>

            {invitation.accountExists && !invitation.signedInMatches ? (
              <div style={{ marginTop: "20px" }}>
                <p style={{ fontSize: "14px", color: "#53647f", marginBottom: "16px", lineHeight: 1.7 }}>
                  This email already has a Bellora account. Sign in to accept — your existing password and memberships will not change.
                </p>
                <Link
                  href={`/login?returnTo=${encodeURIComponent(returnTo)}`}
                  style={s.btn}
                >
                  Sign in as {invitation.email}
                </Link>
              </div>
            ) : (
              <form onSubmit={accept} style={s.form}>
                {!invitation.accountExists && (
                  <>
                    <label style={s.fieldLabel} htmlFor="inv-name">
                      Full name
                      <input id="inv-name" required maxLength={150} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} style={s.input} disabled={busy} placeholder="Your full name" />
                    </label>
                    <label style={s.fieldLabel} htmlFor="inv-password">
                      Create a password
                      <input id="inv-password" required type="password" minLength={12} maxLength={256} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={s.input} disabled={busy} placeholder="At least 12 characters" />
                      <span style={s.hint}>Use at least 12 characters.</span>
                    </label>
                  </>
                )}
                <button type="submit" disabled={busy} style={s.btn}>
                  {busy ? "Accepting…" : "Accept invitation"}
                </button>
              </form>
            )}
          </>
        )}

        {error && <div role="alert" style={s.errBox}>{error}</div>}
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
    width: "min(500px, 100%)",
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
  loadRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    marginTop: "20px",
    fontSize: "14px",
    color: "#53647f",
  },
  spinner: {
    display: "inline-block",
    width: "18px",
    height: "18px",
    border: "2px solid #dce5f2",
    borderTopColor: "#1D4ED8",
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
    flexShrink: 0,
  },
  inviteCard: {
    marginTop: "20px",
    padding: "18px 20px",
    border: "1.5px solid #e3eaf4",
    borderRadius: "14px",
    background: "#f8fbff",
  },
  inviteOrg: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    marginBottom: "12px",
  },
  inviteOrgIcon: {
    fontSize: "28px",
    width: "48px",
    height: "48px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#eff6ff",
    borderRadius: "12px",
    flexShrink: 0,
  },
  inviteMeta: {
    display: "flex",
    gap: "12px",
    fontSize: "12px",
    color: "#53647f",
    paddingTop: "12px",
    borderTop: "1px solid #e3eaf4",
  },
  form: {
    marginTop: "20px",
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
    display: "block",
    width: "100%",
    textAlign: "center",
    minHeight: "48px",
    padding: "12px 20px",
    border: 0,
    borderRadius: "10px",
    background: "#1D4ED8",
    color: "#fff",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
    textDecoration: "none",
    boxSizing: "border-box",
  },
  errBox: {
    marginTop: "16px",
    padding: "12px 15px",
    borderRadius: "10px",
    background: "#fff3f5",
    border: "1px solid #f3ccd4",
    color: "#a6273d",
    fontSize: "13px",
    lineHeight: 1.7,
  },
};
