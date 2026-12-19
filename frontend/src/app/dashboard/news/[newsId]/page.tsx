"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowUpRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { FeatureFrame } from "../../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../../lib/feature-api";
import { api } from "../../../../lib/api";

type NewsItem = {
  id: string;
  title: string;
  publisher: string;
  original_url: string;
  publication_date?: string | null;
  location?: string | null;
  verification_status: string;
  summary?: string | null;
  content?: string | null;
  image_url?: string | null;
  category?: string | null;
};

export default function NewsDetailPage() {
  const params = useParams<{ newsId: string }>();
  const [article, setArticle] = useState<NewsItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<NewsItem>(`/news/${encodeURIComponent(params.newsId)}`)
      .then(({ data }) => setArticle(data))
      .catch((requestError) => setError(getApiError(requestError, "This advisory could not be loaded.")))
      .finally(() => setLoading(false));
  }, [params.newsId]);

  return <FeatureFrame title="Advisory details" description="Official cyber safety advisory details.">
    <Link href="/dashboard/news" className="mb-4 inline-flex min-h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-blue-700 ring-1 ring-blue-100 hover:bg-blue-50">← All threat news</Link>
    {loading && <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading advisory…</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {article && <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {article.image_url && <img src={article.image_url} alt="" decoding="async" className="block h-auto w-full bg-blue-50" />}
      <div className="mx-auto max-w-3xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><ShieldCheck className="h-3.5 w-3.5" />{article.verification_status.replace(/_/g, " ")}</span>{article.category && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">{article.category}</span>}</div>
        <h2 className="mt-5 text-2xl font-bold tracking-tight text-blue-950 sm:text-3xl">{article.title}</h2>
        <p className="mt-3 text-sm text-slate-500">{article.publisher} · {article.location ?? "India"} · {displayDate(article.publication_date ?? undefined)}</p>
        {article.summary && <p className="mt-6 text-sm font-medium leading-6 text-slate-700">{article.summary}</p>}
        {article.content && <div className="mt-5 whitespace-pre-wrap border-t border-slate-100 pt-5 text-base leading-8 text-slate-700">{article.content}</div>}
        <a href={article.original_url} target="_blank" rel="noreferrer" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500">Open source article <ArrowUpRight className="h-4 w-4" /></a>
      </div>
    </article>}
  </FeatureFrame>;
}
