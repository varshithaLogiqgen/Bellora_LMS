"use client";

import { useEffect, useState } from "react";
import InstituteAdminPlacementExams from "../../_components/InstituteAdminPlacementExams";
import { API_BASE } from "../../../_lib/api";

type Workspace = { organization_id: string; organization_name: string; role: string; organization_type: string };

export default function AdminPlacementExamsPage() {
  const [orgId, setOrgId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { memberships?: Workspace[] }) => {
        const ws = (data.memberships ?? []).find(
          (m) => m.organization_type === "institute" && m.role === "institute_admin",
        );
        if (ws) setOrgId(ws.organization_id);
        else setError("Institute Admin access is required.");
      })
      .catch(() => setError("Could not load your workspace. Please refresh."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div style={{ padding: "40px 0", textAlign: "center", color: "#6b7f9a" }}>Loading…</div>;
  if (error || !orgId) return <div style={{ padding: "24px 0", color: "#b42336", fontSize: 14 }}>{error || "No admin workspace found."}</div>;

  return <InstituteAdminPlacementExams orgId={orgId} />;
}
