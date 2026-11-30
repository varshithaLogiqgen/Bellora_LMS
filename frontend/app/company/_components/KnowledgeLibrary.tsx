"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/contributions`;

type Workspace = {
  id: string;
  name: string;
};

type Resource = {
  id: string;
  organization_name: string;
  title: string;
  description: string;
  kind: "document" | "video";
  category: string;
  tags: string[];
  original_filename: string;
  mime_type: string;
  file_size: number | string;
  published_at: string;
  author_name: string;
  bookmarked: boolean;
  can_remove: boolean;
};

type LibraryResponse = {
  resources: Resource[];
  categories: string[];
  page: number;
  total: number;
  totalPages: number;
};

type Filters = {
  search: string;
  kind: "all" | "document" | "video";
  category: string;
  bookmarked: boolean;
  page: number;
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

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not complete the request";
}

function formatSize(value: number | string) {
  const bytes = Number(value);

  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ResourceViewer({
  resource,
  onClose,
}: {
  resource: Resource;
  onClose: () => void;
}) {
  const [videoError, setVideoError] = useState(false);

  const fileUrl =
    `${API}/library/${encodeURIComponent(resource.id)}/file`;

  const inlineSupported = [
    "application/pdf",
    "text/plain",
    "video/mp4",
    "video/webm",
    "video/quicktime",
  ].includes(resource.mime_type);

  return (
    <section className="kl-viewer" aria-label="Resource viewer">
      <div className="kl-between">
        <h3>{resource.title}</h3>
        <button type="button" onClick={onClose}>
          Close viewer
        </button>
      </div>

      <p>{resource.description || "No description added."}</p>

      <p className="kl-muted">
        By {resource.author_name} · {resource.category}
        <br />
        {resource.original_filename} · {formatSize(resource.file_size)}
      </p>

      <div className="kl-actions">
        <a className="kl-button kl-primary" href={`${fileUrl}?download=1`}>
          Download file
        </a>
      </div>

      {!inlineSupported ? (
        <p className="kl-note">
          This format opens through download. PDF, text, and supported
          videos can be viewed directly here.
        </p>
      ) : resource.kind === "video" ? (
        <>
          <video
            controls
            preload="metadata"
            crossOrigin="use-credentials"
            src={fileUrl}
            onError={() => setVideoError(true)}
          >
            Your browser cannot play this video.
          </video>

          {videoError && (
            <p className="kl-note" role="alert">
              This video could not be played. Try downloading it;
              some formats are not supported by every browser.
            </p>
          )}
        </>
      ) : (
        <iframe
          title={`Document: ${resource.title}`}
          src={fileUrl}
        />
      )}
    </section>
  );
}

function LibraryBrowser({
  organizationId,
}: {
  organizationId: string;
}) {
  const [filters, setFilters] = useState<Filters>({
    search: "",
    kind: "all",
    category: "",
    bookmarked: false,
    page: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: LibraryResponse;
  } | null>(null);

  const [loadError, setLoadError] = useState<{
    key: string;
    message: string;
  } | null>(null);

  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingId, setSavingId] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const bookmarkInFlight = useRef(false);

  const params = new URLSearchParams({
    organizationId,
    search: filters.search,
    kind: filters.kind,
    category: filters.category,
    bookmarked: String(filters.bookmarked),
    page: String(filters.page),
    limit: "12",
  });

  const path = `/library?${params.toString()}`;
  const requestKey = `${path}:${reload}`;

  useEffect(() => {
    const controller = new AbortController();

    request<LibraryResponse>(path, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;

        // Removing the last bookmark on a page can reduce page count.
        const lastPage = Math.max(1, data.totalPages);

        if (data.page > lastPage) {
          setFilters((current) => ({
            ...current,
            page: lastPage,
          }));
          return;
        }

        setResult({ key: requestKey, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError({
            key: requestKey,
            message: errorText(error),
          });
        }
      });

    return () => controller.abort();
  }, [path, requestKey]);

  const data = result?.key === requestKey ? result.data : null;

  const currentError =
    loadError?.key === requestKey
      ? loadError.message
      : "";

  const loading = !data && !currentError;
  const busy = Boolean(savingId);

  const selected = data?.resources.find(
    (resource) => resource.id === selectedId,
  );

  function updateFilters(changes: Partial<Filters>) {
    setSelectedId("");
    setActionError("");
    setNotice("");
    setFilters((current) => ({
      ...current,
      ...changes,
      page: changes.page ?? 1,
    }));
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateFilters({ search: searchInput.trim() });
  }

  async function toggleBookmark(resource: Resource) {
    if (bookmarkInFlight.current) return;

    bookmarkInFlight.current = true;
    setSavingId(resource.id);
    setActionError("");
    setNotice("");

    try {
      const response = await request<{ message: string }>(
        `/library/${encodeURIComponent(resource.id)}/bookmark`,
        {
          method: resource.bookmarked ? "DELETE" : "POST",
        },
      );

      setNotice(response.message);
      setReload((value) => value + 1);
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      bookmarkInFlight.current = false;
      setSavingId("");
    }
  }

  async function removeResource(resource: Resource) {
    if (busy) return;
    const reason = window.prompt(`Explain why “${resource.title}” is being removed.`);
    if (reason === null) return;
    if (!reason.trim()) {
      setActionError("A removal reason is required.");
      return;
    }

    setSavingId(resource.id);
    setActionError("");
    setNotice("");
    try {
      const response = await request<{ message: string }>(
        `/${encodeURIComponent(resource.id)}/remove`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: reason.trim() }),
        },
      );
      setSelectedId("");
      setNotice(response.message);
      setReload((value) => value + 1);
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setSavingId("");
    }
  }

  return (
    <>
      <form className="kl-search" onSubmit={search}>
        <input
          type="search"
          aria-label="Search the Knowledge Library"
          placeholder="Search titles, descriptions, categories, or tags…"
          maxLength={200}
          value={searchInput}
          disabled={busy}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <button
          type="submit"
          className="kl-primary"
          disabled={busy}
        >
          Search
        </button>
      </form>

      <div className="kl-filters">
        <label>
          Resource type
          <select
            value={filters.kind}
            disabled={busy}
            onChange={(event) =>
              updateFilters({
                kind: event.target.value as Filters["kind"],
              })
            }
          >
            <option value="all">All resources</option>
            <option value="document">Documents</option>
            <option value="video">Videos</option>
          </select>
        </label>

        <label>
          Category
          <select
            value={filters.category}
            disabled={busy || loading}
            onChange={(event) =>
              updateFilters({ category: event.target.value })
            }
          >
            <option value="">All categories</option>
            {data?.categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
            {filters.category &&
              !data?.categories.includes(filters.category) && (
                <option value={filters.category}>
                  {filters.category}
                </option>
              )}
          </select>
        </label>

        <label>
          Show
          <select
            value={filters.bookmarked ? "saved" : "all"}
            disabled={busy}
            onChange={(event) =>
              updateFilters({
                bookmarked: event.target.value === "saved",
              })
            }
          >
            <option value="all">All published resources</option>
            <option value="saved">My bookmarks</option>
          </select>
        </label>

        <button
          type="button"
          disabled={busy || loading}
          onClick={() => {
            setSelectedId("");
            setReload((value) => value + 1);
          }}
        >
          Refresh
        </button>
      </div>

      {(currentError || actionError) && (
        <p role="alert" className="kl-note kl-error">
          {currentError || actionError}
        </p>
      )}

      {notice && (
        <p role="status" className="kl-note kl-success">
          {notice}
        </p>
      )}

      {loading ? (
        <p role="status">Loading published resources…</p>
      ) : currentError ? (
        <button
          type="button"
          onClick={() => setReload((value) => value + 1)}
        >
          Try again
        </button>
      ) : data ? (
        <>
          <p className="kl-muted">
            {data.total} published resource
            {data.total === 1 ? "" : "s"} found
            {filters.bookmarked ? " in your bookmarks" : ""}.
          </p>

          {selected && (
            <ResourceViewer
              key={selected.id}
              resource={selected}
              onClose={() => setSelectedId("")}
            />
          )}

          {data.resources.length === 0 ? (
            <div className="kl-empty">
              <h3>No resources found</h3>
              <p>
                {filters.bookmarked
                  ? "Save a bookmark from the full library to find it here."
                  : "Try different filters. Only published content appears here."}
              </p>
            </div>
          ) : (
            <div className="kl-grid">
              {data.resources.map((resource) => (
                <article className="kl-card" key={resource.id}>
                  <div
                    className={`kl-art ${
                      resource.kind === "video" ? "kl-video-art" : ""
                    }`}
                  >
                    <span>
                      {resource.kind === "video" ? "▶" : "▤"}
                    </span>
                    {resource.kind === "video"
                      ? "Learning video"
                      : "Learning document"}
                  </div>

                  <div className="kl-card-body">
                    <span className="kl-category">
                      {resource.category}
                    </span>

                    <h3>{resource.title}</h3>

                    <p className="kl-description">
                      {resource.description || "No description added."}
                    </p>

                    <div className="kl-tags">
                      {resource.tags.map((tag) => (
                        <span key={tag}>#{tag}</span>
                      ))}
                    </div>

                    <p className="kl-muted">
                      By {resource.author_name}
                      <br />
                      {formatSize(resource.file_size)} · Published{" "}
                      {new Date(
                        resource.published_at,
                      ).toLocaleDateString()}
                    </p>

                    <div className="kl-actions">
                      <button
                        type="button"
                        className="kl-primary"
                        onClick={() => setSelectedId(resource.id)}
                      >
                        {resource.kind === "video"
                          ? "Watch video"
                          : "Open resource"}
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        aria-pressed={resource.bookmarked}
                        onClick={() => void toggleBookmark(resource)}
                      >
                        {savingId === resource.id
                          ? "Saving…"
                          : resource.bookmarked
                            ? "Remove bookmark"
                            : "Bookmark"}
                      </button>
                      {resource.can_remove && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void removeResource(resource)}
                        >
                          {savingId === resource.id ? "Removing…" : "Remove content"}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {data.totalPages > 1 && (
            <div className="kl-pagination">
              <button
                type="button"
                disabled={busy || filters.page <= 1}
                onClick={() =>
                  updateFilters({ page: filters.page - 1 })
                }
              >
                Previous
              </button>

              <span>
                Page {data.page} of {data.totalPages}
              </span>

              <button
                type="button"
                disabled={busy || filters.page >= data.totalPages}
                onClick={() =>
                  updateFilters({ page: filters.page + 1 })
                }
              >
                Next
              </button>
            </div>
          )}
        </>
      ) : null}
    </>
  );
}

export default function KnowledgeLibrary() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    request<{ workspaces: Workspace[] }>("/workspaces", {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;

        setWorkspaces(data.workspaces);
        setOrganizationId(data.workspaces[0]?.id ?? "");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorText(error));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  return (
    <div className="bellora-library">
      <style>{`
        .bellora-library { color:#142541; font-size:14px; }
        .bellora-library * { box-sizing:border-box; }
        .bellora-library input,
        .bellora-library select {
          font:inherit; color:#142541; background:white;
          border:1px solid #cad7e8; border-radius:9px;
          padding:11px 12px; min-width:0;
        }
        .bellora-library button,
        .bellora-library .kl-button {
          display:inline-flex; align-items:center; justify-content:center;
          font:inherit; font-weight:600; text-decoration:none;
          border:1px solid #cad7e8; border-radius:9px;
          padding:10px 13px; background:white;
          color:#0766c9; cursor:pointer;
        }
        .bellora-library .kl-primary {
          background:#1D4ED8; border-color:#1D4ED8; color:white;
        }
        .bellora-library button:disabled {
          opacity:.5; cursor:not-allowed;
        }
        .bellora-library .kl-company {
          display:block; max-width:420px; margin-bottom:20px;
          font-weight:600;
        }
        .bellora-library .kl-company select {
          display:block; width:100%; margin-top:7px;
        }
        .bellora-library .kl-search {
          display:flex; gap:10px; margin-bottom:16px;
        }
        .bellora-library .kl-search input { flex:1; }
        .bellora-library .kl-filters {
          display:flex; flex-wrap:wrap; gap:14px;
          align-items:end; margin-bottom:20px;
        }
        .bellora-library .kl-filters label {
          flex:1; min-width:170px; font-weight:600;
        }
        .bellora-library .kl-filters select {
          display:block; width:100%; margin-top:7px;
        }
        .bellora-library .kl-grid {
          display:grid; grid-template-columns:repeat(3,minmax(0,1fr));
          gap:18px; margin-top:16px;
        }
        .bellora-library .kl-card {
          display:flex; flex-direction:column; overflow:hidden;
          border:1px solid #dce6f3; border-radius:14px;
          background:white; transition:box-shadow .2s;
        }
        .bellora-library .kl-card:hover {
          box-shadow:0 8px 24px #17345c12;
        }
        .bellora-library .kl-art {
          display:flex; align-items:center; gap:14px;
          padding:24px; min-height:110px; color:#0861ae;
          background:linear-gradient(120deg,#eaf4ff,#cce5ff);
          font-weight:600;
        }
        .bellora-library .kl-video-art {
          background:linear-gradient(120deg,#efedff,#d6d8ff);
          color:#5548b2;
        }
        .bellora-library .kl-art span { font-size:32px; }
        .bellora-library .kl-card-body {
          display:flex; flex-direction:column; flex:1; padding:18px;
        }
        .bellora-library h3 {
          margin:10px 0; font-size:18px; font-weight:700;
          overflow-wrap:anywhere;
        }
        .bellora-library p { line-height:1.6; }
        .bellora-library .kl-category {
          color:#0766c9; font-size:12px; font-weight:600;
        }
        .bellora-library .kl-description {
          display:-webkit-box; -webkit-line-clamp:3;
          -webkit-box-orient:vertical; overflow:hidden;
          color:#53647f; margin:0 0 12px;
        }
        .bellora-library .kl-muted {
          color:#53647f; font-size:12px;
        }
        .bellora-library .kl-tags {
          display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;
        }
        .bellora-library .kl-tags span {
          background:#f0f5fc; border-radius:20px;
          padding:4px 8px; font-size:11px; overflow-wrap:anywhere;
        }
        .bellora-library .kl-actions {
          display:flex; flex-wrap:wrap; gap:8px;
          margin-top:auto; padding-top:12px;
        }
        .bellora-library .kl-viewer,
        .bellora-library .kl-empty {
          background:#f8fbff; border:1px solid #dce6f3;
          border-radius:14px; padding:20px; margin:18px 0;
        }
        .bellora-library .kl-between {
          display:flex; justify-content:space-between;
          align-items:start; flex-wrap:wrap; gap:12px;
        }
        .bellora-library iframe {
          display:block; width:100%; height:560px;
          border:1px solid #dce6f3; border-radius:10px;
          margin-top:18px; background:white;
        }
        .bellora-library video {
          display:block; width:100%; max-height:520px;
          margin-top:18px; background:#0c1d3e;
          border-radius:10px;
        }
        .bellora-library .kl-note {
          border-radius:10px; padding:12px 14px;
          background:#edf6ff; margin:14px 0;
        }
        .bellora-library .kl-error {
          background:#fff0f0; color:#a32129;
        }
        .bellora-library .kl-success {
          background:#eaf9ef; color:#186c38;
        }
        .bellora-library .kl-pagination {
          display:flex; justify-content:center; align-items:center;
          gap:16px; margin-top:24px;
        }
        .bellora-library :is(button,input,select,a):focus-visible {
          outline:3px solid #92caff; outline-offset:2px;
        }
        @media(max-width:1100px) {
          .bellora-library .kl-grid {
            grid-template-columns:repeat(2,minmax(0,1fr));
          }
        }
        @media(max-width:650px) {
          .bellora-library .kl-grid { grid-template-columns:1fr; }
          .bellora-library .kl-search { flex-wrap:wrap; }
          .bellora-library .kl-search input { width:100%; flex:auto; }
          .bellora-library iframe { height:420px; }
        }
      `}</style>

      {loading ? (
        <p role="status">Opening your company library…</p>
      ) : error ? (
        <>
          <p role="alert" className="kl-note kl-error">
            {error}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </>
      ) : workspaces.length === 0 ? (
        <p>An active company membership is required.</p>
      ) : (
        <>
          <label className="kl-company">
            Company
            <select
              value={organizationId}
              onChange={(event) =>
                setOrganizationId(event.target.value)
              }
            >
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
          </label>

          <LibraryBrowser
            key={organizationId}
            organizationId={organizationId}
          />
        </>
      )}
    </div>
  );
}