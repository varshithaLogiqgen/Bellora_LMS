"use client";

import { useRef, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth/institute-bulk-import`;

type RowStatus = "ready" | "skipped" | "needs_correction";
type PreviewRow = {
  row_number: number;
  full_name: string;
  email: string;
  role: string;
  batch: string;
  status: RowStatus;
  reason: string;
};
type ImportRow = {
  row_number: number;
  full_name: string;
  email: string;
  role: string;
  batch: string;
  outcome: "added" | "skipped" | "rejected";
  reason: string;
  invite_failed?: boolean;
};
type Counts = { ready: number; skipped: number; needs_correction: number };
type Totals = { added: number; skipped: number; rejected: number };
type Step = "upload" | "preview" | "importing" | "results";
type ResultFilter = "all" | "added" | "skipped" | "rejected";

export default function InstituteBulkImport({
  orgId,
  onClose,
  onDone,
}: {
  orgId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Preview
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [counts, setCounts] = useState<Counts>({ ready: 0, skipped: 0, needs_correction: 0 });
  const [previewFilter, setPreviewFilter] = useState<RowStatus | "all">("all");

  // Results
  const [results, setResults] = useState<ImportRow[]>([]);
  const [totals, setTotals] = useState<Totals>({ added: 0, skipped: 0, rejected: 0 });
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const [progress, setProgress] = useState(0);

  async function downloadTemplate() {
    const r = await fetch(`${API}/${orgId}/bulk-import/template`, { credentials: "include" });
    if (!r.ok) return;
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "bellora-import-template.xlsx";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function uploadPreview() {
    if (!file) return;
    setLoading(true); setError("");
    const formData = new FormData();
    formData.append("file", file);
    try {
      const r = await fetch(`${API}/${orgId}/bulk-import/preview`, {
        method: "POST", credentials: "include", body: formData,
      });
      const d = await r.json() as { success?: boolean; message?: string; rows?: PreviewRow[]; counts?: Counts };
      if (!d.success) { setError(d.message ?? "Preview failed"); setLoading(false); return; }
      setPreviewRows(d.rows ?? []);
      setCounts(d.counts ?? { ready: 0, skipped: 0, needs_correction: 0 });
      setStep("preview");
    } catch { setError("Network error"); }
    setLoading(false);
  }

  async function executeImport() {
    if (!file) return;
    setStep("importing"); setError(""); setProgress(0);

    const formData = new FormData();
    formData.append("file", file);

    // Simulate progress (actual import is single request)
    const timer = setInterval(() => {
      setProgress((p) => Math.min(p + 3, 90));
    }, 200);

    try {
      const r = await fetch(`${API}/${orgId}/bulk-import/execute`, {
        method: "POST", credentials: "include", body: formData,
      });
      clearInterval(timer);
      setProgress(100);
      const d = await r.json() as { success?: boolean; message?: string; results?: ImportRow[]; totals?: Totals };
      if (!d.success) { setError(d.message ?? "Import failed"); setStep("preview"); return; }
      setResults(d.results ?? []);
      setTotals(d.totals ?? { added: 0, skipped: 0, rejected: 0 });
      setStep("results");
      onDone();
    } catch {
      clearInterval(timer);
      setError("Network error");
      setStep("preview");
    }
  }

  async function resendInvite(email: string) {
    try {
      const r = await fetch(`${API}/${orgId}/bulk-import/resend-invite`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const d = await r.json() as { success?: boolean };
      if (d.success) {
        setResults((prev) => prev.map((row) =>
          row.email === email ? { ...row, invite_failed: false, reason: "Added successfully" } : row,
        ));
      }
    } catch { /* ignore */ }
  }

  async function downloadRejected() {
    const rejected = results.filter((r) => r.outcome === "rejected");
    if (!rejected.length) return;
    try {
      const r = await fetch(`${API}/${orgId}/bulk-import/rejected`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: rejected }),
      });
      if (!r.ok) return;
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "bellora-rejected-rows.xlsx";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch { /* ignore */ }
  }

  function resetToUpload() {
    setStep("upload"); setFile(null); setError(""); setPreviewRows([]); setResults([]);
    if (fileRef.current) fileRef.current.value = "";
  }

  const overlay: React.CSSProperties = {
    position: "fixed", inset: 0, background: "rgba(10,22,40,0.45)", zIndex: 1000,
    display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
  };
  const modal: React.CSSProperties = {
    background: "#fff", borderRadius: 16, width: "100%", maxWidth: 820,
    maxHeight: "90vh", overflow: "hidden", display: "flex", flexDirection: "column",
    boxShadow: "0 8px 40px rgba(0,0,0,0.18)",
  };
  const hdr: React.CSSProperties = {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "18px 24px", borderBottom: "1px solid #e4ebf4",
  };
  const body: React.CSSProperties = { padding: "20px 24px", overflowY: "auto", flex: 1 };
  const footer: React.CSSProperties = {
    display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10,
    padding: "14px 24px", borderTop: "1px solid #e4ebf4",
  };
  const btn = (bg: string, color: string): React.CSSProperties => ({
    padding: "9px 20px", borderRadius: 9, fontWeight: 700, fontSize: 13,
    border: "none", cursor: "pointer", background: bg, color,
  });
  const statusBadge = (s: string): React.CSSProperties => ({
    fontSize: 11, fontWeight: 600, padding: "3px 8px", borderRadius: 6,
    background: s === "ready" || s === "added" ? "#D1FAE5" : s === "skipped" ? "#FEF3C7" : "#FEE2E2",
    color: s === "ready" || s === "added" ? "#065F46" : s === "skipped" ? "#92400E" : "#B91C1C",
  });
  const thStyle: React.CSSProperties = {
    padding: "8px 10px", textAlign: "left", fontWeight: 600, fontSize: 11,
    color: "#64748b", borderBottom: "1px solid #e4ebf4", background: "#F8FAFC",
  };
  const tdStyle: React.CSSProperties = { padding: "8px 10px", fontSize: 12, borderBottom: "1px solid #f1f5f9" };
  const countPill = (n: number, bg: string, fg: string) => (
    <span style={{ fontSize: 13, fontWeight: 700, padding: "4px 12px", borderRadius: 8, background: bg, color: fg }}>{n}</span>
  );

  return (
    <div style={overlay} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={hdr}>
          <h2 style={{ fontSize: 17, fontWeight: 800, color: "#0a1628", margin: 0 }}>
            {step === "upload" ? "Import Users" : step === "preview" ? "Preview Import" : step === "importing" ? "Importing..." : "Import Results"}
          </h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#8898ac", lineHeight: 1 }}>&times;</button>
        </div>

        {/* Body */}
        <div style={body}>
          {error && <div style={{ padding: "10px 14px", borderRadius: 8, background: "#fee2e2", color: "#b91c1c", fontSize: 13, marginBottom: 14 }}>{error}</div>}

          {/* ── Upload step ── */}
          {step === "upload" && (
            <>
              <p style={{ fontSize: 13, color: "#64748b", marginBottom: 16 }}>
                Upload a <strong>.xlsx</strong> or <strong>.csv</strong> file with columns: Full Name, Email, Role (Student or Teacher), and optional Batch.
              </p>
              <button onClick={() => void downloadTemplate()} style={{ ...btn("#EFF6FF", "#1D4ED8"), marginBottom: 20, border: "1.5px solid #BFDBFE" }}>
                Download sample template
              </button>
              <div style={{
                border: "2px dashed #d0dbe8", borderRadius: 12, padding: "36px 24px",
                textAlign: "center", background: "#FAFBFE", cursor: "pointer",
              }}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f) { setFile(f); setError(""); }
                }}
              >
                <input
                  ref={fileRef} type="file" hidden
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setError(""); } }}
                />
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <p style={{ fontSize: 14, fontWeight: 600, color: "#0a1628", marginTop: 10, marginBottom: 4 }}>
                  {file ? file.name : "Click or drag a file here"}
                </p>
                <p style={{ fontSize: 12, color: "#94a3b8" }}>.xlsx or .csv, up to 1000 rows</p>
              </div>
            </>
          )}

          {/* ── Preview step ── */}
          {step === "preview" && (
            <>
              <div style={{ display: "flex", gap: 10, marginBottom: 16, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: "#0a1628" }}>{previewRows.length} rows</span>
                {countPill(counts.ready, "#D1FAE5", "#065F46")}
                <span style={{ fontSize: 12, color: "#64748b" }}>Ready</span>
                {countPill(counts.skipped, "#FEF3C7", "#92400E")}
                <span style={{ fontSize: 12, color: "#64748b" }}>Skipped</span>
                {countPill(counts.needs_correction, "#FEE2E2", "#B91C1C")}
                <span style={{ fontSize: 12, color: "#64748b" }}>Needs correction</span>
                <div style={{ flex: 1 }} />
                <select value={previewFilter} onChange={(e) => setPreviewFilter(e.target.value as typeof previewFilter)}
                  style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d0dbe8", fontSize: 12 }}>
                  <option value="all">All</option>
                  <option value="ready">Ready</option>
                  <option value="skipped">Skipped</option>
                  <option value="needs_correction">Needs correction</option>
                </select>
              </div>
              <div style={{ overflowX: "auto", border: "1px solid #e4ebf4", borderRadius: 10, maxHeight: 380 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>
                    <th style={thStyle}>Row</th><th style={thStyle}>Full Name</th>
                    <th style={thStyle}>Email</th><th style={thStyle}>Role</th>
                    <th style={thStyle}>Batch</th><th style={thStyle}>Status</th>
                    <th style={thStyle}>Reason</th>
                  </tr></thead>
                  <tbody>
                    {previewRows
                      .filter((r) => previewFilter === "all" || r.status === previewFilter)
                      .map((r) => (
                        <tr key={r.row_number}>
                          <td style={tdStyle}>{r.row_number}</td>
                          <td style={tdStyle}>{r.full_name}</td>
                          <td style={tdStyle}>{r.email}</td>
                          <td style={tdStyle}>{r.role}</td>
                          <td style={tdStyle}>{r.batch || "—"}</td>
                          <td style={tdStyle}><span style={statusBadge(r.status)}>
                            {r.status === "ready" ? "Ready" : r.status === "skipped" ? "Skipped" : "Needs correction"}
                          </span></td>
                          <td style={{ ...tdStyle, fontSize: 11, color: "#8898ac", maxWidth: 200 }}>{r.reason || "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {counts.needs_correction > 0 && (
                <p style={{ fontSize: 12, color: "#dc2626", marginTop: 10 }}>
                  {counts.needs_correction} row(s) need correction. Fix them in the spreadsheet and re-upload, or proceed — only Ready rows will be imported.
                </p>
              )}
            </>
          )}

          {/* ── Importing step ── */}
          {step === "importing" && (
            <div style={{ textAlign: "center", padding: "40px 0" }}>
              <p style={{ fontSize: 15, fontWeight: 600, color: "#0a1628", marginBottom: 16 }}>Processing {counts.ready} user(s)...</p>
              <div style={{ background: "#F1F5F9", borderRadius: 99, height: 10, overflow: "hidden", maxWidth: 400, margin: "0 auto" }}>
                <div style={{ width: `${progress}%`, height: "100%", background: "#1D4ED8", borderRadius: 99, transition: "width 0.3s" }} />
              </div>
              <p style={{ fontSize: 12, color: "#94a3b8", marginTop: 10 }}>{progress}%</p>
            </div>
          )}

          {/* ── Results step ── */}
          {step === "results" && (
            <>
              <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                {[
                  { label: "Added", value: totals.added, bg: "#D1FAE5", fg: "#065F46" },
                  { label: "Skipped", value: totals.skipped, bg: "#FEF3C7", fg: "#92400E" },
                  { label: "Rejected", value: totals.rejected, bg: "#FEE2E2", fg: "#B91C1C" },
                ].map((s) => (
                  <div key={s.label} style={{ background: "#F8FAFC", border: "1px solid #e4ebf4", borderRadius: 10, padding: "10px 20px", textAlign: "center", minWidth: 100 }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: s.fg }}>{s.value}</div>
                    <div style={{ fontSize: 11, color: "#64748b" }}>{s.label}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center", flexWrap: "wrap" }}>
                <select value={resultFilter} onChange={(e) => setResultFilter(e.target.value as ResultFilter)}
                  style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d0dbe8", fontSize: 12 }}>
                  <option value="all">All rows</option>
                  <option value="added">Added</option>
                  <option value="skipped">Skipped</option>
                  <option value="rejected">Rejected</option>
                </select>
                <div style={{ flex: 1 }} />
                {totals.rejected > 0 && (
                  <button onClick={() => void downloadRejected()} style={{ ...btn("#FFF", "#B91C1C"), border: "1.5px solid #FECACA", fontSize: 12 }}>
                    Download rejected rows
                  </button>
                )}
              </div>

              <div style={{ overflowX: "auto", border: "1px solid #e4ebf4", borderRadius: 10, maxHeight: 340 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>
                    <th style={thStyle}>Row</th><th style={thStyle}>Full Name</th>
                    <th style={thStyle}>Email</th><th style={thStyle}>Role</th>
                    <th style={thStyle}>Batch</th><th style={thStyle}>Result</th>
                    <th style={thStyle}>Details</th>
                  </tr></thead>
                  <tbody>
                    {results
                      .filter((r) => resultFilter === "all" || r.outcome === resultFilter)
                      .map((r) => (
                        <tr key={r.row_number}>
                          <td style={tdStyle}>{r.row_number}</td>
                          <td style={tdStyle}>{r.full_name}</td>
                          <td style={tdStyle}>{r.email}</td>
                          <td style={tdStyle}>{r.role}</td>
                          <td style={tdStyle}>{r.batch || "—"}</td>
                          <td style={tdStyle}>
                            <span style={statusBadge(r.outcome)}>
                              {r.outcome === "added" ? (r.invite_failed ? "Added · Invite failed" : "Added") : r.outcome === "skipped" ? "Skipped" : "Rejected"}
                            </span>
                          </td>
                          <td style={{ ...tdStyle, fontSize: 11, maxWidth: 200 }}>
                            <span style={{ color: "#8898ac" }}>{r.reason}</span>
                            {r.invite_failed && (
                              <button onClick={() => void resendInvite(r.email)} style={{
                                marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#1D4ED8",
                                background: "none", border: "none", cursor: "pointer", textDecoration: "underline",
                              }}>
                                Resend invite
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={footer}>
          {step === "upload" && (
            <>
              <button onClick={onClose} style={btn("#F1F5F9", "#64748b")}>Cancel</button>
              <button onClick={() => void uploadPreview()} disabled={!file || loading} style={{ ...btn("#1D4ED8", "#fff"), opacity: !file || loading ? 0.5 : 1 }}>
                {loading ? "Parsing..." : "Preview"}
              </button>
            </>
          )}
          {step === "preview" && (
            <>
              <button onClick={resetToUpload} style={btn("#F1F5F9", "#64748b")}>Back</button>
              <button onClick={() => void executeImport()} disabled={counts.ready === 0} style={{ ...btn("#16a34a", "#fff"), opacity: counts.ready === 0 ? 0.5 : 1 }}>
                Import {counts.ready} user{counts.ready !== 1 ? "s" : ""}
              </button>
            </>
          )}
          {step === "results" && (
            <>
              {totals.rejected > 0 && (
                <button onClick={resetToUpload} style={btn("#EFF6FF", "#1D4ED8")}>Re-upload corrected file</button>
              )}
              <button onClick={onClose} style={btn("#1D4ED8", "#fff")}>Done</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
