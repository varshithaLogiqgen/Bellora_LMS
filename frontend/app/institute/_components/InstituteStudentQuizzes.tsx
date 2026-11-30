"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Option = {
  id: string;
  text: string;
};

type Question = {
  id: string;
  prompt: string;
  position: number;
  options: Option[];
};

type Attempt = {
  id: string;
  attempt_number: number;
  score: number;
  passed: boolean;
  submitted_at: string;
};

type Quiz = {
  id: string;
  title: string;
  instructions: string;
  passing_score: number;
  attempt_limit: number;
  status: "published";
  questions: Question[];
  attempts: Attempt[];
  attempts_taken: number;
  student_passed: boolean;
};

async function loadQuizzes(path: string) {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Could not load quizzes");
  return (data as { quizzes: Quiz[] }).quizzes;
}

export default function InstituteStudentQuizzes({
  organizationId,
  batchId,
}: {
  organizationId: string;
  batchId: string;
}) {
  const endpoint =
    `/institute-quizzes/${organizationId}/batches/${batchId}/quizzes`;
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [answers, setAnswers] = useState<Record<string, Record<string, string>>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pendingRequestKeys = useRef<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const items = await loadQuizzes(endpoint);
    setQuizzes(items);
    setAnswers((current) => {
      const next = { ...current };
      for (const quiz of items) {
        const selected = { ...next[quiz.id] };
        for (const question of quiz.questions) {
          if (!selected[question.id]) selected[question.id] = "";
        }
        next[quiz.id] = selected;
      }
      return next;
    });
  }, [endpoint]);

  useEffect(() => {
    let active = true;
    loadQuizzes(endpoint)
      .then((items) => {
        if (active) {
          setQuizzes(items);
          setAnswers((current) => {
            const next = { ...current };
            for (const quiz of items) {
              const selected = { ...next[quiz.id] };
              for (const question of quiz.questions) {
                if (!selected[question.id]) selected[question.id] = "";
              }
              next[quiz.id] = selected;
            }
            return next;
          });
        }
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
  }, [endpoint]);

  async function submit(event: FormEvent<HTMLFormElement>, quiz: Quiz) {
    event.preventDefault();
    if (busyId) return;
    setBusyId(quiz.id);
    setError("");
    setMessage("");
    const storageKey = `institute-quiz-attempt:${organizationId}:${batchId}:${quiz.id}`;
    const requestKey = pendingRequestKeys.current[quiz.id] ??
      window.localStorage.getItem(storageKey) ??
      window.crypto.randomUUID();
    pendingRequestKeys.current[quiz.id] = requestKey;
    window.localStorage.setItem(storageKey, requestKey);
    try {
      const response = await fetch(`${API}${endpoint}/${quiz.id}/attempts`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestKey,
          answers: quiz.questions.map((question) => ({
            questionId: question.id,
            optionId: answers[quiz.id]?.[question.id] ?? "",
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not submit quiz");
      delete pendingRequestKeys.current[quiz.id];
      window.localStorage.removeItem(storageKey);
      setMessage(`Attempt submitted. Score: ${Number(data.attempt.score)}% — ${data.attempt.passed ? "Passed" : "Not passed"}.`);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not submit quiz");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h3 className="text-lg font-semibold">Quizzes</h3>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">{message}</p>}
      {loading ? <p className="mt-3">Loading quizzes...</p> : quizzes.length === 0 ? <p className="mt-3 text-slate-600">No published quizzes yet.</p> : (
        <div className="mt-4 grid gap-4">
          {quizzes.map((quiz) => {
            const attemptsRemaining = quiz.student_passed
              ? 0
              : Math.max(0, quiz.attempt_limit - Number(quiz.attempts_taken));
            const canAttempt = !quiz.student_passed && attemptsRemaining > 0;
            const allAnswered = quiz.questions.every((question) => Boolean(answers[quiz.id]?.[question.id]));
            return (
              <article key={quiz.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h4 className="font-semibold">{quiz.title}</h4>
                    {quiz.instructions && <p className="mt-2 whitespace-pre-wrap text-slate-700">{quiz.instructions}</p>}
                    <p className="mt-2 text-sm text-slate-600">Passing score: {quiz.passing_score}% · Attempts remaining: {attemptsRemaining} of {quiz.attempt_limit}</p>
                  </div>
                  {quiz.student_passed && <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">Passed</span>}
                </div>
                <div className="mt-3 grid gap-2">
                  {quiz.attempts.map((attempt) => (
                    <p key={attempt.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                      Attempt {attempt.attempt_number}: {Number(attempt.score)}% · {attempt.passed ? "Passed" : "Not passed"} · {new Date(attempt.submitted_at).toLocaleString()}
                    </p>
                  ))}
                </div>
                {canAttempt ? (
                  <form onSubmit={(event) => void submit(event, quiz)} className="mt-4 grid gap-4">
                    {quiz.questions.map((question, index) => (
                      <fieldset key={question.id} className="rounded-lg border border-slate-200 p-3">
                        <legend className="px-1 font-semibold">{index + 1}. {question.prompt}</legend>
                        <div className="mt-2 grid gap-2">
                          {question.options.map((option) => (
                            <label key={option.id} className="flex items-start gap-2 rounded-lg p-2 hover:bg-slate-50">
                              <input
                                type="radio"
                                name={`${quiz.id}-${question.id}`}
                                value={option.id}
                                checked={answers[quiz.id]?.[question.id] === option.id}
                                onChange={() => setAnswers((current) => ({
                                  ...current,
                                  [quiz.id]: { ...current[quiz.id], [question.id]: option.id },
                                }))}
                              />
                              <span>{option.text}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                    <button type="submit" disabled={!allAnswered || busyId === quiz.id} className="justify-self-start rounded-xl bg-sky-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                      {busyId === quiz.id ? "Submitting..." : "Submit quiz"}
                    </button>
                  </form>
                ) : (
                  <p className="mt-3 text-sm text-slate-600">
                    {quiz.student_passed ? "You passed this quiz; no more attempts are available." : "You have used all available attempts."}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
