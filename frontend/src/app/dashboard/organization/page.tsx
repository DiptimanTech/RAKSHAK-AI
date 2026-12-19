"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, BriefcaseBusiness, LoaderCircle, ShieldAlert } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type Organization = { organization_id: string; name?: string; organization_name?: string; role?: string; member_uids?: string[]; status?: string };
type EmployeeSummary = { uid: string; name: string; username?: string; email: string; department: string; attempts_detected: number; safety_score: number; risk_percent: number; risk_band: string; attack_types: Record<string, number> };

export default function OrganizationPage() {
  const router = useRouter();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [employee, setEmployee] = useState<EmployeeSummary | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: session } = await api.get<{ user: { role: string } }>("/auth/session");
        if (session.user.role === "org_admin") { router.replace("/dashboard/org-admin"); return; }
        if (session.user.role === "employee") {
          const { data } = await api.get<{ organization: { name: string }; employee: EmployeeSummary }>("/organization/my-profile");
          if (active) { setEmployee(data.employee); setOrganizationName(data.organization.name); }
        } else {
          const [{ data }, status] = await Promise.all([api.get<{ organizations: Organization[] }>("/organization/my-organization"), api.get<{ status: string }>("/organization/status")]);
          if (active) setOrganizations(data.organizations ?? []);
          void status;
        }
      } catch (requestError) { if (active) setError(getApiError(requestError, "Organization information could not be loaded.")); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  return <FeatureFrame title="Organization" description={employee ? `Your individual safety summary for ${organizationName}.` : "View organizations currently associated with your account."} showDashboardLink={!loading}>
    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {loading ? <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading organization information…</div> : employee ? <div className="space-y-5"><section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Employee profile</p><h2 className="mt-2 text-2xl font-bold tracking-tight text-blue-950">{employee.name}</h2><p className="mt-1 text-sm text-slate-600">{employee.email} · {employee.department}</p></div><span className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${employee.risk_band === "low" ? "bg-emerald-50 text-emerald-800" : employee.risk_band === "medium" ? "bg-amber-50 text-amber-800" : employee.risk_band === "high" ? "bg-orange-50 text-orange-800" : "bg-rose-50 text-rose-800"}`}>{employee.risk_band} risk</span></div><div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3"><article className="col-span-2 rounded-2xl border border-amber-200 bg-linear-to-br from-amber-50 to-white p-4 sm:col-span-1"><p className="text-xs font-medium text-amber-900">Attempts detected</p><p className="mt-2 text-3xl font-bold text-amber-950">{employee.attempts_detected}</p></article><article className="rounded-2xl border border-emerald-200 bg-linear-to-br from-emerald-50 to-white p-4"><p className="text-xs font-medium text-emerald-900">Safety score</p><p className="mt-2 text-3xl font-bold text-emerald-950">{employee.safety_score}<span className="text-base">/100</span></p></article><article className="rounded-2xl border border-rose-200 bg-linear-to-br from-rose-50 to-white p-4"><p className="text-xs font-medium text-rose-900">Risk</p><p className="mt-2 text-3xl font-bold text-rose-950">{employee.risk_percent}%</p></article></div></section><section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center gap-2"><Activity className="h-4 w-4 text-sky-700" /><h3 className="font-semibold text-slate-900">Detected attack types</h3></div><p className="mt-1 text-xs text-slate-500">Only counts and categories are shown here. Scan contents remain private.</p>{Object.keys(employee.attack_types).length ? <div className="mt-4 flex flex-wrap gap-2">{Object.entries(employee.attack_types).map(([type, count]) => <span key={type} className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-semibold capitalize text-sky-800">{type}: {count}</span>)}</div> : <p className="mt-4 rounded-xl border border-dashed border-blue-200 bg-blue-50/40 p-5 text-center text-sm text-slate-500"><ShieldAlert className="mx-auto mb-2 h-5 w-5 text-emerald-600" />No suspicious or malicious scans detected.</p>}</section></div> : organizations.length === 0 ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><BriefcaseBusiness className="mx-auto h-6 w-6 text-sky-700" /><h2 className="mt-3 text-sm font-semibold text-slate-900">No organization linked</h2><p className="mt-1 text-sm text-slate-600">When an administrator links an organization to your account, it will appear here.</p></div> : <div className="grid gap-3 sm:grid-cols-2">{organizations.map((organization) => <article key={organization.organization_id} className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-900">{organization.organization_name ?? organization.name ?? "Organization"}</h2><p className="mt-2 text-sm text-slate-600">Role: {organization.role ?? "Member"}</p><p className="mt-1 text-xs text-slate-500">{organization.member_uids?.length ?? 0} member(s)</p></article>)}</div>}
  </FeatureFrame>;
}
