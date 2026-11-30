"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { CompanyAccountProvider } from "./_components/CompanyAccount";
import { clearMeCache, fetchMe } from "../_lib/meCache";
import { API_BASE } from "../_lib/api";

const requiredRoles: Record<string, string> = {
  admin: "company_admin",
  manager: "manager",
  employee: "employee",
};

type Account = {
  full_name: string;
  email: string;
  avatar_url?: string | null;
};

export default function CompanyLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white p-8 text-slate-900">
          Opening your workspace...
        </div>
      }
    >
      <CompanyLayoutContent>{children}</CompanyLayoutContent>
    </Suspense>
  );
}

function CompanyLayoutContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [account, setAccount] = useState<Account | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [allowedPath, setAllowedPath] = useState("");
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const area = pathname.split("/")[2] ?? "";
  const requiredRole = requiredRoles[area];

  useEffect(() => {
    let cancelled = false;
    setError("");

    async function checkAccess() {
      try {
        const data = await fetchMe();

        if (cancelled) return;

        const hasRole =
          !requiredRole ||
          data.memberships.some(
            (membership: {
              organization_type: string;
              role: string;
            }) =>
              membership.organization_type === "company" &&
              membership.role === requiredRole,
          );

        if (!hasRole) {
          router.replace("/company");
          return;
        }

        setAccount(data.user);
        setAllowedPath(pathname);
        const companyMembership = data.memberships.find(
          (m: { organization_type: string; role: string; organization_name: string }) =>
            m.organization_type === "company",
        );
        if (companyMembership) setOrganizationName((companyMembership as { organization_name: string }).organization_name);
      } catch (error: unknown) {
        if (cancelled) return;
        const status = (error as { status?: number }).status;
        if (status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          error instanceof Error ? error.message : "Connection failed",
        );
      }
    }

    void checkAccess();

    return () => {
      cancelled = true;
    };
  }, [pathname, requiredRole, router]);

  async function signOut() {
    setSigningOut(true);
    setError("");

    try {
      const response = await fetch(
        `${API_BASE}/auth/logout`,
        {
          method: "POST",
          credentials: "include",
        },
      );

      if (!response.ok) {
        throw new Error("Could not sign out. Please try again.");
      }

      clearMeCache();
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not sign out",
      );
      setSigningOut(false);
    }
  }

  if (error) {
    return (
      <div className="min-h-screen bg-white p-8 text-slate-900">
        <p role="alert">{error}</p>

        <Link
          href="/login"
          className="mt-4 block text-sky-700"
        >
          Return to sign in
        </Link>
      </div>
    );
  }

  if (allowedPath !== pathname || !account) {
    return (
      <div className="min-h-screen bg-white p-8 text-slate-900">
        Opening your workspace...
      </div>
    );
  }

  return (
    <CompanyAccountProvider
      value={{
        account,
        organizationName,
        signingOut,
        signOut,
      }}
    >
      {children}
    </CompanyAccountProvider>
  );
}