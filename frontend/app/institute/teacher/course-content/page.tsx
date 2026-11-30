"use client";

import { useEffect, useRef, useState } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import cc from "./CourseContent.module.css";

// ─── Types ───────────────────────────────────────────────────────────────────

type Batch = { id: string; name: string; course_id: string; course_title: string };
type Course = { id: string; title: string; batches: Batch[] };
type Material = {
  id: string;
  kind: "document" | "video" | "note" | "video_link";
  original_filename: string;
  mime_type?: string;
  file_size?: number;
  note_body?: string;
  video_url?: string;
  position: number;
  position_seconds?: number;
  completed?: boolean;
};
type Chapter = {
  id: string;
  title: string;
  description: string;
  position: number;
  status: string;
  materials: Material[];
  complete?: boolean;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function uploadWithProgress(
  url: string,
  formData: FormData,
  onProgress: (pct: number) => void,
): Promise<{ ok: boolean; json: () => Promise<unknown> }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      const text = xhr.responseText;
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        json: () => Promise.resolve(JSON.parse(text)),
      });
    };
    xhr.onerror = () => resolve({ ok: false, json: () => Promise.resolve({ message: "Network error" }) });
    xhr.open("POST", url);
    xhr.send(formData);
  });
}

// ─── Icons ───────────────────────────────────────────────────────────────────

function VideoIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="2" y="4" width="20" height="16" rx="3" fill="#3b82f6" opacity=".15"/>
      <rect x="2" y="4" width="20" height="16" rx="3" stroke="#3b82f6" strokeWidth="1.5"/>
      <polygon points="10,8.5 10,15.5 16.5,12" fill="#3b82f6"/>
    </svg>
  );
}

function DocIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M6 2h8l4 4v16H6V2z" fill="#ef4444" opacity=".15" stroke="#ef4444" strokeWidth="1.5" strokeLinejoin="round"/>
      <path d="M14 2v4h4" stroke="#ef4444" strokeWidth="1.5" strokeLinejoin="round"/>
      <line x1="9" y1="12" x2="15" y2="12" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round"/>
      <line x1="9" y1="15" x2="13" y2="15" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

function NoteIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="3" fill="#f59e0b" opacity=".15" stroke="#f59e0b" strokeWidth="1.5"/>
      <line x1="8" y1="9" x2="16" y2="9" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round"/>
      <line x1="8" y1="13" x2="14" y2="13" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

function LinkIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M10 13a5 5 0 007.07.07l2-2a5 5 0 00-7.07-7.07l-1 1" stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M14 11a5 5 0 00-7.07-.07l-2 2a5 5 0 007.07 7.07l1-1" stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

function DragHandle() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className={cc.dragHandleSvg}>
      <circle cx="5" cy="4" r="1.2" fill="currentColor"/>
      <circle cx="11" cy="4" r="1.2" fill="currentColor"/>
      <circle cx="5" cy="8" r="1.2" fill="currentColor"/>
      <circle cx="11" cy="8" r="1.2" fill="currentColor"/>
      <circle cx="5" cy="12" r="1.2" fill="currentColor"/>
      <circle cx="11" cy="12" r="1.2" fill="currentColor"/>
    </svg>
  );
}

function materialIcon(kind: string) {
  if (kind === "video") return <VideoIcon />;
  if (kind === "video_link") return <LinkIcon />;
  if (kind === "note") return <NoteIcon />;
  return <DocIcon />;
}

function materialTypeLabel(kind: string, mime?: string) {
  if (kind === "video") return "Video";
  if (kind === "video_link") return "Video link";
  if (kind === "note") return "Note";
  if (mime === "application/pdf") return "PDF";
  if (mime?.includes("word")) return "Word";
  if (mime?.includes("presentation")) return "PowerPoint";
  if (mime?.includes("spreadsheet") || mime?.includes("excel")) return "Spreadsheet";
  return "Document";
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function TeacherCourseContentPage() {
  const [orgId, setOrgId] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Create chapter
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [createSaving, setCreateSaving] = useState(false);

  // Edit chapter
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // Add content panel
  const [showAddContent, setShowAddContent] = useState(false);
  const [addTab, setAddTab] = useState<"video" | "document" | "video_link" | "note">("video");
  const [noteBody, setNoteBody] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoLinkTitle, setVideoLinkTitle] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [addError, setAddError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Rename
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Drag and drop
  const dragIndex = useRef<number | null>(null);

  // Menu
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // ── Load org + batches ──
  useEffect(() => {
    void (async () => {
      const r = await fetch(`${BASE}/auth/me`, { credentials: "include" });
      if (!r.ok) return;
      const d = await r.json();
      const inst = (d.memberships ?? []).find(
        (m: { organization_type: string; role: string }) =>
          m.organization_type === "institute" && m.role === "teacher",
      );
      if (!inst) return;
      const oid = inst.organization_id as string;
      setOrgId(oid);

      const br = await fetch(`${API}/institute-batches/${oid}`, { credentials: "include" });
      if (!br.ok) return;
      const bd = await br.json();
      const allBatches: Batch[] = bd.batches ?? [];

      // Group by course
      const map = new Map<string, Course>();
      for (const b of allBatches) {
        if (!map.has(b.course_id)) {
          map.set(b.course_id, { id: b.course_id, title: b.course_title, batches: [] });
        }
        map.get(b.course_id)!.batches.push(b);
      }
      const courseList = Array.from(map.values());
      setCourses(courseList);
      if (courseList.length) {
        setCourseId(courseList[0].id);
        const firstBatch = courseList[0].batches[0];
        if (firstBatch) setBatchId(firstBatch.id);
      }
    })();
  }, []);

  // ── Load chapters on batch change ──
  useEffect(() => {
    if (!batchId || !orgId) return;
    setSelectedChapterId(null);
    setChapters([]);
    setLoading(true);
    setError("");
    void fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        const chs: Chapter[] = (d.chapters ?? []).map((c: Chapter) => ({
          ...c,
          materials: [...(c.materials ?? [])].sort(
            (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id.localeCompare(b.id),
          ),
        }));
        setChapters(chs);
        if (chs.length) setSelectedChapterId(chs[0].id);
        setLoading(false);
      })
      .catch(() => { setError("Failed to load chapters"); setLoading(false); });
  }, [batchId, orgId]);

  // ── Keep selection valid ──
  useEffect(() => {
    if (chapters.length === 0) return;
    setSelectedChapterId((prev) => {
      if (prev && chapters.find((c) => c.id === prev)) return prev;
      return chapters[0].id;
    });
  }, [chapters]);

  // ── Derived ──
  const activeCourse = courses.find((c) => c.id === courseId);
  const activeBatch = activeCourse?.batches.find((b) => b.id === batchId);
  const selectedChapter = chapters.find((c) => c.id === selectedChapterId) ?? null;
  const selectedIndex = chapters.findIndex((c) => c.id === selectedChapterId);

  // ── Course / batch change ──
  function handleCourseChange(cid: string) {
    setCourseId(cid);
    const course = courses.find((c) => c.id === cid);
    const first = course?.batches[0];
    if (first) setBatchId(first.id);
  }

  // ── Create chapter ──
  async function createChapter(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreateSaving(true);
    const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle.trim(), description: newDesc.trim() }),
    });
    const d = await r.json();
    if (r.ok) {
      const newChapter: Chapter = { ...d.chapter, materials: [] };
      setChapters((prev) => [...prev, newChapter]);
      setSelectedChapterId(newChapter.id);
      setNewTitle(""); setNewDesc(""); setShowCreate(false);
    } else {
      setError(d.message ?? "Failed to create chapter");
    }
    setCreateSaving(false);
  }

  // ── Edit chapter ──
  function startEdit() {
    if (!selectedChapter) return;
    setEditTitle(selectedChapter.title);
    setEditDesc(selectedChapter.description);
    setEditing(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedChapter) return;
    setEditSaving(true);
    const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: editTitle.trim(), description: editDesc.trim() }),
    });
    const d = await r.json();
    if (r.ok) {
      setChapters((prev) => prev.map((c) => c.id === selectedChapter.id ? { ...c, ...d.chapter } : c));
      setEditing(false);
    } else setError(d.message ?? "Failed to save");
    setEditSaving(false);
  }

  async function togglePublish() {
    if (!selectedChapter) return;
    const newStatus = selectedChapter.status === "published" ? "draft" : "published";
    const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    const d = await r.json();
    if (r.ok) {
      setChapters((prev) => prev.map((c) => c.id === selectedChapter.id ? { ...c, status: d.chapter.status } : c));
    } else setError(d.message ?? "Failed to update status");
  }

  async function deleteChapter() {
    if (!selectedChapter || !confirm("Delete this chapter and all its materials?")) return;
    const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}`, {
      method: "DELETE", credentials: "include",
    });
    if (r.ok) {
      setChapters((prev) => prev.filter((c) => c.id !== selectedChapter.id));
      setSelectedChapterId(null);
    }
  }

  // ── Add content ──
  function openAddContent(tab: "video" | "document" | "video_link" | "note" = "video") {
    setAddTab(tab); setShowAddContent(true); setAddError(""); setNoteBody(""); setVideoUrl(""); setVideoLinkTitle("");
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submitAddContent() {
    if (!selectedChapter) return;
    setAddError("");
    const chapterId = selectedChapter.id;

    if (addTab === "note") {
      if (!noteBody.trim()) { setAddError("Write a note first"); return; }
      const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${chapterId}/materials/note`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteBody }),
      });
      const d = await r.json();
      if (r.ok) {
        appendMaterial(chapterId, d.material);
        setShowAddContent(false);
      } else setAddError(d.message ?? "Failed");
      return;
    }

    if (addTab === "video_link") {
      if (!videoUrl.trim()) { setAddError("Enter a video URL"); return; }
      const r = await fetch(`${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${chapterId}/materials/video-link`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl: videoUrl.trim(), title: videoLinkTitle.trim() }),
      });
      const d = await r.json();
      if (r.ok) {
        appendMaterial(chapterId, d.material);
        setShowAddContent(false);
      } else setAddError(d.message ?? "Failed");
      return;
    }

    // file upload (video or document)
    const file = fileInputRef.current?.files?.[0];
    if (!file) { setAddError("Select a file"); return; }
    const form = new FormData();
    form.append("files", file);
    setUploadProgress(0);
    const result = await uploadWithProgress(
      `${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${chapterId}/materials`,
      form,
      setUploadProgress,
    );
    const d = await result.json() as { materials?: Material[]; message?: string };
    if (result.ok && d.materials?.length) {
      for (const m of d.materials) appendMaterial(chapterId, m);
      setShowAddContent(false);
      setUploadProgress(null);
    } else {
      setAddError((d as { message?: string }).message ?? "Upload failed");
      setUploadProgress(null);
    }
  }

  function appendMaterial(chapterId: string, m: Material) {
    setChapters((prev) => prev.map((c) =>
      c.id === chapterId ? { ...c, materials: [...c.materials, m] } : c));
  }

  // ── Delete material ──
  async function deleteMaterial(materialId: string) {
    if (!selectedChapter || !confirm("Remove this material?")) return;
    const r = await fetch(
      `${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}/materials/${materialId}`,
      { method: "DELETE", credentials: "include" },
    );
    if (r.ok) {
      setChapters((prev) => prev.map((c) =>
        c.id === selectedChapter.id
          ? { ...c, materials: c.materials.filter((m) => m.id !== materialId) }
          : c));
    }
    setOpenMenuId(null);
  }

  // ── Rename material ──
  function startRename(m: Material) {
    setRenamingId(m.id); setRenameValue(m.original_filename); setOpenMenuId(null);
  }

  async function saveRename(materialId: string) {
    if (!selectedChapter || !renameValue.trim()) { setRenamingId(null); return; }
    const r = await fetch(
      `${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}/materials/${materialId}`,
      {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: renameValue.trim() }),
      },
    );
    const d = await r.json();
    if (r.ok) {
      setChapters((prev) => prev.map((c) =>
        c.id === selectedChapter.id
          ? { ...c, materials: c.materials.map((m) => m.id === materialId ? { ...m, ...d.material } : m) }
          : c));
    }
    setRenamingId(null);
  }

  // ── Drag and drop reorder ──
  function onDragStart(idx: number) { dragIndex.current = idx; }

  function onDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault();
    if (dragIndex.current === null || dragIndex.current === idx || !selectedChapter) return;
    const materials = [...selectedChapter.materials];
    const [moved] = materials.splice(dragIndex.current, 1);
    materials.splice(idx, 0, moved);
    dragIndex.current = idx;
    setChapters((prev) => prev.map((c) =>
      c.id === selectedChapter.id ? { ...c, materials } : c));
  }

  async function onDragEnd() {
    if (!selectedChapter) return;
    dragIndex.current = null;
    await fetch(
      `${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}/materials/reorder`,
      {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialIds: selectedChapter.materials.map((m) => m.id) }),
      },
    );
  }

  // ── Keyboard move ──
  async function moveItem(idx: number, dir: -1 | 1) {
    if (!selectedChapter) return;
    const to = idx + dir;
    if (to < 0 || to >= selectedChapter.materials.length) return;
    const materials = [...selectedChapter.materials];
    [materials[idx], materials[to]] = [materials[to], materials[idx]];
    setChapters((prev) => prev.map((c) =>
      c.id === selectedChapter.id ? { ...c, materials } : c));
    await fetch(
      `${API}/institute-chapters/${orgId}/batches/${batchId}/chapters/${selectedChapter.id}/materials/reorder`,
      {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialIds: materials.map((m) => m.id) }),
      },
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Row 1: Page title */}
      <div className={cc.pageHeadRow}>
        <h1 className={cc.pageTitle}>Course content</h1>
      </div>

      {/* Row 2: Controls */}
      <div className={cc.controlsRow}>
        <div className={cc.controlsLeft}>
          {/* Course dropdown */}
          <select
            className={styles.outlineButton}
            value={courseId}
            onChange={(e) => handleCourseChange(e.target.value)}
            style={{ padding: "0 12px", minWidth: 200 }}
            aria-label="Select course"
          >
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>

          {/* Batch badge / switcher */}
          {activeCourse && activeCourse.batches.length > 1 ? (
            <select
              className={cc.batchBadge}
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              aria-label="Select batch"
            >
              {activeCourse.batches.map((b) => (
                <option key={b.id} value={b.id}>Batch: {b.name}</option>
              ))}
            </select>
          ) : activeBatch ? (
            <span className={cc.batchBadge}>Assigned batch: {activeBatch.name}</span>
          ) : null}
        </div>

        <button className={styles.primaryButton} onClick={() => setShowCreate(true)}>
          + Add chapter
        </button>
      </div>

      {error && <div className={cc.errorBanner}>{error} <button className={cc.dismissBtn} onClick={() => setError("")}>✕</button></div>}

      {/* Create chapter modal */}
      {showCreate && (
        <div className={cc.modal}>
          <div className={cc.modalBox}>
            <h3 className={cc.modalTitle}>New chapter</h3>
            <form onSubmit={(e) => void createChapter(e)} className={cc.form}>
              <input className={cc.input} placeholder="Chapter title" value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)} required autoFocus />
              <textarea className={cc.textarea} placeholder="Description (optional)" rows={2}
                value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
              <div className={cc.formRow}>
                <button type="submit" className={styles.primaryButton} disabled={createSaving}>
                  {createSaving ? "Creating…" : "Create chapter"}
                </button>
                <button type="button" className={styles.outlineButton}
                  onClick={() => { setShowCreate(false); setNewTitle(""); setNewDesc(""); }}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add content modal */}
      {showAddContent && selectedChapter && (
        <div className={cc.modal}>
          <div className={cc.modalBox}>
            <h3 className={cc.modalTitle}>Add content to "{selectedChapter.title}"</h3>
            <div className={cc.tabRow}>
              {(["video", "document", "video_link", "note"] as const).map((t) => (
                <button key={t} className={addTab === t ? cc.tabActive : cc.tab}
                  onClick={() => { setAddTab(t); setAddError(""); setUploadProgress(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}>
                  {t === "video" ? "Video" : t === "document" ? "Document" : t === "video_link" ? "Video link" : "Note"}
                </button>
              ))}
            </div>
            {addError && <div className={cc.addError}>{addError}</div>}
            {(addTab === "video" || addTab === "document") && (
              <div className={cc.uploadArea}>
                <input ref={fileInputRef} type="file"
                  accept={addTab === "video" ? ".mp4,.mov,.webm" : ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt"}
                  className={cc.fileInput}
                  onChange={() => setAddError("")} />
                {uploadProgress !== null && (
                  <div className={cc.progressBar}>
                    <div className={cc.progressFill} style={{ width: `${uploadProgress}%` }} />
                    <span className={cc.progressLabel}>{uploadProgress}%</span>
                  </div>
                )}
              </div>
            )}
            {addTab === "video_link" && (
              <>
                <input className={cc.input} placeholder="Video URL (YouTube, Vimeo, or any link)"
                  value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
                <input className={cc.input} placeholder="Label (optional)" style={{ marginTop: 8 }}
                  value={videoLinkTitle} onChange={(e) => setVideoLinkTitle(e.target.value)} />
              </>
            )}
            {addTab === "note" && (
              <textarea className={cc.textarea} placeholder="Write your note here…" rows={5}
                value={noteBody} onChange={(e) => setNoteBody(e.target.value)} />
            )}
            <div className={cc.formRow} style={{ marginTop: 16 }}>
              <button className={styles.primaryButton} disabled={uploadProgress !== null}
                onClick={() => void submitAddContent()}>
                {uploadProgress !== null ? `Uploading ${uploadProgress}%…` : "Add"}
              </button>
              <button className={styles.outlineButton}
                onClick={() => { setShowAddContent(false); setUploadProgress(null); setAddError(""); }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Two-column layout */}
      {!orgId || (courses.length === 0 && !loading) ? (
        <div className={cc.empty}>
          <p>You are not assigned to any batches yet. Ask your institute administrator to assign you to a batch.</p>
        </div>
      ) : loading ? (
        <p className={cc.muted}>Loading chapters…</p>
      ) : chapters.length === 0 ? (
        <div className={cc.empty}>
          <p>No chapters yet. Click <strong>+ Add chapter</strong> to create your first one.</p>
        </div>
      ) : (
        <div className={cc.layout}>
          {/* Left sidebar */}
          <div className={cc.chapterSidebar}>
            {chapters.map((ch, idx) => (
              <button
                key={ch.id}
                className={ch.id === selectedChapterId ? cc.chapterSidebarItemActive : cc.chapterSidebarItem}
                onClick={() => { setSelectedChapterId(ch.id); setEditing(false); setShowAddContent(false); }}
              >
                <span className={cc.chapterItemNum}>{idx + 1}.</span>
                <span className={cc.chapterItemTitle}>{ch.title || "Untitled"}</span>
                <span className={cc.chapterItemRight}>
                  {ch.status === "draft" && <span className={cc.draftPill}>Draft</span>}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </span>
              </button>
            ))}
          </div>

          {/* Right detail panel */}
          <div className={cc.detailPanel}>
            {!selectedChapter ? (
              <div className={cc.detailEmpty}>
                <p>Select a chapter from the list to view and edit its content.</p>
              </div>
            ) : editing ? (
              /* Edit form */
              <form onSubmit={(e) => void saveEdit(e)} className={cc.editForm}>
                <h3 className={cc.editFormTitle}>Edit chapter</h3>
                <input className={cc.input} value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)} placeholder="Chapter title" required />
                <textarea className={cc.textarea} rows={2} value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)} placeholder="Description (optional)" />
                <div className={cc.formRow}>
                  <button type="submit" className={styles.primaryButton} disabled={editSaving}>
                    {editSaving ? "Saving…" : "Save changes"}
                  </button>
                  <button type="button" className={styles.outlineButton} onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                  <button type="button" className={cc.dangerBtn} onClick={() => void deleteChapter()}>
                    Delete chapter
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* Chapter header */}
                <div className={cc.detailHeader}>
                  <div className={cc.detailHeaderLeft}>
                    <div className={cc.detailTitleRow}>
                      <h2 className={cc.detailTitle}>
                        Chapter {selectedIndex + 1} · {selectedChapter.title}
                      </h2>
                      <span className={selectedChapter.status === "published" ? cc.badgePublished : cc.badgeDraft}>
                        {selectedChapter.status === "published" ? "✓ Published" : "Draft"}
                      </span>
                    </div>
                    {selectedChapter.description && (
                      <p className={cc.detailDesc}>{selectedChapter.description}</p>
                    )}
                  </div>
                  <div className={cc.detailActions}>
                    <button className={styles.outlineButton} onClick={startEdit}>
                      Edit chapter
                    </button>
                    <button
                      className={selectedChapter.status === "published" ? styles.outlineButton : styles.primaryButton}
                      onClick={() => void togglePublish()}
                    >
                      {selectedChapter.status === "published" ? "Unpublish" : "Publish"}
                    </button>
                    <button className={styles.primaryButton} onClick={() => openAddContent()}>
                      + Add content
                    </button>
                  </div>
                </div>

                {/* Materials list */}
                {selectedChapter.materials.length === 0 ? (
                  <div className={cc.materialsEmpty}>
                    <p>No content yet. Use the buttons below to add your first material.</p>
                  </div>
                ) : (
                  <ul className={cc.materialList}>
                    {selectedChapter.materials.map((m, idx) => (
                      <li
                        key={m.id}
                        className={cc.materialRow}
                        draggable
                        onDragStart={() => onDragStart(idx)}
                        onDragOver={(e) => onDragOver(e, idx)}
                        onDragEnd={() => void onDragEnd()}
                      >
                        {/* Drag handle */}
                        <span
                          className={cc.dragHandle}
                          aria-label="Drag to reorder"
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "ArrowUp") { e.preventDefault(); void moveItem(idx, -1); }
                            if (e.key === "ArrowDown") { e.preventDefault(); void moveItem(idx, 1); }
                          }}
                        >
                          <DragHandle />
                        </span>

                        {/* Type icon */}
                        <span className={cc.typeIcon}>{materialIcon(m.kind)}</span>

                        {/* Title / rename inline */}
                        <span className={cc.materialMeta}>
                          {renamingId === m.id ? (
                            <input
                              className={cc.renameInput}
                              value={renameValue}
                              autoFocus
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={() => void saveRename(m.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") { e.preventDefault(); void saveRename(m.id); }
                                if (e.key === "Escape") setRenamingId(null);
                              }}
                            />
                          ) : (
                            <>
                              <span className={cc.materialTitle}>
                                {m.kind === "note"
                                  ? (m.note_body?.slice(0, 50) ?? "Note") + (m.note_body && m.note_body.length > 50 ? "…" : "")
                                  : m.kind === "video_link"
                                    ? <a href={m.video_url} target="_blank" rel="noopener noreferrer" className={cc.materialLink}>{m.original_filename}</a>
                                    : m.original_filename}
                              </span>
                              <span className={cc.materialSep} aria-hidden>|</span>
                              <span className={cc.materialTypePill}>
                                {materialTypeLabel(m.kind, m.mime_type)}
                              </span>
                              {m.file_size ? (
                                <>
                                  <span className={cc.materialSep} aria-hidden>|</span>
                                  <span className={cc.materialSize}>{formatBytes(m.file_size)}</span>
                                </>
                              ) : null}
                            </>
                          )}
                        </span>

                        {/* ... menu */}
                        <div className={cc.menuWrap}>
                          <button className={cc.menuBtn}
                            aria-label="Material options"
                            onClick={() => setOpenMenuId(openMenuId === m.id ? null : m.id)}>
                            ···
                          </button>
                          {openMenuId === m.id && (
                            <div className={cc.menuDropdown}>
                              <button className={cc.menuItem} onClick={() => startRename(m)}>Rename</button>
                              <button className={cc.menuItemDanger} onClick={() => void deleteMaterial(m.id)}>Remove</button>
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Quick upload footer */}
                <div className={cc.quickUploadRow}>
                  <button className={styles.outlineButton} onClick={() => openAddContent("video")}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden style={{ marginRight: 6 }}>
                      <path d="M12 16V8M8 12l4-4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" strokeWidth="1.5"/>
                    </svg>
                    Upload video
                  </button>
                  <button className={styles.outlineButton} onClick={() => openAddContent("document")}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden style={{ marginRight: 6 }}>
                      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                      <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                    </svg>
                    Upload document
                  </button>
                  <button className={styles.outlineButton} onClick={() => openAddContent("video_link")}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden style={{ marginRight: 6 }}>
                      <path d="M10 13a5 5 0 007.07.07l2-2a5 5 0 00-7.07-7.07l-1 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                      <path d="M14 11a5 5 0 00-7.07-.07l-2 2a5 5 0 007.07 7.07l1-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                    Add video link
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
