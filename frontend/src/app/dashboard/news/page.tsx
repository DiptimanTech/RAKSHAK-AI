"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  Bug,
  CalendarDays,
  Database,
  Fingerprint,
  LoaderCircle,
  MailWarning,
  Newspaper,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError, displayDate } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type NewsItem = {
  id: string;
  title: string;
  publisher: string;
  original_url: string;
  publication_date?: string | null;
  location?: string | null;
  verification_status: string;
  summary?: string | null;
  summary_type?: string;
  image_url?: string | null;
  category?: string | null;
  managed?: boolean;
};

type ThreatVisual = {
  label: string;
  icon: LucideIcon;
  background: string;
  iconColor: string;
};

function getThreatVisual(article: NewsItem): ThreatVisual {
  const content = `${article.category ?? ""} ${article.title} ${article.summary ?? ""}`.toLowerCase();

  if (/phish|smish|vish|spoof|email scam|text message/.test(content)) {
    return { label: "Phishing & impersonation", icon: MailWarning, background: "from-sky-100 via-cyan-50 to-blue-200", iconColor: "text-sky-700" };
  }
  if (/ransom|malware|trojan|virus|botnet/.test(content)) {
    return { label: "Malware & ransomware", icon: Bug, background: "from-violet-100 via-fuchsia-50 to-indigo-200", iconColor: "text-violet-700" };
  }
  if (/breach|data leak|exposed data|privacy/.test(content)) {
    return { label: "Data protection", icon: Database, background: "from-teal-100 via-emerald-50 to-cyan-200", iconColor: "text-teal-700" };
  }
  if (/quantum|cryptograph|artificial intelligence|\bai\b/.test(content)) {
    return { label: "Emerging technology", icon: Fingerprint, background: "from-indigo-100 via-sky-50 to-violet-200", iconColor: "text-indigo-700" };
  }
  if (/vulnerab|\bcve\b|security update|patch|exploit/.test(content)) {
    return { label: "Software vulnerability", icon: ShieldAlert, background: "from-blue-100 via-sky-50 to-cyan-200", iconColor: "text-blue-700" };
  }
  return { label: "Digital safety", icon: ShieldCheck, background: "from-sky-100 via-white to-indigo-100", iconColor: "text-sky-700" };
}

export default function NewsPage() {
  const [articles, setArticles] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<NewsItem[]>("/news/", { params: { location: "India", limit: 20 } })
      .then(({ data }) => setArticles(data.filter((article) => article.managed && article.verification_status === "admin_published")))
      .catch((requestError) => setError(getApiError(requestError, "RAKSHAK updates could not be loaded.")))
      .finally(() => setLoading(false));
  }, []);

  return <FeatureFrame title="Threat news" description="Security news and safety guidance published by the RAKSHAK AI team.">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold tracking-tight text-blue-950">Latest updates</h2>
      {!loading && !error && articles.length > 0 && <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">{articles.length} updates</span>}
    </div>

    {loading && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading admin-published updates">
      {[0, 1, 2].map((item) => <div key={item} className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="h-44 animate-pulse bg-slate-100" /><div className="space-y-3 p-5"><div className="h-3 w-28 animate-pulse rounded bg-slate-100" /><div className="h-5 w-full animate-pulse rounded bg-slate-100" /><div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" /></div></div>)}
    </div>}
    {error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {!loading && !error && articles.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><Newspaper className="mx-auto h-6 w-6 text-sky-700" /><h2 className="mt-3 text-sm font-semibold text-slate-900">No admin updates published yet</h2><p className="mt-1 text-sm text-slate-600">New threat news will appear here when the RAKSHAK AI team publishes it.</p></div>}

    {!loading && !error && articles.length > 0 && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {articles.map((article) => {
        const visual = getThreatVisual(article);
        const ThreatIcon = visual.icon;

        return <article key={article.id} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/40 transition duration-200 hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-lg hover:shadow-sky-950/5">
          <div className={`relative isolate aspect-video overflow-hidden bg-linear-to-br ${visual.background}`}>
            {article.image_url && <img src={article.image_url} alt="" aria-hidden="true" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} className="absolute inset-0 h-full w-full object-cover" />}
            <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-blue-950/55 via-transparent to-transparent" />
            <span className="absolute bottom-4 left-4 inline-flex max-w-[90%] items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-xs font-semibold text-slate-900 shadow-sm">
              <ThreatIcon size={17} className={`shrink-0 ${visual.iconColor}`} />
              <span className="truncate">{article.category ?? visual.label}</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">{article.verification_status.replace(/_/g, " ")}</span>
              <span className="truncate text-xs font-medium text-slate-500">{article.publisher}</span>
            </div>
            <h2 className="mt-3 line-clamp-2 min-h-12 text-base leading-6 font-bold text-blue-950">{article.title}</h2>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><CalendarDays className="h-3.5 w-3.5 shrink-0 text-sky-700" /><span className="truncate">{article.location ?? "India"} · {displayDate(article.publication_date ?? undefined)}</span></p>
            {article.summary ? <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-5 text-slate-600">{article.summary}</p> : <p className="mt-3 min-h-10 text-sm leading-5 text-slate-500">Open this update for the full threat details and guidance.</p>}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
              <Link href={`/dashboard/news/${encodeURIComponent(article.id)}`} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-blue-50 px-3 text-sm font-semibold text-blue-700 hover:bg-blue-100">Read update <ArrowUpRight className="h-4 w-4" /></Link>
              <a href={article.original_url} target="_blank" rel="noreferrer" className="min-w-20 flex-1 truncate text-right text-xs font-medium text-slate-500 hover:underline">Source: {article.publisher}</a>
            </div>
          </div>
        </article>;
      })}
    </div>}
  </FeatureFrame>;
}
