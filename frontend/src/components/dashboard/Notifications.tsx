"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ChevronRight, MapPinned, Megaphone, Newspaper, RefreshCw, ShieldAlert, X } from "lucide-react";
import { api } from "../../lib/api";
import { displayDate } from "../../lib/feature-api";

const categories = {
  news: { label: "Threat news", icon: Newspaper, color: "bg-blue-50 text-blue-700" },
  app: { label: "App update", icon: Megaphone, color: "bg-indigo-50 text-indigo-700" },
  report: { label: "Threat report", icon: ShieldAlert, color: "bg-amber-50 text-amber-800" },
  region: { label: "Regional update", icon: MapPinned, color: "bg-teal-50 text-teal-800" },
};

type Update = { kind: keyof typeof categories; title: string; href: string; date?: string | null };
type Article = { id: string; title: string; category?: string | null; managed: boolean; verification_status: string; publication_date?: string };
type Report = { threat_id: string; title: string; source_kind: string; status: string; publication_date?: string; updated_at?: string };
type Region = { region_id: string; region: string; state: string; updated_at?: string; created_at?: string };

function timestamp(item: Update) {
  return Date.parse(item.date ?? "") || 0;
}

async function loadUpdates(signal: AbortSignal) {
  const options = { signal, timeout: 15000 };
  const [news, reports, heatmap] = await Promise.allSettled([
    api.get<Article[]>("/news/", { ...options, params: { limit: 50 } }),
    api.get<{ threats: Report[] }>("/threats/latest", { ...options, params: { limit: 100 } }),
    api.get<{ success: boolean; regions: Region[] }>("/heatmap/summary", options),
  ]);
  const items: Update[] = [];
  if (news.status === "fulfilled") {
    for (const article of news.value.data) {
      if (!article.managed || article.verification_status !== "admin_published") continue;
      const kind = /^app updates?$/i.test(article.category?.trim() ?? "") ? "app" : "news";
      items.push({ kind, title: article.title, date: article.publication_date,
        href: `/dashboard/news/${encodeURIComponent(article.id)}` });
    }
  }
  if (reports.status === "fulfilled") {
    for (const report of reports.value.data.threats) {
      if (report.source_kind !== "admin" || report.status !== "published") continue;
      items.push({ kind: "report", title: report.title, date: report.updated_at ?? report.publication_date,
        href: `/dashboard/threats/${encodeURIComponent(report.threat_id)}` });
    }
  }
  if (heatmap.status === "fulfilled" && heatmap.value.data.success) {
    for (const area of heatmap.value.data.regions) {
      items.push({ kind: "region", title: `${area.region}, ${area.state}`, date: area.updated_at ?? area.created_at,
        href: `/dashboard/heatmap#region-${encodeURIComponent(area.region_id)}` });
    }
  }
  const incomplete = news.status === "rejected" || reports.status === "rejected" ||
    heatmap.status === "rejected" || !heatmap.value.data.success;
  return { items: items.sort((a, b) => timestamp(b) - timestamp(a)), incomplete };
}

export function Notifications({ userId }: { userId: string }) {
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feed, setFeed] = useState<{ items: Update[]; incomplete: boolean }>({ items: [], incomplete: false });
  const seenKey = `rakshak:updates:${userId}`;
  const [lastSeen, setLastSeen] = useState(() => {
    try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; }
  });
  const latest = feed.items.length ? timestamp(feed.items[0]) : 0;

  const refresh = useCallback(async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const updates = await loadUpdates(controller.signal);
      if (!controller.signal.aborted) setFeed(updates);
    } catch {
      if (!controller.signal.aborted) setFeed({ items: [], incomplete: true });
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 300_000);
    return () => {
      window.clearInterval(timer);
      pending.current?.abort();
      pending.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    if (!open || latest <= lastSeen) return;
    setLastSeen(latest);
    try { localStorage.setItem(seenKey, String(latest)); } catch { /* Storage is optional. */ }
  }, [open, latest, lastSeen, seenKey]);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  function dismiss() {
    setOpen(false);
    button.current?.focus();
  }

  return (
    <div ref={container} className="relative" onKeyDown={event => {
      if (open && event.key === "Escape") dismiss();
    }}>
      <button ref={button} type="button" aria-label="Notifications" aria-expanded={open}
        aria-controls={open ? "dashboard-notifications" : undefined}
        className="icon-action relative aria-expanded:bg-blue-50 aria-expanded:text-blue-700"
        onClick={() => { if (!open) void refresh(); setOpen(!open); }}>
        <Bell size={19} />
        {latest > lastSeen && <span aria-hidden="true" className="absolute top-2 right-2 size-2 rounded-full bg-sky-500 ring-2 ring-white" />}
      </button>
      {open && <section id="dashboard-notifications" aria-label="Notifications"
        className="fixed inset-x-3 top-18 flex max-h-[min(32rem,calc(100dvh-5.5rem))] flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-xl shadow-blue-950/15 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-3 sm:w-96">
        <div className="flex items-center gap-1 border-b border-blue-100 bg-blue-50/60 p-3 pl-4">
          <h2 className="flex-1 font-bold text-blue-950">Notifications</h2>
          <button type="button" className="icon-action" aria-label="Refresh notifications" disabled={loading} onClick={() => void refresh()}>
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
          <button type="button" className="icon-action" aria-label="Close notifications" onClick={dismiss}><X size={18} /></button>
        </div>
        <div className="overflow-y-auto overscroll-contain" aria-busy={loading}>
          {feed.incomplete && !loading && <p role="alert" className="bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {feed.items.length ? "Some updates are unavailable." : "Couldn’t load updates."} Use refresh to try again.
          </p>}
          {!feed.items.length && !feed.incomplete && <p role="status" className="p-6 text-center text-sm text-slate-600">
            {loading ? "Loading updates…" : "No new updates from the RAKSHAK AI team."}
          </p>}
          <ul className="divide-y divide-blue-50">
            {feed.items.map(item => {
              const { label, icon: Icon, color } = categories[item.kind];
              return <li key={item.href}>
                <Link href={item.href} prefetch={false} onClick={() => setOpen(false)}
                  className="group flex items-center gap-3 px-4 py-3.5 hover:bg-blue-50/60 focus-visible:-outline-offset-2">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-blue-700">{label}</span>
                    <span className="my-1 line-clamp-2 text-sm font-semibold text-slate-900">{item.title}</span>
                    {item.date && <time dateTime={item.date} className="block text-xs text-slate-500">{displayDate(item.date)}</time>}
                  </span>
                  <ChevronRight size={16} className="text-slate-400 group-hover:text-blue-700" />
                </Link>
              </li>;
            })}
          </ul>
        </div>
      </section>}
    </div>
  );
}
