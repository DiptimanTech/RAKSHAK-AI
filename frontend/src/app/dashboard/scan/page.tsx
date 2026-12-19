"use client";

import { FeatureLayout } from "../../../components/dashboard/FeatureLayout";
import { useWorkspaceAccess } from "../../../components/dashboard/FeatureFrame";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUpRight, CheckCircle2, Clock3, LoaderCircle, Search, ShieldAlert } from "lucide-react";
import { api } from "../../../lib/api";
import { saveLinkProtectionResult } from "../../../lib/protection-summary";

type ScanRecord = {
  scan_id: string;
  url: string;
  status: string;
  verdict: string;
  created_at: string;
  result?: {
    analysis_pending?: boolean;
    successful_sources?: number;
    sources?: Record<string, unknown>;
  } | null;
};

type ScanResponse = { success: boolean; message: string; scan: ScanRecord };
type HistoryResponse = { scans: ScanRecord[] };

function getErrorMessage(error: unknown) {
  const response = (error as { response?: { data?: { detail?: string } } })?.response;
  return response?.data?.detail ?? "We couldn't complete the scan. Check your connection and try again.";
}

function verdictStyle(verdict: string) {
  switch (verdict.toLowerCase()) {
    case "safe": return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "malicious": return "bg-rose-50 text-rose-700 ring-rose-200";
    case "suspicious": return "bg-amber-50 text-amber-700 ring-amber-200";
    default: return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

export default function ThreatScanPage() {
  const { user, fallback } = useWorkspaceAccess();
  const [url, setUrl] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setHistoryLoading(true);
    api.get<HistoryResponse>("/scan/history")
      .then(({ data }) => { if (!cancelled) setHistory(data.scans ?? []); })
      .catch(() => { if (!cancelled) setHistory([]); })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [user]);

  async function submitScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setScan(null);
    setScanning(true);
    try {
      const { data } = await api.post<ScanResponse>("/scan/url", { url: url.trim() });
      setScan(data.scan);
      saveLinkProtectionResult(user?.uid, "url", data.scan);
      setHistory((current) => [data.scan, ...current.filter((item) => item.scan_id !== data.scan.scan_id)]);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setScanning(false);
    }
  }

  if (!user) return fallback;

  return (
    <FeatureLayout title="Threat scan" description="Check a website link against AI analysis and threat intelligence sources before you open it.">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-7">
          <form onSubmit={submitScan} className="space-y-4">
            <div className="mb-5 flex items-center gap-2 text-blue-700"><Search size={20} /><h2 className="text-lg font-bold tracking-tight text-blue-950">Check a link</h2></div>
            <label htmlFor="scan-url" className="block text-sm font-semibold text-slate-800">Website URL</label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input id="scan-url" name="url" inputMode="url" autoCapitalize="none" spellCheck={false} type="url" required value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" className="min-h-13 w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100" />
              </div>
              <button type="submit" disabled={scanning} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-sky-900/10 transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60">
                {scanning ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Scanning</> : <>Scan URL <ArrowUpRight className="h-4 w-4" /></>}
              </button>
            </div>
            <p className="text-xs leading-5 text-slate-500">Paste a full URL, including https:// or http://. Results are saved to your scan history.</p>
          </form>
        </section>

        {error && <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

        {scan && <section aria-live="polite" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Scan result</p>
              <p className="mt-2 break-all text-sm font-medium text-slate-800">{scan.url}</p>
            </div>
            <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold capitalize ring-1 ring-inset ${verdictStyle(scan.verdict)}`}>
              {scan.verdict.toLowerCase() === "malicious" ? <ShieldAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {scan.verdict || "unknown"}
            </span>
          </div>
          <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
            <p className="text-slate-600">Status <span className="ml-2 font-medium capitalize text-slate-900">{scan.status}</span></p>
            <p className="text-slate-600">Sources responding <span className="ml-2 font-medium text-slate-900">{scan.result?.successful_sources ?? 0}</span></p>
          </div>
          {scan.result?.analysis_pending && <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-800">Some analysis is still processing. The result may update in your scan history.</p>}
        </section>}

        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <div><h2 className="text-base font-semibold text-slate-900">Recent scans</h2><p className="mt-1 text-xs text-slate-500">Your latest URL checks</p></div>
            {history.length > 0 && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800">{history.length} shown</span>}
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/40">
            {historyLoading ? <p className="px-5 py-8 text-center text-sm text-slate-500">Loading scan history…</p> : history.length === 0 ? <div className="px-5 py-10 text-center"><Clock3 className="mx-auto h-5 w-5 text-slate-400" /><p className="mt-2 text-sm font-medium text-slate-700">No scans yet</p><p className="mt-1 text-xs text-slate-500">Your completed URL scans will appear here.</p></div> : <ul className="divide-y divide-slate-100">
              {history.slice(0, 8).map((item) => <li key={item.scan_id} className="flex flex-col gap-2 px-5 py-4 hover:bg-blue-50/60 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800">{item.url}</p><p className="mt-1 text-xs text-slate-500">{item.created_at ? new Date(item.created_at).toLocaleString() : "Date unavailable"}</p></div>
                <span className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${verdictStyle(item.verdict)}`}>{item.verdict || "unknown"}</span>
              </li>)}
            </ul>}
          </div>
        </section>
    </FeatureLayout>
  );
}
