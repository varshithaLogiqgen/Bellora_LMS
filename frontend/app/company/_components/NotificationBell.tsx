"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/notifications`;

type Notification = {
  id: string;
  kind: "new_assignment" | "deadline_reminder" | "submission_decision" | "removal_request";
  title: string;
  message: string;
  company_name: string;
  created_at: string;
  read_at: string | null;
};

type Feed = {
  notifications: Notification[];
  unread_count: number;
};

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const unreadCount = feed?.unread_count ?? 0;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(API, {
        credentials: "include",
        cache: "no-store",
        signal,
      });

      if (!response.ok) {
        throw new Error("Could not load notifications.");
      }

      const data: Feed = await response.json();

      if (!signal?.aborted) {
        setFeed(data);
        setError("");
      }
    } catch {
      if (!signal?.aborted) {
        setError("Could not load notifications.");
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);

    const timer = window.setInterval(() => {
      void load(controller.signal);
    }, 30_000);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load]);

  async function markRead(notification?: Notification) {
    if (saving) return;

    setSaving(true);
    setError("");

    try {
      if (!notification || !notification.read_at) {
        const response = await fetch(`${API}/read`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            notification ? { id: notification.id } : { all: true },
          ),
        });

        if (!response.ok) {
          throw new Error("Could not mark notifications as read.");
        }

        await load();
      }

      if (notification) {
        setOpen(false);
        router.push(
          notification.kind === "removal_request" && notification.title === "Content removal requested"
            ? "/company/manager/approvals"
            : notification.kind === "submission_decision" || notification.kind === "removal_request"
              ? "/company/employee/my-contributions"
              : "/company/employee/my-learning",
        );
      }
    } catch {
      setError("Could not mark notifications as read. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Notifications, ${unreadCount} unread`}
        aria-expanded={open}
        className="relative inline-flex cursor-pointer items-center justify-center rounded-none border-0 bg-transparent p-0 text-[#334e73] shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
      >
        <svg
          aria-hidden="true"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>

        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-red-600"
          />
        )}
      </button>

      {open && (
        <section
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 max-h-[70vh] w-80 max-w-[85vw] overflow-y-auto rounded-xl border bg-white p-3 text-slate-900 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Notifications</h2>
            <button
              type="button"
              className="text-sm text-blue-200 disabled:opacity-50"
              disabled={saving || unreadCount === 0}
              onClick={() => void markRead()}
            >
              Mark all as read
            </button>
          </div>

          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {!feed && !error && <p role="status">Loading notifications…</p>}
          {feed?.notifications.length === 0 && <p>No notifications yet.</p>}

          <ul className="space-y-2">
            {feed?.notifications.map((notification) => (
              <li key={notification.id}>
                <button
                  type="button"
                  disabled={saving}
                  className={`block w-full rounded-lg p-2 text-left ${
                    notification.read_at ? "bg-white" : "bg-blue-50"
                  }`}
                  onClick={() => void markRead(notification)}
                >
                  <span className="block font-medium">
                    {notification.title}
                    {!notification.read_at && " · Unread"}
                  </span>
                  <span className="block text-sm">{notification.message}</span>
                  <span className="block text-xs text-slate-600">
                    {notification.company_name} ·{" "}
                    {new Date(notification.created_at).toLocaleString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}