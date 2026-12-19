"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle, MapPin, MapPinned, ShieldCheck } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type ThreatRegion = {
  region_id: string;
  region: string;
  state: string;
  latitude: number;
  longitude: number;
  reported_cases: number;
  severity: "critical" | "watch";
  tags: string[];
  description: string;
};
type HeatmapSummary = {
  success: boolean;
  message: string;
  total_incidents: number;
  regions: ThreatRegion[];
  data_status: string;
};

// Wait for both access verification and the report data before following a notification.
function focusLinkedRegion(card: HTMLElement | null) {
  if (!card || window.location.hash !== `#${card.id}`) return;
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: "center" });
}

export default function HeatmapPage() {
  const [summary, setSummary] = useState<HeatmapSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<HeatmapSummary>("/heatmap/summary")
      .then(({ data }) => setSummary(data))
      .catch((requestError) => setError(getApiError(requestError, "Threat heatmap data could not be loaded.")))
      .finally(() => setLoading(false));
  }, []);

  const regions = summary?.regions ?? [];
  const criticalCount = regions.filter((region) => region.severity === "critical").length;

  return <FeatureFrame title="Threat heatmap" description="Administrator-published regional threat reports and risk levels.">
    {loading && <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin text-sky-700" />Loading threat regions…</div>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {summary && <>
      {!summary.success && <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{summary.message}</p>}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <article className="col-span-2 rounded-2xl border border-blue-200 bg-linear-to-br from-sky-50 to-blue-100 p-5 sm:col-span-1"><p className="text-xs font-medium text-sky-900">Reported cases</p><p className="mt-2 text-3xl font-semibold tracking-tight text-sky-950">{summary.total_incidents.toLocaleString()}</p><p className="mt-1 text-xs text-sky-800">Across admin-published regions</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-medium text-slate-600">Regions tracked</p><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{regions.length}</p><p className="mt-1 text-xs text-slate-500">Areas with published reports</p></article>
        <article className="rounded-2xl border border-rose-200 bg-rose-50 p-5"><p className="text-xs font-medium text-rose-900">Critical zones</p><p className="mt-2 text-3xl font-semibold tracking-tight text-rose-950">{criticalCount}</p><p className="mt-1 text-xs text-rose-800">Marked as red zone</p></article>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><MapPinned className="h-4 w-4 text-sky-700" /><h2 className="text-base font-semibold text-slate-900">Threat areas by region</h2></div><span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">{regions.length} areas</span></div>
        {regions.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center"><MapPin className="mx-auto h-6 w-6 text-sky-700" /><p className="mt-3 text-sm font-semibold text-slate-900">{summary.success ? "No threat regions published yet" : "Threat regions are unavailable"}</p><p className="mt-1 text-sm text-slate-600">{summary.success ? "Admin-published regional reports will appear here." : "Please try again later."}</p></div> : <div className="grid gap-4 lg:grid-cols-2">
          {regions.map((region) => {
            const critical = region.severity === "critical";
            return <article key={region.region_id} ref={focusLinkedRegion} id={`region-${encodeURIComponent(region.region_id)}`} tabIndex={-1} className={`overflow-hidden rounded-2xl border bg-white shadow-sm focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${critical ? "border-rose-200" : "border-amber-200"}`}>
              <div className={`border-b px-4 py-4 sm:px-5 ${critical ? "border-rose-100 bg-rose-50/70" : "border-amber-100 bg-amber-50/70"}`}>
                <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-36 flex-1 items-start gap-3"><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${critical ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>{critical ? <AlertTriangle className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}</span><div className="min-w-0"><h3 className="text-base font-bold text-slate-900">{region.region}</h3><p className="mt-1 text-xs text-slate-600">{region.state} · {Math.abs(region.latitude).toFixed(2)}°{region.latitude < 0 ? "S" : "N"}, {Math.abs(region.longitude).toFixed(2)}°{region.longitude < 0 ? "W" : "E"}</p></div></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${critical ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-900"}`}>{critical ? "Red zone" : "Yellow watch"}</span></div>
              </div>
              <div className="p-4 sm:p-5"><p className="text-sm font-semibold text-slate-900">Reported cases: <span className={critical ? "text-rose-700" : "text-amber-800"}>{region.reported_cases.toLocaleString()} complaints</span></p><div className="mt-3 flex flex-wrap gap-1.5">{region.tags.map((tag) => <span key={tag} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">{tag}</span>)}</div><p className="mt-4 rounded-xl border border-sky-100 bg-sky-50/70 px-3.5 py-3 text-sm leading-6 text-slate-700">{region.description}</p><p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500"><MapPin className="h-3.5 w-3.5 text-sky-700" />Threat report entered by the RAKSHAK AI admin team</p></div>
            </article>;
          })}
        </div>}
        <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">Risk levels, case counts, and descriptions are maintained by RAKSHAK AI administrators. Figures represent admin-reported regional totals.</p>
      </section>
    </>}
  </FeatureFrame>;
}
