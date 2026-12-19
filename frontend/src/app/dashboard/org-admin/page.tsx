"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BriefcaseBusiness, LoaderCircle, LogOut, Plus, Search, ShieldAlert, UsersRound } from "lucide-react";
import { PageBanner } from "../../../components/dashboard/FeatureLayout";
import { PasswordField } from "../../../components/auth/PasswordField";
import { VersionBadge } from "../../../components/ui/VersionBadge";
import { api } from "../../../lib/api";
import { getApiError } from "../../../lib/feature-api";
import { logoutUser } from "../../../lib/auth";

type RiskLevel = "low" | "medium" | "high" | "critical";
type Department = { department_id: string; name: string; risk_matrix?: RiskMatrix };
type Employee = { uid: string; name: string; username?: string; email: string; department_id?: string; department: string; attempts_detected: number; safety_score: number; risk_percent: number; risk_band: RiskLevel; status: string; attack_types: Record<string, number> };
type RiskMatrix = { total_employees: number; levels: Record<RiskLevel, { count: number; percent: number }> };
type Summary = { organization: { organization_id: string; name: string }; departments: Department[]; employees: Employee[]; risk_matrix: RiskMatrix };

const defaultRiskMatrix: RiskMatrix = { total_employees: 0, levels: { low: { count: 0, percent: 0 }, medium: { count: 0, percent: 0 }, high: { count: 0, percent: 0 }, critical: { count: 0, percent: 0 } } };

function riskTone(level: RiskLevel) {
  return level === "low" ? "bg-emerald-50 text-emerald-800" : level === "medium" ? "bg-amber-50 text-amber-800" : level === "high" ? "bg-orange-50 text-orange-800" : "bg-rose-50 text-rose-800";
}

export default function OrganizationAdminPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [editingDepartmentId, setEditingDepartmentId] = useState("");
  const [editingDepartmentName, setEditingDepartmentName] = useState("");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState("all");
  const [sort, setSort] = useState("score_desc");
  const [employeeDraft, setEmployeeDraft] = useState({ full_name: "", username: "", email: "", temporary_password: "", department_id: "" });
  const [adminInviteDraft, setAdminInviteDraft] = useState({ name: "", email: "" });
  const [adminInvitationLink, setAdminInvitationLink] = useState("");
  const [editingEmployee, setEditingEmployee] = useState<{ uid: string; full_name: string; department_id: string } | null>(null);

  async function loadSummary() {
    setError("");
    try {
      const { data } = await api.get<Summary>("/organization/admin/summary");
      setSummary(data);
    } catch (requestError) {
      const statusCode = (requestError as { response?: { status?: number } })?.response?.status;
      if (statusCode === 401 || statusCode === 403) {
        await logoutUser();
        router.replace("/login");
        return;
      }
      setError(getApiError(requestError, "Organization workspace could not be loaded."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadSummary(); }, []);

  const employees = useMemo(() => {
    const rows = [...(summary?.employees ?? [])].filter((employee) => {
      const matchesSearch = `${employee.name} ${employee.email} ${employee.username ?? ""}`.toLowerCase().includes(search.trim().toLowerCase());
      return matchesSearch && (departmentFilter === "all" || employee.department_id === departmentFilter) && (riskFilter === "all" || employee.risk_band === riskFilter);
    });
    if (sort === "score_asc") rows.sort((a, b) => a.safety_score - b.safety_score);
    else if (sort === "name_asc") rows.sort((a, b) => a.name.localeCompare(b.name));
    else rows.sort((a, b) => b.safety_score - a.safety_score);
    return rows;
  }, [summary, search, departmentFilter, riskFilter, sort]);

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try {
      await api.post("/organization/departments", { name: departmentName });
      setDepartmentName(""); setNotice("Department added."); await loadSummary();
    } catch (requestError) { setError(getApiError(requestError, "Department could not be added.")); }
    finally { setSaving(false); }
  }

  async function saveDepartment(departmentId: string) {
    setSaving(true); setError("");
    try {
      await api.patch(`/organization/departments/${encodeURIComponent(departmentId)}`, { name: editingDepartmentName });
      setEditingDepartmentId(""); await loadSummary(); setNotice("Department updated.");
    } catch (requestError) { setError(getApiError(requestError, "Department could not be updated.")); }
    finally { setSaving(false); }
  }

  async function deleteDepartment(department: Department) {
    if (!window.confirm(`Delete ${department.name}? Employees must be moved first.`)) return;
    setSaving(true); setError("");
    try { await api.delete(`/organization/departments/${encodeURIComponent(department.department_id)}`); await loadSummary(); setNotice("Department deleted."); }
    catch (requestError) { setError(getApiError(requestError, "Department could not be deleted.")); }
    finally { setSaving(false); }
  }

  async function addEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      await api.post("/organization/employees", employeeDraft);
      setEmployeeDraft({ full_name: "", username: "", email: "", temporary_password: "", department_id: "" });
      setNotice("Employee account created. Give the employee their temporary password securely; they must change it at first sign-in.");
      await loadSummary();
    } catch (requestError) { setError(getApiError(requestError, "Employee account could not be created.")); }
    finally { setSaving(false); }
  }

  async function inviteAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice(""); setAdminInvitationLink("");
    try {
      const { data } = await api.post<{ message: string; invitation_url?: string }>("/organization/admin/invites", adminInviteDraft);
      setAdminInviteDraft({ name: "", email: "" }); setAdminInvitationLink(data.invitation_url ?? ""); setNotice(data.message);
    } catch (requestError) { setError(getApiError(requestError, "Administrator invitation could not be sent.")); }
    finally { setSaving(false); }
  }

  async function toggleEmployee(employee: Employee) {
    const blocked = employee.status !== "blocked";
    const action = blocked ? "block" : "unblock";
    if (!window.confirm(`${action === "block" ? "Block" : "Unblock"} ${employee.name}?`)) return;
    setSaving(true); setError("");
    try { await api.patch(`/admin/users/${encodeURIComponent(employee.uid)}/block`, { blocked }); await loadSummary(); setNotice(`Employee ${blocked ? "blocked" : "unblocked"}.`); }
    catch (requestError) { setError(getApiError(requestError, "Employee status could not be changed.")); }
    finally { setSaving(false); }
  }

  async function saveEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingEmployee) return;
    setSaving(true); setError("");
    try {
      await api.patch(`/organization/employees/${encodeURIComponent(editingEmployee.uid)}`, { full_name: editingEmployee.full_name, department_id: editingEmployee.department_id });
      setEditingEmployee(null); await loadSummary(); setNotice("Employee details updated.");
    } catch (requestError) { setError(getApiError(requestError, "Employee details could not be updated.")); }
    finally { setSaving(false); }
  }

  async function signOut() { await logoutUser(); router.replace("/login"); }

  const orgName = summary?.organization?.name ?? "Organization";
  return <main className="portal min-h-dvh text-slate-900">
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><BriefcaseBusiness className="h-5 w-5" /></span>
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <p className="text-sm font-semibold tracking-[0.12em] text-slate-900">RAKSHAK AI</p>
              <VersionBadge compact />
            </div>
            <p className="text-[10px] font-semibold tracking-[0.2em] text-sky-700">ORGANIZATION WORKSPACE</p>
          </div>
        </div>
        <button type="button" onClick={() => void signOut()} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-blue-100 px-3 text-sm font-medium text-blue-700 hover:bg-blue-50"><LogOut className="h-4 w-4" /> Sign out</button>
      </div>
    </header>
    <div className="portal-content mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-8 sm:py-8">
      <PageBanner title={orgName} section="Organization administration" icon={BriefcaseBusiness}
        description="Manage departments and employee access. Employee scan content is not visible here." />
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {loading ? <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading organization data…</div> : <>
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">{(["low", "medium", "high", "critical"] as RiskLevel[]).map((level) => { const item = summary?.risk_matrix?.levels?.[level] ?? defaultRiskMatrix.levels[level]; return <article key={level} className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm`}><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{level} risk</p><p className={`mt-2 text-3xl font-bold ${level === "low" ? "text-emerald-700" : level === "medium" ? "text-amber-700" : level === "high" ? "text-orange-700" : "text-rose-700"}`}>{item.percent}%</p><p className="mt-1 text-xs text-slate-500">{item.count} of {summary?.risk_matrix?.total_employees ?? 0} employees</p></article>; })}</section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold">Invite another organization administrator</h2><p className="mt-1 text-xs text-slate-500">They can manage this organization only. The invitation expires in 24 hours and works once.</p><form onSubmit={(event) => void inviteAdmin(event)} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input required minLength={2} value={adminInviteDraft.name} onChange={(event) => setAdminInviteDraft({ ...adminInviteDraft, name: event.target.value })} placeholder="Administrator name" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm" /><input required type="email" value={adminInviteDraft.email} onChange={(event) => setAdminInviteDraft({ ...adminInviteDraft, email: event.target.value })} placeholder="Email address" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm" /><button disabled={saving} className="min-h-10 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white">{saving ? "Sending…" : "Invite admin"}</button></form>{adminInvitationLink && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Email delivery is unavailable. Copy this one-time link now.</p><input readOnly value={adminInvitationLink} className="mt-2 min-h-9 w-full rounded-lg border border-amber-200 bg-white px-2 text-xs" aria-label="One-time organization administrator invitation link" /></div>}</section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center gap-2"><UsersRound className="h-5 w-5 text-sky-700" /><h2 className="font-semibold">Departments</h2></div><form onSubmit={(event) => void createDepartment(event)} className="mb-4 flex flex-col gap-2 sm:flex-row"><input required minLength={2} maxLength={80} value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} placeholder="New department name" className="min-h-10 flex-1 rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-sky-500" /><button disabled={saving} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60"><Plus className="h-4 w-4" /> Add department</button></form><div className="divide-y divide-slate-100">{summary?.departments.map((department) => <div key={department.department_id} className="flex flex-wrap items-center gap-3 py-3">{editingDepartmentId === department.department_id ? <><input value={editingDepartmentName} onChange={(event) => setEditingDepartmentName(event.target.value)} className="min-h-9 min-w-40 flex-1 rounded-lg border border-slate-300 px-3 text-sm" /><button disabled={saving} onClick={() => void saveDepartment(department.department_id)} className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white">Save</button><button onClick={() => setEditingDepartmentId("")} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">Cancel</button></> : <><div className="min-w-40 flex-1"><p className="text-sm font-medium text-slate-900">{department.name}</p><p className="mt-1 text-[11px] text-slate-500">{department.risk_matrix?.total_employees ?? 0} employees</p></div><div className="flex flex-wrap gap-1.5">{(["low", "medium", "high", "critical"] as RiskLevel[]).map((level) => <span key={level} className={`rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${riskTone(level)}`}>{level} {department.risk_matrix?.levels?.[level]?.percent ?? 0}%</span>)}</div><button onClick={() => { setEditingDepartmentId(department.department_id); setEditingDepartmentName(department.name); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Edit</button><button onClick={() => void deleteDepartment(department)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</button></>}</div>)}{!summary?.departments.length && <p className="py-4 text-sm text-slate-500">Add a department before creating employee accounts.</p>}</div></section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center gap-2"><Plus className="h-5 w-5 text-sky-700" /><h2 className="font-semibold">Add employee</h2></div><form onSubmit={(event) => void addEmployee(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><input required minLength={2} value={employeeDraft.full_name} onChange={(event) => setEmployeeDraft({ ...employeeDraft, full_name: event.target.value })} placeholder="Full name" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm" /><input required minLength={3} pattern="[A-Za-z0-9._-]+" value={employeeDraft.username} onChange={(event) => setEmployeeDraft({ ...employeeDraft, username: event.target.value })} placeholder="Username" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm" /><input required type="email" value={employeeDraft.email} onChange={(event) => setEmployeeDraft({ ...employeeDraft, email: event.target.value })} placeholder="Gmail address" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm" /><PasswordField id="employee-temporary-password" name="temporary-password" required minLength={12} autoComplete="new-password" value={employeeDraft.temporary_password} onChange={(temporary_password) => setEmployeeDraft({ ...employeeDraft, temporary_password })} ariaLabel="Employee temporary password, at least 12 characters" placeholder="Temporary password (12+)" inputClassName="min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" buttonClassName="rounded-r-lg" /><select required value={employeeDraft.department_id} onChange={(event) => setEmployeeDraft({ ...employeeDraft, department_id: event.target.value })} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Select department</option>{summary?.departments.map((department) => <option key={department.department_id} value={department.department_id}>{department.name}</option>)}</select><button disabled={saving || !summary?.departments.length} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50">{saving && <LoaderCircle className="h-4 w-4 animate-spin" />}Create employee</button></form><p className="mt-3 text-xs text-slate-500">The temporary password is used only to create the Firebase account and is not saved or shown again. Share it securely; the employee must change it after signing in.</p></section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col gap-3 border-b border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between"><div><div className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-sky-700" /><h2 className="font-semibold">Employee safety</h2></div><p className="mt-1 text-xs text-slate-500">Attempts are unique suspicious or malicious content hashes per employee.</p></div><div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:w-2/3 lg:grid-cols-4"><label className="relative"><span className="sr-only">Search employees</span><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, username, email" className="min-h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs" /></label><select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs"><option value="all">All departments</option>{summary?.departments.map((department) => <option key={department.department_id} value={department.department_id}>{department.name}</option>)}</select><select value={riskFilter} onChange={(event) => setRiskFilter(event.target.value)} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs"><option value="all">All risk levels</option>{(["low", "medium", "high", "critical"] as RiskLevel[]).map((level) => <option key={level} value={level}>{level}</option>)}</select><select value={sort} onChange={(event) => setSort(event.target.value)} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs"><option value="score_desc">Score: high to low</option><option value="score_asc">Score: low to high</option><option value="name_asc">Name: A to Z</option></select></div></div><div className="overflow-x-auto"><table className="adaptive-table w-full min-w-[950px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Employee</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Attempts detected</th><th className="px-4 py-3">Safety score</th><th className="px-4 py-3">Risk</th><th className="px-4 py-3">Attack types</th><th className="px-4 py-3">Status</th><th className="px-5 py-3 text-right">Access</th></tr></thead><tbody className="divide-y divide-slate-100">{employees.map((employee) => editingEmployee?.uid === employee.uid ? <tr key={employee.uid}><td colSpan={8} className="p-4"><form onSubmit={(event) => void saveEmployee(event)} className="grid gap-2 rounded-xl bg-slate-50 p-4 lg:grid-cols-[1fr_1fr_auto_auto]"><label className="sr-only" htmlFor={`edit-name-${employee.uid}`}>Employee name</label><input id={`edit-name-${employee.uid}`} required minLength={2} value={editingEmployee.full_name} onChange={(event) => setEditingEmployee({ ...editingEmployee, full_name: event.target.value })} className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm" /><label className="sr-only" htmlFor={`edit-department-${employee.uid}`}>Department</label><select id={`edit-department-${employee.uid}`} required value={editingEmployee.department_id ?? ""} onChange={(event) => setEditingEmployee({ ...editingEmployee, department_id: event.target.value })} className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Select department</option>{summary?.departments.map((department) => <option key={department.department_id} value={department.department_id}>{department.name}</option>)}</select><button disabled={saving} className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white">Save</button><button type="button" onClick={() => setEditingEmployee(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold">Cancel</button></form></td></tr> : <tr key={employee.uid}><td data-label="Employee" className="px-5 py-4"><p className="font-semibold text-slate-900">{employee.name}</p><p className="text-xs text-slate-500">{employee.email} · @{employee.username}</p></td><td data-label="Department" className="px-4 py-4 text-slate-700">{employee.department}</td><td data-label="Attempts detected" className="px-4 py-4 font-semibold">{employee.attempts_detected}</td><td data-label="Safety score" className="px-4 py-4 font-semibold">{employee.safety_score}/100</td><td data-label="Risk" className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${riskTone(employee.risk_band)}`}>{employee.risk_band} · {employee.risk_percent}%</span></td><td data-label="Attack types" className="px-4 py-4"><div className="flex flex-wrap gap-1">{Object.entries(employee.attack_types).map(([type, count]) => <span key={type} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] capitalize text-slate-700">{type} {count}</span>)}{!Object.keys(employee.attack_types).length && <span className="text-xs text-slate-400">None</span>}</div></td><td data-label="Status" className="px-4 py-4 text-slate-700">{employee.status}</td><td data-label="Access" className="px-5 py-4 text-right"><div className="flex justify-end gap-2"><button disabled={saving} onClick={() => setEditingEmployee({ uid: employee.uid, full_name: employee.name, department_id: employee.department_id ?? "" })} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Edit</button><button disabled={saving} onClick={() => void toggleEmployee(employee)} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${employee.status === "blocked" ? "border-emerald-200 text-emerald-800" : "border-rose-200 text-rose-800"}`}>{employee.status === "blocked" ? "Unblock" : "Block"}</button></div></td></tr>)}{!employees.length && <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">No employees match these filters.</td></tr>}</tbody></table></div></section>
      </>}
    </div>
  </main>;
}
