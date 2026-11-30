"use client";

import { useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-announcements`;

type Announcement = {
  id: string;
  title: string;
  message: string;
  teacher_name: string;
  created_at: string;
};

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export default function InstituteAnnouncementPanel({
  organizationId,
  batchId,
  role,
}: {
  organizationId: string;
  batchId: string;
  role: "teacher" | "student";
}) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  async function loadAnnouncements() {
    try {
      const response = await fetch(
        `${API}/${organizationId}/batches/${batchId}/announcements`,
        { credentials: "include", cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not load announcements");
      setAnnouncements(data.announcements as Announcement[]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load announcements");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAnnouncements();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, batchId]);

  async function postAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (posting || !title.trim() || !body.trim()) return;
    setPosting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `${API}/${organizationId}/batches/${batchId}/announcements`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: title.trim(), message: body.trim() }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not post announcement");
      setTitle("");
      setBody("");
      setMessage("Announcement posted.");
      await loadAnnouncements();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not post announcement");
    } finally {
      setPosting(false);
    }
  }

  const inputClass = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100 text-sm";

  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <h4 className="font-semibold">Announcements</h4>

      {role === "teacher" && (
        <form onSubmit={postAnnouncement} className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <label className="text-sm font-semibold">
            Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
              disabled={posting}
              placeholder="Announcement title"
              className={inputClass}
            />
          </label>
          <label className="text-sm font-semibold">
            Message
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              required
              maxLength={10000}
              rows={3}
              disabled={posting}
              placeholder="Write your announcement here…"
              className={`${inputClass} resize-y`}
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {message && <p role="status" className="text-sm text-green-700">{message}</p>}
          <button
            type="submit"
            disabled={posting || !title.trim() || !body.trim()}
            className="self-start rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {posting ? "Posting…" : "Post announcement"}
          </button>
        </form>
      )}

      {loading ? (
        <p className="mt-2 text-sm text-slate-600">Loading announcements…</p>
      ) : announcements.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">No announcements yet.</p>
      ) : (
        <ul className="mt-3 grid gap-3">
          {announcements.map((a) => (
            <li key={a.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <button
                type="button"
                className="w-full text-left"
                onClick={() => setExpanded(expanded === a.id ? null : a.id)}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-sm">{a.title}</span>
                  <span className="shrink-0 text-xs text-slate-500">{timeAgo(a.created_at)}</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{a.teacher_name}</p>
              </button>
              {expanded === a.id && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{a.message}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
