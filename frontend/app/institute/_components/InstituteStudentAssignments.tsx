"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Assignment = {
  id: string;
  title: string;
  instructions: string;
  deadline: string | null;
  maximum_score: number;
  submission_format: "written" | "file" | "either";
  submission_id: string | null;
  submitted_at: string | null;
  submission_status: "Not submitted" | "Submitted" | "Graded";
  score: number | null;
  feedback: string | null;
  written_answer: string;
  graded_at: string | null;
  submission_filename: string | null;
};

function localDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "No deadline";
}

export default function InstituteStudentAssignments({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const endpoint =
    `/institute-assignments/${organizationId}/batches/${batchId}/assignments`;
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch(`${API}${endpoint}`, {
      credentials: "include",
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "Could not load assignments");
    const items = (data as { assignments: Assignment[] }).assignments;
    setAssignments(items);
    setAnswers((current) => {
      const next = { ...current };
      items.forEach((item) => {
        if (!(item.id in next)) next[item.id] = item.written_answer ?? "";
      });
      return next;
    });
  }, [endpoint]);

  useEffect(() => {
    let active = true;
    fetch(`${API}${endpoint}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not load assignments");
        return data as { assignments: Assignment[] };
      })
      .then((data) => {
        if (active) {
          setAssignments(data.assignments);
          setAnswers((current) => {
            const next = { ...current };
            data.assignments.forEach((item) => {
              if (!(item.id in next)) next[item.id] = item.written_answer ?? "";
            });
            return next;
          });
        }
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load assignments");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>, assignment: Assignment) {
    event.preventDefault();
    if (busyId) return;
    setBusyId(assignment.id);
    setError("");
    setMessage("");
    const form = new FormData();
    form.append("writtenAnswer", answers[assignment.id] ?? "");
    if (files[assignment.id]) form.append("file", files[assignment.id]!);
    try {
      const response = await fetch(`${API}${endpoint}/${assignment.id}/submissions`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not submit assignment");
      setFiles((current) => ({ ...current, [assignment.id]: undefined }));
      setMessage("Assignment submitted successfully.");
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not submit assignment");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h3 className="text-lg font-semibold">Assignments</h3>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">{message}</p>}
      {loading ? <p className="mt-3">Loading assignments...</p> : assignments.length === 0 ? <p className="mt-3 text-slate-600">No published assignments yet.</p> : (
        <div className="mt-4 grid gap-4">
          {assignments.map((assignment) => {
            const late = now > 0 && assignment.deadline !== null && now >= new Date(assignment.deadline).getTime();
            const graded = assignment.submission_status === "Graded";
            return (
              <article key={assignment.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h4 className="font-semibold">{assignment.title}</h4>
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">{assignment.instructions}</p>
                    <p className="mt-2 text-sm text-slate-600">Deadline: {localDate(assignment.deadline)} · Maximum score: {assignment.maximum_score}</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{assignment.submission_status}</span>
                </div>
                {assignment.submission_id && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3">
                    <p className="text-sm text-slate-600">Submitted {localDate(assignment.submitted_at)}</p>
                    {assignment.written_answer && <p className="mt-2 whitespace-pre-wrap">{assignment.written_answer}</p>}
                    {assignment.submission_filename && (
                      <a className="mt-2 inline-block font-semibold text-sky-700 underline" href={`${API}/institute-assignments/${organizationId}/submissions/${assignment.submission_id}/file?download=1`}>
                        Download your {assignment.submission_filename}
                      </a>
                    )}
                    {graded && assignment.score !== null && (
                      <div className="mt-3 border-t border-slate-200 pt-3">
                        <p className="font-semibold">Released grade: {assignment.score} / {assignment.maximum_score}</p>
                        {assignment.feedback && <p className="mt-2 whitespace-pre-wrap">{assignment.feedback}</p>}
                      </div>
                    )}
                  </div>
                )}
                <form onSubmit={(event) => void submit(event, assignment)} className="mt-4 grid gap-3">
                  {(assignment.submission_format === "written" || assignment.submission_format === "either") && (
                    <label className="text-sm font-semibold">Written answer
                      <textarea
                        value={answers[assignment.id] ?? ""}
                        onChange={(event) => setAnswers((current) => ({ ...current, [assignment.id]: event.target.value }))}
                        rows={5}
                        maxLength={50000}
                        disabled={graded || late || busyId === assignment.id}
                        required={assignment.submission_format === "written"}
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100"
                      />
                    </label>
                  )}
                  {(assignment.submission_format === "file" || assignment.submission_format === "either") && (
                    <label className="text-sm font-semibold">Upload work
                      <input
                        type="file"
                        accept=".csv,.doc,.docx,.pdf,.ppt,.pptx,.txt,.xls,.xlsx,.mov,.mp4,.webm"
                        onChange={(event) => setFiles((current) => ({ ...current, [assignment.id]: event.target.files?.[0] }))}
                        disabled={graded || late || busyId === assignment.id}
                        required={assignment.submission_format === "file"}
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100"
                      />
                    </label>
                  )}
                  {graded ? (
                    <p className="text-sm text-slate-600">This submission has been graded and can no longer be replaced.</p>
                  ) : late ? (
                    <p className="text-sm font-semibold text-red-700">The deadline has passed; submissions are closed.</p>
                  ) : (
                    <button type="submit" disabled={busyId === assignment.id} className="justify-self-start rounded-xl bg-sky-700 px-5 py-3 font-semibold text-white disabled:opacity-50">
                      {busyId === assignment.id ? "Submitting..." : assignment.submission_id ? "Replace submission" : "Submit assignment"}
                    </button>
                  )}
                </form>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
