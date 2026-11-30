"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../../../../../_lib/api";

const API = `${API_BASE}/auth/institute-interview-prep`;

type RoomState =
  | "loading"
  | "ai_speaking"
  | "your_turn"
  | "listening"
  | "saving"
  | "done"
  | "error";

type VoiceQuestion = { id: string; position: number; question_text: string };

interface VoiceInterviewRoomProps {
  orgId: string;
  sessionId: string;
  topic: string;
  questionCount: number;
  onSwitchToText: () => void;
  onComplete: () => void;
}

const STATE_CFG: Record<RoomState, { label: string; dot: string; pulse: boolean }> = {
  loading:     { label: "Preparing your interview…",              dot: "#64748b", pulse: true },
  ai_speaking: { label: "Interviewer speaking",                   dot: "#7c3aed", pulse: true },
  your_turn:   { label: "Your turn — speak when ready",          dot: "#059669", pulse: false },
  listening:   { label: "Listening…",                             dot: "#0284c7", pulse: true },
  saving:      { label: "Saving answer…",                         dot: "#64748b", pulse: true },
  done:        { label: "Interview complete",                     dot: "#059669", pulse: false },
  error:       { label: "Something went wrong",                   dot: "#dc2626", pulse: false },
};

const TRANSITIONS = ["Thank you.", "Got it.", "Okay.", "Great.", "Noted."];

function randomTransition() {
  return TRANSITIONS[Math.floor(Math.random() * TRANSITIONS.length)];
}

export default function VoiceInterviewRoom({
  orgId,
  sessionId,
  topic,
  questionCount,
  onSwitchToText,
  onComplete,
}: VoiceInterviewRoomProps) {
  const [roomState, setRoomState] = useState<RoomState>("loading");
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [questions, setQuestions] = useState<VoiceQuestion[]>([]);
  const [caption, setCaption] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [showCaption, setShowCaption] = useState(true);

  const isMountedRef = useRef(true);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const transcriptRef = useRef("");
  const questionsRef = useRef<VoiceQuestion[]>([]);
  const currentQIndexRef = useRef(0);

  // Keep refs in sync
  useEffect(() => { questionsRef.current = questions; }, [questions]);
  useEffect(() => { currentQIndexRef.current = currentQIndex; }, [currentQIndex]);

  // Check browser support
  const SR =
    typeof window !== "undefined"
      ? window.SpeechRecognition ??
        (window as Window & { webkitSpeechRecognition?: typeof SpeechRecognition }).webkitSpeechRecognition
      : undefined;
  const supported = !!SR && typeof window !== "undefined" && !!window.speechSynthesis;

  const speak = useCallback((text: string): Promise<void> => {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !window.speechSynthesis) { resolve(); return; }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      utterance.pitch = 1.0;
      utterance.lang = "en-US";
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      window.speechSynthesis.speak(utterance);
    });
  }, []);

  const stopRecognition = useCallback(() => {
    try { recognitionRef.current?.stop(); } catch {}
    recognitionRef.current = null;
  }, []);

  const startRecognition = useCallback(() => {
    if (!SR) return;
    stopRecognition();

    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (isMountedRef.current) setRoomState("listening");
    };

    rec.onresult = (e: SpeechRecognitionEvent) => {
      let final = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const chunk = e.results[i][0]?.transcript ?? "";
        if (e.results[i].isFinal) final += chunk + " ";
        else interim += chunk;
      }
      transcriptRef.current = final.trim();
      setCaption((final + interim).trim());
    };

    // Chrome stops recognition after ~60s silence — restart if still in listening/your_turn
    rec.onend = () => {
      if (isMountedRef.current && recognitionRef.current === rec) {
        recognitionRef.current = null;
        // Only auto-restart if still awaiting student input
        setRoomState((s) => {
          if (s === "listening" || s === "your_turn") {
            setTimeout(() => {
              if (isMountedRef.current) startRecognition();
            }, 200);
          }
          return s;
        });
      }
    };

    try {
      rec.start();
      recognitionRef.current = rec;
    } catch {}
  }, [SR, stopRecognition]);

  // ── Main interview flow ──────────────────────────────────────────────────────

  useEffect(() => {
    isMountedRef.current = true;

    if (!supported) {
      setErrorMsg(
        "Voice interviews require Chrome or Edge. Your browser doesn't support speech recognition. " +
        "Please switch to typing or open this page in Chrome."
      );
      setRoomState("error");
      return;
    }

    async function runInterview() {
      try {
        const res = await fetch(`${API}/${orgId}/sessions/${sessionId}/voice-session`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
        });

        if (!res.ok) {
          const body = await res.json().catch(() => ({ message: "Could not prepare questions" })) as { message?: string };
          throw new Error(body.message ?? "Could not prepare questions");
        }

        const data = await res.json() as { success: boolean; questions: VoiceQuestion[] };
        if (!isMountedRef.current) return;

        setQuestions(data.questions);
        questionsRef.current = data.questions;

        setRoomState("ai_speaking");
        const greeting =
          `Hello! I'll be your interviewer today. We have ${questionCount} question${questionCount === 1 ? "" : "s"} on ${topic}. ` +
          `Speak your answer, then tap "Done answering" to move on. Let's begin. ` +
          data.questions[0].question_text;

        await speak(greeting);
        if (!isMountedRef.current) return;

        setCurrentQIndex(0);
        currentQIndexRef.current = 0;
        setCaption("");
        transcriptRef.current = "";
        setRoomState("your_turn");
        startRecognition();
      } catch (err) {
        if (isMountedRef.current) {
          setErrorMsg(err instanceof Error ? err.message : "Could not start voice interview");
          setRoomState("error");
        }
      }
    }

    void runInterview();

    return () => {
      isMountedRef.current = false;
      window.speechSynthesis?.cancel();
      stopRecognition();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Actions ──────────────────────────────────────────────────────────────────

  async function saveAndAdvance(transcript: string) {
    stopRecognition();

    const qs = questionsRef.current;
    const idx = currentQIndexRef.current;
    const question = qs[idx];

    setRoomState("saving");

    if (question) {
      await fetch(`${API}/${orgId}/sessions/${sessionId}/voice-answer`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: question.id,
          answerText: transcript || "[No response recorded]",
        }),
      }).catch(() => {});
    }

    const nextIdx = idx + 1;

    if (nextIdx >= qs.length) {
      // Last question done
      setRoomState("ai_speaking");
      await speak("Thank you. That completes your interview. Generating your feedback report now.");
      await fetch(`${API}/${orgId}/sessions/${sessionId}/voice-complete`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      }).catch(() => {});
      if (isMountedRef.current) {
        setRoomState("done");
        onComplete();
      }
    } else {
      const nextQ = qs[nextIdx];
      setCurrentQIndex(nextIdx);
      currentQIndexRef.current = nextIdx;
      setCaption("");
      transcriptRef.current = "";
      setRoomState("ai_speaking");

      const transition = `${randomTransition()} Question ${nextIdx + 1}. ${nextQ.question_text}`;
      await speak(transition);
      if (isMountedRef.current) {
        setRoomState("your_turn");
        startRecognition();
      }
    }
  }

  function handleDoneAnswering() {
    if (roomState !== "your_turn" && roomState !== "listening") return;
    const transcript = transcriptRef.current.trim();
    void saveAndAdvance(transcript);
  }

  async function handleRepeat() {
    const q = questionsRef.current[currentQIndexRef.current];
    if (!q) return;
    stopRecognition();
    window.speechSynthesis?.cancel();
    setRoomState("ai_speaking");
    await speak(q.question_text);
    if (isMountedRef.current) {
      setCaption("");
      transcriptRef.current = "";
      setRoomState("your_turn");
      startRecognition();
    }
  }

  async function handleEndInterview() {
    if (!window.confirm("End the interview now? All answered questions will be saved.")) return;
    window.speechSynthesis?.cancel();
    stopRecognition();
    await fetch(`${API}/${orgId}/sessions/${sessionId}/voice-complete`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    }).catch(() => {});
    onComplete();
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  const cfg = STATE_CFG[roomState];
  const q = questions[currentQIndex];
  const isActive = roomState === "your_turn" || roomState === "listening";
  const isBusy = roomState === "loading" || roomState === "saving";

  return (
    <div
      style={{
        background: "#0f172a",
        borderRadius: 16,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        minHeight: 520,
        fontFamily: "inherit",
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "14px 20px",
          borderBottom: "1px solid rgba(255,255,255,0.07)",
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: "#94a3b8" }}>
          Voice Interview — {topic}
        </span>
        {questions.length > 0 && (
          <span style={{ fontSize: 12, color: "#475569" }}>
            Q {currentQIndex + 1} / {questions.length}
          </span>
        )}
      </div>

      {/* Main area */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "36px 24px",
          gap: 28,
          textAlign: "center",
        }}
      >
        {/* Avatar + pulse rings */}
        <div style={{ position: "relative", width: 100, height: 100 }}>
          {cfg.pulse && (
            <>
              <div style={{
                position: "absolute", inset: -16, borderRadius: "50%",
                border: `2px solid ${cfg.dot}`,
                opacity: 0.3,
                animation: "pulse 1.8s ease-in-out infinite",
              }} />
              <div style={{
                position: "absolute", inset: -8, borderRadius: "50%",
                border: `2px solid ${cfg.dot}`,
                opacity: 0.5,
                animation: "pulse 1.8s ease-in-out infinite 0.4s",
              }} />
            </>
          )}
          <div
            style={{
              width: 100, height: 100, borderRadius: "50%",
              background: "rgba(124,58,237,0.12)",
              border: `2px solid rgba(124,58,237,0.35)`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 40,
            }}
          >
            <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="rgba(167,139,250,0.9)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/><circle cx="12" cy="16" r="1" fill="rgba(167,139,250,0.9)"/></svg>
          </div>
        </div>

        {/* Status pill */}
        <div
          style={{
            display: "flex", alignItems: "center", gap: 8,
            padding: "6px 16px", borderRadius: 999,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div
            style={{
              width: 8, height: 8, borderRadius: "50%",
              background: cfg.dot,
              boxShadow: cfg.pulse ? `0 0 6px ${cfg.dot}` : "none",
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 500, color: "#cbd5e1" }}>{cfg.label}</span>
        </div>

        {/* Error message */}
        {roomState === "error" && (
          <div
            style={{
              maxWidth: 420, padding: "16px 20px",
              background: "rgba(220,38,38,0.08)",
              border: "1px solid rgba(220,38,38,0.2)",
              borderRadius: 12,
            }}
          >
            <p style={{ margin: 0, fontSize: 14, color: "#fca5a5", lineHeight: 1.6 }}>{errorMsg}</p>
          </div>
        )}

        {/* Current question display */}
        {q && roomState !== "loading" && roomState !== "error" && (
          <div
            style={{
              maxWidth: 500, padding: "20px 24px",
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 14,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, color: "#475569", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              Question {currentQIndex + 1}
            </div>
            <p style={{ margin: 0, fontSize: 15, color: "#e2e8f0", lineHeight: 1.65, fontWeight: 500 }}>
              {q.question_text}
            </p>
          </div>
        )}

        {/* Caption / transcript */}
        {showCaption && caption && isActive && (
          <div
            style={{
              maxWidth: 480, padding: "14px 18px",
              background: "rgba(2,132,199,0.08)",
              border: "1px solid rgba(2,132,199,0.2)",
              borderRadius: 12,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, color: "#0284c7", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              You said
            </div>
            <p style={{ margin: 0, fontSize: 14, color: "#bae6fd", lineHeight: 1.6, fontStyle: "italic" }}>
              {caption}
            </p>
          </div>
        )}

        {/* Loading indicator */}
        {isBusy && (
          <div style={{ fontSize: 13, color: "#475569" }}>
            {roomState === "loading" ? "Pre-generating all questions, please wait…" : "Saving…"}
          </div>
        )}
      </div>

      {/* Controls bar */}
      <div
        style={{
          borderTop: "1px solid rgba(255,255,255,0.07)",
          padding: "16px 20px",
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          justifyContent: "center",
        }}
      >
        {/* Done answering — primary action */}
        <button
          type="button"
          onClick={handleDoneAnswering}
          disabled={!isActive}
          style={{
            padding: "12px 24px",
            background: isActive ? "#059669" : "rgba(255,255,255,0.05)",
            color: isActive ? "#fff" : "#475569",
            border: "none",
            borderRadius: 10,
            fontSize: 14,
            fontWeight: 700,
            cursor: isActive ? "pointer" : "not-allowed",
            transition: "background 0.15s",
            flex: "1 0 auto",
            maxWidth: 220,
          }}
        >
          ✅ Done answering
        </button>

        {/* Repeat */}
        <button
          type="button"
          onClick={() => void handleRepeat()}
          disabled={!isActive && roomState !== "ai_speaking"}
          style={{
            padding: "12px 16px",
            background: "rgba(255,255,255,0.05)",
            color: "#94a3b8",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
          title="Repeat question"
        >
          Repeat
        </button>

        {/* CC toggle */}
        <button
          type="button"
          onClick={() => setShowCaption((v) => !v)}
          style={{
            padding: "12px 16px",
            background: showCaption ? "rgba(2,132,199,0.12)" : "rgba(255,255,255,0.05)",
            color: showCaption ? "#7dd3fc" : "#94a3b8",
            border: `1px solid ${showCaption ? "rgba(2,132,199,0.3)" : "rgba(255,255,255,0.1)"}`,
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
          title="Toggle captions"
        >
          CC
        </button>

        {/* Switch to typing */}
        <button
          type="button"
          onClick={onSwitchToText}
          style={{
            padding: "12px 16px",
            background: "rgba(255,255,255,0.05)",
            color: "#94a3b8",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
          title="Switch to typing"
        >
          ⌨️ Type
        </button>

        {/* End interview */}
        <button
          type="button"
          onClick={() => void handleEndInterview()}
          disabled={isBusy}
          style={{
            padding: "12px 16px",
            background: "rgba(220,38,38,0.08)",
            color: "#f87171",
            border: "1px solid rgba(220,38,38,0.2)",
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: isBusy ? "not-allowed" : "pointer",
          }}
          title="End interview"
        >
          End
        </button>
      </div>

      {/* Browser compatibility note */}
      {typeof window !== "undefined" && !SR && (
        <div
          style={{
            padding: "12px 20px",
            background: "rgba(245,158,11,0.08)",
            borderTop: "1px solid rgba(245,158,11,0.15)",
            textAlign: "center",
          }}
        >
          <p style={{ margin: 0, fontSize: 12, color: "#fbbf24" }}>
            ⚠️ Speech recognition requires Chrome or Edge. Voice capture is disabled — tap "Type" to continue with keyboard.
          </p>
        </div>
      )}

      <style>{`
        @keyframes pulse {
          0%, 100% { transform: scale(1); opacity: 0.4; }
          50% { transform: scale(1.12); opacity: 0.15; }
        }
      `}</style>
    </div>
  );
}
