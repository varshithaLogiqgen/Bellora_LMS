"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { API_BASE } from "../_lib/api";

const API = `${API_BASE}/auth`;

export default function InstitutePage() {
  const router = useRouter();

  useEffect(() => {
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { memberships: { organization_type: string; role: string }[] } | null) => {
        if (!data) return;
        const ms = data.memberships.filter((m) => m.organization_type === "institute");
        if (ms.some((m) => m.role === "institute_admin")) { router.replace("/institute/admin"); return; }
        if (ms.some((m) => m.role === "teacher")) { router.replace("/institute/teacher"); return; }
        if (ms.some((m) => m.role === "student")) { router.replace("/institute/student"); return; }
      })
      .catch(() => { /* not signed in — stay on landing */ });
  }, [router]);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10 text-slate-900">
      <div className="mx-auto max-w-5xl">
        <Link href="/" className="text-sm font-semibold text-sky-700 hover:text-sky-900">
          ← Bellora LMS
        </Link>

        <p className="mt-12 text-sm font-semibold uppercase tracking-[0.18em] text-sky-700">
          Institute learning
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          Institute LMS
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
          A dedicated learning space for institute members, with access based
          on your active institute membership.
        </p>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {[
            ["Student", "Browse published courses, enroll in batches, and track your learning progress."],
            ["Teacher", "View your assigned batches, manage content, and grade submissions."],
            ["Institute Admin", "Manage people, courses, batches, and reports for your institute."],
          ].map(([title, description]) => (
            <section key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-semibold">{title}</h2>
              <p className="mt-3 leading-7 text-slate-600">{description}</p>
            </section>
          ))}
        </div>

        <Link
          href="/login"
          className="mt-8 inline-flex rounded-xl bg-sky-700 px-5 py-3 font-semibold text-white hover:bg-sky-800"
        >
          Sign in to Institute LMS
        </Link>
      </div>
    </main>
  );
}
