"use client";

import { useEffect, useState } from "react";

// ── Legacy localStorage mode (super-admin only) ───────────────────────────────
const SESSION_KEY = "bellora_welcome";
const PERSIST_KEY = "bellora_last_login";
const BANNER_KEY  = "bellora_prev_login";

export function markLogin() {
  try {
    const prev = localStorage.getItem(PERSIST_KEY);
    if (prev) {
      sessionStorage.setItem(SESSION_KEY, prev);
      sessionStorage.setItem(BANNER_KEY, prev);
    } else {
      sessionStorage.setItem(SESSION_KEY, "first");
    }
    localStorage.setItem(PERSIST_KEY, String(Date.now()));
  } catch {}
}

export function getPrevLoginMs(): number | null {
  try {
    const raw = sessionStorage.getItem(BANNER_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDateTime(ts: number) {
  return new Date(ts).toLocaleString([], {
    weekday: "short", month: "long", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ── Component ─────────────────────────────────────────────────────────────────
// prevLoginAt: ISO string from server (workspace-specific) → show "Welcome back"
//              null                                         → first time for this workspace → "Welcome"
//              undefined (not passed)                       → use legacy localStorage mode
export default function WelcomeToast({
  name,
  prevLoginAt,
}: {
  name: string;
  prevLoginAt?: string | null;
}) {
  const [loginAt, setLoginAt] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!name) return;

    if (prevLoginAt !== undefined) {
      // ── Server-driven mode ──
      if (prevLoginAt === null) {
        setLoginAt(0); // first time for this workspace
      } else {
        const ts = new Date(prevLoginAt).getTime();
        if (ts > 0) setLoginAt(ts);
        else setLoginAt(0);
      }
      setVisible(true);
    } else {
      // ── Legacy localStorage mode (super-admin) ──
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (!raw) return;
        sessionStorage.removeItem(SESSION_KEY);
        if (raw === "first") {
          setLoginAt(0);
        } else {
          const ts = Number(raw);
          if (!ts) return;
          setLoginAt(ts);
        }
        setVisible(true);
      } catch {}
    }
  }, [name, prevLoginAt]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => dismiss(), 6000);
    return () => clearTimeout(timer);
  }, [visible]);

  function dismiss() {
    setLeaving(true);
    setTimeout(() => setVisible(false), 300);
  }

  if (!visible || loginAt === null) return null;

  const isFirst = loginAt === 0;
  const firstName = name.split(" ")[0];

  return (
    <>
      <style>{`
        @keyframes wt-in {
          from { opacity: 0; transform: translate(-50%, -48%) scale(0.94); }
          to   { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
        @keyframes wt-out {
          from { opacity: 1; transform: translate(-50%, -50%) scale(1); }
          to   { opacity: 0; transform: translate(-50%, -52%) scale(0.94); }
        }
        .wt-backdrop {
          position: fixed; inset: 0;
          background: rgba(10, 25, 47, 0.28);
          z-index: 9998;
          backdrop-filter: blur(2px);
        }
        .wt-box {
          position: fixed;
          top: 50%; left: 50%;
          transform: translate(-50%, -50%);
          z-index: 9999;
          width: 340px;
          max-width: calc(100vw - 32px);
          background: #ffffff;
          border: 1px solid #dde8f5;
          border-radius: 18px;
          box-shadow: 0 20px 60px rgba(13, 27, 60, 0.18), 0 2px 8px rgba(13, 27, 60, 0.08);
          padding: 28px 24px 22px;
          animation: wt-in 0.28s cubic-bezier(0.34, 1.3, 0.64, 1) forwards;
        }
        .wt-box.wt-leaving {
          animation: wt-out 0.28s ease-in forwards;
        }
        .wt-wave {
          font-size: 32px; line-height: 1; margin-bottom: 12px;
        }
        .wt-title {
          font-size: 20px; font-weight: 800;
          color: #0d1b2a; letter-spacing: -0.5px;
          margin: 0 0 4px;
        }
        .wt-sub {
          font-size: 13px; color: #5c7490; margin: 0 0 18px;
        }
        .wt-row {
          display: flex; align-items: center; gap: 10px;
          padding: 10px 12px;
          background: #f4f8ff;
          border-radius: 10px;
          margin-bottom: 8px;
        }
        .wt-row:last-of-type { margin-bottom: 0; }
        .wt-row-icon {
          width: 32px; height: 32px; border-radius: 8px;
          background: #e0eeff; flex-shrink: 0;
          display: grid; place-items: center;
        }
        .wt-row-label { font-size: 11px; color: #8fa5be; font-weight: 500; }
        .wt-row-value { font-size: 13px; color: #1a2e45; font-weight: 600; margin-top: 1px; }
        .wt-actions {
          display: flex; gap: 8px; margin-top: 20px;
        }
        .wt-dismiss {
          flex: 1; padding: 10px; border: 0;
          border-radius: 10px;
          background: #1D4ED8; color: #fff;
          font-size: 13px; font-weight: 700;
          cursor: pointer; transition: background 0.15s;
        }
        .wt-dismiss:hover { background: #1558d6; }
        .wt-progress {
          position: absolute; bottom: 0; left: 0;
          height: 3px; border-radius: 0 0 18px 18px;
          background: #1D4ED8;
          animation: wt-shrink 6s linear forwards;
        }
        @keyframes wt-shrink {
          from { width: 100%; }
          to   { width: 0%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .wt-box, .wt-box.wt-leaving, .wt-progress {
            animation: none;
          }
        }
      `}</style>

      <div className="wt-backdrop" onClick={dismiss} aria-hidden="true" />

      <div
        className={`wt-box${leaving ? " wt-leaving" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={isFirst ? "Welcome" : "Welcome back"}
        style={{ position: "fixed" }}
      >
        <div className="wt-wave" aria-hidden="true">
          {isFirst ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="M5 3l.75 2.25L8 6l-2.25.75L5 9l-.75-2.25L2 6l2.25-.75z"/></svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/><circle cx="12" cy="12" r="10"/></svg>
          )}
        </div>
        <h2 className="wt-title">
          {isFirst ? `Welcome, ${firstName}!` : `Welcome back, ${firstName}!`}
        </h2>
        <p className="wt-sub">
          {isFirst
            ? "This is your first sign-in."
            : "Last signed in:"}
        </p>

        {!isFirst && (
          <div className="wt-row">
            <div className="wt-row-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" />
              </svg>
            </div>
            <div>
              <div className="wt-row-label">Previous sign-in</div>
              <div className="wt-row-value">{formatDateTime(loginAt)}</div>
            </div>
          </div>
        )}

        <div className="wt-actions">
          <button className="wt-dismiss" onClick={dismiss}>
            Continue to dashboard
          </button>
        </div>

        <div className="wt-progress" aria-hidden="true" />
      </div>
    </>
  );
}
