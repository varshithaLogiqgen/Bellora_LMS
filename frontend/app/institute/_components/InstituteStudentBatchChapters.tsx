"use client";

import { useRef, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Material = {
  id: string;
  kind: "document" | "video" | "video_link" | "note";
  original_filename: string;
  mime_type: string | null;
  position_seconds: number;
  completed: boolean;
  video_url?: string | null;
  note_body?: string | null;
};

type Chapter = {
  id: string;
  title: string;
  description: string;
  position: number;
  status: "published";
  complete: boolean;
  materials: Material[];
};

type VideoProgress = {
  action: "video";
  positionSeconds: number;
  durationSeconds: number;
  ended: boolean;
};

function materialUrl(organizationId: string, materialId: string, download = false) {
  const query = download ? "?download=1" : "";
  return `${API}/institute-chapters/${organizationId}/materials/${materialId}/file${query}`;
}

function videoEmbedUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    // YouTube: youtu.be/<id> or youtube.com/watch?v=<id> or youtube.com/embed/<id>
    if (url.hostname === "youtu.be") {
      const id = url.pathname.slice(1).split(/[?#]/)[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (url.hostname === "www.youtube.com" || url.hostname === "youtube.com") {
      if (url.pathname.startsWith("/embed/")) return raw;
      const id = url.searchParams.get("v");
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    // Vimeo: vimeo.com/<id>
    if (url.hostname === "vimeo.com" || url.hostname === "www.vimeo.com") {
      const id = url.pathname.slice(1).split(/[?#]/)[0];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch { /* invalid url */ }
  return null;
}

function materialStatus(material: Material) {
  if (material.completed) return "Complete";
  if (material.kind === "video" && material.position_seconds > 0) return "In progress";
  return "Not started";
}

export default function InstituteStudentBatchChapters({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [error, setError] = useState("");
  const lastVideoSave = useRef<Record<string, number>>({});
  const queuedProgress = useRef(new Map<string, VideoProgress>());
  const savingProgress = useRef(new Set<string>());

  const chaptersPath =
    `/institute-chapters/${organizationId}/batches/${batchId}/chapters`;

  async function loadChapters() {
    const response = await fetch(`${API}${chaptersPath}`, {
      credentials: "include",
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "Could not load chapters");
    setChapters((data as { chapters: Chapter[] }).chapters);
    setLoaded(true);
  }

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (loaded || loading) return;
    setLoading(true);
    setError("");
    try {
      await loadChapters();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load chapters");
    } finally {
      setLoading(false);
    }
  }

  function applyProgress(
    materialId: string,
    progress: { position_seconds: number; completed: boolean },
  ) {
    setChapters((current) =>
      current.map((chapter) => {
        const materials = chapter.materials.map((material) =>
          material.id === materialId
            ? {
                ...material,
                position_seconds: progress.position_seconds,
                completed: progress.completed,
              }
            : material,
        );
        return {
          ...chapter,
          materials,
          complete: materials.length > 0 && materials.every((item) => item.completed),
        };
      }),
    );
  }

  async function saveProgress(
    materialId: string,
    action: VideoProgress | { action: "complete_document" },
  ) {
    const response = await fetch(
      `${API}/institute-chapters/${organizationId}/batches/${batchId}/materials/${materialId}/progress`,
      {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      },
    );
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "Could not save learning progress");
    const result = data as {
      progress: { position_seconds: number; completed: boolean };
    };
    applyProgress(materialId, result.progress);
  }

  async function queueVideoProgress(materialId: string, progress: VideoProgress) {
    queuedProgress.current.set(materialId, progress);
    if (savingProgress.current.has(materialId)) return;
    savingProgress.current.add(materialId);
    try {
      while (queuedProgress.current.has(materialId)) {
        const next = queuedProgress.current.get(materialId)!;
        queuedProgress.current.delete(materialId);
        await saveProgress(materialId, next);
        lastVideoSave.current[materialId] = next.positionSeconds;
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save video progress");
    } finally {
      savingProgress.current.delete(materialId);
    }
  }

  async function completeDocument(materialId: string) {
    setError("");
    try {
      await saveProgress(materialId, { action: "complete_document" });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not complete document");
    }
  }

  const completedChapters = chapters.filter(
    (chapter) =>
      chapter.materials.length > 0 &&
      chapter.materials.every((material) => material.completed),
  ).length;

  return (
    <section className="mt-5 border-t border-slate-100 pt-4">
      <button
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-sky-800"
      >
        {open ? "Hide classroom" : "Continue learning"}
      </button>
      {open && (
        <div className="mt-4">
          {error && (
            <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
              {error}
            </p>
          )}
          {loaded && chapters.length > 0 && (
            <p className="mb-4 font-semibold text-slate-700" role="status">
              {completedChapters} of {chapters.length} chapters complete
            </p>
          )}
          {loading ? (
            <p>Loading published chapters...</p>
          ) : !error && chapters.length === 0 ? (
            <p className="text-slate-600">No published chapters yet.</p>
          ) : (
            <div className="grid gap-4">
              {chapters.map((chapter, index) => {
                const chapterComplete =
                  chapter.materials.length > 0 &&
                  chapter.materials.every((material) => material.completed);
                return (
                  <article key={chapter.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="font-semibold">
                        {index + 1}. {chapter.title}
                      </h3>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        chapterComplete
                          ? "bg-green-100 text-green-800"
                          : chapter.materials.some((material) => material.position_seconds > 0 || material.completed)
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                      }`}>
                        {chapterComplete
                          ? "Complete"
                          : chapter.materials.some((material) => material.position_seconds > 0 || material.completed)
                            ? "In progress"
                            : "Not started"}
                      </span>
                    </div>
                    {chapter.description && (
                      <p className="mt-2 whitespace-pre-wrap text-slate-700">
                        {chapter.description}
                      </p>
                    )}
                    {chapter.materials.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-600">No learning materials.</p>
                    ) : (
                      <div className="mt-4 grid gap-4">
                        {chapter.materials.map((material) => {
                          const url = materialUrl(organizationId, material.id);
                          const canPreview =
                            material.mime_type != null && ["application/pdf", "text/plain"].includes(material.mime_type);
                          return (
                            <section
                              key={material.id}
                              className="rounded-lg bg-slate-50 p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="font-medium">{material.original_filename}</h4>
                                <span className="text-sm font-semibold text-slate-600">
                                  {materialStatus(material)}
                                </span>
                              </div>
                              {material.kind === "video" ? (
                                <video
                                  controls
                                  src={url}
                                  className="mt-3 max-h-[28rem] w-full rounded-lg bg-black"
                                  onLoadedMetadata={(event) => {
                                    if (
                                      material.position_seconds > 0 &&
                                      event.currentTarget.duration > material.position_seconds
                                    ) {
                                      event.currentTarget.currentTime = material.position_seconds;
                                    }
                                  }}
                                  onTimeUpdate={(event) => {
                                    const video = event.currentTarget;
                                    if (
                                      video.paused ||
                                      !Number.isFinite(video.duration) ||
                                      video.duration <= 0 ||
                                      video.currentTime - (lastVideoSave.current[material.id] ?? 0) < 10
                                    ) {
                                      return;
                                    }
                                    void queueVideoProgress(material.id, {
                                      action: "video",
                                      positionSeconds: video.currentTime,
                                      durationSeconds: video.duration,
                                      ended: false,
                                    });
                                  }}
                                  onPause={(event) => {
                                    const video = event.currentTarget;
                                    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
                                    void queueVideoProgress(material.id, {
                                      action: "video",
                                      positionSeconds: video.currentTime,
                                      durationSeconds: video.duration,
                                      ended: false,
                                    });
                                  }}
                                  onEnded={(event) => {
                                    const video = event.currentTarget;
                                    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
                                    void queueVideoProgress(material.id, {
                                      action: "video",
                                      positionSeconds: video.duration,
                                      durationSeconds: video.duration,
                                      ended: true,
                                    });
                                  }}
                                />
                              ) : material.kind === "video_link" ? (
                                (() => {
                                  const embedUrl = videoEmbedUrl(material.video_url ?? "");
                                  return embedUrl ? (
                                    <iframe
                                      title={material.original_filename}
                                      src={embedUrl}
                                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                      allowFullScreen
                                      className="mt-3 h-64 w-full rounded-lg border-0 sm:h-96"
                                    />
                                  ) : (
                                    <div className="mt-3">
                                      <a
                                        href={material.video_url ?? "#"}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white"
                                      >
                                        Open video link
                                      </a>
                                    </div>
                                  );
                                })()
                              ) : material.kind === "note" ? (
                                <div className="mt-3 rounded-lg border border-slate-200 bg-amber-50 p-4 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
                                  {material.note_body || "No content."}
                                </div>
                              ) : canPreview ? (
                                <iframe
                                  title={`Preview: ${material.original_filename}`}
                                  src={url}
                                  className="mt-3 h-96 w-full rounded-lg border border-slate-200 bg-white"
                                />
                              ) : (
                                <p className="mt-2 text-sm text-slate-600">
                                  Preview is not available for this document type.
                                </p>
                              )}
                              {material.kind === "document" && (
                                <div className="mt-3 flex flex-wrap items-center gap-3">
                                  {!canPreview && (
                                    <a
                                      href={materialUrl(organizationId, material.id, true)}
                                      className="rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white"
                                    >
                                      Download document
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void completeDocument(material.id)}
                                    disabled={material.completed}
                                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold disabled:cursor-default disabled:bg-green-50 disabled:text-green-800"
                                  >
                                    {material.completed ? "Document complete" : "Mark as complete"}
                                  </button>
                                </div>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
