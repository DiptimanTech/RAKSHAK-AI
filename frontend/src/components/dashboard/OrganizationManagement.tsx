"use client";

import { FormEvent, useEffect, useState } from "react";
import { BriefcaseBusiness, LoaderCircle, Plus, RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { getApiError } from "../../lib/feature-api";

type ManagedOrganization = { organization_id: string; name: string; status: string; admins: number; employees: number };

export function OrganizationManagement() {
  const [organizations, setOrganizations] = useState<ManagedOrganization[]>([]);
  const [name, setName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [invitationUrl, setInvitationUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadOrganizations() {
    setLoading(true); setError("");
    try { const { data } = await api.get<{ organizations: ManagedOrganization[] }>("/admin/organizations"); setOrganizations(data.organizations ?? []); }
    catch (requestError) { setError(getApiError(requestError, "Organizations could not be loaded.")); }
    finally { setLoading(false); }
  }

  useEffect(() => { void loadOrganizations(); }, []);

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setInvitationUrl("");
    try {
      const { data } = await api.post<{ organization: ManagedOrganization; invitation_url?: string; invitation_email_sent: boolean; message: string }>("/admin/organizations", { name: name.trim(), first_admin_name: adminName.trim(), first_admin_email: adminEmail.trim() });
      setInvitationUrl(data.invitation_url ?? ""); setNotice(data.message); setName(""); setAdminName(""); setAdminEmail(""); await loadOrganizations();
    } catch (requestError) { setError(getApiError(requestError, "Organization could not be created.")); }
    finally { setBusy(false); }
  }

  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-slate-900">Organizations</h2><p className="mt-1 text-sm text-slate-600">Create tenant workspaces and invite each organization’s first administrator.</p></div><button type="button" onClick={() => void loadOrganizations()} disabled={loading} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh</button></div>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
      <form onSubmit={(event) => void createOrganization(event)} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Plus className="h-4 w-4" /></span><h3 className="font-semibold text-slate-900">Create organization</h3></div><label className="mt-4 block text-xs font-semibold text-slate-700">Organization name<input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><label className="mt-3 block text-xs font-semibold text-slate-700">First administrator name<input required minLength={2} maxLength={120} value={adminName} onChange={(event) => setAdminName(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><label className="mt-3 block text-xs font-semibold text-slate-700">First administrator email<input required type="email" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><button disabled={busy} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Create and invite admin</button><p className="mt-3 text-xs leading-5 text-slate-500">The invite is single-use, expires in 24 hours, and is bound to the entered email.</p>{invitationUrl && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Email delivery failed. Copy this one-time invitation link now.</p><input readOnly value={invitationUrl} aria-label="First administrator one-time invitation link" className="mt-2 min-h-9 w-full rounded-lg border border-amber-200 bg-white px-2 text-xs" /></div>}</form>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-blue-100 bg-blue-50/70 px-5 py-4"><div className="flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 text-sky-700" /><h3 className="font-semibold text-slate-900">Tenant directory</h3></div></div>{loading ? <p className="flex items-center gap-2 p-5 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading organizations…</p> : organizations.length === 0 ? <p className="p-5 text-sm text-slate-500">No organizations created yet.</p> : <div className="divide-y divide-slate-100">{organizations.map((organization) => <article key={organization.organization_id} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-blue-50/50"><div><p className="font-semibold text-slate-900">{organization.name}</p><p className="mt-1 text-xs text-slate-500">{organization.status} · {organization.admins} admins · {organization.employees} employees</p></div><span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-semibold uppercase text-sky-800">Isolated tenant</span></article>)}</div>}</div>
    </div>
  </section>;
}
