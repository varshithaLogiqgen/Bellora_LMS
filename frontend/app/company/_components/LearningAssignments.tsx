"use client";

import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
} from "react";
import { API_BASE } from "../../_lib/api";

const AUTH_API = `${API_BASE}/auth`;
const LIBRARY_API = `${AUTH_API}/contributions`;
const ASSIGNMENTS_API = `${AUTH_API}/learning-assignments`;

type Role = "admin" | "manager" | "employee";
type Company = {
    id: string;
    name: string;
    role: "company_admin" | "manager" | "employee";
};
type Employee = { membership_id: string; full_name: string };
type Audience = "individual" | "departments" | "all";
type Department = {
    id: string;
    name: string;
    employee_count: number;
};
type Resource = { id: string; title: string };

type Assignment = {
    id: string;
    contribution_id: string;
    resource_title: string;
    resource_kind: "document" | "video";
    mime_type: string;
    employee_name: string;
    instructions: string;
    mandatory: boolean;
    due_at: string | null;
    overdue: boolean;
    content_removed: boolean;
    status: "not_started" | "in_progress" | "completed";
    progress_percent: number;
    video_position_seconds: number;
};

type ProgressUpdate =
    | { action: "start" }
    | { action: "complete_document" }
    | {
        action: "video";
        positionSeconds: number;
        durationSeconds: number;
        ended: boolean;
    };

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(url, {
        ...options,
        credentials: "include",
        cache: "no-store",
    });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message ?? `Request failed (${response.status})`);
    }

    return data as T;
}

function jsonRequest(method: "POST" | "PATCH", body: unknown): RequestInit {
    return {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    };
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : "Something went wrong.";
}

function AssignmentPlayer({
    assignment,
    base,
    saveProgress,
}: {
    assignment: Assignment;
    base: string;
    saveProgress: (update: ProgressUpdate) => Promise<void>;
}) {
    const lastCheckpoint = useRef(0);
    const [videoError, setVideoError] = useState(false);

    const fileUrl = `${base}/${encodeURIComponent(assignment.id)}/file`;

    function saveVideo(video: HTMLVideoElement, ended = false) {
        if (assignment.status === "completed") return;
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        if (!Number.isFinite(video.currentTime)) return;

        lastCheckpoint.current = Date.now();
        void saveProgress({
            action: "video",
            positionSeconds: ended ? video.duration : video.currentTime,
            durationSeconds: video.duration,
            ended,
        });
    }

    return (
        <div className="mt-3 space-y-3">
            <a className="text-blue-700 underline" href={`${fileUrl}?download=1`}>
                Download resource
            </a>

            {assignment.resource_kind === "video" ? (
                <>
                    <video
                        className="max-h-[480px] w-full rounded-lg bg-black"
                        aria-label={assignment.resource_title}
                        controls
                        preload="metadata"
                        crossOrigin="use-credentials"
                        src={fileUrl}
                        onLoadedMetadata={(event) => {
                            const video = event.currentTarget;
                            const saved = assignment.video_position_seconds;
                            if (saved > 0 && saved < video.duration) {
                                video.currentTime = saved;
                            }
                        }}
                        onPlay={() => {
                            lastCheckpoint.current = Date.now();
                        }}
                        onTimeUpdate={(event) => {
                            const video = event.currentTarget;
                            if (!video.paused && Date.now() - lastCheckpoint.current >= 10000) {
                                saveVideo(video);
                            }
                        }}
                        onPause={(event) => {
                            if (!event.currentTarget.ended) saveVideo(event.currentTarget);
                        }}
                        onEnded={(event) => saveVideo(event.currentTarget, true)}
                        onError={() => setVideoError(true)}
                    />
                    {videoError && (
                        <p role="alert">This browser could not play the video.</p>
                    )}
                </>
            ) : (
                <>
                    {["application/pdf", "text/plain"].includes(assignment.mime_type) && (
                        <iframe
                            className="h-[480px] w-full rounded-lg border"
                            title={assignment.resource_title}
                            src={fileUrl}
                        />
                    )}
                    {assignment.status !== "completed" && (
                        <button
                            type="button"
                            className="rounded-lg bg-blue-700 px-4 py-2 text-white"
                            onClick={() => void saveProgress({ action: "complete_document" })}
                        >
                            Mark as complete
                        </button>
                    )}
                </>
            )}
        </div>
    );
}
function AssignmentForm({
    companyId,
    base,
    onCreated,
}: {
    companyId: string;
    base: string;
    onCreated: (message: string) => void;
}) {
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [audience, setAudience] = useState<Audience>("individual");
    const [departments, setDepartments] = useState<Department[]>([]);
    const [departmentIds, setDepartmentIds] = useState<string[]>([]);
    const [totalEmployees, setTotalEmployees] = useState(0);

    const [resources, setResources] = useState<Resource[]>([]);
    const [employeePage, setEmployeePage] = useState(1);
    const [resourcePage, setResourcePage] = useState(1);
    const [moreEmployees, setMoreEmployees] = useState(false);
    const [moreResources, setMoreResources] = useState(false);
    const [ready, setReady] = useState(false);
    const [employeeId, setEmployeeId] = useState("");
    const [resourceId, setResourceId] = useState("");
    const [instructions, setInstructions] = useState("");
    const [deadline, setDeadline] = useState("");
    const [mandatory, setMandatory] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        const options = { signal: controller.signal };
        const libraryQuery = new URLSearchParams({
            organizationId: companyId,
            page: String(resourcePage),
            limit: "48",
        });

        void Promise.all([
            request<{ employees: Employee[]; hasMore: boolean }>(
                `${base}/employees?page=${employeePage}&limit=100`, options,
            ),
            request<{ departments: Department[]; totalEmployees: number }>(
    `${base}/audience`, options,
),
            request<{ resources: Resource[]; totalPages: number }>(
                `${LIBRARY_API}/library?${libraryQuery}`, options,
            ),
        ]).then(([people, audienceData, library]) => {
            if (controller.signal.aborted) return;
            setEmployees(people.employees);
            setMoreEmployees(people.hasMore);
            setDepartments(audienceData.departments);
            setTotalEmployees(audienceData.totalEmployees);
            setResources(library.resources);
            setMoreResources(resourcePage < library.totalPages);
            setReady(true);
        }).catch((failure: unknown) => {
            if (!controller.signal.aborted) setError(errorMessage(failure));
        });

        return () => controller.abort();
    }, [base, companyId, employeePage, resourcePage]);
    const recipientCount = audience === "all"
        ? totalEmployees
        : audience === "departments"
            ? departments.reduce(
                (count, department) => departmentIds.includes(department.id)
                    ? count + department.employee_count
                    : count,
                0,
            )
            : employeeId ? 1 : 0;
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!ready || saving || recipientCount === 0 || !resourceId) return;

        setSaving(true);
        setError("");

        try {
            const result = await request<{ message: string }>(
                base,
                jsonRequest("POST", {
                    contributionId: resourceId,
                    audience,
                    ...(audience === "individual" && { employeeMembershipId: employeeId }),
                    ...(audience === "departments" && { departmentIds }),
                    instructions,
                    mandatory,
                    dueAt: deadline ? new Date(deadline).toISOString() : null,
                }),
            );

            setEmployeeId("");
            setDepartmentIds([]);
            setResourceId("");
            setInstructions("");
            setDeadline("");
            onCreated(result.message);
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setSaving(false);
        }
    }
    function changePage(kind: "employee" | "resource", change: number) {
        setReady(false);
        setError("");
        if (kind === "employee") {
            setEmployeeId("");
            setEmployeePage((page) => page + change);
        } else {
            setResourceId("");
            setResourcePage((page) => page + change);
        }
    }

    const field = "block w-full rounded-lg border border-slate-300 p-2";
    const button = "rounded-lg border px-3 py-2 disabled:opacity-50";

    return (
        <form onSubmit={submit} className="space-y-4 rounded-xl border p-4">
            <h3 className="font-semibold">Create an assignment</h3>

            <label className="block">
                Assign to
                <select
                    className={field}
                    value={audience}
                    disabled={!ready || saving}
                    onChange={(event) => {
                        setAudience(event.target.value as Audience);
                        setError("");
                    }}
                >
                    <option value="individual">Individual Employee</option>
                    <option value="departments">Selected departments</option>
                    <option value="all">All Employees</option>
                </select>
            </label>

            {audience === "individual" && (
                <>
                    <label className="block">
                        Employee
                        <select
                            className={field}
                            value={employeeId}
                            onChange={(event) => setEmployeeId(event.target.value)}
                            required
                            disabled={!ready || saving}
                        >
                            <option value="">Select an Employee</option>
                            {employees.map((employee) => (
                                <option key={employee.membership_id} value={employee.membership_id}>
                                    {employee.full_name}
                                </option>
                            ))}
                        </select>
                    </label>

                    {(employeePage > 1 || moreEmployees) && (
                        <div className="flex gap-2">
                            <button
                                type="button"
                                className={button}
                                disabled={!ready || saving || employeePage === 1}
                                onClick={() => changePage("employee", -1)}
                            >
                                Previous Employees
                            </button>
                            <button
                                type="button"
                                className={button}
                                disabled={!ready || saving || !moreEmployees}
                                onClick={() => changePage("employee", 1)}
                            >
                                Next Employees
                            </button>
                        </div>
                    )}
                </>
            )}

            {audience === "departments" && (
                <fieldset className="space-y-2 rounded-lg border p-3" disabled={!ready || saving}>
                    <legend>Select departments</legend>
                    {departments.length === 0 && <p>No departments with eligible Employees.</p>}
                    {departments.map((department) => (
                        <label key={department.id} className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                checked={departmentIds.includes(department.id)}
                                onChange={(event) => {
                                    const checked = event.target.checked;
                                    setDepartmentIds((current) => checked
                                        ? [...current, department.id]
                                        : current.filter((id) => id !== department.id),
                                    );
                                }}
                            />
                            {department.name} ({department.employee_count})
                        </label>
                    ))}
                </fieldset>
            )}

            {ready && audience !== "individual" && (
                <p role="status">
                    {recipientCount} eligible {recipientCount === 1 ? "Employee" : "Employees"}.
                    Existing assignments will be skipped.
                </p>
            )}
            <label className="block">
                Published resource
                <select
                    className={field}
                    value={resourceId}
                    onChange={(event) => setResourceId(event.target.value)}
                    required
                    disabled={!ready || saving}
                >
                    <option value="">Select a resource</option>
                    {resources.map((resource) => (
                        <option key={resource.id} value={resource.id}>
                            {resource.title}
                        </option>
                    ))}
                </select>
            </label>
            {(resourcePage > 1 || moreResources) && (
                <div className="flex gap-2">
                    <button type="button" className={button}
                        disabled={!ready || saving || resourcePage === 1}
                        onClick={() => changePage("resource", -1)}>
                        Previous resources
                    </button>
                    <button type="button" className={button}
                        disabled={!ready || saving || !moreResources}
                        onClick={() => changePage("resource", 1)}>
                        Next resources
                    </button>
                </div>
            )}
            {ready && audience === "individual" && employees.length === 0 && (
                <p>No eligible Employees found.</p>
            )}
            {ready && resources.length === 0 && (
                <p>Publish a resource in the Knowledge Library first.</p>
            )}
            <label className="block">
                Instructions
                <textarea className={field} value={instructions} maxLength={2000}
                    onChange={(event) => setInstructions(event.target.value)} />
            </label>
            <label className="block">
                Deadline (optional, your local time)
                <input className={field} type="datetime-local" value={deadline}
                    onChange={(event) => setDeadline(event.target.value)} />
            </label>
            <label className="flex items-center gap-2">
                <input type="checkbox" checked={mandatory}
                    onChange={(event) => setMandatory(event.target.checked)} />
                Mandatory learning
            </label>

            {error && <p role="alert" className="text-red-700">{error}</p>}

            <button
                type="submit"
                className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                disabled={!ready || saving || recipientCount === 0 || !resourceId}
            >
                {saving ? "Assigning…" : "Assign resource"}
            </button>
        </form>
    );
}


function CompanyAssignments({ companyId, role }: { companyId: string; role: Role }) {
    const isEmployee = role === "employee";
    const base = `${ASSIGNMENTS_API}/${encodeURIComponent(companyId)}`;
    const [rows, setRows] = useState<Assignment[]>([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [loading, setLoading] = useState(true);
    const [openId, setOpenId] = useState("");
    const [listError, setListError] = useState("");
    const [progressError, setProgressError] = useState("");
    const [notice, setNotice] = useState("");
    const progressQueue = useRef<Promise<void>>(Promise.resolve());

    useEffect(() => {
        const controller = new AbortController();
        const listUrl = `${base}${isEmployee ? "/mine" : ""}?page=${page}`;

        void request<{ assignments: Assignment[]; hasMore: boolean }>(
            listUrl, { signal: controller.signal },
        ).then((data) => {
            if (controller.signal.aborted) return;
            setRows(data.assignments);
            setHasMore(data.hasMore);
        }).catch((failure: unknown) => {
            if (!controller.signal.aborted) setListError(errorMessage(failure));
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false);
        });

        return () => controller.abort();
    }, [base, isEmployee, page, refresh]);

    function saveProgress(id: string, update: ProgressUpdate) {
        // Send playback saves in order, so a pause save cannot arrive after completion.
        const pending = progressQueue.current.then(async () => {
            try {
                const data = await request<{ assignment: Assignment }>(
                    `${base}/${encodeURIComponent(id)}/progress`,
                    jsonRequest("PATCH", update),
                );
                setRows((current) =>
                    current.map((row) => row.id === id ? data.assignment : row),
                );
                setProgressError("");
            } catch (failure) {
                setProgressError(errorMessage(failure));
            }
        });

        progressQueue.current = pending;
        return pending;
    }

    function goToPage(nextPage: number) {
        setLoading(true);
        setListError("");
        setOpenId("");
        setPage(nextPage);
    }

    return (
        <div className="space-y-4">
            {!isEmployee && (
                <AssignmentForm companyId={companyId} base={base} onCreated={(message) => {
                    setNotice(message);
                    setListError("");
                    setLoading(true);
                    setPage(1);
                    setRefresh((value) => value + 1);
                }} />
            )}

            {notice && <p role="status">{notice}</p>}
            {progressError && <p role="alert" className="text-red-700">{progressError}</p>}
            {loading && <p role="status">Loading assignments…</p>}
            {listError && (
                <div>
                    <p role="alert" className="text-red-700">{listError}</p>
                    <button type="button" className="text-blue-700 underline" onClick={() => {
                        setListError("");
                        setLoading(true);
                        setRefresh((value) => value + 1);
                    }}>Retry</button>
                </div>
            )}
            {!loading && !listError && rows.length === 0 && <p>No assignments yet.</p>}

            {!loading && !listError && rows.map((row) => (
                <article key={row.id} className="space-y-2 rounded-xl border p-4">
                    <h3 className="font-semibold">{row.resource_title}</h3>
                    {!isEmployee && <p>Employee: {row.employee_name}</p>}
                    <p>
                        {row.mandatory ? "Mandatory" : "Optional"}
                        {row.overdue ? " · Overdue" : ""}
                        {" · "}
                        {row.status === "completed" ? "Completed"
                            : row.status === "in_progress" ? "In progress" : "Not started"}
                    </p>
                    {row.due_at && <p>Due {new Date(row.due_at).toLocaleString()}</p>}
                    {row.instructions && <p className="whitespace-pre-wrap">{row.instructions}</p>}
                    {row.content_removed && (
                        <p role="status" className="text-amber-800">
                            This resource was removed by your company and can no longer be opened.
                        </p>
                    )}
                    <div className="flex items-center gap-2">
                        <progress
                            aria-label={`Progress for ${row.resource_title}`}
                            value={row.progress_percent}
                            max={100}
                        />
                        <span>{row.progress_percent}%</span>
                    </div>

                    {isEmployee && (
                        <>
                            {!row.content_removed && <button type="button" className="text-blue-700 underline" onClick={() => {
                                if (openId === row.id) {
                                    setOpenId("");
                                    return;
                                }
                                setOpenId(row.id);
                                if (row.status === "not_started") {
                                    void saveProgress(row.id, { action: "start" });
                                }
                            }}>
                                {openId === row.id ? "Close resource" : "Open resource"}
                            </button>}
                            {openId === row.id && (
                                <AssignmentPlayer
                                    assignment={row}
                                    base={base}
                                    saveProgress={(update) => saveProgress(row.id, update)}
                                />
                            )}
                        </>
                    )}
                </article>
            ))}

            {!loading && !listError && (page > 1 || hasMore) && (
                <div className="flex items-center gap-3">
                    <button type="button" className="rounded-lg border px-3 py-2"
                        disabled={page === 1} onClick={() => goToPage(page - 1)}>
                        Previous
                    </button>
                    <span>Page {page}</span>
                    <button type="button" className="rounded-lg border px-3 py-2"
                        disabled={!hasMore} onClick={() => goToPage(page + 1)}>
                        Next
                    </button>
                </div>
            )}
        </div>
    );
}

export default function LearningAssignments({ role }: { role: Role }) {
    const [companies, setCompanies] = useState<Company[]>([]);
    const [companyId, setCompanyId] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        // /me returns individual memberships, including users with multiple roles.
        void request<{
            memberships: {
                organization_id: string;
                organization_name: string;
                organization_type: string;
                role: string;
            }[];
        }>(`${AUTH_API}/me`, { signal: controller.signal }).then((data) => {
            if (controller.signal.aborted) return;

            const requiredRole: Company["role"] =
                role === "admin" ? "company_admin" : role;

            const matching = data.memberships
                .filter(
                    (membership) =>
                        membership.organization_type === "company" &&
                        membership.role === requiredRole,
                )
                .map((membership): Company => ({
                    id: membership.organization_id,
                    name: membership.organization_name,
                    role: requiredRole,
                }));

            setCompanies(matching);
            setCompanyId(matching[0]?.id ?? "");
        }).catch((failure: unknown) => {
            if (!controller.signal.aborted) setError(errorMessage(failure));
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false);
        });

        return () => controller.abort();
    }, [role]);

    if (loading) return <p role="status">Loading your companies…</p>;
    if (error) return <p role="alert">{error}</p>;
    if (!companyId) return <p>No active company membership for this role.</p>;

    return (
        <div className="space-y-4">
            <label className="block">
                Company
                <select className="mt-1 block rounded-lg border p-2"
                    value={companyId}
                    onChange={(event) => setCompanyId(event.target.value)}>
                    {companies.map((company) => (
                        <option key={company.id} value={company.id}>{company.name}</option>
                    ))}
                </select>
            </label>
            <CompanyAssignments key={`${role}:${companyId}`} companyId={companyId} role={role} />
        </div>
    );
}