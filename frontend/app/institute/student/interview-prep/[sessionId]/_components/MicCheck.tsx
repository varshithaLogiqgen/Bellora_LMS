"use client";

import React, { useEffect, useRef, useState } from "react";

type MicState = "requesting" | "granted" | "denied" | "unavailable";

interface MicCheckProps {
  onReady: () => void;
  onSkip: () => void;
}

const speechSupported =
  typeof window !== "undefined" &&
  !!(window.SpeechRecognition ?? (window as Window & { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);

export default function MicCheck({ onReady, onSkip }: MicCheckProps) {
  const [micState, setMicState] = useState<MicState>(speechSupported ? "requesting" : "unavailable");
  const [level, setLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const animRef = useRef<number>(0);

  useEffect(() => {
    if (!speechSupported) return; // show unavailable state immediately

    let audioCtx: AudioContext | null = null;
    let stream: MediaStream | null = null;
    let cancelled = false;

    async function requestMic() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;

        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        setMicState("granted");

        const data = new Uint8Array(analyser.frequencyBinCount);
        function tick() {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((s, v) => s + v, 0) / data.length;
          setLevel(Math.min(1, avg / 60));
          animRef.current = requestAnimationFrame(tick);
        }
        animRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        const name = (err as Error).name;
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setMicState("unavailable");
        } else {
          setMicState("denied");
        }
      }
    }

    void requestMic();

    return () => {
      cancelled = true;
      cancelAnimationFrame(animRef.current);
      stream?.getTracks().forEach((t) => t.stop());
      audioCtx?.close().catch(() => {});
    };
  }, []);

  function handleReady() {
    // Stop mic preview — the voice room will re-request it
    streamRef.current?.getTracks().forEach((t) => t.stop());
    onReady();
  }

  const BARS = 24;
  const isReady = micState === "granted";

  return (
    <div
      style={{
        background: "#0f172a",
        borderRadius: 16,
        padding: "44px 32px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        gap: 24,
        minHeight: 480,
        justifyContent: "center",
      }}
    >
      {/* Icon */}
      <div
        style={{
          width: 80,
          height: 80,
          borderRadius: "50%",
          background: isReady ? "rgba(5,150,105,0.12)" : micState === "requesting" ? "rgba(255,255,255,0.06)" : "rgba(220,38,38,0.1)",
          border: `2px solid ${isReady ? "rgba(5,150,105,0.4)" : micState === "requesting" ? "rgba(255,255,255,0.15)" : "rgba(220,38,38,0.3)"}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 34,
        }}
      >
        {micState === "requesting" ? (
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>
        ) : micState === "granted" ? (
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
        ) : (
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>
        )}
      </div>

      {/* Heading */}
      <div>
        <h2 style={{ margin: "0 0 10px", fontSize: 22, fontWeight: 700, color: "#e2e8f0" }}>
          {micState === "requesting" && "Setting up microphone…"}
          {micState === "granted" && "Microphone ready"}
          {micState === "denied" && "Microphone access denied"}
          {micState === "unavailable" && (!speechSupported ? "Browser not supported" : "No microphone found")}
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: "#94a3b8", lineHeight: 1.65, maxWidth: 400 }}>
          {micState === "requesting" && "Please allow microphone access when your browser asks."}
          {micState === "granted" && "Your microphone is working. Speak to test the level meter below."}
          {micState === "denied" && "Microphone permission was denied. Allow it in your browser settings, or continue with typing instead."}
          {micState === "unavailable" && !speechSupported && "Voice interviews require Chrome or Edge. Please open this page in Chrome, or continue with typing."}
          {micState === "unavailable" && speechSupported && "No microphone was detected on this device. Use typing to continue."}
        </p>
      </div>

      {/* Level meter */}
      {micState === "granted" && (
        <div style={{ width: "100%", maxWidth: 300 }}>
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              gap: 4,
              height: 48,
              padding: "0 8px",
            }}
          >
            {Array.from({ length: BARS }, (_, i) => {
              const threshold = i / BARS;
              const active = level > threshold;
              const barHeight = 20 + (i / BARS) * 80;
              return (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    maxWidth: 10,
                    height: `${barHeight}%`,
                    borderRadius: 3,
                    background: active
                      ? level > 0.75
                        ? "#ef4444"
                        : level > 0.45
                          ? "#f59e0b"
                          : "#10b981"
                      : "rgba(255,255,255,0.08)",
                    transition: "background 0.06s",
                  }}
                />
              );
            })}
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "#475569" }}>Speak to test your microphone</p>
        </div>
      )}

      {/* Privacy note */}
      <div
        style={{
          background: "rgba(255,255,255,0.03)",
          borderRadius: 10,
          padding: "14px 18px",
          maxWidth: 420,
          border: "1px solid rgba(255,255,255,0.07)",
        }}
      >
        <p style={{ margin: 0, fontSize: 12, color: "#475569", lineHeight: 1.65 }}>
          Your microphone is used only for this session. Answers are saved as text transcripts — no audio recordings are stored. Speech recognition runs via your browser (Chrome sends audio to Google&apos;s servers for transcription).
        </p>
      </div>

      {/* Actions */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", maxWidth: 340 }}>
        {isReady && (
          <button
            type="button"
            onClick={handleReady}
            style={{
              padding: "14px 0",
              background: "#059669",
              color: "#fff",
              border: "none",
              borderRadius: 12,
              fontSize: 15,
              fontWeight: 700,
              cursor: "pointer",
              letterSpacing: "-0.01em",
            }}
          >
            I&apos;m ready — start interview
          </button>
        )}
        <button
          type="button"
          onClick={onSkip}
          style={{
            padding: "12px 0",
            background: "rgba(255,255,255,0.05)",
            color: "#94a3b8",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 12,
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {isReady ? "Continue with typing instead" : "Continue with typing"}
        </button>
      </div>
    </div>
  );
}
