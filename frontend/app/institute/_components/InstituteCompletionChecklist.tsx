"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Item = {
  type: "chapter" | "assignment" | "assessment";
  id: string;
  title: string;
  done: boolean;
};

type Certificate = { id: string };
type Evaluation = {
  configured: boolean;
  complete: boolean;
  items: Item[];
  certificate: Certificate | null;
};

const typeName: Record<Item["type"], string> = {
  chapter: "Chapter",
  assignment: "Assignment",
  assessment: "Assessment",
};

export default function InstituteCompletionChecklist({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
      const response = await fetch(`${API}/institute-completion/${organizationId}/batches/${batchId}/completion`, {
        credentials: "include",
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Could not load your completion checklist");
      return result as Evaluation;
  }, [batchId, organizationId]);

  useEffect(() => {
    let active = true;
    load()
      .then((result) => { if (active) setEvaluation(result); })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load your checklist");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [load]);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setEvaluation(await load());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load your checklist");
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <p className="mt-4 text-sm text-slate-600">Checking completion requirements...</p>;
  if (error) {
    return (
      <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <p role="alert">{error}</p>
        <button type="button" onClick={() => void refresh()} className="mt-2 font-semibold underline">Try again</button>
      </div>
    );
  }
  if (!evaluation?.configured) return null;

  const completed = evaluation.items.filter((item) => item.done).length;
  return (
    <section className="mt-5 rounded-xl border border-sky-100 bg-sky-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Course completion</h3>
        <button type="button" onClick={() => void refresh()} disabled={loading}
          className="text-sm font-semibold text-sky-800 underline">Refresh checklist</button>
      </div>
      <p className="mt-1 text-sm text-slate-700">
        {completed} of {evaluation.items.length} requirements complete
      </p>
      <ul className="mt-3 grid gap-2">
        {evaluation.items.map((item) => (
          <li key={`${item.type}:${item.id}`} className="flex items-center justify-between gap-3 text-sm">
            <span><span className="font-medium">{typeName[item.type]}:</span> {item.title}</span>
            <span className={item.done ? "font-semibold text-green-700" : "font-semibold text-amber-700"}>
              {item.done ? "Done" : "Still needed"}
            </span>
          </li>
        ))}
      </ul>
      {evaluation.certificate && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-green-800">Certificate issued · {evaluation.certificate.id}</p>
          <a
            href={`${API}/institute-completion/${organizationId}/certificates/${evaluation.certificate.id}/download`}
            className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white"
          >
            Download certificate
          </a>
        </div>
      )}
    </section>
  );
}
