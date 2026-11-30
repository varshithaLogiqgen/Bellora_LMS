"use client";

import { useEffect, useState } from "react";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Certificate = {
  id: string;
  batch_id: string;
  student_name: string;
  institute_name: string;
  course_name: string;
  batch_name: string;
  completed_at: string;
};

export default function InstituteCertificates() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not load your account");
        return data as { memberships: Workspace[] };
      })
      .then((data) => {
        if (!active) return;
        const unique = Array.from(new Map(
          data.memberships
            .filter((item) => item.organization_type === "institute" && item.role === "student")
            .map((item) => [item.organization_id, item]),
        ).values());
        setWorkspaces(unique);
        setOrganizationId(unique[0]?.organization_id ?? "");
      })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load certificates");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    fetch(`${API}/institute-completion/${organizationId}/certificates`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not load certificates");
        return data as { certificates: Certificate[] };
      })
      .then((data) => { if (active) setCertificates(data.certificates); })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load certificates");
      });
    return () => { active = false; };
  }, [organizationId]);

  if (loading) return <p className="mt-6">Loading your certificates...</p>;
  if (error) return <p role="alert" className="mt-6 text-red-700">{error}</p>;
  if (!workspaces.length) return <p className="mt-6">An active Institute Student membership is required.</p>;

  return (
    <section className="mt-6">
      {workspaces.length > 1 && (
        <label className="block max-w-xl text-sm font-semibold">
          Institute
          <select value={organizationId} onChange={(event) => {
            setCertificates([]);
            setOrganizationId(event.target.value);
          }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3">
            {workspaces.map((workspace) => (
              <option key={workspace.organization_id} value={workspace.organization_id}>
                {workspace.organization_name}
              </option>
            ))}
          </select>
        </label>
      )}
      {certificates.length === 0 ? (
        <p className="mt-5 text-slate-600">You do not have any certificates yet.</p>
      ) : (
        <ul className="mt-5 grid gap-4">
          {certificates.map((certificate) => (
            <li key={certificate.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold">{certificate.course_name}</h2>
              <p className="mt-1 text-slate-700">{certificate.institute_name} · {certificate.batch_name}</p>
              <p className="mt-1 text-sm text-slate-600">
                Completed {new Date(certificate.completed_at).toLocaleDateString()}
              </p>
              <p className="mt-1 text-xs text-slate-500">Certificate ID: {certificate.id}</p>
              <a
                href={`${API}/institute-completion/${organizationId}/certificates/${certificate.id}/download`}
                className="mt-4 inline-block rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Download certificate
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
