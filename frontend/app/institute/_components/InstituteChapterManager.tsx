"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Material = {
  id: string;
  kind: "document" | "video";
  original_filename: string;
  mime_type: string;
  file_size: number;
};

type Chapter = {
  id: string;
  title: string;
  description: string;
  position: number;
  status: "draft" | "published";
  materials: Material[];
};

type ChapterDraft = {
  title: string;
  description: string;
  position: number;
};

const emptyDraft: ChapterDraft = { title: "", description: "", position: 0 };

async function request<T>(path: string, options: RequestInit = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}

function materialUrl(organizationId: string, materialId: string, download = false) {
  const query = download ? "?download=1" : "";
  return `${API}/institute-chapters/${organizationId}/materials/${materialId}/file${query}`;
}

export default function InstituteChapterManager({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [draft, setDraft] = useState<ChapterDraft>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const path = `/institute-chapters/${organizationId}/batches/${batchId}/chapters`;
  const refresh = useCallback(async () => {
    const data = await request<{ chapters: Chapter[] }>(path);
    setChapters(data.chapters);
  }, [path]);

  useEffect(() => {
    let active = true;
    request<{ chapters: Chapter[] }>(path)
      .then((data) => {
        if (active) setChapters(data.chapters);
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(failure instanceof Error ? failure.message : "Could not load chapters");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  function startEditing(chapter: Chapter) {
    setEditingId(chapter.id);
    setDraft({
      title: chapter.title,
      description: chapter.description,
      position: chapter.position,
    });
    setError("");
    setMessage("");
  }

  function resetForm() {
    setEditingId("");
    setDraft({ ...emptyDraft, position: chapters.length });
  }

  async function saveChapter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const filesInput = event.currentTarget.elements.namedItem("materials");
    const files = filesInput instanceof HTMLInputElement
      ? Array.from(filesInput.files ?? [])
      : [];
    try {
      if (editingId) {
        await request(`${path}/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(draft),
        });
        if (files.length) {
          const form = new FormData();
          files.forEach((file) => form.append("files", file));
          await request(`${path}/${editingId}/materials`, {
            method: "POST",
            body: form,
          });
        }
        setMessage("Chapter changes saved.");
      } else {
        const form = new FormData();
        form.append("title", draft.title);
        form.append("description", draft.description);
        form.append("position", String(draft.position));
        files.forEach((file) => form.append("files", file));
        await request(path, { method: "POST", body: form });
        setMessage("Draft chapter created.");
      }
      resetForm();
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save chapter");
    } finally {
      setBusy(false);
    }
  }

  async function publishChapter(chapter: Chapter) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(`${path}/${chapter.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published" }),
      });
      setMessage(`"${chapter.title || "Chapter"}" published.`);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not publish chapter");
    } finally {
      setBusy(false);
    }
  }

  async function reorder(chapterId: string, offset: -1 | 1) {
    if (busy) return;
    const currentIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const nextIndex = currentIndex + offset;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= chapters.length) return;
    const reordered = [...chapters];
    [reordered[currentIndex], reordered[nextIndex]] = [
      reordered[nextIndex],
      reordered[currentIndex],
    ];
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(`${path}/reorder`, {
        method: "PATCH",
        body: JSON.stringify({ chapterIds: reordered.map((chapter) => chapter.id) }),
      });
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not reorder chapters");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100";

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h4 className="text-lg font-semibold">Chapters and learning materials</h4>
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">
          {message}
        </p>
      )}

      <form onSubmit={saveChapter} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4">
        <h5 className="font-semibold">{editingId ? "Edit chapter" : "Create draft chapter"}</h5>
        <label className="text-sm font-semibold">
          Title
          <input
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            maxLength={200}
            disabled={busy}
            className={inputClass}
          />
        </label>
        <label className="text-sm font-semibold">
          Description (optional)
          <textarea
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            maxLength={5000}
            rows={3}
            disabled={busy}
            className={inputClass}
          />
        </label>
        <label className="text-sm font-semibold">
          Position
          <input
            type="number"
            min={0}
            max={100000}
            value={draft.position}
            onChange={(event) => setDraft({ ...draft, position: Number(event.target.value) })}
            disabled={busy}
            className={inputClass}
          />
        </label>
        <label className="text-sm font-semibold">
          Videos and documents (up to 10 files, 100 MB each)
          <input
            name="materials"
            type="file"
            multiple
            accept=".csv,.doc,.docx,.pdf,.ppt,.pptx,.txt,.xls,.xlsx,.mov,.mp4,.webm"
            disabled={busy}
            className={inputClass}
          />
        </label>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-sky-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Saving..." : editingId ? "Save chapter" : "Save as draft"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              disabled={busy}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className="mt-5 grid gap-3">
        <h5 className="font-semibold">Batch chapters</h5>
        {loading ? (
          <p>Loading chapters...</p>
        ) : chapters.length === 0 ? (
          <p className="text-sm text-slate-600">No chapters yet.</p>
        ) : (
          chapters.map((chapter, index) => (
            <article key={chapter.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h6 className="font-semibold">{chapter.title || "Untitled draft"}</h6>
                  <span className={`mt-1 inline-block rounded-full px-2 py-1 text-xs font-semibold ${
                    chapter.status === "published"
                      ? "bg-green-100 text-green-800"
                      : "bg-slate-100 text-slate-700"
                  }`}>
                    {chapter.status}
                  </span>
                  {chapter.description && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                      {chapter.description}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void reorder(chapter.id, -1)} disabled={busy || index === 0} className="rounded-lg border border-slate-300 px-3 py-1 text-sm disabled:opacity-40">Move up</button>
                  <button type="button" onClick={() => void reorder(chapter.id, 1)} disabled={busy || index === chapters.length - 1} className="rounded-lg border border-slate-300 px-3 py-1 text-sm disabled:opacity-40">Move down</button>
                  <button type="button" onClick={() => startEditing(chapter)} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-1 text-sm">Edit</button>
                  {chapter.status === "draft" && (
                    <button type="button" onClick={() => void publishChapter(chapter)} disabled={busy} className="rounded-lg bg-sky-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-40">Publish</button>
                  )}
                </div>
              </div>
              {chapter.materials.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">No materials uploaded.</p>
              ) : (
                <ul className="mt-3 grid gap-2">
                  {chapter.materials.map((material) => (
                    <li key={material.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{material.original_filename} ({material.kind})</span>
                      <a className="font-semibold text-sky-700 underline" href={materialUrl(organizationId, material.id, true)}>Download</a>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))
        )}
      </div>
    </section>
  );
}
