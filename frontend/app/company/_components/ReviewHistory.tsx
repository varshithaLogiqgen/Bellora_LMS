"use client";

import { useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/contributions`;

type HistoryItem = {
  id: string;
  action: string;
  feedback: string;
  review_round: number;
  created_at: string;
  actor_name: string;
};

const labels: Record<string, string> = {
  submitted: "Submitted for approval",
  resubmitted: "Resubmitted",
  approved: "Approved and published",
  changes_requested: "Changes requested",
  rejected: "Rejected",
};

export default function ReviewHistory({
  contributionId,
}: {
  contributionId: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [error, setError] = useState("");

  async function loadHistory() {
    setOpen(true);
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API}/${encodeURIComponent(contributionId)}/review-history`,
        {
          credentials: "include",
          cache: "no-store",
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message ?? "Could not load history");
      }

      setHistory(data.history);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not load history",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section style={{ marginTop: 16 }}>
      <button
        type="button"
        disabled={loading}
        onClick={() => {
          if (open) setOpen(false);
          else void loadHistory();
        }}
        aria-expanded={open}
        style={{
          padding: "8px 12px",
          border: "1px solid #cad7e8",
          borderRadius: 8,
          background: "white",
          color: "#0766c9",
          cursor: "pointer",
          fontWeight: 600,
        }}
      >
        {loading
          ? "Loading history…"
          : open
            ? "Hide review history"
            : "View review history"}
      </button>

      {open && (
        <div
          style={{
            marginTop: 12,
            padding: 16,
            borderRadius: 12,
            border: "1px solid #dce6f3",
            background: "#f8fbff",
          }}
        >
          {error && (
            <p role="alert" style={{ color: "#a32129" }}>
              {error}
            </p>
          )}

          {!loading && !error && history.length === 0 && (
            <p>No review events recorded yet.</p>
          )}

          {history.map((event) => (
            <article
              key={event.id}
              style={{
                padding: "12px 0",
                borderBottom: "1px solid #dce6f3",
              }}
            >
              <strong>
                {labels[event.action] ?? event.action}
              </strong>

              <p style={{ margin: "5px 0", color: "#53647f" }}>
                {event.actor_name} · Round {event.review_round}
              </p>

              <small style={{ color: "#53647f" }}>
                {new Date(event.created_at).toLocaleString()}
              </small>

              {event.feedback && (
                <p
                  style={{
                    marginTop: 10,
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {event.feedback}
                </p>
              )}
            </article>
          ))}

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadHistory()}
            style={{
              marginTop: 12,
              color: "#0766c9",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            Refresh history
          </button>
        </div>
      )}
    </section>
  );
}