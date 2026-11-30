"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export default function FlameDay({
  day,
  dateStr,
  firstLoginAt,
  size = 30,
  isToday,
}: {
  day: number;
  dateStr: string;
  firstLoginAt?: string | null;
  size?: number;
  isToday?: boolean;
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [animating, setAnimating] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const reducedMotion = useRef(false);
  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const toggle = useCallback(() => {
    if (reducedMotion.current) {
      setPopoverOpen((v) => !v);
      return;
    }
    setAnimating(true);
    setTimeout(() => setAnimating(false), 420);
    setPopoverOpen((v) => !v);
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    function close(e: MouseEvent) {
      if (ref.current?.contains(e.target as Node)) return;
      if (popRef.current?.contains(e.target as Node)) return;
      setPopoverOpen(false);
    }
    function esc(e: KeyboardEvent) { if (e.key === "Escape") setPopoverOpen(false); }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [popoverOpen]);

  const emojiSize = size * 0.85;
  const fontSize = Math.max(8, size * 0.32);

  const fullDate = (() => {
    try {
      const d = new Date(dateStr + "T00:00:00");
      return d.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    } catch { return dateStr; }
  })();

  const loginTime = (() => {
    if (!firstLoginAt) return null;
    try {
      return new Date(firstLoginAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    } catch { return null; }
  })();

  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      <button
        ref={ref}
        onClick={toggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}
        aria-label={`${fullDate}${loginTime ? `, first login at ${loginTime}` : ""}`}
        className={animating ? "flame-anim" : "flame-idle"}
        style={{
          position: "relative",
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "none", border: "none", padding: 0, cursor: "pointer",
          width: size, height: size,
          outline: isToday ? "2px solid #93c5fd" : "none",
          outlineOffset: 1,
          borderRadius: "50%",
        }}
      >
        <span style={{ fontSize: emojiSize, lineHeight: 1, userSelect: "none" }} aria-hidden="true">
          🔥
        </span>
        <span style={{
          position: "absolute",
          bottom: size * 0.12,
          left: "50%",
          transform: "translateX(-50%)",
          fontWeight: 700,
          fontSize,
          color: "white",
          fontFamily: "system-ui, -apple-system, sans-serif",
          lineHeight: 1,
          textShadow: "0 1px 2px rgba(0,0,0,0.5)",
          pointerEvents: "none",
        }}>
          {day}
        </span>
      </button>

      {popoverOpen && (
        <div ref={popRef} style={{
          position: "absolute", bottom: "calc(100% + 6px)", left: "50%", transform: "translateX(-50%)",
          background: "#0F172A", color: "#fff", padding: "8px 12px", borderRadius: 8,
          fontSize: 12, lineHeight: 1.5, whiteSpace: "nowrap",
          boxShadow: "0 4px 16px rgba(0,0,0,0.25)", zIndex: 20,
          pointerEvents: "auto",
        }}>
          <div style={{ fontWeight: 600 }}>{fullDate}</div>
          {loginTime && <div style={{ color: "#93c5fd", marginTop: 2 }}>First login: {loginTime}</div>}
          <div style={{
            position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)",
            width: 0, height: 0,
            borderLeft: "5px solid transparent", borderRight: "5px solid transparent",
            borderTop: "5px solid #0F172A",
          }} />
        </div>
      )}

      <style>{`
        .flame-idle {
          transition: transform 0.15s ease;
        }
        .flame-idle:hover {
          transform: scale(1.1);
        }
        .flame-anim {
          animation: flameAnim 420ms ease-out;
        }
        @keyframes flameAnim {
          0%   { transform: scale(1); }
          15%  { transform: scale(1.2); }
          35%  { transform: scale(1.1); }
          55%  { transform: scale(1.18); }
          75%  { transform: scale(1.05); }
          100% { transform: scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .flame-anim { animation: none; }
        }
      `}</style>
    </span>
  );
}
