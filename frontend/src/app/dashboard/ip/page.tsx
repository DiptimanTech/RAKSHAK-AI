"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle, Network, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { api } from "../../../lib/api";
import { auth } from "../../../lib/firebase";
import { saveProtectionResult } from "../../../lib/protection-summary";
import { displayDate, getApiError } from "../../../lib/feature-api";

type IPReport = {
  ip_address: string;
  ip_version: 4 | 6;
  verdict: "suspicious" | "not_flagged";
  abuse_confidence_score: number;
  suspicious_threshold: number;
  report_window_days: number;
  total_reports: number | null;
  last_reported_at: string | null;
  country_code: string | null;
  isp: string | null;
};

export default function IPValidationPage() {
  const [address, setAddress] = useState("");
  const [report, setReport] = useState<IPReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function checkAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!address.trim()) {
      setError("Enter a public IPv4 or IPv6 address.");
      return;
    }
    setBusy(true);
    setError("");
    setReport(null);
    const uid = auth.currentUser?.uid;
    try {
      const { data } = await api.post<IPReport>("/ip/validate", { ip_address: address.trim() }, { timeout: 25000 });
      setReport(data);
      saveProtectionResult(uid, {
        tool: "ip",
        outcome: data.verdict === "suspicious" ? "suspicious" : "no_flags",
        score: data.abuse_confidence_score,
      });
    } catch (requestError) {
      setError(getApiError(requestError, "The IP address could not be checked. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const suspicious = report?.verdict === "suspicious";

  return (
    <FeatureFrame title="IP validation" description="Check a public IPv4 or IPv6 address for reported abuse.">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <form onSubmit={checkAddress} className="flex min-h-54 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-linear-to-b from-blue-50 to-white p-5">
          <span className="grid size-14 place-items-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-200">
            <Network size={25} aria-hidden="true" />
          </span>
          <div className="mt-4 w-full max-w-2xl">
            <label htmlFor="validation-ip" className="text-sm font-semibold text-blue-950">IP address</label>
            <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
              <input
                id="validation-ip"
                type="text"
                placeholder="Enter a public IP address"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={64}
                required
                disabled={busy}
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setReport(null);
                  setError("");
                }}
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {busy ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <Search size={17} aria-hidden="true" />}
                {busy ? "Checking…" : "Check IP address"}
              </button>
            </div>
          </div>
        </form>

        <p className="mt-4 text-xs leading-5 text-slate-600">Reputation data comes from AbuseIPDB. Even a low score does not guarantee an address is safe.</p>
        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
        {report && (
          <section role="status" className={`mt-4 rounded-xl border p-4 sm:p-5 ${suspicious ? "border-amber-200 bg-amber-50" : "border-blue-100 bg-blue-50"}`}>
            <div className="flex items-start gap-2.5">
              {suspicious ? <ShieldAlert size={20} className="mt-0.5 shrink-0 text-amber-800" aria-hidden="true" /> : <ShieldCheck size={20} className="mt-0.5 shrink-0 text-blue-700" aria-hidden="true" />}
              <div className="min-w-0">
                <h2 className="font-semibold text-slate-900">{suspicious ? "Suspicious IP address" : "IP address not flagged as suspicious"}</h2>
                <p className="mt-1 text-sm text-slate-700">{report.ip_address} · IPv{report.ip_version}</p>
              </div>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-slate-600">Abuse confidence</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{report.abuse_confidence_score}/100</dd></div>
              <div><dt className="text-slate-600">Reports in {report.report_window_days} days</dt><dd className="mt-0.5 font-semibold text-slate-900">{report.total_reports ?? "Unavailable"}</dd></div>
              <div><dt className="text-slate-600">Last reported</dt><dd className="mt-0.5 text-slate-900">{report.last_reported_at ? displayDate(report.last_reported_at) : "Unavailable"}</dd></div>
              <div><dt className="text-slate-600">Network provider</dt><dd className="mt-0.5 wrap-anywhere text-slate-900">{report.isp || "Unavailable"}{report.country_code ? ` · ${report.country_code}` : ""}</dd></div>
            </dl>
            <p className="mt-4 text-xs leading-5 text-slate-600">RAKSHAK AI flags scores of {report.suspicious_threshold} or higher as suspicious.</p>
          </section>
        )}
      </section>
    </FeatureFrame>
  );
}
