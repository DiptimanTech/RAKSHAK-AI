"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarDays, ExternalLink, Fingerprint, LoaderCircle, ShieldAlert, ShieldCheck } from "lucide-react";
import { FeatureFrame } from "../../../../components/dashboard/FeatureFrame";
import { getApiError, displayDate } from "../../../../lib/feature-api";
import { api } from "../../../../lib/api";

type Threat = {
  threat_id: string;
  title?: string;
  name?: string;
  threat_type?: string;
  type?: string;
  severity?: string;
  summary?: string;
  description?: string;
  source?: string;
  source_url?: string | null;
  publisher?: string;
  source_kind?: string;
  status?: string;
  created_at?: string;
  publication_date?: string;
  indicators?: string[];
  recommendations?: string[];
};

const severityStyles: Record<string, string> = {
  critical: "bg-rose-50 text-rose-800 ring-rose-200",
  high: "bg-orange-50 text-orange-800 ring-orange-200",
  medium: "bg-amber-50 text-amber-800 ring-amber-200",
  low: "bg-sky-50 text-sky-800 ring-sky-200",
  informational: "bg-slate-100 text-slate-700 ring-slate-200",
};

export default function ThreatDetailPage() {
  const params = useParams<{ threatId: string }>();
  const [threat, setThreat] = useState<Threat | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<{ threat: Threat }>(`/threats/${encodeURIComponent(params.threatId)}`)
      .then(({ data }) => setThreat(data.threat))
      .catch((requestError) => setError(getApiError(requestError, "Threat details could not be loaded.")))
      .finally(() => setLoading(false));
  }, [params.threatId]);

  const severity = (threat?.severity ?? "informational").toLowerCase();
  const severityTone = severityStyles[severity] ?? severityStyles.informational;
  const indicators = Array.isArray(threat?.indicators) ? threat.indicators : [];
  const recommendations = Array.isArray(threat?.recommendations) ? threat.recommendations : [];

  return <FeatureFrame title="Threat report" description="Threat details, indicators, and recommended response steps.">
    <Link href="/dashboard/threats" className="mb-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50"><ArrowLeft className="h-4 w-4" />All threat reports</Link>
    {loading && <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading details…</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {threat && <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-100 bg-linear-to-r from-blue-50 to-white p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-sky-800 ring-1 ring-sky-100">{threat.threat_type ?? threat.type ?? "Threat report"}</span><span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ring-1 ${severityTone}`}>{severity}</span>{threat.source_kind === "admin" && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-100">RAKSHAK AI published</span>}</div>
        <h2 className="mt-4 max-w-4xl text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">{threat.title ?? threat.name ?? threat.threat_id}</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{threat.summary ?? "Review the report details and suggested response actions below."}</p>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />Published {displayDate(threat.publication_date ?? threat.created_at)}</span><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Source: {threat.source ?? threat.publisher ?? "Threat intelligence database"}</span></div>
      </header>

      <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.62fr)]">
        <div className="space-y-6">
          <section><h3 className="text-sm font-semibold text-slate-900">Threat overview</h3><p className="mt-2 whitespace-pre-wrap text-base leading-8 text-slate-700">{threat.description ?? threat.summary ?? "No additional report details were provided."}</p></section>
          {indicators.length > 0 && <section><h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Fingerprint className="h-4 w-4 text-sky-700" />Indicators of compromise</h3><p className="mt-1 text-xs text-slate-500">Treat these indicators as leads and verify them against your security telemetry.</p><ul className="mt-3 space-y-2">{indicators.map((indicator, index) => <li key={`${indicator}-${index}`} className="break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-800">{indicator}</li>)}</ul></section>}
          {recommendations.length > 0 && <section><h3 className="text-sm font-semibold text-slate-900">Recommended actions</h3><ol className="mt-3 space-y-2">{recommendations.map((recommendation, index) => <li key={`${recommendation}-${index}`} className="flex gap-3 rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-sm leading-6 text-slate-700"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-sky-800">{index + 1}</span><span>{recommendation}</span></li>)}</ol></section>}
        </div>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-sky-700" /><h3 className="text-sm font-semibold text-slate-900">Response reminder</h3></div>
          <p className="mt-2 text-sm leading-6 text-slate-600">Confirm indicators against trusted sources before blocking or taking action. Follow your organization’s incident response process.</p>
          {threat.source_url && <a href={threat.source_url} target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:border-sky-200 hover:text-sky-800">Open source reference <ExternalLink className="h-3.5 w-3.5" /></a>}
        </aside>
      </div>
    </article>}
  </FeatureFrame>;
}
