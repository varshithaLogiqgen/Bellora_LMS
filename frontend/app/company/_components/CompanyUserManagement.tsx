"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import styles from "./BelloraDashboard.module.css";
import { API_BASE } from "../../_lib/api";

const API = `${API_BASE}/auth`;

type RoleFilter = "employee" | "manager";
type Role = "employee" | "manager" | "company_admin";
type Status = "active" | "suspended";

type Workspace = {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  role: string;
};

type Member = {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  status: Status;
  account_status: string;
  department_id: string | null;
  department_name: string | null;
  manager_membership_id: string | null;
  manager_name: string | null;
};

type Department = { id: string; name: string };
type Manager = { membership_id: string; user_id: string; full_name: string };

type PeopleResponse = {
  members: Member[];
  departments: Department[];
  managers: Manager[];
  invitations: {
    id: string;
    email: string;
    role: Role;
    expires_at: string;
    created_at: string;
  }[];
};

type Draft = {
  fullName: string;
  email: string;
  password: string;
  role: Role;
  status: Status;
  departmentId: string;
  managerMembershipId: string;
};

const emptyDraft = (defaultRole: Role): Draft => ({
  fullName: "",
  email: "",
  password: "",
  role: defaultRole,
  status: "active",
  departmentId: "",
  managerMembershipId: "",
});

const roleLabels: Record<Role, string> = {
  company_admin: "Admin",
  manager: "Manager",
  employee: "Employee",
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? "Request failed");
  return data as T;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Could not complete the request";
}

function Avatar({ name }: { name: string }) {
  return (
    <span className={styles.avatar}>
      {name.split(" ").map((p) => p[0]).join("").toUpperCase().slice(0, 2)}
    </span>
  );
}

function Badge({ children, tone = "blue" }: { children: ReactNode; tone?: string }) {
  return <span className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}

export default function CompanyUserManagement({ roleFilter }: { roleFilter: RoleFilter }) {
  const defaultRole: Role = roleFilter;

  const [organizationId, setOrganizationId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [invitations, setInvitations] = useState<PeopleResponse["invitations"]>([]);

  const [draft, setDraft] = useState<Draft>(emptyDraft(defaultRole));
  const [editing, setEditing] = useState<Member | null>(null);
  const [departmentName, setDepartmentName] = useState("");
  const [search, setSearch] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>(defaultRole);
  const [inviteLink, setInviteLink] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(true);
  const [membersLoading, setMembersLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    request<{ user: { id: string }; memberships: Workspace[] }>("/me")
      .then((data) => {
        if (!active) return;
        const companies = data.memberships.filter(
          (m) => m.organization_type === "company" && m.role === "company_admin",
        );
        const unique = Array.from(new Map(companies.map((c) => [c.organization_id, c])).values());
        setCurrentUserId(data.user.id);
        const orgId = unique[0]?.organization_id ?? "";
        setOrganizationId(orgId);
        if (!orgId) {
          // No admin org found — unblock the form so the page doesn't stay frozen
          setMembersLoading(false);
          setLoaded(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(errorMessage(err));
          setMembersLoading(false);
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function applyPeople(data: PeopleResponse) {
    setMembers(data.members);
    setDepartments(data.departments);
    setManagers(data.managers);
    setInvitations(data.invitations);
  }

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    request<PeopleResponse>(`/company-users/${organizationId}`)
      .then((data) => {
        if (!active) return;
        applyPeople(data);
        setLoaded(true);
      })
      .catch((err) => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [organizationId]);

  async function refreshPeople() {
    const data = await request<PeopleResponse>(`/company-users/${organizationId}`);
    applyPeople(data);
    setLoaded(true);
  }

  function resetForm() {
    setEditing(null);
    setDraft(emptyDraft(defaultRole));
    setShowPassword(false);
  }

  function editMember(member: Member) {
    setEditing(member);
    setDraft({
      fullName: member.full_name,
      email: member.email,
      password: "",
      role: member.role,
      status: member.status,
      departmentId: member.department_id ?? "",
      managerMembershipId: member.manager_membership_id ?? "",
    });
    setError("");
    setMessage("");
    document.getElementById("um-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function savePerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !loaded) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const assignments = {
        role: draft.role,
        departmentId: draft.departmentId || null,
        managerMembershipId: draft.role === "employee" ? draft.managerMembershipId || null : null,
      };
      if (editing) {
        await request(`/company-users/${organizationId}/${editing.membership_id}`, {
          method: "PATCH",
          body: JSON.stringify({ ...assignments, status: draft.status }),
        });
        resetForm();
        setMessage("Membership updated successfully.");
      } else {
        await request(`/company-users/${organizationId}`, {
          method: "POST",
          body: JSON.stringify({ ...assignments, fullName: draft.fullName, email: draft.email, password: draft.password }),
        });
        resetForm();
        setMessage("Person added successfully.");
      }
      try { await refreshPeople(); } catch {
        setLoaded(false);
        setError("Changes saved but the list could not refresh. Reload the page.");
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !loaded) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(`/company-users/${organizationId}/departments`, {
        method: "POST",
        body: JSON.stringify({ name: departmentName }),
      });
      setDepartmentName("");
      setMessage("Department created.");
      try { await refreshPeople(); } catch {
        setLoaded(false);
        setError("Department created but the list could not refresh. Reload the page.");
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !loaded) return;
    setBusy(true);
    setError("");
    setMessage("");
    setInviteLink("");
    try {
      const result = await request<{ message: string; developmentLink?: string }>(
        `/company-users/${organizationId}/invitations`,
        { method: "POST", body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }) },
      );
      setInviteEmail("");
      setInviteLink(result.developmentLink ?? "");
      setMessage(result.message);
      try { await refreshPeople(); } catch {
        setLoaded(false);
        setError("Invitation created but the list could not refresh.");
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  const blocked = busy || membersLoading || !loaded;

  const filteredMembers = members.filter((m) => {
    const matchesRole = m.role === roleFilter;
    const matchesSearch = [m.full_name, m.email, m.department_name ?? "", m.manager_name ?? "", m.status]
      .join(" ").toLowerCase().includes(search.toLowerCase().trim());
    return matchesRole && matchesSearch;
  });

  const availableManagers = managers.filter((m) => m.user_id !== editing?.user_id);

  const selectedManagerUnavailable =
    draft.managerMembershipId !== "" &&
    !availableManagers.some((m) => m.membership_id === draft.managerMembershipId);

  const roleLabel = roleFilter === "employee" ? "Employee" : "Manager";

  if (loading) return <p role="status" className={styles.empty}>Loading workspace…</p>;

  if (!loading && !organizationId && !error) {
    return <p className={styles.empty}>No active Company Admin membership found for this account.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {error && (
        <div role="alert" style={{ background: "#fff0f1", color: "#a3212a", border: "1px solid #fcc", borderRadius: "10px", padding: "12px 16px", fontSize: "13px" }}>
          {error}
        </div>
      )}
      {message && (
        <div role="status" className={styles.notice}>
          {message}
        </div>
      )}

      {/* Stats row */}
      {loaded && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "14px" }}>
          {[
            { label: `Total ${roleLabel}s`, value: members.filter((m) => m.role === roleFilter).length },
            { label: "Active", value: members.filter((m) => m.role === roleFilter && m.status === "active").length },
            { label: "Departments", value: departments.length },
          ].map((stat) => (
            <div key={stat.label} className={styles.stat} style={{ padding: "16px 20px" }}>
              <div>
                <p>{stat.label}</p>
                <strong style={{ fontSize: "26px" }}>{stat.value}</strong>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit form + Departments side by side */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: "20px", alignItems: "start" }}>
        <form
          id="um-form"
          onSubmit={savePerson}
          className={styles.panel}
          style={{ scrollMarginTop: "88px" }}
        >
          <div className={styles.panelHeading}>
            <div>
              <h2>{editing ? `Edit ${editing.full_name}` : `Add a ${roleLabel}`}</h2>
              <p>{editing ? "Update access, department, or status." : `Create an account and assign them as ${roleLabel === "Employee" ? "an Employee" : "a Manager"}.`}</p>
            </div>
            {editing && (
              <button type="button" className={styles.outlineButton} onClick={resetForm} style={{ fontSize: "12px", minHeight: "34px" }}>
                Cancel
              </button>
            )}
          </div>

          <fieldset disabled={blocked} style={{ border: 0, margin: 0, padding: 0 }}>
            <div className={styles.contributionGrid}>
              <label className={styles.contributionField}>
                Full name
                <input
                  required
                  maxLength={150}
                  disabled={Boolean(editing)}
                  value={draft.fullName}
                  placeholder="e.g. Sarah Ahmed"
                  onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                />
              </label>
              <label className={styles.contributionField}>
                Email address
                <input
                  type="email"
                  required
                  maxLength={254}
                  disabled={Boolean(editing)}
                  value={draft.email}
                  placeholder="email@company.com"
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                />
              </label>

              {!editing && (
                <label className={styles.contributionField} style={{ gridColumn: "1 / -1" }}>
                  Initial password
                  <div style={{ position: "relative" }}>
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={12}
                      maxLength={256}
                      autoComplete="new-password"
                      value={draft.password}
                      placeholder="At least 12 characters"
                      onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                      style={{ paddingRight: "90px" }}
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword(!showPassword)}
                      style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "#1D4ED8", fontWeight: 600, fontSize: "12px", cursor: "pointer" }}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </label>
              )}

              <label className={styles.contributionField}>
                Department
                <select
                  value={draft.departmentId}
                  onChange={(e) => setDraft({ ...draft, departmentId: e.target.value })}
                >
                  <option value="">Not assigned</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </label>

              {draft.role === "employee" && (
                <label className={styles.contributionField}>
                  Assigned manager
                  <select
                    value={draft.managerMembershipId}
                    onChange={(e) => setDraft({ ...draft, managerMembershipId: e.target.value })}
                  >
                    <option value="">Not assigned</option>
                    {selectedManagerUnavailable && (
                      <option value={draft.managerMembershipId} disabled>
                        Current manager unavailable — reassign
                      </option>
                    )}
                    {availableManagers.map((m) => (
                      <option key={m.membership_id} value={m.membership_id}>{m.full_name}</option>
                    ))}
                  </select>
                </label>
              )}

              {editing && (
                <label className={styles.contributionField}>
                  Company access
                  <select
                    value={draft.status}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value as Status })}
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </label>
              )}
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
              <button type="submit" disabled={blocked} className={styles.primaryButton}>
                {busy ? "Saving…" : editing ? "Save changes" : `Add ${roleLabel}`}
              </button>
            </div>
          </fieldset>
        </form>

        {/* Departments + Invite side panel */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <div>
                <h2>Departments</h2>
                <p>Add departments to organize people.</p>
              </div>
            </div>
            <form onSubmit={createDepartment} style={{ display: "flex", gap: "8px" }}>
              <input
                required
                maxLength={100}
                disabled={blocked}
                placeholder="Department name"
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                style={{ flex: 1, border: "1px solid #c9d5e7", borderRadius: "8px", padding: "9px 11px", fontSize: "13px", background: "#fbfcff" }}
              />
              <button type="submit" disabled={blocked} className={styles.outlineButton} style={{ minHeight: "38px", padding: "0 14px", fontSize: "12px" }}>
                Add
              </button>
            </form>
            {departments.length > 0 && (
              <ul style={{ margin: "12px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "6px" }}>
                {departments.map((d) => (
                  <li key={d.id} style={{ background: "#f4f7fc", borderRadius: "7px", padding: "8px 12px", fontSize: "12px", color: "#2a3f5f" }}>
                    {d.name}
                  </li>
                ))}
              </ul>
            )}
            {loaded && departments.length === 0 && (
              <p style={{ marginTop: "10px", fontSize: "12px", color: "#7c8da6" }}>No departments yet.</p>
            )}
          </div>

          {/* Invite panel */}
          <div className={styles.panel}>
            <div className={styles.panelHeading}>
              <div>
                <h2>Invite by email</h2>
                <p>Send a 7-day invitation link.</p>
              </div>
            </div>
            <form onSubmit={createInvitation} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input
                type="email"
                required
                maxLength={254}
                disabled={blocked}
                placeholder="email@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                style={{ border: "1px solid #c9d5e7", borderRadius: "8px", padding: "9px 11px", fontSize: "13px", background: "#fbfcff" }}
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Role)}
                disabled={blocked}
                style={{ border: "1px solid #c9d5e7", borderRadius: "8px", padding: "9px 11px", fontSize: "13px", background: "#fbfcff" }}
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="company_admin">Admin</option>
              </select>
              <button type="submit" disabled={blocked} className={styles.primaryButton} style={{ width: "100%" }}>
                {busy ? "Sending…" : "Create invitation"}
              </button>
            </form>
            {inviteLink && (
              <div style={{ marginTop: "12px", background: "#fffbeb", border: "1px solid #f0d070", borderRadius: "9px", padding: "12px" }}>
                <p style={{ fontSize: "11px", fontWeight: 600, color: "#92600a", marginBottom: "6px" }}>Dev-only invitation link</p>
                <input readOnly value={inviteLink} style={{ width: "100%", border: "1px solid #e5d090", borderRadius: "7px", padding: "8px", fontSize: "11px", background: "white" }} />
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(inviteLink).then(() => setMessage("Link copied."))}
                  style={{ marginTop: "6px", fontSize: "12px", fontWeight: 600, color: "#1D4ED8", background: "none", border: "none", cursor: "pointer" }}
                >
                  Copy link
                </button>
              </div>
            )}
            {invitations.length > 0 && (
              <div style={{ marginTop: "14px" }}>
                <p style={{ fontSize: "11px", fontWeight: 600, color: "#7c8da6", marginBottom: "8px", textTransform: "uppercase", letterSpacing: "0.5px" }}>Pending invitations</p>
                {invitations.map((inv) => (
                  <div key={inv.id} style={{ padding: "8px 0", borderBottom: "1px solid #edf2f8", fontSize: "12px" }}>
                    <strong>{inv.email}</strong>
                    <span style={{ marginLeft: "8px", color: "#7c8da6" }}>{roleLabels[inv.role]}</span>
                    <small style={{ display: "block", color: "#aab5c5", marginTop: "2px" }}>
                      Expires {new Date(inv.expires_at).toLocaleDateString()}
                    </small>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Members table */}
      <div className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <h2>{roleLabel}s</h2>
            <p>Select Edit to update role, department, manager, or access.</p>
          </div>
          <div className={styles.tableTools}>
            <input
              type="search"
              placeholder={`Search ${roleLabel.toLowerCase()}s…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ border: "1px solid #c9d5e7", background: "#fbfcff", borderRadius: "7px", padding: "8px 10px", fontSize: "12px" }}
            />
          </div>
        </div>

        {membersLoading ? (
          <p className={styles.empty}>Loading members…</p>
        ) : (
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  {["Person", "Department", roleFilter === "employee" ? "Manager" : "Reports", "Access", "Action"].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((member) => (
                  <tr key={member.membership_id}>
                    <td>
                      <div className={styles.person}>
                        <Avatar name={member.full_name} />
                        <div>
                          <b>{member.full_name}{member.user_id === currentUserId ? " (you)" : ""}</b>
                          <small>{member.email}</small>
                        </div>
                      </div>
                    </td>
                    <td>{member.department_name ?? <span style={{ color: "#aab5c5" }}>Not assigned</span>}</td>
                    <td>
                      {roleFilter === "employee"
                        ? (member.manager_name ?? <span style={{ color: "#aab5c5" }}>Not assigned</span>)
                        : <span style={{ color: "#aab5c5" }}>—</span>}
                    </td>
                    <td>
                      <Badge tone={member.status === "active" ? "green" : "amber"}>
                        {member.status === "active" ? "Active" : "Suspended"}
                      </Badge>
                      {member.account_status !== "active" && (
                        <small style={{ display: "block", color: "#db303a", marginTop: "3px" }}>Global account suspended</small>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={blocked}
                        onClick={() => editMember(member)}
                        className={styles.textButton}
                      >
                        Edit →
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredMembers.length === 0 && (
                  <tr>
                    <td colSpan={5} className={styles.empty}>
                      {search ? `No ${roleLabel.toLowerCase()}s match your search.` : `No ${roleLabel.toLowerCase()}s yet. Add one above.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
