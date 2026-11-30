"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const AUTH_API = `${API_BASE}/auth`;
const field = "block w-full rounded-lg border border-slate-300 p-2";
const button = "rounded-lg border px-3 py-2 disabled:opacity-50";

type Role = "admin" | "manager" | "employee";
type View = "manage" | "assessments" | "certificates";

type Company = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Resource = { id: string; title: string };

type QuestionDraft = {
  prompt: string;
  options: string[];
  correctOption: number;
};

type Assessment = {
  id: string;
  title: string;
  passing_percent: number;
  max_attempts: number;
  learning_status: string;
  attempts_used: number;
  best_score: number | null;
  passed: boolean;
};

type Attempt = {
  attempt_number: number;
  score_percent: number;
  passing_percent: number;
  passed: boolean;
};

type Quiz = {
  assessment: {
    id: string;
    title: string;
    passing_percent: number;
    max_attempts: number;
  };
  questions: { id: string; prompt: string; options: string[] }[];
  attempts: Attempt[];
};

type Certificate = {
  id: string;
  employee_name: string;
  certificate_title: string;
  issued_at: string;
  score_percent: number;
};

function newQuestion(): QuestionDraft {
  return { prompt: "", options: ["", "", "", ""], correctOption: 1 };
}

async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    cache: "no-store",
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.message ?? `Request failed (${response.status})`);
  }

  return data as T;
}

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Could not complete the request.";
}

function escapeXml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function downloadCertificate(certificate: Certificate, companyName: string) {
  const name = escapeXml(certificate.employee_name);
  const title = escapeXml(certificate.certificate_title);
  const company = escapeXml(companyName);
  const date = escapeXml(new Date(certificate.issued_at).toLocaleDateString());
  const id = escapeXml(certificate.id);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700">
    <rect width="1000" height="700" fill="#f8fbff"/>
    <rect x="28" y="28" width="944" height="644" rx="20" fill="none" stroke="#17365d" stroke-width="4"/>
    <g text-anchor="middle" font-family="Arial, sans-serif" fill="#17365d">
      <text x="500" y="120" font-size="26">${company} · Bellora LMS</text>
      <text x="500" y="205" font-size="46" font-weight="bold">Certificate of Completion</text>
      <text x="500" y="272" font-size="20">This certificate is awarded to</text>
      <text x="500" y="345" font-size="40" font-weight="bold">${name}</text>
      <text x="500" y="407" font-size="20">for completing the assigned learning and passing</text>
      <text x="500" y="465" font-size="28">${title}</text>
      <text x="500" y="545" font-size="20">Score: ${certificate.score_percent}% · Issued: ${date}</text>
      <text x="500" y="610" font-size="15">Certificate ID: ${id}</text>
    </g>
  </svg>`;

  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `bellora-certificate-${certificate.id}.svg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CompanyAssessments({ company, view }: { company: Company; view: View }) {
  const companyId = encodeURIComponent(company.organization_id);
  const base = `${AUTH_API}/learning-assignments/${companyId}`;

  const [resources, setResources] = useState<Resource[]>([]);
  const [resourceId, setResourceId] = useState("");
  const [title, setTitle] = useState("");
  const [passingPercent, setPassingPercent] = useState(70);
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [questions, setQuestions] = useState<QuestionDraft[]>([newQuestion()]);

  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };

    async function load() {
      if (view === "manage") {
        const items: Resource[] = [];

        for (let page = 1; ; page++) {
          const params = new URLSearchParams({
            organizationId: company.organization_id,
            page: String(page),
            limit: "48",
          });

          const data = await api<{ resources: Resource[]; totalPages: number }>(
            `${AUTH_API}/contributions/library?${params}`,
            options,
          );
          items.push(...data.resources);
          if (page >= data.totalPages) break;
        }

        if (!controller.signal.aborted) setResources(items);
      } else if (view === "assessments") {
        const items: Assessment[] = [];

        for (let page = 1; ; page++) {
          const data = await api<{ assessments: Assessment[]; hasMore: boolean }>(
            `${base}/assessments/mine?page=${page}`,
            options,
          );
          items.push(...data.assessments);
          if (!data.hasMore) break;
        }

        if (!controller.signal.aborted) setAssessments(items);
      } else {
        const data = await api<{ certificates: Certificate[] }>(
          `${base}/certificates/mine`,
          options,
        );
        if (!controller.signal.aborted) setCertificates(data.certificates);
      }
    }

    void load().catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(errorText(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [base, company.organization_id, view]);

  function updateQuestion(index: number, update: Partial<QuestionDraft>) {
    setQuestions((current) =>
      current.map((question, i) => i === index ? { ...question, ...update } : question),
    );
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setActionError("");
    setNotice("");

    try {
      const result = await api<{ message: string }>(
        `${base}/assessments`,
        post({ contributionId: resourceId, title, passingPercent, maxAttempts, questions }),
      );
      setNotice(result.message);
      setTitle("");
      setResourceId("");
      setQuestions([newQuestion()]);
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function openQuiz(id: string) {
    if (busy) return;

    setBusy(true);
    setActionError("");
    setNotice("");
    setQuiz(null);
    setAnswers({});

    try {
      setQuiz(await api<Quiz>(`${base}/assessments/${encodeURIComponent(id)}`));
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitQuiz(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !quiz) return;

    setBusy(true);
    setActionError("");
    setNotice("");

    try {
      const result = await api<{
        attempt: Attempt;
        attemptsRemaining: number;
        certificateId: string | null;
      }>(
        `${base}/assessments/${encodeURIComponent(quiz.assessment.id)}/attempts`,
        post({
          answers: quiz.questions.map((question) => ({
            questionId: question.id,
            option: answers[question.id],
          })),
        }),
      );

      const attempt = result.attempt;
      setQuiz({ ...quiz, attempts: [attempt, ...quiz.attempts] });
      setAnswers({});

      setAssessments((current) => current.map((item) =>
        item.id === quiz.assessment.id
          ? {
              ...item,
              attempts_used: attempt.attempt_number,
              best_score: Math.max(item.best_score ?? 0, attempt.score_percent),
              passed: attempt.passed,
            }
          : item,
      ));

      setNotice(
        attempt.passed
          ? `Passed with ${attempt.score_percent}%. Your certificate is ready under Certificates.`
          : `Score: ${attempt.score_percent}%. Attempts remaining: ${result.attemptsRemaining}.`,
      );
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p role="status">Loading…</p>;
  if (loadError) return <p role="alert">{loadError}</p>;

  const quizClosed = quiz && (
    quiz.attempts.some((attempt) => attempt.passed) ||
    quiz.attempts.length >= quiz.assessment.max_attempts
  );

  return (
    <section className="space-y-4 rounded-xl border p-4">
      {notice && <p role="status">{notice}</p>}
      {actionError && <p role="alert" className="text-red-700">{actionError}</p>}

      {view === "manage" && (
        <form onSubmit={publish}>
          <h3 className="font-semibold">Publish an assessment</h3>
          <fieldset disabled={busy} className="space-y-3">
            <label className="block">
              Published resource
              <select className={field} required value={resourceId}
                onChange={(event) => setResourceId(event.target.value)}>
                <option value="">Select a resource</option>
                {resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>{resource.title}</option>
                ))}
              </select>
            </label>

            <label className="block">
              Assessment title
              <input className={field} required maxLength={160} value={title}
                onChange={(event) => setTitle(event.target.value)} />
            </label>

            <label className="block">
              Passing score (%)
              <input className={field} type="number" required min={1} max={100}
                value={passingPercent}
                onChange={(event) => setPassingPercent(event.target.valueAsNumber || 0)} />
            </label>

            <label className="block">
              Maximum attempts
              <input className={field} type="number" required min={1} max={10}
                value={maxAttempts}
                onChange={(event) => setMaxAttempts(event.target.valueAsNumber || 0)} />
            </label>

            {questions.map((question, index) => (
              <fieldset key={index} className="space-y-2 rounded-lg border p-3">
                <legend>Question {index + 1}</legend>

                <label className="block">
                  Question text
                  <input className={field} required maxLength={1000} value={question.prompt}
                    onChange={(event) => updateQuestion(index, { prompt: event.target.value })} />
                </label>

                {question.options.map((option, optionIndex) => (
                  <label key={optionIndex} className="block">
                    Option {optionIndex + 1}
                    <input className={field} required maxLength={500} value={option}
                      onChange={(event) => updateQuestion(index, {
                        options: question.options.map((value, i) =>
                          i === optionIndex ? event.target.value : value,
                        ),
                      })} />
                  </label>
                ))}

                <label className="block">
                  Correct option
                  <select className={field} value={question.correctOption}
                    onChange={(event) => updateQuestion(index, {
                      correctOption: Number(event.target.value),
                    })}>
                    {question.options.map((_, i) => (
                      <option key={i} value={i + 1}>Option {i + 1}</option>
                    ))}
                  </select>
                </label>

                {questions.length > 1 && (
                  <button type="button" className={button}
                    onClick={() => setQuestions((current) => current.filter((_, i) => i !== index))}>
                    Remove question
                  </button>
                )}
              </fieldset>
            ))}

            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={questions.length >= 50}
                onClick={() => setQuestions((current) => [...current, newQuestion()])}>
                Add question
              </button>
              <button type="submit" className={button} disabled={!resourceId || busy}>
                {busy ? "Publishing…" : "Publish assessment"}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {view === "assessments" && (
        <>
          {assessments.length === 0 && (
            <div className="space-y-2 rounded-lg border p-3">
              <p>No assessments assigned yet.</p>
              <p className="text-sm text-slate-600">
                Learning assignments appear in My learning. Assessments are listed here only when a quiz has been published for an assigned resource.
              </p>
              <Link
                href="/company/employee/my-learning"
                className="inline-block text-sm font-semibold text-blue-700 underline"
              >
                View My learning
              </Link>
            </div>
          )}

          {assessments.map((item) => (
            <article key={item.id} className="space-y-2 rounded-lg border p-3">
              <h3 className="font-semibold">{item.title}</h3>
              <p>Passing score: {item.passing_percent}% · Attempts: {item.attempts_used}/{item.max_attempts}</p>
              {item.best_score !== null && <p>Best score: {item.best_score}%</p>}
              {item.passed && <p>Passed</p>}
              {item.learning_status !== "completed" ? (
                <p>Complete the resource in My learning to unlock this assessment.</p>
              ) : (
                <button type="button" className={button} disabled={busy}
                  onClick={() => void openQuiz(item.id)}>
                  {item.passed || item.attempts_used >= item.max_attempts
                    ? "View results"
                    : "Open assessment"}
                </button>
              )}
            </article>
          ))}

          {quiz && (
            <form key={quiz.assessment.id} className="space-y-3 rounded-lg border p-3" onSubmit={submitQuiz}>
              <h3 className="font-semibold">{quiz.assessment.title}</h3>

              {quiz.attempts.map((attempt) => (
                <p key={attempt.attempt_number}>
                  Attempt {attempt.attempt_number}: {attempt.score_percent}% ·{" "}
                  {attempt.passed ? "Passed" : "Not passed"}
                </p>
              ))}

              {!quizClosed && (
                <fieldset disabled={busy} className="space-y-3">
                  {quiz.questions.map((question, index) => (
                    <fieldset key={question.id} className="space-y-1 rounded-lg border p-3">
                      <legend>{index + 1}. {question.prompt}</legend>

                      {question.options.map((option, i) => (
                        <label key={i} className="block">
                          <input type="radio" name={question.id} required
                            checked={answers[question.id] === i + 1}
                            onChange={() => setAnswers((current) => ({
                              ...current,
                              [question.id]: i + 1,
                            }))} />
                          {" "}{option}
                        </label>
                      ))}
                    </fieldset>
                  ))}

                  <button type="submit" className={button} disabled={busy}>
                    {busy ? "Submitting…" : "Submit answers"}
                  </button>
                </fieldset>
              )}
            </form>
          )}
        </>
      )}

      {view === "certificates" && (
        <>
          {certificates.length === 0 && <p>No certificates earned yet.</p>}

          {certificates.map((certificate) => (
            <article key={certificate.id} className="space-y-2 rounded-lg border p-3">
              <h3 className="font-semibold">{certificate.certificate_title}</h3>
              <p>Score: {certificate.score_percent}% · Issued {new Date(certificate.issued_at).toLocaleDateString()}</p>
              <button type="button" className={button}
                onClick={() => downloadCertificate(certificate, company.organization_name)}>
                Download certificate (SVG)
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}

export default function LearningAssessments({ role, view }: { role: Role; view: View }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const requiredRole = role === "admin" ? "company_admin" : role;

    void api<{ memberships: Company[] }>(`${AUTH_API}/me`, {
      signal: controller.signal,
    }).then((data) => {
      if (controller.signal.aborted) return;

      const matching = data.memberships.filter((membership) =>
        membership.organization_type === "company" && membership.role === requiredRole,
      );

      setCompanies(matching);
      setCompanyId(matching[0]?.organization_id ?? "");
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(errorText(failure));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [role]);

  if (loading) return <p role="status">Loading your companies…</p>;
  if (error) return <p role="alert">{error}</p>;

  const company = companies.find((item) => item.organization_id === companyId);
  if (!company) return <p>No active company membership for this role.</p>;

  return (
    <div className="space-y-3">
      <label className="block">
        Company
        <select className={field} value={companyId}
          onChange={(event) => setCompanyId(event.target.value)}>
          {companies.map((item) => (
            <option key={item.organization_id} value={item.organization_id}>
              {item.organization_name}
            </option>
          ))}
        </select>
      </label>

      <CompanyAssessments key={`${companyId}:${view}`} company={company} view={view} />
    </div>
  );
}