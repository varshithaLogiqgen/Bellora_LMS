"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-notifications`;

type Notification = {
  id: string;
  kind: string;
  title: string;
  message: string;
  institute_name: string;
  created_at: string;
  read_at: string | null;
};

type Feed = {
  notifications: Notification[];
  unread_count: number;
};

type Role = "institute_admin" | "teacher" | "student" | "coordinator";

function destinationFor(kind: string, role: Role) {
  if (role === "institute_admin") {
    if (kind === "institute_announcement") return "/institute/admin/batches";
    return "/institute/admin";
  }
  if (role === "teacher") {
    if (kind.startsWith("institute_mentoring")) return "/institute/teacher/mentoring";
    return "/institute/teacher/batches";
  }
  // student
  if (kind === "institute_certificate_issued") return "/institute/student/certificates";
  if (kind === "institute_announcement") return "/institute/student/my-courses";
  if (kind.startsWith("institute_mentoring")) return "/institute/student/mentoring";
  return "/institute/student/my-courses";
}

export default function InstituteNotificationBell({ role }: { role: Role }) {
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
      if (!response.ok) throw new Error();
      const data: Feed = await response.json();
      if (!signal?.aborted) {
        setFeed(data);
        setError("");
      }
    } catch {
      if (!signal?.aborted) setError("Could not load notifications.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = window.setInterval(() => void load(controller.signal), 30_000);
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
          body: JSON.stringify(notification ? { id: notification.id } : { all: true }),
        });
        if (!response.ok) throw new Error();
        await load();
      }
      if (notification) {
        setOpen(false);
        router.push(destinationFor(notification.kind, role));
      }
    } catch {
      setError("Could not mark notifications as read. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        aria-label={`Notifications, ${unreadCount} unread`}
        aria-expanded={open}
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: "pointer",
          color: "#334e73",
        }}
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
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "#dc2626",
              pointerEvents: "none",
            }}
          />
        )}
      </button>

      {open && (
        <section
          aria-label="Notifications"
          style={{
            position: "absolute",
            right: 0,
            zIndex: 50,
            marginTop: 8,
            maxHeight: "70vh",
            width: 320,
            maxWidth: "calc(100vw - 32px)",
            overflowY: "auto",
            borderRadius: 12,
            border: "1px solid #dce5f2",
            background: "#ffffff",
            color: "#173457",
            padding: 12,
            boxShadow: "0 12px 36px rgba(16,39,74,0.14)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <h2 style={{ fontWeight: 600, margin: 0, fontSize: 14 }}>Notifications</h2>
            <button
              type="button"
              disabled={saving || unreadCount === 0}
              style={{ fontSize: 12, color: "#1D4ED8", background: "none", border: 0, cursor: "pointer", opacity: unreadCount === 0 ? 0.4 : 1 }}
              onClick={() => void markRead()}
            >
              Mark all as read
            </button>
          </div>

          {error && <p role="alert" style={{ fontSize: 13, color: "#b42336" }}>{error}</p>}
          {!feed && !error && <p style={{ fontSize: 13, color: "#687b93" }}>Loading notifications…</p>}
          {feed?.notifications.length === 0 && <p style={{ fontSize: 13, color: "#687b93" }}>No notifications yet.</p>}

          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
            {feed?.notifications.map((notification) => (
              <li key={notification.id}>
                <button
                  type="button"
                  disabled={saving}
                  style={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    borderRadius: 8,
                    padding: "8px 10px",
                    border: 0,
                    cursor: "pointer",
                    background: notification.read_at ? "transparent" : "#F1F6FF",
                  }}
                  onClick={() => void markRead(notification)}
                >
                  <span style={{ display: "block", fontWeight: 600, fontSize: 13 }}>
                    {notification.title}
                    {!notification.read_at && (
                      <span style={{ marginLeft: 6, display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "#1D4ED8", verticalAlign: "middle" }} />
                    )}
                  </span>
                  <span style={{ display: "block", fontSize: 12, color: "#334e73", marginTop: 2 }}>{notification.message}</span>
                  <span style={{ display: "block", fontSize: 11, color: "#687b93", marginTop: 3 }}>
                    {notification.institute_name} · {new Date(notification.created_at).toLocaleString()}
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
