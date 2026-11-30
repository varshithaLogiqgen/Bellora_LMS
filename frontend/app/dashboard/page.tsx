"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Membership = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

const destinations: Record<string, Record<string, string>> = {
  company: {
    company_admin: "/company/admin",
    manager: "/company/manager",
    employee: "/company/employee",
  },
  institute: {
    institute_admin: "/institute/admin",
    teacher: "/institute/teacher",
    student: "/institute/student",
  },
};

const roleLabels: Record<string, string> = {
  company_admin: "Company Admin",
  manager: "Manager",
  employee: "Employee",
  institute_admin: "Institute Admin",
  teacher: "Teacher",
  student: "Student",
};

const typeLabels: Record<string, string> = {
  company: "Company LMS",
  institute: "Institute LMS",
};

const typeIconPaths: Record<string, React.ReactNode> = {
  company:   <><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></>,
  institute: <><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></>,
};

function OrgIcon({ type }: { type: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {typeIconPaths[type] ?? typeIconPaths.company}
    </svg>
  );
}

export default function DashboardEntrance() {
  const router = useRouter();
  const [choices, setChoices] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function openDashboard() {
      try {
        const response = await fetch("http://localhost:4000/api/auth/me", {
          credentials: "include",
          cache: "no-store",
        });

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not load your account");
        if (cancelled) return;

        const memberships = (data.memberships as Membership[]).filter(
          (m) => destinations[m.organization_type]?.[m.role],
        );

        if (memberships.length === 1) {
          router.replace(destinations[memberships[0].organization_type][memberships[0].role]);
          return;
        }

        if (memberships.length === 0) {
          const platformCheck = await fetch("http://localhost:4000/api/super-admin/me", {
            credentials: "include",
            cache: "no-store",
          });
          if (platformCheck.ok) {
            router.replace("/super-admin");
            return;
          }
          setError("No workspace is assigned to your account. Please contact your administrator.");
        } else {
          setChoices(memberships);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not connect to Bellora");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void openDashboard();
    return () => { cancelled = true; };
  }, [router]);

  async function signOut() {
    try {
      const response = await fetch("http://localhost:4000/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Could not sign out");
      router.replace("/login");
    } catch {
      setError("Could not sign out. Please try again.");
    }
  }

  const isChooser = choices.length > 1;

  return (
    <main style={s.main}>
      <div style={s.card}>
        <div style={s.logoRow}>
          <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M20 3 38 13 20 23 2 13Z" fill="#1D4ED8" />
            <path d="m3 21 17 10 17-10M3 29l17 9 17-9" stroke="#1D4ED8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
          </svg>
          <span style={s.logoText}>Bellora</span>
        </div>

        <h1 style={s.h1}>
          {isChooser ? "Choose your workspace" : "Opening your dashboard"}
        </h1>

        {loading && (
          <div style={s.loadRow} role="status">
            <span style={s.spinner} aria-hidden="true" />
            Checking your account…
          </div>
        )}

        {error && (
          <div role="alert" style={s.errBox}>
            {error}
            <br />
            <Link href="/login" style={{ color: "#a6273d", fontWeight: 700 }}>Return to sign in</Link>
          </div>
        )}

        {isChooser && (
          <>
            <p style={s.sub}>Your account has access to multiple workspaces. Choose one to continue.</p>
            <div style={s.choiceList}>
              {choices.map((m) => (
                <Link
                  key={`${m.organization_id}-${m.role}`}
                  href={destinations[m.organization_type][m.role]}
                  style={s.choiceCard}
                >
                  <span style={s.choiceIcon}><OrgIcon type={m.organization_type} /></span>
                  <div style={s.choiceText}>
                    <strong style={s.choiceName}>{m.organization_name}</strong>
                    <span style={s.choiceMeta}>
                      {typeLabels[m.organization_type] ?? m.organization_type} · {roleLabels[m.role] ?? m.role.replaceAll("_", " ")}
                    </span>
                  </div>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8daac8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                </Link>
              ))}
            </div>
          </>
        )}

        {!loading && (
          <div style={s.footer}>
            <button onClick={signOut} style={s.signOutBtn}>
              Sign out of Bellora
            </button>
          </div>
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
    width: "min(480px, 100%)",
    background: "#ffffff",
    border: "1px solid #dce5f2",
    borderRadius: "24px",
    padding: "40px",
    boxShadow: "0 20px 65px rgba(16,39,74,.08)",
    boxSizing: "border-box",
  },
  logoRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    marginBottom: "24px",
  },
  logoText: {
    fontSize: "22px",
    fontWeight: 800,
    letterSpacing: "-0.5px",
    color: "#101b32",
  },
  h1: {
    fontSize: "26px",
    fontWeight: 800,
    letterSpacing: "-0.5px",
    color: "#101b32",
    margin: 0,
  },
  sub: {
    fontSize: "14px",
    color: "#53647f",
    marginTop: "8px",
    marginBottom: "0",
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
  errBox: {
    marginTop: "16px",
    padding: "14px 16px",
    borderRadius: "12px",
    background: "#fff3f5",
    border: "1px solid #f3ccd4",
    color: "#a6273d",
    fontSize: "13px",
    lineHeight: 1.7,
  },
  choiceList: {
    marginTop: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  choiceCard: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    padding: "16px 18px",
    border: "1.5px solid #e3eaf4",
    borderRadius: "14px",
    background: "#fff",
    textDecoration: "none",
    color: "#101b32",
    transition: "border-color 0.18s, box-shadow 0.18s, background 0.18s",
    cursor: "pointer",
  },
  choiceIcon: {
    fontSize: "24px",
    flexShrink: 0,
    width: "44px",
    height: "44px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#f0f5fc",
    borderRadius: "11px",
  },
  choiceText: {
    flex: 1,
    minWidth: 0,
  },
  choiceName: {
    display: "block",
    fontSize: "14px",
    fontWeight: 700,
    color: "#101b32",
  },
  choiceMeta: {
    display: "block",
    fontSize: "12px",
    color: "#53647f",
    marginTop: "3px",
  },
  footer: {
    marginTop: "28px",
    paddingTop: "20px",
    borderTop: "1px solid #e8edf5",
    textAlign: "center",
  },
  signOutBtn: {
    background: "none",
    border: "none",
    cursor: "pointer",
    fontSize: "13px",
    fontWeight: 600,
    color: "#1D4ED8",
    padding: 0,
  },
};
