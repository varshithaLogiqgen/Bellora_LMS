"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import ReviewHistory from "./ReviewHistory";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/contributions`;

type Decision = "approved" | "changes_requested" | "rejected";
type Scope = "pending" | "all";

type Submission = {
  id: string;
  organization_name: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  kind: "document" | "video";
  status: string;
  original_filename: string;
  mime_type: string;
  submitted_at: string | null;
  review_round: number;
  author_name: string;
  author_email: string;
};

type RemovalRequest = {
  id: string;
  contribution_id: string;
  organization_name: string;
  title: string;
  kind: "document" | "video";
  author_name: string;
  reason: string;
  requested_at: string;
};

const statusLabels: Record<string, string> = {
  submitted: "Awaiting approval",
  in_review: "Under review",
  changes_requested: "Changes requested",
  rejected: "Rejected",
  published: "Published",
};

const decisionLabels: Record<Decision, string> = {
  approved: "Approve and publish",
  changes_requested: "Request changes",
  rejected: "Reject submission",
};

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message ?? "Request failed");
  }

  return data as T;
}

function RemovalRequestsPanel() {
  const [requests, setRequests] = useState<RemovalRequest[]>([]);
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    request<{ requests: RemovalRequest[] }>("/removal-requests", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setRequests(data.requests);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : "Could not load removal requests.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reload]);

  async function decide(item: RemovalRequest, action: "approved" | "rejected") {
    const responseNote = feedback[item.id]?.trim() ?? "";
    if (action === "rejected" && !responseNote) {
      setError("Explain why the removal request is declined.");
      return;
    }
    if (action === "approved" && !window.confirm(`Remove “${item.title}” from the company library?`)) {
      return;
    }

    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const data = await request<{ message: string }>(
        `/removal-requests/${encodeURIComponent(item.id)}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, feedback: responseNote }),
        },
      );
      setNotice(data.message);
      setReload((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not review removal request.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="ba-detail mt-5" aria-labelledby="removal-requests-title">
      <h3 id="removal-requests-title">Content removal requests</h3>
      <p className="ba-muted">Review requests from your direct reports. Approved content is hidden from the company library and assigned learning.</p>
      {error && <p className="ba-alert ba-error" role="alert">{error}</p>}
      {notice && <p className="ba-alert ba-success" role="status">{notice}</p>}
      {loading ? (
        <p role="status">Loading removal requests…</p>
      ) : requests.length === 0 ? (
        <p className="ba-muted">No pending content removal requests.</p>
      ) : (
        <div className="space-y-3">
          {requests.map((item) => (
            <article key={item.id} className="rounded-lg border p-4">
              <h4 className="font-semibold">{item.title}</h4>
              <p className="ba-muted">{item.author_name} · {item.organization_name} · {item.kind}</p>
              <p><strong>Employee’s reason:</strong> {item.reason}</p>
              <p className="ba-muted">Requested {new Date(item.requested_at).toLocaleString()}</p>
              <label className="block">
                Review note
                <textarea
                  className="w-full"
                  rows={2}
                  maxLength={2000}
                  value={feedback[item.id] ?? ""}
                  disabled={busyId === item.id}
                  onChange={(event) => setFeedback((current) => ({
                    ...current,
                    [item.id]: event.target.value,
                  }))}
                  placeholder="Required when declining"
                />
              </label>
              <div className="ba-actions">
                <button
                  type="button"
                  className="ba-primary"
                  disabled={Boolean(busyId)}
                  onClick={() => void decide(item, "approved")}
                >
                  {busyId === item.id ? "Saving…" : "Approve removal"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void decide(item, "rejected")}
                >
                  Decline request
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default function Approvals() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [scope, setScope] = useState<Scope>("pending");
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [decision, setDecision] = useState<Decision>("approved");
  const [feedback, setFeedback] = useState("");
  const [search, setSearch] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();

    request<{ submissions: Submission[] }>(
      `/approvals?scope=${scope}`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setSubmissions(data.submissions);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "Could not load submissions",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [scope, reload]);

  const selected = submissions.find(
    (item) => item.id === selectedId,
  );

  const filtered = submissions.filter((item) =>
    [
      item.title,
      item.author_name,
      item.author_email,
      item.organization_name,
      item.category,
      ...item.tags,
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );

  const canReview =
    selected &&
    ["submitted", "in_review"].includes(selected.status);

  const canOpenFile =
    selected &&
    ["submitted", "in_review", "published", "rejected"].includes(
      selected.status,
    );

  const canPreview =
    selected &&
    [
      "application/pdf",
      "text/plain",
      "video/mp4",
      "video/webm",
      "video/quicktime",
    ].includes(selected.mime_type);

  function refresh() {
    setLoading(true);
    setError("");
    setSelectedId("");
    setShowPreview(false);
    setFeedback("");
    setSubmissions([]);
    setReload((value) => value + 1);
  }

  function selectSubmission(item: Submission) {
    setSelectedId(item.id);
    setDecision("approved");
    setFeedback("");
    setShowPreview(false);
    setError("");
    setMessage("");
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selected || !canReview || busy || inFlight.current) return;

    if (decision !== "approved" && !feedback.trim()) {
      setError("Please provide feedback for this decision.");
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const data = await request<{ message: string }>(
        `/${encodeURIComponent(selected.id)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: decision,
            feedback: feedback.trim(),
            reviewRound: selected.review_round,
          }),
        },
      );

      setMessage(data.message);
      refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save the review",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="bellora-approvals">
      <style>{`
        .bellora-approvals { color:#142541; font-size:14px; }
        .bellora-approvals * { box-sizing:border-box; }
        .bellora-approvals .ba-toolbar,
        .bellora-approvals .ba-actions {
          display:flex; flex-wrap:wrap; align-items:center;
          gap:12px; margin-bottom:18px;
        }
        .bellora-approvals input,
        .bellora-approvals select,
        .bellora-approvals textarea {
          font:inherit; color:#142541; background:white;
          border:1px solid #cad7e8; border-radius:9px;
          padding:11px 12px;
        }
        .bellora-approvals input { flex:1; min-width:180px; }
        .bellora-approvals button,
        .bellora-approvals .ba-link {
          display:inline-flex; align-items:center;
          border:1px solid #cad7e8; border-radius:9px;
          padding:10px 14px; background:white; color:#0766c9;
          font:inherit; font-weight:600; cursor:pointer;
          text-decoration:none;
        }
        .bellora-approvals button:disabled {
          opacity:.5; cursor:not-allowed;
        }
        .bellora-approvals .ba-primary {
          background:#1D4ED8; border-color:#1D4ED8; color:white;
        }
        .bellora-approvals .ba-layout {
          display:grid; grid-template-columns:minmax(230px,1fr) minmax(0,2fr);
          gap:20px; align-items:start;
        }
        .bellora-approvals .ba-list { display:grid; gap:10px; }
        .bellora-approvals .ba-row {
          display:block; width:100%; text-align:left; padding:16px;
        }
        .bellora-approvals .ba-row[aria-pressed="true"] {
          background:#edf6ff; border-color:#1D4ED8;
        }
        .bellora-approvals .ba-row small {
          display:block; margin-top:7px; color:#53647f;
        }
        .bellora-approvals .ba-detail {
          border:1px solid #dce6f3; border-radius:12px;
          padding:20px; min-width:0;
        }
        .bellora-approvals h3 {
          margin:0 0 10px; font-size:20px; font-weight:700;
        }
        .bellora-approvals p {
          margin:8px 0 14px; line-height:1.6; overflow-wrap:anywhere;
        }
        .bellora-approvals .ba-muted { color:#53647f; font-size:13px; }
        .bellora-approvals .ba-alert {
          border-radius:10px; padding:12px 14px; margin-bottom:16px;
        }
        .bellora-approvals .ba-error { color:#a32129; background:#fff0f0; }
        .bellora-approvals .ba-success { color:#186c38; background:#eaf9ef; }
        .bellora-approvals label {
          display:block; margin:14px 0; font-weight:600;
        }
        .bellora-approvals label select,
        .bellora-approvals textarea {
          display:block; width:100%; margin-top:8px;
        }
        .bellora-approvals fieldset {
          min-width:0; border:0; padding:0; margin:0;
        }
        .bellora-approvals iframe {
          width:100%; height:520px; border:1px solid #dce6f3;
          border-radius:10px; margin-bottom:16px;
        }
        .bellora-approvals video {
          width:100%; max-height:480px; margin-bottom:16px;
          background:#0c1d3e; border-radius:10px;
        }
        .bellora-approvals :is(button,input,select,textarea,a):focus-visible {
          outline:3px solid #92caff; outline-offset:2px;
        }
        @media(max-width:850px) {
          .bellora-approvals .ba-layout { grid-template-columns:1fr; }
        }
      `}</style>

      {error && (
        <p className="ba-alert ba-error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="ba-alert ba-success" role="status">
          {message}
        </p>
      )}

      <div className="ba-toolbar">
        <select
          aria-label="Approval filter"
          value={scope}
          disabled={busy}
          onChange={(event) => {
            setScope(event.target.value as Scope);
            setMessage("");
            refresh();
          }}
        >
          <option value="pending">Pending review</option>
          <option value="all">All assigned submissions</option>
        </select>

        <input
          type="search"
          aria-label="Search submissions"
          placeholder="Search title, Employee, company…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <button
          type="button"
          disabled={busy || loading}
          onClick={refresh}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p role="status">Loading submissions…</p>
      ) : (
        <div className="ba-layout">
          <div className="ba-list">
            {filtered.length === 0 && (
              <p className="ba-muted">
                No submissions match this view.
              </p>
            )}

            {filtered.map((item) => (
              <button
                type="button"
                key={item.id}
                className="ba-row"
                disabled={busy}
                aria-pressed={selectedId === item.id}
                onClick={() => selectSubmission(item)}
              >
                <strong>{item.title}</strong>
                <small>{item.author_name}</small>
                <small>{item.organization_name}</small>
                <small>
                  {statusLabels[item.status] ?? item.status}
                  {" · "}Round {item.review_round}
                </small>
              </button>
            ))}
          </div>

          <section className="ba-detail">
            {!selected ? (
              <p className="ba-muted">
                Select a submission to preview its file,
                review it, or read its history.
              </p>
            ) : (
              <>
                <h3>{selected.title}</h3>

                <p className="ba-muted">
                  {selected.author_name} · {selected.author_email}
                  <br />
                  {selected.organization_name} · {selected.category}
                  <br />
                  {statusLabels[selected.status] ?? selected.status}
                  {" · "}Round {selected.review_round}
                </p>

                <p>{selected.description || "No description added."}</p>

                {selected.tags.length > 0 && (
                  <p className="ba-muted">
                    {selected.tags.map((tag) => `#${tag}`).join(" ")}
                  </p>
                )}

                <p className="ba-muted">
                  File: {selected.original_filename}
                  <br />
                  Submitted:{" "}
                  {selected.submitted_at
                    ? new Date(selected.submitted_at).toLocaleString()
                    : "Not recorded"}
                </p>

                {canOpenFile ? (
                  <div className="ba-actions">
                    {canPreview && (
                      <button
                        type="button"
                        onClick={() => setShowPreview(!showPreview)}
                      >
                        {showPreview ? "Hide preview" : "Preview file"}
                      </button>
                    )}

                    <a
                      className="ba-link"
                      href={`${API}/${encodeURIComponent(selected.id)}/preview?download=1`}
                    >
                      Download file
                    </a>
                  </div>
                ) : (
                  <p className="ba-muted">
                    The author is making changes. File access returns
                    when they resubmit.
                  </p>
                )}

                {showPreview && canOpenFile && canPreview && (
                  selected.kind === "video" ? (
                    <video
                      key={selected.id}
                      controls
                      preload="metadata"
                      crossOrigin="use-credentials"
                      src={`${API}/${encodeURIComponent(selected.id)}/preview`}
                    >
                      Your browser cannot play this video.
                      Use Download file instead.
                    </video>
                  ) : (
                    <iframe
                      key={selected.id}
                      title={`Preview: ${selected.title}`}
                      src={`${API}/${encodeURIComponent(selected.id)}/preview`}
                    />
                  )
                )}

                {!canPreview && canOpenFile && (
                  <p className="ba-muted">
                    Download this document to review it.
                    Inline preview supports PDF, text, and video.
                  </p>
                )}

                {canReview ? (
                  <form onSubmit={submitReview}>
                    <fieldset disabled={busy}>
                      <label>
                        Decision
                        <select
                          value={decision}
                          onChange={(event) =>
                            setDecision(event.target.value as Decision)
                          }
                        >
                          <option value="approved">
                            Approve and publish
                          </option>
                          <option value="changes_requested">
                            Request changes
                          </option>
                          <option value="rejected">
                            Reject submission
                          </option>
                        </select>
                      </label>

                      <label>
                        Feedback
                        {decision !== "approved" && " (required)"}
                        <textarea
                          rows={4}
                          maxLength={4000}
                          required={decision !== "approved"}
                          value={feedback}
                          onChange={(event) =>
                            setFeedback(event.target.value)
                          }
                          placeholder="Explain your decision or the changes needed."
                        />
                      </label>

                      <button className="ba-primary" type="submit">
                        {busy
                          ? "Saving decision…"
                          : decisionLabels[decision]}
                      </button>
                    </fieldset>
                  </form>
                ) : (
                  <p className="ba-muted">
                    This submission is not awaiting a decision.
                  </p>
                )}

                <ReviewHistory
                  key={`${selected.id}:${selected.review_round}:${selected.status}`}
                  contributionId={selected.id}
                />
              </>
            )}
          </section>
        </div>
      )}
      <RemovalRequestsPanel />
    </div>
  );
}