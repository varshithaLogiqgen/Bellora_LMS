"use client";

import React, { useRef, useState } from "react";
import { clearMeCache } from "../_lib/meCache";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

interface AvatarUploaderProps {
  name: string;
  avatarUrl?: string | null;
  onSaved: (newUrl: string | null) => void;
  size?: number;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0] ?? "").join("").toUpperCase() || "?";
}

function resizeToDataUrl(file: File, maxPx = 256, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const src = e.target?.result as string;
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export default function AvatarUploader({ name, avatarUrl, onSaved, size = 80 }: AvatarUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const displayUrl = preview ?? avatarUrl ?? null;

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Please choose an image file."); return; }
    setError("");
    setSaving(true);
    try {
      const dataUrl = await resizeToDataUrl(file);
      setPreview(dataUrl);
      const res = await fetch(`${BASE}/auth/avatar`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      const d = await res.json() as { success?: boolean; message?: string; avatar_url?: string };
      if (!res.ok) { setError(d.message ?? "Upload failed"); setPreview(null); }
      else { clearMeCache(); onSaved(d.avatar_url ?? dataUrl); }
    } catch {
      setError("Upload failed. Please try again.");
      setPreview(null);
    }
    setSaving(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function removeAvatar() {
    setSaving(true); setError("");
    try {
      await fetch(`${BASE}/auth/avatar`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: null }),
      });
      setPreview(null);
      clearMeCache(); onSaved(null);
    } catch {
      setError("Could not remove photo.");
    }
    setSaving(false);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <div style={{ position: "relative", flexShrink: 0 }}>
        <div style={{
          width: size, height: size, borderRadius: "50%", overflow: "hidden",
          background: displayUrl ? "transparent" : "#dbeafe",
          color: "#1d4ed8", fontWeight: 800, fontSize: size * 0.32,
          display: "flex", alignItems: "center", justifyContent: "center",
          border: "2.5px solid #e0eaf5",
        }}>
          {displayUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={displayUrl} alt={name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : initials(name)
          }
        </div>
        {saving && (
          <div style={{
            position: "absolute", inset: 0, borderRadius: "50%",
            background: "rgba(255,255,255,.65)", display: "flex",
            alignItems: "center", justifyContent: "center",
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ animation: "spin 1s linear infinite" }}>
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
            </svg>
          </div>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={saving}
            style={{
              padding: "7px 16px", borderRadius: 8, fontSize: 13, fontWeight: 700,
              background: "#1D4ED8", color: "#fff", border: "none", cursor: "pointer",
              opacity: saving ? 0.6 : 1,
            }}
          >
            {displayUrl ? "Change photo" : "Upload photo"}
          </button>
          {displayUrl && (
            <button
              type="button"
              onClick={() => void removeAvatar()}
              disabled={saving}
              style={{
                padding: "7px 16px", borderRadius: 8, fontSize: 13, fontWeight: 700,
                background: "#fff1f2", color: "#b42336", border: "1.5px solid #fecdd3", cursor: "pointer",
                opacity: saving ? 0.6 : 1,
              }}
            >
              Remove
            </button>
          )}
        </div>
        <p style={{ fontSize: 12, color: "#8898ac", margin: 0 }}>
          JPG, PNG, or WebP · Max 5 MB · Resized to 256×256
        </p>
        {error && <p style={{ fontSize: 12, color: "#b42336", margin: 0 }}>{error}</p>}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        style={{ display: "none" }}
        onChange={(e) => void pickFile(e)}
      />
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
