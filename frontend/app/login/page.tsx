"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { markLogin } from "../_components/WelcomeToast";
import { clearMeCache } from "../_lib/meCache";
import { API_BASE } from "../_lib/api";

type LearningArea = "company" | "institute";

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!visible && <path d="m3 3 18 18" />}
    </svg>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isPlatformMode = searchParams.get("mode") === "platform";

  const [area, setArea] = useState<LearningArea>("company");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [help, setHelp] = useState<"access" | null>(null);

  function changeArea(nextArea: LearningArea) {
    setArea(nextArea);
    setError("");
    setHelp(null);
    setPassword("");
    setShowPassword(false);
    setCapsLock(false);
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError("");
    setHelp(null);

    try {
      const body: Record<string, string> = {
        email: email.trim(),
        password,
      };
      if (isPlatformMode) body.mode = "platform";

      const response = await fetch(
       `${API_BASE}/auth/login`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message ?? "Could not sign in");
      }

      setPassword("");
      clearMeCache(); // force fresh /me fetch so last_signed_in_at reflects this login
      try {
        localStorage.removeItem("bellora_ai_pos");
        sessionStorage.setItem("bellora_fresh_login", "1");
        // Clear per-workspace toast guards so the welcome toast fires on this new login
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith("wt_shown_")) sessionStorage.removeItem(key);
        }
      } catch {}
      if (isPlatformMode) {
        // Platform admin uses localStorage-based welcome toast
        markLogin();
        router.replace("/super-admin");
        return;
      }
      const returnTo = new URLSearchParams(window.location.search).get("returnTo");
      router.replace(returnTo?.startsWith("/invite/accept") ? returnTo : "/dashboard");
    } catch (error) {
      setError(
        error instanceof TypeError
          ? "Could not connect to Bellora. Check that the backend is running."
          : error instanceof Error
            ? error.message
            : "Could not sign in. Please try again.",
      );

      setBusy(false);
    }
  }

  return (
    <main className="bellora-login">
      <style>{`
        .bellora-login {
          min-height: 100vh;
          display: grid;
          place-items: center;
          padding: 40px 24px;
          background:
            radial-gradient(circle at 10% 15%, #dbeeff, transparent 35%),
            radial-gradient(circle at 90% 90%, #e6e8ff, transparent 30%),
            #f5f8fc;
          color: #12243f;
          font-family: var(--font-inter, 'Inter', 'Segoe UI', system-ui, sans-serif);
          line-height: 1.5;
        }

        .bellora-login * {
          box-sizing: border-box;
        }

        .bellora-login h1,
        .bellora-login h2,
        .bellora-login p {
          margin: 0;
        }

        .bellora-login button,
        .bellora-login input {
          font: inherit;
        }

        .bellora-login button {
          cursor: pointer;
        }

        .bellora-login a {
          text-decoration: none;
        }

        .bellora-login button:focus-visible,
        .bellora-login a:focus-visible,
        .bellora-login input:focus-visible {
          outline: 3px solid #8dc8ff;
          outline-offset: 3px;
        }

        .bl-login-shell {
          width: min(1050px, 100%);
          display: grid;
          grid-template-columns: 0.95fr 1fr;
          overflow: hidden;
          background: #fff;
          border: 1px solid #dee7f2;
          border-radius: 26px;
          box-shadow: 0 20px 65px #183a6310;
        }

        .bl-login-story {
          position: relative;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 42px;
          background: #F8F9FB;
          color: #0F172A;
        }

        .bl-login-story::after {
          content: "";
          position: absolute;
          width: 280px;
          height: 280px;
          right: -130px;
          bottom: -130px;
          border: 45px solid rgba(29,78,216,0.08);
          border-radius: 50%;
          pointer-events: none;
        }

        .bl-login-brand {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          color: inherit;
          font-size: 25px;
          font-weight: 750;
          letter-spacing: -0.8px;
        }

        .bl-login-brand small {
          color: #475569;
          font-size: 12px;
          letter-spacing: 1px;
        }

        .bl-login-story h2 {
          margin-top: 54px;
          font-size: 35px;
          line-height: 1.2;
          letter-spacing: -1px;
        }

        .bl-login-story p {
          margin-top: 18px;
          color: #475569;
          font-size: 14px;
          line-height: 1.8;
        }

        .bl-login-art {
          display: block;
          width: 100%;
          max-width: 330px;
          margin: 25px auto;
        }

        .bl-login-story-note {
          font-size: 12px;
          color: #64748b;
        }

        .bl-login-form-panel {
          padding: 42px 46px;
        }

        .bl-login-back {
          color: #63758d;
          font-size: 12px;
        }

        .bl-login-form-panel h1 {
          margin-top: 29px;
          font-size: 31px;
          font-weight: 750;
          letter-spacing: -1px;
        }

        .bl-login-subtitle {
          margin-top: 8px !important;
          color: #687b93;
          font-size: 14px;
        }

        .bl-login-tabs {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 5px;
          padding: 5px;
          margin-top: 26px;
          background: #f0f4f9;
          border-radius: 11px;
        }

        .bl-login-tabs button {
          border: 0;
          border-radius: 8px;
          padding: 10px;
          color: #64768f;
          background: transparent;
          font-size: 13px;
          font-weight: 600;
        }

        .bl-login-tabs button[aria-pressed="true"] {
          color: #0876dd;
          background: white;
          box-shadow: 0 2px 7px #183a6310;
        }

        .bl-login-context {
          margin-top: 11px !important;
          color: #76869a;
          font-size: 11px;
        }

        .bl-login-form {
          margin-top: 25px;
        }

        .bl-login-field {
          display: block;
          margin-top: 19px;
        }

        .bl-login-field-label {
          display: block;
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 600;
        }

        .bl-login-input {
          display: block;
          width: 100%;
          min-height: 49px;
          border: 1px solid #ccd9e8;
          border-radius: 10px;
          padding: 12px 14px;
          color: #12243f;
          background: #fff;
          font-size: 14px;
        }

        .bl-login-input::placeholder {
          color: #9aa8ba;
        }

        .bl-login-input:focus {
          border-color: #168bff;
        }

        .bl-login-password {
          position: relative;
        }

        .bl-login-password .bl-login-input {
          padding-right: 52px;
        }

        .bl-login-eye {
          position: absolute;
          right: 4px;
          top: 50%;
          transform: translateY(-50%);
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #667b96;
        }

        .bl-login-eye:hover {
          background: #edf5ff;
          color: #0876dd;
        }

        .bl-login-password-help {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 10px;
          min-height: 20px;
        }

        .bl-login-caps {
          color: #a46511;
          font-size: 11px;
        }

        .bl-login-link-button {
          padding: 0;
          border: 0;
          background: none;
          color: #0876dd;
          font-size: 12px;
          font-weight: 600;
        }

        .bl-login-submit {
          width: 100%;
          margin-top: 24px;
          min-height: 49px;
          padding: 12px 20px;
          border: 0;
          border-radius: 10px;
          color: #0F172A;
          background: #1D4ED8;
          font-size: 14px;
          font-weight: 700;
          transition: background .2s;
        }

        .bl-login-submit:hover:not(:disabled) {
          background: #076bda;
        }

        .bellora-login button:disabled {
          cursor: not-allowed;
          opacity: .6;
        }

        .bl-login-error,
        .bl-login-help,
        .bl-login-coming-soon {
          margin-top: 18px;
          padding: 13px 15px;
          border-radius: 10px;
          font-size: 12px;
          line-height: 1.7;
        }

        .bl-login-error {
          color: #a6273d;
          border: 1px solid #f3ccd4;
          background: #fff3f5;
        }

        .bl-login-help,
        .bl-login-coming-soon {
          color: #45617f;
          border: 1px solid #d7e5f6;
          background: #f2f7fe;
        }

        .bl-login-help strong {
          display: block;
          margin-bottom: 5px;
          color: #173457;
        }

        .bl-login-access {
          margin-top: 23px !important;
          text-align: center;
          color: #78889e;
          font-size: 12px;
        }

        .bl-login-footer {
          margin-top: 27px !important;
          padding-top: 18px;
          border-top: 1px solid #edf1f6;
          text-align: center;
          color: #91a0b3;
          font-size: 10px;
        }

        @media (max-width: 760px) {
          .bellora-login {
            padding: 24px 16px;
          }

          .bl-login-shell {
            max-width: 500px;
            grid-template-columns: 1fr;
          }

          .bl-login-story {
            padding: 25px 28px;
          }

          .bl-login-story h2,
          .bl-login-story p,
          .bl-login-art,
          .bl-login-story-note {
            display: none;
          }

          .bl-login-form-panel {
            padding: 28px;
          }

          .bl-login-form-panel h1 {
            margin-top: 23px;
            font-size: 28px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .bl-login-submit {
            transition: none;
          }
        }
      `}</style>

      <div className="bl-login-shell">
        <aside className="bl-login-story">
          <div>
            <Link href="/" className="bl-login-brand">
              <svg
                width="35"
                height="35"
                viewBox="0 0 40 40"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M20 3 38 13 20 23 2 13Z"
                  fill="#1D4ED8"
                />
                <path
                  d="m3 21 17 10 17-10M3 29l17 9 17-9"
                  stroke="#83C9FF"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <span>
                Bellora <small>LMS</small>
              </span>
            </Link>

            <h2>
              Your next chapter
              <br />
              starts here.
            </h2>

            <p>
              A connected space to build knowledge, grow your
              skills, and keep moving forward.
            </p>
          </div>

          <svg
            className="bl-login-art"
            viewBox="0 0 340 240"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="175"
              cy="123"
              r="104"
              fill="#FFFFFF"
              fillOpacity=".05"
            />

            <rect
              x="60"
              y="65"
              width="228"
              height="143"
              rx="12"
              fill="#B6D9FF"
            />

            <rect
              x="70"
              y="75"
              width="208"
              height="122"
              rx="6"
              fill="#F5FAFF"
            />

            <rect
              x="86"
              y="91"
              width="76"
              height="89"
              rx="7"
              fill="#DCEEFF"
            />

            <path
              d="m124 108 29 16-29 16-29-16Z"
              fill="#1D4ED8"
            />

            <path
              d="M107 135v17c12 8 23 8 35 0v-17"
              fill="#176AB7"
            />

            <rect
              x="179"
              y="98"
              width="80"
              height="8"
              rx="4"
              fill="#23466C"
            />

            <rect
              x="179"
              y="119"
              width="64"
              height="6"
              rx="3"
              fill="#BCD1E7"
            />

            <rect
              x="179"
              y="138"
              width="78"
              height="6"
              rx="3"
              fill="#BCD1E7"
            />

            <rect
              x="179"
              y="159"
              width="78"
              height="7"
              rx="3"
              fill="#E0EAF5"
            />

            <rect
              x="179"
              y="159"
              width="55"
              height="7"
              rx="3"
              fill="#1D4ED8"
            />

            <path
              d="M39 210h270l-18 14H57Z"
              fill="#789EC5"
            />

            <rect
              x="23"
              y="27"
              width="106"
              height="51"
              rx="11"
              fill="white"
            />

            <circle cx="48" cy="52" r="13" fill="#DDF5E8" />

            <path
              d="m42 52 4 4 9-10"
              stroke="#15985F"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <rect
              x="69"
              y="42"
              width="45"
              height="5"
              rx="2"
              fill="#294B70"
            />

            <rect
              x="69"
              y="55"
              width="33"
              height="4"
              rx="2"
              fill="#C5D6E8"
            />

            <circle cx="283" cy="50" r="23" fill="#1D4ED8" />

            <path
              d="m274 50 6 6 12-14"
              stroke="white"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <span className="bl-login-story-note">
            Learn together. Grow together.
          </span>
        </aside>

        <section className="bl-login-form-panel">
          <Link href="/" className="bl-login-back">
            ← Back to Bellora
          </Link>

          <h1>{isPlatformMode ? "Platform sign in" : "Welcome back"}</h1>

          <p className="bl-login-subtitle">
            {isPlatformMode
              ? "Bellora staff access only."
              : "Sign in to your learning workspace."}
          </p>

          {!isPlatformMode && (
            <>
              <div
                className="bl-login-tabs"
                role="group"
                aria-label="Learning area"
              >
                <button
                  type="button"
                  aria-pressed={area === "company"}
                  disabled={busy}
                  onClick={() => changeArea("company")}
                >
                  Company LMS
                </button>

                <button
                  type="button"
                  aria-pressed={area === "institute"}
                  disabled={busy}
                  onClick={() => changeArea("institute")}
                >
                  Institute LMS
                </button>
              </div>

              <p className="bl-login-context">
                {area === "company"
                  ? "For employees, managers, and company administrators."
                  : "For students, teachers, and institute administrators."}
              </p>
            </>
          )}

          {error && (
            <div
              id="login-error"
              className="bl-login-error"
              role="alert"
            >
              {error}
            </div>
          )}

          <form onSubmit={signIn} className="bl-login-form">
            <label className="bl-login-field" htmlFor="login-email">
              <span className="bl-login-field-label">
                Email address
              </span>

              <input
                id="login-email"
                className="bl-login-input"
                type="email"
                required
                maxLength={254}
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label
              className="bl-login-field"
              htmlFor="login-password"
            >
              <span className="bl-login-field-label">
                Password
              </span>
            </label>

            <div className="bl-login-password">
              <input
                id="login-password"
                className="bl-login-input"
                type={showPassword ? "text" : "password"}
                required
                maxLength={1024}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                disabled={busy}
                aria-describedby={
                  capsLock ? "login-caps-warning" : undefined
                }
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                onKeyDown={(event) =>
                  setCapsLock(event.getModifierState("CapsLock"))
                }
                onKeyUp={(event) =>
                  setCapsLock(event.getModifierState("CapsLock"))
                }
                onBlur={() => setCapsLock(false)}
              />

              <button
                type="button"
                className="bl-login-eye"
                aria-label={
                  showPassword ? "Hide password" : "Show password"
                }
                aria-pressed={showPassword}
                aria-controls="login-password"
                disabled={busy}
                onClick={() => setShowPassword(!showPassword)}
              >
                <EyeIcon visible={showPassword} />
              </button>
            </div>

            <div className="bl-login-password-help">
              <span
                id="login-caps-warning"
                className="bl-login-caps"
                role="status"
              >
                {capsLock ? "Caps Lock is on" : ""}
              </span>

              <Link
                href="/password/forgot"
                className="bl-login-link-button"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              className="bl-login-submit"
              disabled={busy}
            >
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>

          {!isPlatformMode && (
            <>
              <p className="bl-login-access">
                Need an account?{" "}
                <button
                  type="button"
                  className="bl-login-link-button"
                  aria-expanded={help === "access"}
                  aria-controls="login-help"
                  onClick={() =>
                    setHelp(help === "access" ? null : "access")
                  }
                >
                  Contact your administrator
                </button>
              </p>

              {help && (
                <div
                  id="login-help"
                  className="bl-login-help"
                  role="status"
                >
                  <>
                    <strong>Getting access to Bellora</strong>
                    Ask your company or institute administrator
                    to create your account and assign your
                    workspace access.
                  </>
                </div>
              )}
            </>
          )}

          <p className="bl-login-footer">
            {isPlatformMode ? (
              <Link href="/login" className="bl-login-link-button" style={{ fontSize: "10px" }}>
                ← Back to regular sign in
              </Link>
            ) : (
              <>
                Your assigned role determines your dashboard.{" "}
                <Link
                  href="/login?mode=platform"
                  className="bl-login-link-button"
                  style={{ fontSize: "10px" }}
                >
                  Bellora staff sign in
                </Link>
              </>
            )}
          </p>
        </section>
      </div>
    </main>
  );
}