"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import styles from "../../company/_components/BelloraDashboard.module.css";
import { fetchMe } from "../../_lib/meCache";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-notes`;

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const GOOGLE_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? "";
const GOOGLE_APP_ID = process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? "";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

type NoteSummary = {
  id: string;
  title: string;
  preview: string;
  updated_at: string;
  drive_file_id: string | null;
  drive_file_url: string | null;
};

type Note = {
  id: string;
  title: string;
  body: string;
  drive_file_id: string | null;
  drive_file_url: string | null;
  is_archived: boolean;
  updated_at: string;
};

type SaveStatus = "idle" | "saving" | "saved" | "error";

export default function MyNotes({ viewRole }: { viewRole: "student" | "teacher" }) {
  const [orgId, setOrgId] = useState("");
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [active, setActive] = useState<Note | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState("");
  const [mobileView, setMobileView] = useState<"list" | "editor">("list");
  const [driveMsg, setDriveMsg] = useState("");
  const [driveExportUrl, setDriveExportUrl] = useState("");
  const [importLoading, setImportLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ title: string; body: string } | null>(null);
  const activeIdRef = useRef<string | null>(null);

  useEffect(() => {
    fetchMe()
      .then((data) => {
        const m = (data.memberships ?? []).find(
          (x: { organization_type: string; role: string }) =>
            x.organization_type === "institute" && x.role === viewRole,
        );
        if (m) setOrgId(m.organization_id);
        else setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [viewRole]);

  const loadNotes = useCallback(
    (q = "") => {
      if (!orgId) return;
      const qs = q ? `?q=${encodeURIComponent(q)}` : "";
      fetch(`${API}/${orgId}/notes${qs}`, { credentials: "include" })
        .then((r) => r.json())
        .then((d: { success: boolean; notes: NoteSummary[] }) => {
          if (d.success) setNotes(d.notes);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    },
    [orgId],
  );

  useEffect(() => { loadNotes(); }, [loadNotes]);

  // ── Search with debounce ──
  useEffect(() => {
    if (!orgId) return;
    const t = setTimeout(() => loadNotes(search), 300);
    return () => clearTimeout(t);
  }, [search, orgId, loadNotes]);

  // ── Open a note ──
  function openNote(id: string) {
    flushSave();
    fetch(`${API}/${orgId}/notes/${id}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { success: boolean; note: Note }) => {
        if (d.success) {
          setActive(d.note);
          activeIdRef.current = d.note.id;
          setSaveStatus("idle");
          setSaveError("");
          setDriveExportUrl(d.note.drive_file_url ?? "");
          setDriveMsg("");
          setMobileView("editor");
        }
      })
      .catch(() => {});
  }

  // ── Create a new note ──
  async function createNote() {
    flushSave();
    try {
      const res = await fetch(`${API}/${orgId}/notes`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "", body: "" }),
      });
      const d = await res.json() as { success: boolean; note: { id: string; updated_at: string } };
      if (d.success) {
        const newNote: Note = {
          id: d.note.id, title: "", body: "",
          drive_file_id: null, drive_file_url: null,
          is_archived: false, updated_at: d.note.updated_at,
        };
        setActive(newNote);
        activeIdRef.current = newNote.id;
        setSaveStatus("idle");
        setSaveError("");
        setDriveExportUrl("");
        setDriveMsg("");
        setMobileView("editor");
        loadNotes(search);
      }
    } catch { /* network error */ }
  }

  // ── Autosave (1.2 s debounce) ──
  function scheduleAutosave(title: string, body: string) {
    pendingRef.current = { title, body };
    setSaveStatus("saving");
    setSaveError("");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => doSave(title, body), 1200);
  }

  async function doSave(title: string, body: string) {
    const noteId = activeIdRef.current;
    if (!noteId) return;
    try {
      const res = await fetch(`${API}/${orgId}/notes/${noteId}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body }),
      });
      const d = await res.json() as { success: boolean; updated_at?: string; message?: string };
      if (!res.ok || !d.success) {
        setSaveStatus("error");
        setSaveError(d.message ?? "Save failed");
        return;
      }
      pendingRef.current = null;
      setSaveStatus("saved");
      loadNotes(search);
    } catch {
      setSaveStatus("error");
      setSaveError("Network error — your edits are preserved");
    }
  }

  function flushSave() {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingRef.current && activeIdRef.current) {
      void doSave(pendingRef.current.title, pendingRef.current.body);
    }
  }

  function retrySave() {
    if (!active) return;
    scheduleAutosave(active.title, active.body);
  }

  // ── Delete note ──
  async function deleteNote() {
    if (!active) return;
    if (!confirm("Delete this note permanently?")) return;
    try {
      await fetch(`${API}/${orgId}/notes/${active.id}`, {
        method: "DELETE", credentials: "include",
      });
      setActive(null);
      activeIdRef.current = null;
      setMobileView("list");
      loadNotes(search);
    } catch { /* ignore */ }
  }

  // ── Editor field changes ──
  function onTitleChange(val: string) {
    if (!active) return;
    const updated = { ...active, title: val };
    setActive(updated);
    scheduleAutosave(val, active.body);
  }

  function onBodyChange(val: string) {
    if (!active) return;
    const updated = { ...active, body: val };
    setActive(updated);
    scheduleAutosave(active.title, val);
  }

  // ── Google Drive helpers ──
  function loadGoogleScripts(): Promise<void> {
    return new Promise((resolve) => {
      if ((window as unknown as Record<string, unknown>).gapi && (window as unknown as Record<string, unknown>).google) {
        resolve(); return;
      }
      let loaded = 0;
      const check = () => { loaded++; if (loaded >= 2) resolve(); };
      if (!document.getElementById("gapi-script")) {
        const s = document.createElement("script");
        s.id = "gapi-script";
        s.src = "https://apis.google.com/js/api.js";
        s.onload = check;
        document.head.appendChild(s);
      } else check();
      if (!document.getElementById("gis-script")) {
        const s = document.createElement("script");
        s.id = "gis-script";
        s.src = "https://accounts.google.com/gsi/client";
        s.onload = check;
        document.head.appendChild(s);
      } else check();
    });
  }

  function getGoogleAccessToken(): Promise<string> {
    return new Promise((resolve, reject) => {
      const google = (window as unknown as Record<string, unknown>).google as {
        accounts: { oauth2: { initTokenClient: (cfg: Record<string, unknown>) => { requestAccessToken: () => void } } };
      };
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_SCOPE,
        callback: (resp: { access_token?: string; error?: string }) => {
          if (resp.error || !resp.access_token) { reject(new Error(resp.error ?? "Authorization cancelled")); return; }
          resolve(resp.access_token);
        },
      });
      client.requestAccessToken();
    });
  }

  // ── Import from Drive ──
  async function importFromDrive() {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_API_KEY) {
      setDriveMsg("Google API not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID and NEXT_PUBLIC_GOOGLE_API_KEY.");
      return;
    }
    setImportLoading(true);
    setDriveMsg("");
    try {
      await loadGoogleScripts();
      const token = await getGoogleAccessToken();

      const gapi = (window as unknown as Record<string, { load: (lib: string, cfg: { callback: () => void }) => void }>).gapi;
      await new Promise<void>((res) => gapi.load("picker", { callback: res }));

      const google = (window as unknown as Record<string, unknown>).google as {
        picker: {
          PickerBuilder: new () => PickerBuilder;
          ViewId: { DOCS: string };
          Action: { PICKED: string; CANCEL: string };
        };
      };

      type PickerBuilder = {
        addView: (v: string) => PickerBuilder;
        setOAuthToken: (t: string) => PickerBuilder;
        setDeveloperKey: (k: string) => PickerBuilder;
        setAppId: (id: string) => PickerBuilder;
        setCallback: (cb: (data: { action: string; docs?: { id: string; name: string; mimeType: string }[] }) => void) => PickerBuilder;
        build: () => { setVisible: (v: boolean) => void };
      };

      await new Promise<void>((resolve, reject) => {
        const picker = new google.picker.PickerBuilder()
          .addView(google.picker.ViewId.DOCS)
          .setOAuthToken(token)
          .setDeveloperKey(GOOGLE_API_KEY)
          .setAppId(GOOGLE_APP_ID)
          .setCallback(async (data: { action: string; docs?: { id: string; name: string; mimeType: string }[] }) => {
            if (data.action === google.picker.Action.CANCEL) { reject(new Error("cancelled")); return; }
            if (data.action !== google.picker.Action.PICKED || !data.docs?.[0]) return;

            const doc = data.docs[0];
            try {
              let textContent: string;
              if (doc.mimeType === "application/vnd.google-apps.document") {
                const resp = await fetch(
                  `https://www.googleapis.com/drive/v3/files/${doc.id}/export?mimeType=text/plain`,
                  { headers: { Authorization: `Bearer ${token}` } },
                );
                textContent = await resp.text();
              } else {
                const resp = await fetch(
                  `https://www.googleapis.com/drive/v3/files/${doc.id}?alt=media`,
                  { headers: { Authorization: `Bearer ${token}` } },
                );
                textContent = await resp.text();
              }

              const importRes = await fetch(`${API}/${orgId}/notes/import-drive`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: doc.name, body: textContent, drive_file_id: doc.id }),
              });
              const importData = await importRes.json() as { success: boolean; note: { id: string } };
              if (importData.success) {
                loadNotes(search);
                openNote(importData.note.id);
                setDriveMsg("Imported successfully");
              }
              resolve();
            } catch (err) {
              reject(err);
            }
          })
          .build();
        picker.setVisible(true);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Import failed";
      if (msg !== "cancelled") setDriveMsg(msg);
    }
    setImportLoading(false);
  }

  // ── Move to Drive (export) ──
  async function moveToDrive() {
    if (!active || !GOOGLE_CLIENT_ID || !GOOGLE_API_KEY) {
      setDriveMsg("Google API not configured.");
      return;
    }
    setExportLoading(true);
    setDriveMsg("");
    try {
      await loadGoogleScripts();
      const token = await getGoogleAccessToken();

      flushSave();

      const metadata = {
        name: active.title || "Untitled Note",
        mimeType: "application/vnd.google-apps.document",
      };

      const form = new FormData();
      form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
      form.append("file", new Blob([active.body], { type: "text/plain" }));

      const resp = await fetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
        { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form },
      );
      const driveFile = await resp.json() as { id: string; webViewLink: string };

      await fetch(`${API}/${orgId}/notes/${active.id}/drive-link`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drive_file_id: driveFile.id, drive_file_url: driveFile.webViewLink }),
      });

      setActive({ ...active, drive_file_id: driveFile.id, drive_file_url: driveFile.webViewLink });
      setDriveExportUrl(driveFile.webViewLink);
      setDriveMsg("Exported to Google Drive");
      loadNotes(search);
    } catch (err) {
      setDriveMsg(err instanceof Error ? err.message : "Export failed — note preserved, retry anytime");
    }
    setExportLoading(false);
  }

  async function archiveAfterExport() {
    if (!active) return;
    try {
      await fetch(`${API}/${orgId}/notes/${active.id}/archive`, {
        method: "POST", credentials: "include",
      });
      setActive(null);
      activeIdRef.current = null;
      setMobileView("list");
      setDriveMsg("");
      loadNotes(search);
    } catch { setDriveMsg("Archive failed — note kept"); }
  }

  // ── Styles ──
  const panel: React.CSSProperties = {
    background: "#fff", borderRadius: 14, border: "1px solid #e4ebf4",
    boxShadow: "0 1px 3px rgba(26,63,106,0.06)",
  };
  const btn: React.CSSProperties = {
    padding: "8px 18px", border: "1.5px solid #1D4ED8", borderRadius: 8,
    fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
    display: "inline-flex", alignItems: "center", gap: 6,
  };
  const btnPrimary: React.CSSProperties = { ...btn, background: "#1D4ED8", color: "#fff", border: "none" };
  const btnOutline: React.CSSProperties = { ...btn, background: "#fff", color: "#1D4ED8" };
  const btnSmall: React.CSSProperties = {
    padding: "5px 12px", fontSize: 12, fontWeight: 500, border: "1px solid #e2e8f0",
    borderRadius: 6, background: "#fff", cursor: "pointer", color: "#475569", fontFamily: "inherit",
    display: "inline-flex", alignItems: "center", gap: 4,
  };

  if (loading) return <p className={styles.empty}>Loading notes…</p>;

  // ── RENDER ──
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>My Notes</h1>
          <p>Private notes — only you can see them.</p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button onClick={() => void createNote()} style={btnPrimary}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            New Note
          </button>
          <a href="https://drive.google.com" target="_blank" rel="noopener noreferrer" style={{ ...btnOutline, textDecoration: "none" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
            Open Google Drive
          </a>
        </div>
      </div>

      {/* Two-pane layout */}
      <div className="notes-layout" style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 0, minHeight: "calc(100vh - 220px)" }}>

        {/* ── Left: note list ── */}
        <div className="notes-list-pane" style={{
          ...panel, borderRadius: "14px 0 0 14px", borderRight: "none",
          display: "flex", flexDirection: "column",
          ...(mobileView !== "list" ? {} : {}),
        }}>
          {/* Search */}
          <div style={{ padding: "14px 16px 10px", borderBottom: "1px solid #f1f5f9" }}>
            <div style={{ position: "relative" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}>
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes…"
                style={{
                  width: "100%", padding: "8px 10px 8px 32px", border: "1.5px solid #e3eaf4",
                  borderRadius: 8, fontSize: 13, color: "#374151", background: "#fff",
                  boxSizing: "border-box", fontFamily: "inherit", outline: "none",
                }}
              />
            </div>
            {/* Import from Drive */}
            <button onClick={() => void importFromDrive()} disabled={importLoading}
              style={{ ...btnSmall, marginTop: 8, width: "100%", justifyContent: "center" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
              {importLoading ? "Importing…" : "Import from Drive"}
            </button>
          </div>

          {/* Note list */}
          <div style={{ flex: 1, overflow: "auto" }}>
            {notes.length === 0 && (
              <p style={{ padding: 20, textAlign: "center", color: "#94a3b8", fontSize: 13, fontStyle: "italic" }}>
                {search ? "No matching notes" : "No notes yet — click New Note to start"}
              </p>
            )}
            {notes.map((n) => (
              <button key={n.id} onClick={() => openNote(n.id)} style={{
                display: "block", width: "100%", textAlign: "left", padding: "12px 16px",
                border: "none", borderBottom: "1px solid #f1f5f9", cursor: "pointer",
                background: active?.id === n.id ? "#EFF6FF" : "#fff",
                fontFamily: "inherit",
              }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#0F172A", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {n.title || "Untitled"}
                </div>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {n.preview || "Empty note"}
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4 }}>
                  {new Date(n.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* ── Right: editor ── */}
        <div className="notes-editor-pane" style={{
          ...panel, borderRadius: "0 14px 14px 0",
          display: "flex", flexDirection: "column",
        }}>
          {!active ? (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 14 }}>
              Select a note or create a new one
            </div>
          ) : (
            <>
              {/* Editor toolbar */}
              <div style={{
                padding: "10px 20px", borderBottom: "1px solid #f1f5f9",
                display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
              }}>
                {/* Mobile back button */}
                <button className="notes-back-btn" onClick={() => { flushSave(); setMobileView("list"); }}
                  style={{ ...btnSmall, display: "none" }}>
                  ← Back
                </button>

                {/* Save status */}
                <span style={{ fontSize: 12, color: saveStatus === "error" ? "#dc2626" : saveStatus === "saved" ? "#16a34a" : "#94a3b8" }}>
                  {saveStatus === "saving" && "Saving…"}
                  {saveStatus === "saved" && "✓ Saved"}
                  {saveStatus === "error" && (
                    <>
                      Save failed
                      <button onClick={retrySave} style={{ marginLeft: 6, fontSize: 12, color: "#1D4ED8", background: "none", border: "none", cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}>
                        Retry
                      </button>
                    </>
                  )}
                </span>
                {saveError && saveStatus === "error" && (
                  <span style={{ fontSize: 11, color: "#dc2626" }}>{saveError}</span>
                )}

                <div style={{ flex: 1 }} />

                {/* Move to Drive */}
                <button onClick={() => void moveToDrive()} disabled={exportLoading}
                  style={btnSmall}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                  {exportLoading ? "Exporting…" : "Move to Drive"}
                </button>

                {/* Open in Drive link */}
                {driveExportUrl && (
                  <a href={driveExportUrl} target="_blank" rel="noopener noreferrer" style={{ ...btnSmall, textDecoration: "none", color: "#16a34a", borderColor: "#bbf7d0" }}>
                    Open in Drive ↗
                  </a>
                )}

                {/* Delete */}
                <button onClick={() => void deleteNote()} style={{ ...btnSmall, color: "#dc2626", borderColor: "#fecaca" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                  Delete
                </button>
              </div>

              {/* Drive messages */}
              {driveMsg && (
                <div style={{
                  margin: "8px 20px 0", padding: "8px 14px", borderRadius: 8, fontSize: 13,
                  background: driveMsg.includes("fail") || driveMsg.includes("not configured") ? "#fef2f2" : "#f0fdf4",
                  color: driveMsg.includes("fail") || driveMsg.includes("not configured") ? "#b91c1c" : "#166534",
                  border: `1px solid ${driveMsg.includes("fail") || driveMsg.includes("not configured") ? "#fecaca" : "#bbf7d0"}`,
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                }}>
                  <span>{driveMsg}</span>
                  {driveExportUrl && driveMsg.includes("Exported") && (
                    <button onClick={() => void archiveAfterExport()}
                      style={{ marginLeft: 12, fontSize: 12, padding: "4px 10px", borderRadius: 6, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", color: "#475569", fontFamily: "inherit" }}>
                      Archive after transfer
                    </button>
                  )}
                </div>
              )}

              {/* Title input */}
              <input
                value={active.title}
                onChange={(e) => onTitleChange(e.target.value)}
                placeholder="Note title"
                style={{
                  margin: "16px 20px 0", padding: "8px 0", border: "none", outline: "none",
                  fontSize: 20, fontWeight: 700, color: "#0F172A", fontFamily: "inherit",
                  background: "transparent",
                }}
              />

              {/* Body textarea */}
              <textarea
                value={active.body}
                onChange={(e) => onBodyChange(e.target.value)}
                placeholder="Start writing…"
                style={{
                  flex: 1, margin: "8px 20px 20px", padding: 0, border: "none", outline: "none",
                  fontSize: 14, lineHeight: 1.7, color: "#334155", fontFamily: "inherit",
                  resize: "none", background: "transparent",
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Responsive overrides */}
      <style>{`
        @media (max-width: 768px) {
          .notes-layout {
            grid-template-columns: 1fr !important;
          }
          .notes-list-pane {
            border-radius: 14px !important;
            display: ${mobileView === "list" ? "flex" : "none"} !important;
          }
          .notes-editor-pane {
            border-radius: 14px !important;
            display: ${mobileView === "editor" ? "flex" : "none"} !important;
            min-height: calc(100vh - 220px);
          }
          .notes-back-btn {
            display: inline-flex !important;
          }
        }
      `}</style>
    </>
  );
}
