"use client";

import { useEffect, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Requirement = {
  type: "chapter" | "assignment" | "assessment";
  id: string;
  minimumScore?: number;
};

type Choice = { id: string; title: string };
type SettingsResponse = {
  rules: Requirement[];
  chapters: Choice[];
  assignments: Choice[];
  assessments: Choice[];
};

function ruleKey(rule: Requirement) {
  return `${rule.type}:${rule.id}`;
}

export default function InstituteCompletionSettings({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [rules, setRules] = useState<Requirement[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`${API}/institute-completion/${organizationId}/batches/${batchId}/requirements`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? "Could not load completion requirements");
        return result as SettingsResponse;
      })
      .then((result) => {
        if (!active) return;
        setData(result);
        setRules(result.rules);
      })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load requirements");
      });
    return () => { active = false; };
  }, [batchId, organizationId]);

  function toggle(type: Requirement["type"], id: string) {
    const key = `${type}:${id}`;
    setRules((current) => current.some((rule) => ruleKey(rule) === key)
      ? current.filter((rule) => ruleKey(rule) !== key)
      : [...current, { type, id, ...(type === "assignment" ? { minimumScore: 0 } : {}) }]);
  }

  function setMinimumScore(id: string, value: number) {
    setRules((current) => current.map((rule) =>
      rule.type === "assignment" && rule.id === id
        ? { ...rule, minimumScore: value }
        : rule,
    ));
  }

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`${API}/institute-completion/${organizationId}/batches/${batchId}/requirements`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rules }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Could not save completion requirements");
      setRules(result.rules as Requirement[]);
      setMessage("Completion requirements saved. Existing enrollments keep their saved checklist.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save requirements");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 border-t border-slate-100 pt-4">
      <h4 className="font-semibold">Completion and certificates</h4>
      <p className="mt-1 text-sm text-slate-600">
        Select at least one published item. New enrollments use these rules; existing enrollments keep their original checklist.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {!data ? (
        <p className="mt-3 text-sm text-slate-600">Loading published requirements...</p>
      ) : (
        <div className="mt-3 grid gap-3">
          {([
            ["Required chapters", "chapter", data.chapters],
            ["Required assignments", "assignment", data.assignments],
            ["Required assessments", "assessment", data.assessments],
          ] as const).map(([label, type, choices]) => (
            <fieldset key={type} className="rounded-xl border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold">{label}</legend>
              {choices.length === 0 ? (
                <p className="text-sm text-slate-500">No published items in this batch.</p>
              ) : choices.map((choice) => {
                const selected = rules.some((rule) => rule.type === type && rule.id === choice.id);
                const assignmentRule = rules.find((rule) => rule.type === "assignment" && rule.id === choice.id);
                return (
                  <label key={choice.id} className="flex flex-wrap items-center gap-2 py-1 text-sm">
                    <input type="checkbox" checked={selected} onChange={() => toggle(type, choice.id)} disabled={busy} />
                    <span className="flex-1">{choice.title}</span>
                    {type === "assignment" && selected && (
                      <span>
                        Minimum score{" "}
                        <input
                          type="number"
                          min={0}
                          max={1_000_000}
                          step="0.01"
                          value={assignmentRule?.minimumScore ?? 0}
                          onChange={(event) => setMinimumScore(choice.id, Number(event.target.value))}
                          disabled={busy}
                          className="w-24 rounded border border-slate-300 px-2 py-1"
                        />
                      </span>
                    )}
                  </label>
                );
              })}
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void save()} disabled={busy || rules.length === 0}
              className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? "Saving..." : "Save requirements"}
            </button>
            {message && <p role="status" className="text-sm text-green-700">{message}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
