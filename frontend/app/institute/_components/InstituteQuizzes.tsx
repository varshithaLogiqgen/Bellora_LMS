"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Option = {
  id: string;
  text: string;
  isCorrect: boolean;
};

type Question = {
  id: string;
  prompt: string;
  position: number;
  options: Option[];
};

type Quiz = {
  id: string;
  title: string;
  instructions: string;
  passing_score: number;
  attempt_limit: number;
  status: "draft" | "published";
  has_attempts: boolean;
  questions: Question[];
};

type QuestionDraft = {
  prompt: string;
  options: string[];
  correctOptionIndex: number;
};

type QuizDraft = {
  title: string;
  instructions: string;
  passingScore: string;
  attemptLimit: string;
  questions: QuestionDraft[];
};

type AttemptResult = {
  student_membership_id: string;
  full_name: string;
  email: string;
  attempt_id: string | null;
  attempt_number: number | null;
  score: number | null;
  passed: boolean | null;
  submitted_at: string | null;
  answers: {
    prompt: string;
    selected_option: string;
    correct_option: string;
    correct: boolean;
  }[];
};

const emptyDraft: QuizDraft = {
  title: "",
  instructions: "",
  passingScore: "70",
  attemptLimit: "1",
  questions: [],
};

async function request<T>(path: string, options: RequestInit = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}

function questionDraft(question: Question): QuestionDraft {
  return {
    prompt: question.prompt,
    options: question.options.map((option) => option.text),
    correctOptionIndex: Math.max(0, question.options.findIndex((option) => option.isCorrect)),
  };
}

export default function InstituteQuizzes({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const base = `/institute-quizzes/${organizationId}/batches/${batchId}/quizzes`;
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [draft, setDraft] = useState<QuizDraft>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [results, setResults] = useState<Record<string, AttemptResult[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const data = await request<{ quizzes: Quiz[] }>(base);
    setQuizzes(data.quizzes);
  }, [base]);

  useEffect(() => {
    let active = true;
    request<{ quizzes: Quiz[] }>(base)
      .then((data) => {
        if (active) setQuizzes(data.quizzes);
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load quizzes");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [base]);

  function editQuiz(quiz: Quiz) {
    setEditingId(quiz.id);
    setDraft({
      title: quiz.title,
      instructions: quiz.instructions,
      passingScore: String(quiz.passing_score),
      attemptLimit: String(quiz.attempt_limit),
      questions: quiz.questions.map(questionDraft),
    });
  }

  function updateQuestion(index: number, patch: Partial<QuestionDraft>) {
    setDraft((current) => ({
      ...current,
      questions: current.questions.map((question, questionIndex) =>
        questionIndex === index ? { ...question, ...patch } : question,
      ),
    }));
  }

  function updateOption(questionIndex: number, optionIndex: number, value: string) {
    const question = draft.questions[questionIndex];
    updateQuestion(questionIndex, {
      options: question.options.map((option, index) => index === optionIndex ? value : option),
    });
  }

  async function saveQuiz(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const locked = Boolean(editingId && quizzes.find((quiz) => quiz.id === editingId)?.has_attempts);
      const body = locked
        ? { title: draft.title, instructions: draft.instructions }
        : {
            title: draft.title,
            instructions: draft.instructions,
            passingScore: Number(draft.passingScore),
            attemptLimit: Number(draft.attemptLimit),
            questions: draft.questions,
          };
      await request(editingId ? `${base}/${editingId}` : base, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setMessage(editingId ? "Quiz updated." : "Quiz draft created.");
      setEditingId("");
      setDraft(emptyDraft);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save quiz");
    } finally {
      setBusy(false);
    }
  }

  async function publish(quiz: Quiz) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(`${base}/${quiz.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published" }),
      });
      setMessage("Quiz published.");
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not publish quiz");
    } finally {
      setBusy(false);
    }
  }

  async function loadResults(quiz: Quiz) {
    setError("");
    try {
      const data = await request<{ attempts: AttemptResult[] }>(`${base}/${quiz.id}/results`);
      setResults((current) => ({ ...current, [quiz.id]: data.attempts }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load quiz results");
    }
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 disabled:bg-slate-100";

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h4 className="text-lg font-semibold">Quizzes and results</h4>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">{message}</p>}

      <form onSubmit={saveQuiz} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4">
        <h5 className="font-semibold">{editingId ? "Edit quiz" : "Create quiz draft"}</h5>
        <label className="text-sm font-semibold">Quiz title
          <input value={draft.title} maxLength={200} disabled={busy} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-semibold">Instructions (optional)
          <textarea value={draft.instructions} maxLength={5000} rows={2} disabled={busy} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} className={inputClass} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Passing score (%)
            <input type="number" min="1" max="100" step="0.01" value={draft.passingScore} required disabled={busy || Boolean(editingId && quizzes.find((quiz) => quiz.id === editingId)?.has_attempts)} onChange={(event) => setDraft({ ...draft, passingScore: event.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-semibold">Attempt limit
            <input type="number" min="1" max="50" step="1" value={draft.attemptLimit} required disabled={busy || Boolean(editingId && quizzes.find((quiz) => quiz.id === editingId)?.has_attempts)} onChange={(event) => setDraft({ ...draft, attemptLimit: event.target.value })} className={inputClass} />
          </label>
        </div>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h6 className="font-semibold">Multiple-choice questions</h6>
            <button type="button" disabled={busy || Boolean(editingId && quizzes.find((quiz) => quiz.id === editingId)?.has_attempts) || draft.questions.length >= 100} onClick={() => setDraft((current) => ({ ...current, questions: [...current.questions, { prompt: "", options: ["", ""], correctOptionIndex: 0 }] }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">
              Add question
            </button>
          </div>
          {draft.questions.map((question, questionIndex) => (
            <fieldset key={questionIndex} disabled={busy || Boolean(editingId && quizzes.find((quiz) => quiz.id === editingId)?.has_attempts)} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <legend className="px-1 text-sm font-semibold">Question {questionIndex + 1}</legend>
              <label className="text-sm font-semibold">Question
                <textarea value={question.prompt} maxLength={2000} rows={2} onChange={(event) => updateQuestion(questionIndex, { prompt: event.target.value })} className={inputClass} />
              </label>
              <p className="text-sm text-slate-600">Choose the one correct option.</p>
              {question.options.map((option, optionIndex) => (
                <div key={optionIndex} className="flex items-center gap-2">
                  <input type="radio" name={`correct-${editingId || "new"}-${questionIndex}`} aria-label={`Correct option ${optionIndex + 1} for question ${questionIndex + 1}`} checked={question.correctOptionIndex === optionIndex} onChange={() => updateQuestion(questionIndex, { correctOptionIndex: optionIndex })} />
                  <input aria-label={`Option ${optionIndex + 1} for question ${questionIndex + 1}`} value={option} maxLength={500} onChange={(event) => updateOption(questionIndex, optionIndex, event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-2 text-slate-900" />
                  {question.options.length > 2 && <button type="button" aria-label={`Remove option ${optionIndex + 1} from question ${questionIndex + 1}`} onClick={() => updateQuestion(questionIndex, { options: question.options.filter((_, index) => index !== optionIndex), correctOptionIndex: question.correctOptionIndex > optionIndex ? question.correctOptionIndex - 1 : question.correctOptionIndex === optionIndex ? 0 : question.correctOptionIndex })} className="rounded-lg border border-slate-300 px-2 py-1">Remove</button>}
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                {question.options.length < 6 && <button type="button" onClick={() => updateQuestion(questionIndex, { options: [...question.options, ""] })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Add option</button>}
                <button type="button" onClick={() => setDraft((current) => ({ ...current, questions: current.questions.filter((_, index) => index !== questionIndex) }))} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700">Remove question</button>
              </div>
            </fieldset>
          ))}
          {!draft.questions.length && <p className="text-sm text-slate-600">Add questions before publishing. Drafts may be incomplete.</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="rounded-xl bg-sky-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
            {busy ? "Saving..." : editingId ? "Save changes" : "Save draft"}
          </button>
          {editingId && <button type="button" disabled={busy} onClick={() => { setEditingId(""); setDraft(emptyDraft); }} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold">Cancel</button>}
        </div>
      </form>

      <div className="mt-5 grid gap-3">
        {loading ? <p>Loading quizzes...</p> : quizzes.length === 0 ? <p className="text-sm text-slate-600">No quizzes yet.</p> : quizzes.map((quiz) => (
          <article key={quiz.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h5 className="font-semibold">{quiz.title || "Untitled draft"}</h5>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{quiz.instructions || "No instructions."}</p>
                <p className="mt-2 text-sm text-slate-600">{quiz.questions.length} questions · Pass: {quiz.passing_score}% · Attempts: {quiz.attempt_limit}</p>
                {quiz.has_attempts && <p className="mt-1 text-xs font-semibold text-amber-800">Question key and scoring settings locked after first attempt.</p>}
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{quiz.status}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => editQuiz(quiz)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Edit</button>
              {quiz.status === "draft" && <button type="button" disabled={busy} onClick={() => void publish(quiz)} className="rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white">Publish</button>}
              <button type="button" onClick={() => void loadResults(quiz)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">View Student results</button>
            </div>
            {results[quiz.id] && (
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4">
                {results[quiz.id].map((attempt, index) => (
                  <article key={`${attempt.student_membership_id}:${attempt.attempt_id ?? index}`} className="rounded-lg bg-slate-50 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><h6 className="font-semibold">{attempt.full_name}</h6><p className="text-sm text-slate-600">{attempt.email}</p></div>
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold">
                        {!attempt.attempt_id ? "Not attempted" : attempt.passed ? "Passed" : "Failed"}
                      </span>
                    </div>
                    {attempt.attempt_id && (
                      <>
                        <p className="mt-2 text-sm">Attempt {attempt.attempt_number}: {attempt.score}% · {new Date(attempt.submitted_at!).toLocaleString()}</p>
                        <div className="mt-2 grid gap-2">
                          {attempt.answers.map((answer, answerIndex) => (
                            <p key={answerIndex} className="text-sm text-slate-700">
                              {answer.correct ? "Correct" : "Incorrect"}: {answer.prompt}<br />
                              Answer: {answer.selected_option}{!answer.correct && ` · Correct: ${answer.correct_option}`}
                            </p>
                          ))}
                        </div>
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
