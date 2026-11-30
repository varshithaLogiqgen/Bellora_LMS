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
  status: "draft" | "published";
};

type Submission = {
  student_membership_id: string;
  full_name: string;
  email: string;
  submission_id: string | null;
  written_answer: string;
  original_filename: string | null;
  submitted_at: string | null;
  score: number | null;
  feedback: string;
  graded_at: string | null;
  released_at: string | null;
  state: "Not submitted" | "Submitted" | "Graded";
};

type Draft = {
  title: string;
  instructions: string;
  deadline: string;
  maximumScore: string;
  submissionFormat: "written" | "file" | "either";
  status: "draft" | "published";
};

const emptyDraft: Draft = {
  title: "",
  instructions: "",
  deadline: "",
  maximumScore: "100",
  submissionFormat: "either",
  status: "draft",
};

async function request<T>(path: string, options: RequestInit = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}

function localDeadline(value: string | null) {
  if (!value) return "No deadline set";
  return new Date(value).toLocaleString();
}

export default function InstituteAssignments({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const base = `/institute-assignments/${organizationId}/batches/${batchId}/assignments`;
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [submissionLists, setSubmissionLists] = useState<Record<string, Submission[]>>({});
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const data = await request<{ assignments: Assignment[] }>(base);
    setAssignments(data.assignments);
  }, [base]);

  useEffect(() => {
    let active = true;
    request<{ assignments: Assignment[] }>(base)
      .then((data) => {
        if (active) setAssignments(data.assignments);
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
  }, [base]);

  function editAssignment(assignment: Assignment) {
    setEditingId(assignment.id);
    setDraft({
      title: assignment.title,
      instructions: assignment.instructions,
      deadline: assignment.deadline
        ? new Date(assignment.deadline).toISOString().slice(0, 16)
        : "",
      maximumScore: String(assignment.maximum_score),
      submissionFormat: assignment.submission_format,
      status: assignment.status,
    });
  }

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const body = {
        title: draft.title,
        instructions: draft.instructions,
        deadline: draft.deadline ? new Date(draft.deadline).toISOString() : null,
        maximumScore: Number(draft.maximumScore),
        submissionFormat: draft.submissionFormat,
        status: draft.status,
      };
      await request(editingId ? `${base}/${editingId}` : base, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setMessage(editingId ? "Assignment updated." : "Draft assignment created.");
      setEditingId("");
      setDraft(emptyDraft);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save assignment");
    } finally {
      setBusy(false);
    }
  }

  async function publish(assignment: Assignment) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(`${base}/${assignment.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published" }),
      });
      setMessage("Assignment published.");
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not publish assignment");
    } finally {
      setBusy(false);
    }
  }

  async function loadSubmissions(assignment: Assignment) {
    setError("");
    try {
      const data = await request<{ submissions: Submission[] }>(
        `${base}/${assignment.id}/submissions`,
      );
      setSubmissionLists((current) => ({ ...current, [assignment.id]: data.submissions }));
      setGradeDrafts((current) => {
        const next = { ...current };
        data.submissions.forEach((submission) => {
          if (submission.submission_id) {
            next[submission.submission_id] = {
              score: submission.score === null ? "" : String(submission.score),
              feedback: submission.feedback ?? "",
            };
          }
        });
        return next;
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load submissions");
    }
  }

  async function saveGrade(assignment: Assignment, submission: Submission, release: boolean) {
    if (!submission.submission_id) return;
    const value = gradeDrafts[submission.submission_id] ?? { score: "", feedback: "" };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(
        `${base}/${assignment.id}/submissions/${submission.submission_id}/grade`,
        {
          method: "PATCH",
          body: JSON.stringify({
            score: Number(value.score),
            feedback: value.feedback,
            release,
          }),
        },
      );
      setMessage(release ? "Grade released to the Student." : "Grade saved privately.");
      await loadSubmissions(assignment);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save grade");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100";

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h4 className="text-lg font-semibold">Assignments</h4>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">{message}</p>}

      <form onSubmit={saveAssignment} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4">
        <h5 className="font-semibold">{editingId ? "Edit assignment" : "Create assignment draft"}</h5>
        <label className="text-sm font-semibold">Title
          <input value={draft.title} maxLength={200} disabled={busy} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-semibold">Instructions
          <textarea value={draft.instructions} maxLength={10000} rows={3} disabled={busy} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} className={inputClass} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-semibold">Deadline (your local time)
            <input type="datetime-local" value={draft.deadline} disabled={busy} onChange={(event) => setDraft({ ...draft, deadline: event.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-semibold">Maximum score
            <input type="number" min="0.01" step="0.01" value={draft.maximumScore} disabled={busy} onChange={(event) => setDraft({ ...draft, maximumScore: event.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-semibold">Submission format
            <select value={draft.submissionFormat} disabled={busy} onChange={(event) => setDraft({ ...draft, submissionFormat: event.target.value as Draft["submissionFormat"] })} className={inputClass}>
              <option value="written">Written answer</option>
              <option value="file">File upload</option>
              <option value="either">Written answer or file</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="rounded-xl bg-sky-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
            {busy ? "Saving..." : editingId ? "Save changes" : "Save draft"}
          </button>
          {editingId && <button type="button" disabled={busy} onClick={() => { setEditingId(""); setDraft(emptyDraft); }} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold">Cancel</button>}
        </div>
      </form>

      <div className="mt-5 grid gap-3">
        {loading ? <p>Loading assignments...</p> : assignments.length === 0 ? <p className="text-sm text-slate-600">No assignments yet.</p> : assignments.map((assignment) => (
          <article key={assignment.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h5 className="font-semibold">{assignment.title || "Untitled draft"}</h5>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{assignment.instructions || "No instructions yet."}</p>
                <p className="mt-2 text-sm text-slate-600">Deadline: {localDeadline(assignment.deadline)} · Max score: {assignment.maximum_score} · {assignment.submission_format}</p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{assignment.status}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => editAssignment(assignment)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Edit</button>
              {assignment.status === "draft" && <button type="button" disabled={busy} onClick={() => void publish(assignment)} className="rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white">Publish</button>}
              <button type="button" onClick={() => void loadSubmissions(assignment)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">View submissions and grade</button>
            </div>
            {submissionLists[assignment.id] && (
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4">
                {submissionLists[assignment.id].map((submission) => (
                  <article key={submission.student_membership_id} className="rounded-lg bg-slate-50 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><h6 className="font-semibold">{submission.full_name}</h6><p className="text-sm text-slate-600">{submission.email}</p></div>
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold">{submission.state}</span>
                    </div>
                    {submission.submitted_at && <p className="mt-2 text-xs text-slate-500">Submitted {localDeadline(submission.submitted_at)}</p>}
                    {submission.written_answer && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-white p-3">{submission.written_answer}</p>}
                    {submission.original_filename && submission.submission_id && <a className="mt-2 inline-block font-semibold text-sky-700 underline" href={`${API}/institute-assignments/${organizationId}/submissions/${submission.submission_id}/file?download=1`}>Download {submission.original_filename}</a>}
                    {submission.submission_id && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-[10rem_1fr]">
                        <label className="text-sm font-semibold">Score (max {assignment.maximum_score})
                          <input type="number" min="0" max={assignment.maximum_score} step="0.01" value={gradeDrafts[submission.submission_id]?.score ?? ""} disabled={busy} onChange={(event) => setGradeDrafts((current) => ({ ...current, [submission.submission_id!]: { score: event.target.value, feedback: current[submission.submission_id!]?.feedback ?? "" } }))} className={inputClass} />
                        </label>
                        <label className="text-sm font-semibold">Feedback
                          <textarea value={gradeDrafts[submission.submission_id]?.feedback ?? ""} maxLength={10000} disabled={busy} onChange={(event) => setGradeDrafts((current) => ({ ...current, [submission.submission_id!]: { score: current[submission.submission_id!]?.score ?? "", feedback: event.target.value } }))} className={inputClass} />
                        </label>
                        <div className="flex flex-wrap gap-2 sm:col-span-2">
                          <button type="button" disabled={busy || !gradeDrafts[submission.submission_id]?.score} onClick={() => void saveGrade(assignment, submission, false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Save grade privately</button>
                          <button type="button" disabled={busy || !gradeDrafts[submission.submission_id]?.score} onClick={() => void saveGrade(assignment, submission, true)} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-semibold text-white">Release grade</button>
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
