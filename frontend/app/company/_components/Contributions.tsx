"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import ReviewHistory from "./ReviewHistory";
import { API_BASE } from "../../_lib/api";
const API = `${API_BASE}/auth/contributions`;
const maximumFileSize = 100 * 1024 * 1024;
const allowedFileTypes = ".csv,.doc,.docx,.pdf,.ppt,.pptx,.txt,.xls,.xlsx,.mov,.mp4,.webm";

type Role = "admin" | "manager" | "employee";
type Kind = "document" | "video";
type SaveStatus = "draft" | "submitted" | "published";
type Status = SaveStatus | "in_review" | "changes_requested" | "rejected" | "withdrawn";
type Workspace = {
  id: string;
  name: string;
  role: "company_admin" | "manager" | "employee";
  can_publish: boolean;
  can_submit: boolean;
  reviewer_name: string | null;
};
type Contribution = {
  id: string;
  organization_id: string;
  organization_name: string;
  title: string;
  description: string;
  kind: Kind;
  status: Status;
  category: string;
  tags: string[];
  original_filename: string | null;
  file_size: number | string | null;
  created_at: string;
  file_uploaded_at: string | null;
  updated_at: string;
  submitted_at: string | null;
  published_at: string | null;
  reviewer_name: string | null;
  archived_at: string | null;
  author_name: string | null;
  is_own: boolean;
  removal_request_status: "pending" | "approved" | "rejected" | null;
  removal_request_reason: string | null;
  removal_request_feedback: string | null;
};
type Draft = {
  title: string;
  description: string;
  category: string;
  tags: string;
  kind: Kind;
};
const emptyDraft: Draft = { title: "", description: "", category: "General", tags: "", kind: "document" };
const statusLabels: Record<Status, string> = {
  draft: "Draft", submitted: "Awaiting Manager approval", in_review: "Under review",
  changes_requested: "Changes requested", rejected: "Rejected", published: "Published",
  withdrawn: "Withdrawn",
};
function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Could not complete the request";
}
function formatDate(value: string | null) {
  if (!value) return "Not yet";
  return new Date(value).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}
function formatSize(bytes: number | string | null) {
  const size = Number(bytes ?? 0);
  return size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
}
async function request<T>(path = "", options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options, credentials: "include", cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}
async function loadWorkspaces() {
  return request<{ workspaces: Workspace[] }>("/workspaces");
}
async function fetchContributionsByOrg(orgId: string) {
  return request<{ contributions: Contribution[] }>(`?organizationId=${encodeURIComponent(orgId)}`);
}
async function loadData(role: Role) {
  const account = await loadWorkspaces();
  const preferredRole = role === "admin" ? "company_admin" : role;
  const orgId = account.workspaces.find((w) => w.role === preferredRole)?.id ?? account.workspaces[0]?.id ?? "";
  const data = orgId ? await fetchContributionsByOrg(orgId) : { contributions: [] };
  return { workspaces: account.workspaces, contributions: data.contributions, organizationId: orgId };
}
type EditableRevision = {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
};

function RevisionEditor({ contributionId }: { contributionId: string }) {
  const [revision, setRevision] = useState<EditableRevision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const path = `/${encodeURIComponent(contributionId)}/revisions`;

  async function openRevision() {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await request<{ revision: EditableRevision }>(path, {
        method: "POST",
      });
      setRevision(result.revision);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function saveRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revision || busy) return;

    const form = new FormData(event.currentTarget);
    const tags = String(form.get("tags") ?? "")
      .split("\n")
      .map((tag) => tag.trim())
      .filter(Boolean);

    form.set("tags", JSON.stringify(tags));

    const file = form.get("file");
    if (file instanceof File && !file.name) {
      form.delete("file");
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      await request(`${path}/${encodeURIComponent(revision.id)}`, {
        method: "PATCH",
        body: form,
      });
      setRevision(null);
      setMessage("Revision draft saved.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!revision) {
    return (
      <>
        <button type="button" disabled={busy} onClick={() => void openRevision()}>
          {busy ? "Opening…" : message ? "Continue revision" : "Start revision"}
        </button>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" className="bc-note bc-error">{error}</p>}
      </>
    );
  }

  return (
    <form className="bc-item" style={{ width: "100%" }} onSubmit={saveRevision}>
      <h3>Edit revision draft</h3>
      <p className="bc-muted">The current published version stays in the Knowledge Library.</p>

      <fieldset disabled={busy}>
        <label>
          Title
          <input name="title" defaultValue={revision.title} required maxLength={160} />
        </label>
        <label>
          Description
          <textarea name="description" defaultValue={revision.description} maxLength={2000} />
        </label>
        <label>
          Category
          <input name="category" defaultValue={revision.category} required maxLength={80} />
        </label>
        <label>
          Tags (one per line)
          <textarea name="tags" defaultValue={revision.tags.join("\n")} />
        </label>
        <label>
          Replacement file (optional, same type as the original)
          <input name="file" type="file" accept={allowedFileTypes} />
        </label>

        {error && <p role="alert" className="bc-note bc-error">{error}</p>}

        <div className="bc-actions">
          <button type="submit" className="bc-primary">
            {busy ? "Saving…" : "Save draft"}
          </button>
          <button type="button" onClick={() => {
            setRevision(null);
            setError("");
          }}>
            Close
          </button>
        </div>
      </fieldset>
    </form>
  );
}
export default function Contributions({ role }: { role: Role }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [file, setFile] = useState<File | null>(null);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    loadData(role).then((data) => {
      if (!active) return;
      setWorkspaces(data.workspaces);
      setContributions(data.contributions);
      setOrganizationId(data.organizationId);
      setReady(true);
    }).catch((error: unknown) => {
      if (active) setError(errorText(error));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role]);

  const workspace = workspaces.find((item) => item.id === organizationId);
  const editing = contributions.find((item) => item.id === editingId);
  const blocked = busy || !ready || !workspace;
  const items = contributions.filter((item) => item.organization_id === organizationId &&
    [item.title, item.description, item.category, ...item.tags, statusLabels[item.status]]
      .join(" ").toLowerCase().includes(search.toLowerCase().trim()));

  function resetForm() {
    setEditingId("");
    setDraft({ ...emptyDraft });
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }
  async function refreshAfterSave() {
    try {
      if (!organizationId) return;
      const [account, data] = await Promise.all([
        loadWorkspaces(),
        fetchContributionsByOrg(organizationId),
      ]);
      setWorkspaces(account.workspaces);
      setContributions(data.contributions);
    } catch {
      setReady(false);
      setError("Your change was saved, but the list could not refresh. Reload this page before making another change.");
    }
  }

  async function switchOrg(newOrgId: string) {
    setOrganizationId(newOrgId);
    resetForm();
    setError("");
    setMessage("");
    if (!newOrgId) return;
    try {
      const data = await fetchContributionsByOrg(newOrgId);
      setContributions(data.contributions);
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || inFlight.current) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const status = (submitter?.value ?? "draft") as SaveStatus;
    if (status === "submitted" && !workspace.can_submit) {
      setError("Ask your Company Admin to assign a Manager before submitting."); return;
    }
    if (status === "published" && !workspace.can_publish) {
      setError("Employees must submit to their Manager for approval."); return;
    }
    if (file && (file.size === 0 || file.size > maximumFileSize)) {
      setError("Choose a non-empty file that is 100 MB or smaller."); return;
    }
    if (status !== "draft" && !file && !editing?.original_filename) {
      setError("Add a document or video before submitting or publishing."); return;
    }
    const tags = draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean);
    if (tags.length > 10 || tags.some((tag) => tag.length > 40)) {
      setError("Use up to 10 comma-separated tags, each at most 40 characters."); return;
    }
    const body = new FormData();
    if (!editingId) body.append("organizationId", organizationId);
    body.append("title", draft.title);
    body.append("description", draft.description);
    body.append("kind", draft.kind);
    body.append("category", draft.category);
    body.append("tags", JSON.stringify(tags));
    body.append("status", status);
    if (file) body.append("file", file);
    inFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request<{ message: string }>(editingId ? `/${editingId}` : "", {
        method: editingId ? "PATCH" : "POST", body,
      });
      resetForm();
      setMessage(data.message);
      await refreshAfterSave();
    } catch (error) { setError(errorText(error)); }
    finally { inFlight.current = false; setBusy(false); }
  }
  function editDraft(item: Contribution) {
    resetForm();
    setOrganizationId(item.organization_id);
    setEditingId(item.id);
    setDraft({
      title: item.title, description: item.description, kind: item.kind,
      category: item.category, tags: item.tags.join(", ")
    });
    setError(""); setMessage("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function deleteDraft(item: Contribution) {
    const isPending = ["submitted", "in_review"].includes(item.status);
    const prompt = isPending
      ? `Withdraw "${item.title}" from approval? It will no longer be available to reviewers.`
      : `Delete draft "${item.title}" and its file?`;
    if (blocked || inFlight.current || !window.confirm(prompt)) return;
    inFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request<{ message: string }>(`/${item.id}`, { method: "DELETE" });
      if (editingId === item.id) resetForm();
      setMessage(data.message);
      await refreshAfterSave();
    } catch (error) { setError(errorText(error)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function requestRemoval(item: Contribution) {
    if (blocked || inFlight.current) return;
    const reason = window.prompt(`Explain why "${item.title}" should be removed from the company library.`);
    if (reason === null) return;
    if (!reason.trim()) {
      setError("Enter a reason for requesting removal.");
      return;
    }

    inFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request<{ message: string }>(`/${item.id}/removal-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setMessage(data.message);
      await refreshAfterSave();
    } catch (error) { setError(errorText(error)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function removeContent(item: Contribution) {
    if (blocked || inFlight.current) return;
    const reason = window.prompt(`Why are you removing "${item.title}" from the company library?`);
    if (reason === null) return;
    if (!reason.trim()) {
      setError("Enter a reason for removing this content.");
      return;
    }
    inFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request<{ message: string }>(`/${item.id}/remove`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setMessage(data.message);
      await refreshAfterSave();
    } catch (error) { setError(errorText(error)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (loading) return <p role="status">Loading contributions…</p>;

  return (
    <div className="bellora-contributions-v2">
      <style>{`
        .bellora-contributions-v2 { color:#142541; font-size:14px; }
        .bellora-contributions-v2 * { box-sizing:border-box; }
        .bellora-contributions-v2 .bc-panel { background:white; border:1px solid #dce6f3; border-radius:16px; padding:22px; margin-bottom:20px; }
        .bellora-contributions-v2 h2 { margin:0 0 8px; font-size:20px; font-weight:700; }
        .bellora-contributions-v2 p { margin:6px 0 12px; line-height:1.6; }
        .bellora-contributions-v2 .bc-grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
        .bellora-contributions-v2 label { display:block; font-weight:600; margin:0 0 16px; }
        .bellora-contributions-v2 input, .bellora-contributions-v2 select, .bellora-contributions-v2 textarea { display:block; width:100%; font:inherit; color:#142541; background:white; border:1px solid #cad7e8; border-radius:9px; padding:11px 12px; margin-top:7px; }
        .bellora-contributions-v2 textarea { resize:vertical; }
        .bellora-contributions-v2 :is(input,select,textarea,button,a):focus-visible { outline:3px solid #92caff; outline-offset:2px; }
        .bellora-contributions-v2 fieldset { min-width:0; border:0; margin:0; padding:0; }
        .bellora-contributions-v2 button, .bellora-contributions-v2 .bc-link { display:inline-flex; align-items:center; justify-content:center; font:inherit; font-weight:600; cursor:pointer; border:1px solid #c7d7ed; background:white; color:#0766c9; border-radius:9px; padding:10px 14px; text-decoration:none; }
        .bellora-contributions-v2 .bc-primary { color:white; border-color:#1D4ED8; background:#1D4ED8; }
        .bellora-contributions-v2 button:hover, .bellora-contributions-v2 .bc-link:hover { filter:brightness(.96); }
        .bellora-contributions-v2 button:disabled { opacity:.5; cursor:not-allowed; }
        .bellora-contributions-v2 .bc-actions { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
        .bellora-contributions-v2 .bc-muted { color:#5b6f8b; font-size:13px; font-weight:400; }
        .bellora-contributions-v2 .bc-note { border-radius:10px; padding:12px 14px; background:#edf6ff; margin-bottom:16px; }
        .bellora-contributions-v2 .bc-error { background:#fff0f0; color:#a32129; }
        .bellora-contributions-v2 .bc-success { background:#eaf9ef; color:#186c38; }
        .bellora-contributions-v2 .bc-item { border:1px solid #dce6f3; border-radius:12px; padding:18px; margin-top:14px; }
        .bellora-contributions-v2 .bc-item h3 { margin:10px 0 5px; font-size:17px; font-weight:700; overflow-wrap:anywhere; }
        .bellora-contributions-v2 .bc-item p { overflow-wrap:anywhere; }
        .bellora-contributions-v2 .bc-badge { display:inline-block; font-size:12px; font-weight:600; border-radius:30px; padding:5px 10px; background:#edf3fb; color:#355172; }
        .bellora-contributions-v2 .bc-published { background:#e6f7ec; color:#15713b; }
        .bellora-contributions-v2 .bc-submitted, .bellora-contributions-v2 .bc-in_review { background:#fff3d9; color:#885b00; }
        .bellora-contributions-v2 .bc-tags { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0; }
        .bellora-contributions-v2 .bc-dates { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; margin:14px 0; font-size:12px; color:#5b6f8b; }
        .bellora-contributions-v2 .bc-dates strong { display:block; color:#2e4563; margin-bottom:3px; }
        .bellora-contributions-v2 .bc-toolbar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }
        .bellora-contributions-v2 .bc-search { max-width:340px; margin:0; }
        @media(max-width:700px) { .bellora-contributions-v2 .bc-grid, .bellora-contributions-v2 .bc-dates { grid-template-columns:1fr; } .bellora-contributions-v2 .bc-panel { padding:16px; } }
      `}</style>

      {error && <p className="bc-note bc-error" role="alert">{error}</p>}
      {message && <p className="bc-note bc-success" role="status">{message}</p>}
      {!ready && <button type="button" onClick={() => window.location.reload()}>Reload contributions</button>}

      <form className="bc-panel" ref={formRef} onSubmit={handleSubmit}>
        <h2>{editingId ? "Edit contribution" : "Create a contribution"}</h2>
        <p className="bc-muted">Share useful documents and videos with your company. You can save an unfinished draft without a file.</p>
        <fieldset disabled={blocked}>
          <div className="bc-grid">
            <label>Company
              {/* eslint-disable-next-line @typescript-eslint/no-misused-promises */}
              <select value={organizationId} required disabled={busy || Boolean(editingId) || !workspaces.length}
                onChange={(event) => void switchOrg(event.target.value)}>
                {!workspaces.length && <option value="">No active company membership</option>}
                {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>Contribution type
              <select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Kind })}>
                <option value="document">Document</option><option value="video">Video</option>
              </select>
            </label>
          </div>
          <label>Title
            <input required maxLength={160} value={draft.title} placeholder="Give your contribution a clear title"
              onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label>Description
            <textarea rows={3} maxLength={2000} value={draft.description} placeholder="What will colleagues learn?"
              onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
          <div className="bc-grid">
            <label>Category
              <input required maxLength={80} list="bc-category-options" value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })} />
              <datalist id="bc-category-options">
                {["General", "Technical skills", "Leadership", "Compliance", "Onboarding", "Communication"].map((value) => <option key={value} value={value} />)}
              </datalist>
            </label>
            <label>Tags
              <input value={draft.tags} maxLength={500} placeholder="security, beginner, onboarding"
                onChange={(event) => setDraft({ ...draft, tags: event.target.value })} />
              <span className="bc-muted">Up to 10 tags, separated by commas.</span>
            </label>
          </div>
          <label>Document or video file
            <input ref={fileInput} type="file" accept={allowedFileTypes}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            <span className="bc-muted">PDF, Office, text, CSV, MP4, MOV, WebM · Maximum 100 MB</span>
          </label>
          {file && <p className="bc-muted">Selected: {file.name} · {formatSize(file.size)}</p>}
          {editing?.original_filename && !file && <p className="bc-muted">Keeping current file: {editing.original_filename}</p>}
          {workspace && <p className="bc-note">
            {workspace.can_publish
              ? "Your active Manager/Admin membership allows direct publishing. No approval is required."
              : workspace.can_submit
                ? `Your submission will be sent to ${workspace.reviewer_name} for approval. It stays private until approved.`
                : "Ask your Company Admin to assign a Manager before submitting. You can still save a draft."}
          </p>}
          <div className="bc-actions">
            <button type="submit" name="action" value="draft">{busy ? "Saving…" : "Save draft"}</button>
            {workspace?.can_publish
              ? <button className="bc-primary" type="submit" name="action" value="published">Publish</button>
              : <button className="bc-primary" type="submit" name="action" value="submitted" disabled={blocked || !workspace?.can_submit}>Submit for approval</button>}
            {editingId && <button type="button" onClick={resetForm}>Cancel editing</button>}
          </div>
        </fieldset>
      </form>

      <section className="bc-panel" aria-label={role === "admin" ? "All contributions" : role === "manager" ? "Team contributions" : "My contributions"}>
        <div className="bc-toolbar">
          <h2>
            {role === "admin" ? "All contributions" : role === "manager" ? "Team contributions" : "My contributions"}
            {" "}<span className="bc-muted">({items.length})</span>
          </h2>
          <input className="bc-search" type="search" aria-label="Search contributions" placeholder="Search title, category, tags…" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </div>
        <p className="bc-muted">
          {role === "admin"
            ? "All uploads across your company. You can remove published content by any member."
            : role === "manager"
              ? "Your own uploads plus contributions from employees you manage."
              : "Your own uploads in the selected company. Published files are available to active members of that company."}
        </p>
        {!items.length && <p className="bc-muted">{search ? "No matching contributions." : "No contributions yet. Start with your first draft above."}</p>}
        {items.map((item) => (
          <article key={item.id} className="bc-item">
            <span className={`bc-badge bc-${item.status}`}>{statusLabels[item.status]}</span>
            {!item.is_own && item.author_name && (
              <p className="bc-muted" style={{ marginBottom: 4, marginTop: 6 }}>By {item.author_name}</p>
            )}
            <h3>{item.title}</h3>
            <p>{item.description || "No description added."}</p>
            <p className="bc-muted">{item.kind === "video" ? "Video" : "Document"} · {item.category} · {item.organization_name}</p>
            {item.tags.length > 0 && <div className="bc-tags">{item.tags.map((tag) => <span className="bc-badge" key={tag}>#{tag}</span>)}</div>}
            <div className="bc-dates">
              <div><strong>Created</strong>{formatDate(item.created_at)}</div>
              <div><strong>First uploaded</strong>{formatDate(item.file_uploaded_at)}</div>
              <div><strong>Updated</strong>{formatDate(item.updated_at)}</div>
            </div>
            {item.submitted_at && <p className="bc-muted">Submitted: {formatDate(item.submitted_at)}{item.reviewer_name ? ` · Reviewer: ${item.reviewer_name}` : " · Reviewer not assigned (legacy submission)"}</p>}
            {item.published_at && <p className="bc-muted">Published: {formatDate(item.published_at)}</p>}
            <div className="bc-actions">
              {item.original_filename && !item.archived_at && <a className="bc-link" href={`${API}/${item.id}/file`}>Download · {formatSize(item.file_size)}</a>}
              {item.is_own && item.status === "published" && !item.archived_at && (
                <RevisionEditor contributionId={item.id} />
              )}
              {item.is_own && ["draft", "changes_requested"].includes(item.status) && <button disabled={blocked} type="button" onClick={() => editDraft(item)}>Edit</button>}
              {item.is_own && item.status === "draft" && <button disabled={blocked} type="button" onClick={() => void deleteDraft(item)}>Delete draft</button>}
              {item.is_own && ["submitted", "in_review"].includes(item.status) && <button disabled={blocked} type="button" onClick={() => void deleteDraft(item)}>Withdraw submission</button>}
              {item.status === "published" && !item.archived_at && (
                item.is_own && workspace?.role === "employee"
                  ? !["pending", "approved"].includes(item.removal_request_status ?? "") && (
                      <button disabled={blocked} type="button" onClick={() => void requestRemoval(item)}>Request content removal</button>
                    )
                  : !item.is_own || workspace?.role !== "employee"
                    ? <button disabled={blocked} type="button" onClick={() => void removeContent(item)}>Remove</button>
                    : null
              )}
              </div>
              {item.is_own && item.removal_request_status === "pending" && (
                <p className="bc-note">Removal request pending Manager review. Reason: {item.removal_request_reason}</p>
              )}
              {item.is_own && item.removal_request_status === "rejected" && (
                <p className="bc-note bc-error">
                  Removal request declined. {item.removal_request_feedback}
                </p>
              )}
              {item.archived_at && <p className="bc-note">This content was removed from the company library.</p>}
            {item.is_own && item.status === "changes_requested" && (
              <p className="bc-muted">
                Your Manager requested changes. Read the feedback below,
                select Edit, update your contribution, and submit again.
              </p>
            )}

            {item.is_own && (
              <ReviewHistory
                key={`${item.id}:${item.status}:${item.updated_at}`}
                contributionId={item.id}
              />
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
