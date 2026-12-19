"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileCheck2, FileSearch, LoaderCircle, Network, QrCode, Sparkles } from "lucide-react";
import { FeatureLayout } from "../../../components/dashboard/FeatureLayout";
import { useWorkspaceAccess } from "../../../components/dashboard/FeatureFrame";
import { api } from "../../../lib/api";
import {
  clearProtectionResults, detectionTiers, getProtectionScore, protectionTools, readProtectionResults, subscribeToProtectionResults,
  type DetectionTier, type Outcome, type ProtectionResult, type ProtectionTool,
} from "../../../lib/protection-summary";

const tiers: Record<DetectionTier, string> = {
  gemini: "Google Gemini", groq: "Groq", cerebras: "Cerebras",
  openrouter: "OpenRouter", mistral: "Mistral", local: "ModernBERT",
};

const tools = {
  url: { title: "Threat scan", href: "/dashboard/scan", icon: FileSearch, subject: "link" },
  qr: { title: "QR scanner", href: "/dashboard/qr", icon: QrCode, subject: "QR destination" },
  ip: { title: "IP validation", href: "/dashboard/ip", icon: Network, subject: "IP address" },
  file: { title: "File validation", href: "/dashboard/files", icon: FileCheck2, subject: "file" },
};

const status: Record<Outcome, { label: string; color: string; priority: number }> = {
  malicious: { label: "Threat detected", color: "bg-rose-50 text-rose-800", priority: 0 },
  suspicious: { label: "Suspicious", color: "bg-amber-50 text-amber-900", priority: 1 },
  pending: { label: "Analysis pending", color: "bg-sky-50 text-sky-800", priority: 2 },
  unknown: { label: "Inconclusive", color: "bg-slate-100 text-slate-700", priority: 2 },
  unsupported: { label: "Unsupported QR content", color: "bg-slate-100 text-slate-700", priority: 2 },
  no_flags: { label: "No threat flagged", color: "bg-blue-50 text-blue-800", priority: 3 },
};

function explain(result: ProtectionResult) {
  const { tool, outcome } = result;
  const subject = tools[tool].subject;
  switch (outcome) {
    case "malicious":
      return `The check found a strong threat signal for this ${subject}. Keep it closed and report it if you received it unexpectedly.`;
    case "suspicious":
      return tool === "ip"
        ? "AbuseIPDB flagged this address. Verify the network activity and check your logs before deciding whether to block it."
        : `The check found warning signs for this ${subject}. Confirm where it came from through a trusted channel before opening it.`;
    case "pending":
      return `A check for this ${subject} is still running. Return to the original tool or report for the result before proceeding.`;
    case "unknown":
      return `The check did not have enough information to judge this ${subject}. Try again later or verify the source independently.`;
    case "unsupported":
      return "The QR code did not contain a web address the scanner can check. Verify who supplied the code before using it.";
    case "no_flags":
      return `The available checks did not flag this ${subject}. Verify the source if it was unexpected, especially before entering details or opening a download.`;
  }
}

type Advice = {
  order: ProtectionTool[];
  tip: string;
  provider: Exclude<DetectionTier, "local"> | "rules";
  attempts: DetectionTier[];
};

function ProtectionSummary({ uid }: { uid: string }) {
  const [results, setResults] = useState(() => readProtectionResults(uid));
  const [configured, setConfigured] = useState<Partial<Record<DetectionTier, boolean>>>({});
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [clearError, setClearError] = useState(false);
  const adviceRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const request = new AbortController();
    api.get<{ configured: Partial<Record<DetectionTier, boolean>> }>("/protection/tiers", {
      signal: request.signal, timeout: 10000,
    }).then(({ data }) => setConfigured(data.configured)).catch(() => {});
    return () => request.abort();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToProtectionResults(() => {
      adviceRequest.current?.abort();
      adviceRequest.current = null;
      setResults(readProtectionResults(uid));
      setAdvice(null);
      setBusy(false);
      setUnavailable(false);
      setClearError(false);
    });
    return () => {
      unsubscribe();
      adviceRequest.current?.abort();
    };
  }, [uid]);

  async function getAdvice() {
    if (adviceRequest.current || results.length === 0) return;
    const request = new AbortController();
    adviceRequest.current = request;
    setBusy(true);
    setUnavailable(false);
    try {
      const { data } = await api.post<Advice>("/protection/advice", {
        findings: results.map(({ tool, outcome }) => ({ tool, outcome })),
      }, { signal: request.signal, timeout: 42000 });
      if (!request.signal.aborted) setAdvice(data);
    } catch {
      if (!request.signal.aborted) {
        setAdvice(null);
        setUnavailable(true);
      }
    } finally {
      if (adviceRequest.current === request) {
        adviceRequest.current = null;
        setBusy(false);
      }
    }
  }

  const localOrder = [...results].sort((a, b) => status[a.outcome].priority - status[b.outcome].priority);
  const order = advice?.order ?? localOrder.map(item => item.tool);
  const missing = protectionTools.filter(tool => !results.some(item => item.tool === tool));
  const { score, flagged, uncertain, noFlags } = getProtectionScore(results);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-blue-950">Your latest checks</h2>
            <p className="mt-1 text-sm text-slate-600">Run a Protection check in this tab to add its latest result here.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{results.length} of 4 tools checked</span>
            {results.length > 0 && <button type="button" onClick={() => setClearError(!clearProtectionResults(uid))}
              className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Clear summary
            </button>}
          </div>
        </div>
        {clearError && <p role="alert" className="mt-4 text-sm text-rose-800">The summary could not be cleared. Please try again.</p>}
        {results.length === 0 && <p role="status" className="mt-4 text-sm text-slate-600">No active summary. Your next check will start a new one.</p>}
        {results.length > 0 && <>
          <div aria-live="polite" className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
            <h3 className="text-sm font-semibold text-blue-950">Protection summary score</h3>
            <p className="mt-1 text-lg font-bold tabular-nums text-blue-950">
              {score === null ? "Awaiting a conclusive result" : `${score}/100`}
            </p>
            <p className="mt-1 text-sm text-slate-700">
              {flagged} flagged · {uncertain} pending or inconclusive · {noFlags} with no threat flagged
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-600">
              Based on the share of conclusive checks with no threat flagged. Pending, inconclusive, and unsupported results are excluded. A high score does not guarantee safety.
            </p>
          </div>
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-slate-700">AI can prioritize next steps using the tool names and outcomes. Your scanned items stay out of this request.</p>
              <button type="button" disabled={busy} onClick={() => void getAdvice()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                {busy ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
                {busy ? "Preparing advice…" : "Prioritize with AI"}
              </button>
            </div>
            {advice && <div role="status" className="mt-3 border-t border-blue-100 pt-3">
              <p className="text-sm font-semibold text-blue-950">{advice.provider === "rules" ? "Local guidance" : `Guidance prioritized by ${tiers[advice.provider]}`}</p>
              <p className="mt-1 text-sm text-slate-700">{advice.tip}</p>
            </div>}
            {unavailable && <p role="status" className="mt-3 text-sm text-slate-700">AI advice is unavailable. Your original results and local guidance are shown below.</p>}
          </div>
        </>}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {[...order, ...missing].map(tool => {
            const { title, href, icon: Icon } = tools[tool];
            const result = results.find(item => item.tool === tool);
            const badge = result ? status[result.outcome] : { label: "No result in this tab", color: "bg-slate-100 text-slate-700" };
            return <article key={tool} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold text-slate-900"><Icon size={17} className="text-blue-700" aria-hidden="true" />{title}</h3>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge.color}`}>{badge.label}</span>
              </div>
              {result && <>
                <p className="mt-2 text-sm leading-6 text-slate-700">{explain(result)}</p>
                <p className="mt-2 text-xs text-slate-600">
                  {new Date(result.checkedAt).toLocaleString()}
                  {result.provider && detectionTiers.includes(result.provider) && ` · Detection AI ${tiers[result.provider]}`}
                  {tool === "ip" && Number.isInteger(result.score) && ` · AbuseIPDB ${result.score}/100`}
                  {result.pending && result.outcome !== "pending" && " · Additional analysis pending"}
                </p>
              </>}
              <Link href={href} className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">
                Open {title.toLowerCase()} <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </article>;
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-lg font-bold text-blue-950">Six-tier AI detection</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">Link and QR checks try the next tier when the current one is unavailable. ModernBERT runs locally when a trained classifier is installed.</p>
        <ol className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {detectionTiers.map((tier, index) => <li key={tier} className="rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-3.5">
            <p className="text-xs font-medium text-blue-700">Tier {index + 1}{tier === "local" && " · Offline"}</p>
            <p className="mt-1 text-sm font-bold text-blue-950">{tiers[tier]}</p>
            <p className="mt-1 text-xs text-slate-600">
              {configured[tier] === true ? "Configured" : configured[tier] === false ? "Setup required" : "Status unavailable"}
            </p>
          </li>)}
        </ol>
        <p className="mt-4 flex items-start gap-2 text-sm leading-6 text-slate-600">
          <CheckCircle2 size={17} className="mt-1 shrink-0 text-blue-700" aria-hidden="true" />
          File checks use VirusTotal and IP checks use AbuseIPDB. This page explains their results alongside the link and QR results.
        </p>
      </section>
    </div>
  );
}

export default function ProtectionSummaryPage() {
  const { user, fallback } = useWorkspaceAccess();
  if (!user) return fallback;
  return <FeatureLayout title="Protection summary" description="Understand what each protection check found and what to do next.">
    <ProtectionSummary key={user.uid} uid={user.uid} />
  </FeatureLayout>;
}
