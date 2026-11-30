"use client";

import { useEffect, useState } from "react";
import InstituteStudentPlacementExams from "../../_components/InstituteStudentPlacementExams";
import { API_BASE } from "../../../_lib/api";

type Workspace = { organization_id: string; organization_name: string; role: string; organization_type: string };

export default function StudentPlacementExamsPage() {
  const [orgId, setOrgId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships?: Workspace[] }) => {
        const ws = (data.memberships ?? []).find(
          (m) => m.organization_type === "institute" && m.role === "student",
        );
        if (ws) setOrgId(ws.organization_id);
        else setError("An active Institute Student membership is required.");
      })
      .catch(() => setError("Could not load your workspace. Please refresh."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div style={{ padding: "40px 0", textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error || !orgId) return <div style={{ padding: "24px 0", color: "#b42336", fontSize: 14 }}>{error || "No student workspace found."}</div>;

  return <InstituteStudentPlacementExams orgId={orgId} />;
}
