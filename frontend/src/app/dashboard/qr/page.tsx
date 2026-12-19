"use client";

import { FeatureLayout } from "../../../components/dashboard/FeatureLayout";
import { useWorkspaceAccess } from "../../../components/dashboard/FeatureFrame";
import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, FileImage, LoaderCircle, ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { IScannerControls } from "@zxing/browser";
import { api } from "../../../lib/api";
import { saveLinkProtectionResult, saveProtectionResult } from "../../../lib/protection-summary";

type SourceResult = {
  success?: boolean;
  status?: string;
  provider?: string;
  found?: boolean;
  stats?: { malicious?: number; suspicious?: number };
} | null;
type ScanRecord = {
  url: string;
  status: string;
  verdict: string;
  result?: {
    analysis_pending?: boolean;
    successful_sources?: number;
    sources?: Record<string, SourceResult>;
  } | null;
};
type ScanResponse = { success: boolean; message: string; scan: ScanRecord };
type QrAnalysis = { kind: "unsupported"; value: string } | { kind: "url"; scan: ScanRecord };

function verdictStyle(verdict: string) {
  switch (verdict.toLowerCase()) {
    case "safe": return "bg-emerald-50 text-emerald-800 ring-emerald-200";
    case "malicious": return "bg-rose-50 text-rose-800 ring-rose-200";
    case "suspicious": return "bg-amber-50 text-amber-800 ring-amber-200";
    default: return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

function verdictMessage(scan: ScanRecord) {
  const verdict = scan.verdict.toLowerCase();
  if (verdict === "malicious") return "Threat indicators were found for this destination. Do not open it or enter personal information.";
  if (verdict === "suspicious") return "Some signals look suspicious. Avoid opening this destination until you can verify it independently.";
  if (verdict === "safe" && scan.result?.analysis_pending) return "No threat was found in the checks completed so far, but another analysis is still processing. Wait before trusting this link.";
  if (verdict === "safe") return "The responding sources found no known threat. This cannot guarantee that a link is safe, so check that the domain is the one you expect.";
  return "We could not verify this destination. Treat it as untrusted and do not open it unless you can confirm it another way.";
}

function getSourceStatus(source: SourceResult) {
  if (!source) return "Unavailable";
  if (source.found === true) return "Threat listed";
  if (source.status === "submitted") return "Analysis pending";
  if (source.found === false) return "No listing found";
  if (source.success) return source.status?.replace(/_/g, " ") ?? "Checked";
  return source.status?.replace(/_/g, " ") ?? "Unavailable";
}

async function getErrorMessage(error: unknown) {
  const response = (error as { response?: { data?: { detail?: string } } })?.response;
  return response?.data?.detail ?? "We couldn't analyze this QR destination. Check your connection and try again.";
}

export default function QrAnalysisPage() {
  const { user, fallback } = useWorkspaceAccess();
  const videoRef = useRef<HTMLVideoElement>(null);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const cameraControls = useRef<IScannerControls | null>(null);
  const cameraRequested = useRef(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<QrAnalysis | null>(null);

  useEffect(() => () => {
    cameraRequested.current = false;
    cameraControls.current?.stop();
  }, []);

  function stopCamera() {
    cameraRequested.current = false;
    cameraControls.current?.stop();
    cameraControls.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }

  async function analyzeValue(rawValue: string) {
    const value = rawValue.trim();
    setError("");
    setAnalysis(null);
    let destination: URL;
    try {
      destination = new URL(value);
    } catch {
      setAnalysis({ kind: "unsupported", value });
      saveProtectionResult(user?.uid, { tool: "qr", outcome: "unsupported" });
      return;
    }

    if (destination.protocol !== "http:" && destination.protocol !== "https:") {
      setAnalysis({ kind: "unsupported", value });
      saveProtectionResult(user?.uid, { tool: "qr", outcome: "unsupported" });
      return;
    }

    setBusy(true);
    try {
      const { data } = await api.post<ScanResponse>("/qr/analyze", { url: destination.href });
      setAnalysis({ kind: "url", scan: data.scan });
      saveLinkProtectionResult(user?.uid, "qr", data.scan);
    } catch (requestError) {
      setError(await getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function scanImage(file: File) {
    setError("");
    setAnalysis(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file containing a QR code.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("That image is larger than 10 MB. Choose a smaller photo and try again.");
      return;
    }
    setBusy(true);
    const imageUrl = URL.createObjectURL(file);
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const result = await new BrowserQRCodeReader().decodeFromImageUrl(imageUrl);
      await analyzeValue(result.getText());
    } catch {
      setError("No readable QR code was found in that image. Try a clearer, well-lit photo with the full code in frame.");
    } finally {
      URL.revokeObjectURL(imageUrl);
      setBusy(false);
    }
  }

  async function startCamera() {
    setError("");
    setAnalysis(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("Live camera scanning requires a secure HTTPS page. Open RAKSHAK AI using its HTTPS address and allow camera access. The photo option is separate.");
      return;
    }

    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const reader = new BrowserQRCodeReader();
      cameraRequested.current = true;
      setCameraActive(true);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview is unavailable.");
      let codeHandled = false;
      const controls = await reader.decodeFromVideoDevice(undefined, video, (result, _error, activeControls) => {
        if (!result || codeHandled || !cameraRequested.current) return;
        codeHandled = true;
        cameraRequested.current = false;
        activeControls.stop();
        cameraControls.current = null;
        setCameraActive(false);
        void analyzeValue(result.getText());
      });
      if (codeHandled || !cameraRequested.current) {
        controls.stop();
        cameraControls.current = null;
      } else {
        cameraControls.current = controls;
      }
    } catch {
      stopCamera();
      setError("The live camera could not start. Check this site's camera permission and make sure you opened the HTTPS address.");
    }
  }

  if (!user) return fallback;

  return (
    <FeatureLayout title="QR code analysis" description="Scan a QR code before visiting its destination. We check web links against AI analysis and threat intelligence sources.">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-7">
          <h2 className="mb-4 text-lg font-bold tracking-tight text-blue-950">Scan from your camera or a photo</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={startCamera} disabled={busy || cameraActive} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-sky-900/10 transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60">
              <Camera className="h-4 w-4" /> Open camera
            </button>
            <label className={`inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 ${busy ? "pointer-events-none opacity-60" : ""}`}>
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileImage className="h-4 w-4" />}
              Choose QR image
              <input ref={captureInputRef} type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy || cameraActive} onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void scanImage(file);
              }} />
            </label>
          </div>
          <p className="mt-4 text-xs leading-5 text-slate-500">Open camera starts a live scan. Mobile browsers require HTTPS for live camera access. The separate photo option decodes an image in your browser; only an HTTP or HTTPS destination is sent for threat analysis.</p>

          {cameraActive && <div className="relative mt-5 overflow-hidden rounded-2xl bg-slate-950">
            <video ref={videoRef} autoPlay muted playsInline className="max-h-[480px] min-h-64 w-full object-contain" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="aspect-square w-56 max-w-[85%] rounded-2xl border-2 border-sky-300 shadow-[0_0_0_999px_rgba(2,6,23,0.35)]" /></div>
            <button type="button" onClick={stopCamera} aria-label="Close camera" className="absolute right-3 top-3 rounded-full bg-slate-950/70 p-2 text-white transition hover:bg-slate-950"><X className="h-4 w-4" /></button>
            <p className="absolute inset-x-0 bottom-3 text-center text-xs font-medium text-white">Point the camera at a QR code</p>
          </div>}

          {busy && !cameraActive && <p className="mt-5 flex items-center gap-2 text-sm text-sky-800" role="status"><LoaderCircle className="h-4 w-4 animate-spin" /> Reading and checking the QR code…</p>}
          {error && <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800">{error}</div>}
        </section>

        {analysis?.kind === "unsupported" && <section aria-live="polite" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-7">
          <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" /><div className="min-w-0"><h2 className="text-sm font-semibold text-amber-950">QR code detected, destination not supported</h2><p className="mt-1 text-sm leading-6 text-amber-900">This code does not contain a standard HTTP or HTTPS website link, so we could not check its destination. We have not opened it. Treat unfamiliar QR content with caution.</p><p className="mt-3 break-all rounded-lg bg-white/70 p-3 font-mono text-xs text-slate-700">{analysis.value || "The QR code contains no readable text."}</p></div></div>
        </section>}

        {analysis?.kind === "url" && <section aria-live="polite" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Decoded destination</p><p className="mt-2 break-all text-sm font-medium text-slate-800">{analysis.scan.url}</p></div>
            <span className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold capitalize ring-1 ring-inset ${verdictStyle(analysis.scan.verdict)}`}>
              {analysis.scan.verdict.toLowerCase() === "malicious" ? <ShieldAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {analysis.scan.verdict || "unknown"}
            </span>
          </div>
          <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">{verdictMessage(analysis.scan)}</p>
          <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <p className="text-xs text-slate-500">Scan status <span className="ml-1 font-medium capitalize text-slate-800">{analysis.scan.status}</span></p>
            <p className="text-xs text-slate-500">Sources responding <span className="ml-1 font-medium text-slate-800">{analysis.scan.result?.successful_sources ?? 0}</span></p>
          </div>
          {analysis.scan.result?.sources && <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {Object.entries(analysis.scan.result.sources).map(([key, source]) => <div key={key} className="rounded-xl border border-slate-200 px-3 py-2.5"><p className="text-xs font-medium text-slate-800">{source?.provider ?? key}</p><p className="mt-1 text-xs capitalize text-slate-500">{getSourceStatus(source)}</p></div>)}
          </div>}
          {analysis.scan.result?.analysis_pending && <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-900">Some analysis is still processing. Keep the QR code destination closed until the check is complete.</p>}
        </section>}

        <div className="mt-6 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-xs leading-5 text-sky-900"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><p>A clean result means no threat was found by the sources that responded; it cannot guarantee a website is safe. Never enter payment or sign-in details on a site you don't trust.</p></div>
    </FeatureLayout>
  );
}
