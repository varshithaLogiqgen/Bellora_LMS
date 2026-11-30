"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import InstituteStudentBatchChapters from "./InstituteStudentBatchChapters";
import InstituteCompletionChecklist from "./InstituteCompletionChecklist";
import InstituteAnnouncementPanel from "./InstituteAnnouncementPanel";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type Workspace = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Enrollment = {
  batch_id: string;
  enrolled_at: string;
  batch_name: string;
  start_date: string;
  end_date: string;
  course_id: string;
  course_title: string;
  description: string;
  prerequisites: string;
  completion_requirements: string;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Could not load your courses";
}

export default function InstituteMyCourses() {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [courses, setCourses] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    fetch(`${API}/me`, { credentials: "include", cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message ?? "Could not load your account");
        }
        return data as { memberships: Workspace[] };
      })
      .then((data) => {
        if (!active) return;
        const memberships = data.memberships.filter(
          (membership) =>
            membership.organization_type === "institute" &&
            membership.role === "student",
        );
        const unique = Array.from(
          new Map(
            memberships.map((membership) => [
              membership.organization_id,
              membership,
            ]),
          ).values(),
        );
        setWorkspaces(unique);
        setCoursesLoading(Boolean(unique[0]?.organization_id));
        setOrganizationId(unique[0]?.organization_id ?? "");
      })
      .catch((failure) => {
        if (active) setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!organizationId) {
      return;
    }

    let active = true;
    fetch(
      `${API}/institute-enrollments/${organizationId}/my-courses`,
      { credentials: "include", cache: "no-store" },
    )
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message ?? "Could not load your courses");
        }
        return data as { courses: Enrollment[] };
      })
      .then((data) => {
        if (active) setCourses(data.courses);
      })
      .catch((failure) => {
        if (!active) return;
        if (failure instanceof Error && failure.message === "Please sign in") {
          router.replace("/login");
          return;
        }
        setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [organizationId, router]);

  return (
    <div className="mt-6">
      {error && (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p>Loading your institutes...</p>
      ) : workspaces.length === 0 ? (
        <p>An active Institute Student membership is required.</p>
      ) : (
        <>
          {workspaces.length > 1 && (
            <label className="block max-w-xl text-sm font-semibold">
              Institute
              <select
                value={organizationId}
                onChange={(event) => {
                  setCourses([]);
                  setCoursesLoading(true);
                  setError("");
                  setOrganizationId(event.target.value);
                }}
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900"
              >
                {workspaces.map((workspace) => (
                  <option
                    key={workspace.organization_id}
                    value={workspace.organization_id}
                  >
                    {workspace.organization_name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <section className="mt-6">
            {coursesLoading ? (
              <p>Loading your courses...</p>
            ) : courses.length === 0 ? (
              <p className="text-slate-600">
                You are not enrolled in any batches in this institute yet.
              </p>
            ) : (
              <div className="grid gap-4">
                {courses.map((enrollment) => (
                  <article
                    key={enrollment.batch_id}
                    className="rounded-2xl border border-slate-200 bg-white p-6"
                  >
                    <h2 className="text-lg font-semibold">
                      {enrollment.course_title}
                    </h2>
                    <p className="mt-1 text-slate-700">
                      Batch: {enrollment.batch_name}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      {enrollment.start_date.slice(0, 10)} to{" "}
                      {enrollment.end_date.slice(0, 10)}
                    </p>
                    <p className="mt-4 whitespace-pre-wrap text-slate-700">
                      {enrollment.description || "No description provided."}
                    </p>
                    <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                      <div>
                        <dt className="font-semibold">Prerequisites</dt>
                        <dd className="mt-1 whitespace-pre-wrap text-slate-600">
                          {enrollment.prerequisites || "None specified"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold">
                          Completion requirements
                        </dt>
                        <dd className="mt-1 whitespace-pre-wrap text-slate-600">
                          {enrollment.completion_requirements ||
                            "Not specified"}
                        </dd>
                      </div>
                    </dl>
                    <InstituteAnnouncementPanel
                      key={`ann:${organizationId}:${enrollment.batch_id}`}
                      organizationId={organizationId}
                      batchId={enrollment.batch_id}
                      role="student"
                    />
                    <InstituteCompletionChecklist
                      organizationId={organizationId}
                      batchId={enrollment.batch_id}
                    />
                    <InstituteStudentBatchChapters
                      organizationId={organizationId}
                      batchId={enrollment.batch_id}
                    />
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
