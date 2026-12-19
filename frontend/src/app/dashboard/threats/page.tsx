"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ExternalLink,
  Fingerprint,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Siren,
} from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type Severity = "critical" | "high" | "medium" | "low" | "informational" | string;
type Threat = {
  threat_id: string;
  title?: string;
  name?: string;
  threat_type?: string;
  type?: string;
  severity?: Severity;
  description?: string;
  summary?: string;
  source?: string;
  source_url?: string | null;
  publisher?: string;
  source_kind?: string;
  status?: string;
  created_at?: string;
  publication_date?: string;
  indicators?: string[];
  recommendations?: string[];
  [key: string]: unknown;
};

const severityStyles: Record<string, string> = {
  critical: "border-rose-200 bg-rose-50 text-rose-800",
  high: "border-orange-200 bg-orange-50 text-orange-800",
  medium: "border-amber-200 bg-amber-50 text-amber-800",
  low: "border-sky-200 bg-sky-50 text-sky-800",
  informational: "border-slate-200 bg-slate-100 text-slate-700",
};

function severityLabel(severity?: string) {
  return severity ? severity.replace(/_/g, " ") : "Unrated";
}

export default function ThreatsPage() {
  const [threats, setThreats] = useState<Threat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  const loadThreats = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get<{ threats: Threat[] }>("/threats/latest", { params: { limit: 100 } });
      setThreats(data.threats ?? []);
    } catch (requestError) {
      setError(getApiError(requestError, "Threat intelligence records could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadThreats(); }, [loadThreats]);

  const threatTypes = useMemo(() => [...new Set(threats.map((threat) => threat.threat_type ?? threat.type ?? "Other"))].sort(), [threats]);
  const filteredThreats = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return threats.filter((threat) => {
      const type = threat.threat_type ?? threat.type ?? "Other";
      const matchesSeverity = severityFilter === "all" || (threat.severity ?? "unrated").toLowerCase() === severityFilter;
      const matchesType = typeFilter === "all" || type === typeFilter;
      const searchable = [
        threat.title,
        threat.name,
        type,
        threat.summary,
        threat.description,
        threat.source,
        ...(Array.isArray(threat.indicators) ? threat.indicators : []),
      ].filter(Boolean).join(" ").toLowerCase();
      return matchesSeverity && matchesType && (!normalizedQuery || searchable.includes(normalizedQuery));
    });
  }, [query, severityFilter, threats, typeFilter]);

  const urgentCount = threats.filter((threat) => ["critical", "high"].includes((threat.severity ?? "").toLowerCase())).length;
  const managedCount = threats.filter((threat) => threat.source_kind === "admin").length;

  return <FeatureFrame title="Threat intelligence" description="Actionable threat reports, indicators, and practical response guidance.">
    <section className="overflow-hidden rounded-3xl border border-sky-100 bg-linear-to-br from-white via-white to-sky-50 p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight text-blue-950">Report overview</h2>
        <button type="button" onClick={() => void loadThreats()} disabled={loading} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-sky-200 hover:text-sky-800 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh reports</button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white/90 p-4"><p className="text-xs font-medium text-slate-500">Published reports</p><p className="mt-1 text-2xl font-semibold text-slate-950">{threats.length}</p></article>
        <article className="rounded-2xl border border-rose-100 bg-white/90 p-4"><p className="flex items-center gap-1.5 text-xs font-medium text-rose-700"><Siren className="h-3.5 w-3.5" /> High priority</p><p className="mt-1 text-2xl font-semibold text-rose-900">{urgentCount}</p></article>
        <article className="rounded-2xl border border-sky-100 bg-white/90 p-4"><p className="text-xs font-medium text-sky-800">RAKSHAK AI reports</p><p className="mt-1 text-2xl font-semibold text-sky-950">{managedCount}</p></article>
      </div>
    </section>

    {error && <div role="alert" className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div><h2 className="font-semibold text-slate-900">Threat reports</h2><p className="mt-1 text-xs text-slate-500">Showing {filteredThreats.length} of {threats.length} published reports</p></div>
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] lg:w-2/3">
          <label className="relative block sm:col-span-1"><span className="sr-only">Search threat reports</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reports or indicators" className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100" /></label>
          <label><span className="sr-only">Filter by severity</span><select aria-label="Filter by severity" value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)} className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="informational">Informational</option></select></label>
          <label><span className="sr-only">Filter by category</span><select aria-label="Filter by category" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"><option value="all">All categories</option>{threatTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
        </div>
      </div>
    </section>

    {loading && <div className="mt-5 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin text-sky-700" /> Loading threat reports…</div>}

    {!loading && !error && threats.length === 0 && <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><ShieldAlert className="h-6 w-6" /></span><h2 className="mt-4 text-base font-semibold text-slate-900">No published threat reports yet</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">Reports will appear here after they are published by the RAKSHAK AI administrator. In the meantime, browse the latest <Link href="/dashboard/news" className="font-semibold text-sky-700 hover:text-sky-900">threat news</Link> and regional <Link href="/dashboard/heatmap" className="font-semibold text-sky-700 hover:text-sky-900">heatmap alerts</Link>.</p></div>}

    {!loading && !error && threats.length > 0 && filteredThreats.length === 0 && <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-10 text-center"><p className="font-semibold text-slate-900">No reports match those filters</p><p className="mt-1 text-sm text-slate-600">Clear the search or choose another category or severity.</p><button type="button" onClick={() => { setQuery(""); setSeverityFilter("all"); setTypeFilter("all"); }} className="mt-3 text-sm font-semibold text-sky-700 hover:text-sky-900">Clear filters</button></div>}

    {!loading && filteredThreats.length > 0 && <div className="mt-5 grid gap-4 xl:grid-cols-2">{filteredThreats.map((threat, index) => {
      const title = threat.title ?? threat.name ?? "Threat report";
      const type = threat.threat_type ?? threat.type ?? "Threat report";
      const severity = (threat.severity ?? "informational").toLowerCase();
      const severityTone = severityStyles[severity] ?? severityStyles.informational;
      const date = threat.publication_date ?? threat.created_at;
      const indicators = Array.isArray(threat.indicators) ? threat.indicators : [];
      const sourceLabel = threat.source_kind === "admin" ? "RAKSHAK AI published" : threat.source ?? threat.publisher ?? "Intelligence source";
      return <article key={threat.threat_id ?? index} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50 transition hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 bg-linear-to-r from-sky-50/80 to-white px-5 py-4"><div className="min-w-40 flex-1"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-sky-800">{type}</p><h3 className="mt-1.5 text-base font-semibold leading-6 text-slate-950">{title}</h3></div><span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${severityTone}`}>{severityLabel(severity)}</span></div>
        <div className="p-5"><p className="text-sm leading-6 text-slate-600">{threat.summary ?? threat.description ?? "Open the report to review its details."}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{displayDate(date)}</span><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />{sourceLabel}</span>{indicators.length > 0 && <span className="inline-flex items-center gap-1.5"><Fingerprint className="h-3.5 w-3.5 text-sky-700" />{indicators.length} indicator{indicators.length === 1 ? "" : "s"}</span>}</div>
          {indicators.length > 0 && <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Indicators</p><div className="mt-2 flex flex-wrap gap-1.5">{indicators.slice(0, 3).map((indicator, itemIndex) => <code key={`${indicator}-${itemIndex}`} className="max-w-full truncate rounded-md bg-white px-2 py-1 text-[11px] text-slate-700 ring-1 ring-slate-200">{indicator}</code>)}{indicators.length > 3 && <span className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-500">+{indicators.length - 3} more</span>}</div></div>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><span className="text-xs text-slate-500">Source: {threat.source ?? threat.publisher ?? "RAKSHAK AI"}</span><div className="flex items-center gap-4">{threat.source_url && <a href={threat.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-sky-800">Source link <ExternalLink className="h-3 w-3" /></a>}<Link href={`/dashboard/threats/${encodeURIComponent(threat.threat_id)}`} className="inline-flex items-center gap-1 text-sm font-semibold text-sky-700 hover:text-sky-900">View report <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" /></Link></div></div>
        </div>
      </article>;
    })}</div>}
  </FeatureFrame>;
}
