"use client";

import { useEffect, useState, type FormEvent } from "react";
import styles from "../../../company/_components/BelloraDashboard.module.css";
import cc from "../course-content/CourseContent.module.css";

type Batch = { id: string; name: string };
type Membership = {
  organization_id: string;
  organization_type: string;
  role: string;
};
type Assessment = {
  id: string;
  title: string;
  maximum_score: number;
  submission_format: string;
};
type Submission = {
  submission_id: string | null;
  full_name: string;
  email: string;
  submission_url: string | null;
  submitted_at: string | null;
  score: number | null;
  feedback: string | null;
  graded_at: string | null;
  released_at: string | null;
  state: string;
};
type QueueItem = {
  assessment: Assessment;
  submission: Submission;
};
type Filter = "review" | "saved" | "released" | "all";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const API = `${BASE}/auth`;

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, credentials: "include" });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.message ?? `Request failed (${response.status}).`);
  }

  return data as T;
}

function reviewStatus(submission: Submission): Exclude<Filter, "all"> {
  if (submission.released_at) return "released";
  if (submission.graded_at || submission.state === "Graded") return "saved";
  return "review";
}

function projectLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const statusLabels = {
  review: "Needs review",
  saved: "Grade saved",
  released: "Grade released",
};

export default function TeacherApprovalsPage() {
  const [orgId, setOrgId] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState("");
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [assessmentId, setAssessmentId] = useState("");
  const [items, setItems] = useState<QueueItem[]>([]);
  const [filter, setFilter] = useState<Filter>("review");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [gradeError, setGradeError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [release, setRelease] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };

    void (async () => {
      try {
        const account = await request<{ memberships?: Membership[] }>(
          `${BASE}/auth/me`,
          options,
        );
        const membership = account.memberships?.find(
          (m) => m.organization_type === "institute" && m.role === "teacher",
        );

        if (!membership) throw new Error("No Institute Teacher membership found.");

        const result = await request<{ batches?: Batch[] }>(
          `${API}/institute-batches/${membership.organization_id}`,
          options,
        );

        if (controller.signal.aborted) return;

        const assignedBatches = result.batches ?? [];
        setOrgId(membership.organization_id);
        setBatches(assignedBatches);
        setBatchId(assignedBatches[0]?.id ?? "");
        if (!assignedBatches.length) setLoading(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : "Could not load batches.");
        setLoading(false);
      }
    })();

    return () => controller.abort();
  }, []);

  const assignmentsUrl =
    `${API}/institute-assignments/${orgId}/batches/${batchId}/assignments`;

  useEffect(() => {
    if (!orgId || !batchId) return;

    const controller = new AbortController();
    const options = { signal: controller.signal };

    setLoading(true);
    setLoadError("");
    setItems([]);

    void (async () => {
      try {
        const data = await request<{ assignments?: Assessment[] }>(
          assignmentsUrl,
          options,
        );
        const projects = (data.assignments ?? []).filter(
          (assessment) => assessment.submission_format === "url",
        );
        const groups = await Promise.all(
          projects.map(async (assessment) => {
            const data = await request<{ submissions?: Submission[] }>(
              `${assignmentsUrl}/${assessment.id}/submissions`,
              options,
            );

            return (data.submissions ?? [])
              .filter((submission) => submission.submission_id && submission.submitted_at)
              .map((submission) => ({ assessment, submission }));
          }),
        );

        if (controller.signal.aborted) return;

        setAssessments(projects);
        setItems(
          groups.flat().sort(
            (a, b) =>
              Date.parse(b.submission.submitted_at ?? "") -
              Date.parse(a.submission.submitted_at ?? ""),
          ),
        );
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : "Could not load submissions.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [assignmentsUrl, batchId, orgId, refresh]);

  function openGrade(submission: Submission) {
    setEditingId(submission.submission_id);
    setScore(submission.score == null ? "" : String(submission.score));
    setFeedback(submission.feedback ?? "");
    setRelease(false);
    setGradeError("");
  }

  async function saveGrade(event: FormEvent<HTMLFormElement>, item: QueueItem) {
    event.preventDefault();
    const { assessment, submission } = item;
    if (saving || !submission.submission_id) return;

    const value = Number(score);
    if (!score.trim() || !Number.isFinite(value) || value < 0 || value > assessment.maximum_score) {
      setGradeError(`Enter a score between 0 and ${assessment.maximum_score}.`);
      return;
    }

    setSaving(true);
    setGradeError("");

    try {
      await request(
        `${assignmentsUrl}/${assessment.id}/submissions/${submission.submission_id}/grade`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ score: value, feedback, release }),
        },
      );
      setEditingId(null);
      setLoading(true);
      setRefresh((value) => value + 1);
    } catch (error) {
      setGradeError(error instanceof Error ? error.message : "Could not save the grade.");
    } finally {
      setSaving(false);
    }
  }

  const visibleItems = items.filter(
    ({ assessment, submission }) =>
      (!assessmentId || assessment.id === assessmentId) &&
      (filter === "all" || reviewStatus(submission) === filter),
  );

  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Approvals</h1>
          <p>Review student project submissions and release grades.</p>
        </div>
        <div className={styles.headingActions}>
          <select
            className={styles.outlineButton}
            aria-label="Batch"
            value={batchId}
            disabled={saving || !batches.length}
            onChange={(event) => {
              setItems([]);
              setAssessments([]);
              setAssessmentId("");
              setEditingId(null);
              setGradeError("");
              setLoading(true);
              setBatchId(event.target.value);
            }}
          >
            {!batches.length && <option value="">No batches</option>}
            {batches.map((batch) => (
              <option key={batch.id} value={batch.id}>{batch.name}</option>
            ))}
          </select>

          <select
            className={styles.outlineButton}
            aria-label="Assessment"
            value={assessmentId}
            disabled={loading || saving}
            onChange={(event) => setAssessmentId(event.target.value)}
          >
            <option value="">All assessments</option>
            {assessments.map((assessment) => (
              <option key={assessment.id} value={assessment.id}>
                {assessment.title}
              </option>
            ))}
          </select>

          <select
            className={styles.outlineButton}
            aria-label="Review status"
            value={filter}
            disabled={saving}
            onChange={(event) => setFilter(event.target.value as Filter)}
          >
            <option value="review">Needs review</option>
            <option value="saved">Grade saved</option>
            <option value="released">Grade released</option>
            <option value="all">All statuses</option>
          </select>
        </div>
      </div>

      {loadError && <p role="alert" className={cc.errorBanner}>{loadError}</p>}
      {loading && <p role="status" className={cc.muted}>Loading approvals…</p>}
      {!loading && !loadError && !visibleItems.length && (
        <div className={cc.empty}>
          <p>{batches.length ? "No submissions match these filters." : "No assigned batches."}</p>
        </div>
      )}

      {!loading && !loadError && visibleItems.map((item) => {
        const { assessment, submission } = item;
        const status = reviewStatus(submission);
        const url = projectLink(submission.submission_url);

        return (
          <article
            key={`${assessment.id}-${submission.submission_id}`}
            style={{
              marginTop: 16,
              padding: 20,
              border: "1px solid #e3eaf4",
              borderRadius: 14,
              background: "#fff",
              color: "var(--ink, #101b32)",
            }}
          >
            <div className={cc.formRow}>
              <h3 style={{ margin: 0 }}>{submission.full_name}</h3>
              <span className={cc.muted}>{statusLabels[status]}</span>
            </div>
            <p className={cc.muted}>{assessment.title} · {submission.email}</p>
            {submission.score != null && (
              <p className={cc.muted}>Score {submission.score} / {assessment.maximum_score}</p>
            )}

            <div className={cc.formRow}>
              {url && (
                <a
                  className={styles.outlineButton}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open project ↗
                </a>
              )}
              {status !== "released" && editingId !== submission.submission_id && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={saving}
                  onClick={() => openGrade(submission)}
                >
                  {status === "saved" ? "Open saved grade" : "Grade submission"}
                </button>
              )}
            </div>

            {editingId === submission.submission_id && (
              <form
                className={cc.form}
                style={{ marginTop: 16 }}
                onSubmit={(event) => void saveGrade(event, item)}
              >
                <label>
                  Score out of {assessment.maximum_score}
                  <input
                    className={cc.input}
                    type="number"
                    min={0}
                    max={assessment.maximum_score}
                    step="any"
                    value={score}
                    onChange={(event) => setScore(event.target.value)}
                    required
                  />
                </label>
                <label>
                  Feedback
                  <textarea
                    className={cc.textarea}
                    rows={3}
                    value={feedback}
                    onChange={(event) => setFeedback(event.target.value)}
                  />
                </label>
                <label className={cc.formRow}>
                  <input
                    type="checkbox"
                    checked={release}
                    onChange={(event) => setRelease(event.target.checked)}
                  />
                  Release grade to student now
                </label>
                {gradeError && <p role="alert" className={cc.errorBanner}>{gradeError}</p>}
                <div className={cc.formRow}>
                  <button type="submit" className={styles.primaryButton} disabled={saving}>
                    {saving ? "Saving…" : release ? "Save and release" : "Save privately"}
                  </button>
                  <button
                    type="button"
                    className={styles.outlineButton}
                    disabled={saving}
                    onClick={() => setEditingId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}