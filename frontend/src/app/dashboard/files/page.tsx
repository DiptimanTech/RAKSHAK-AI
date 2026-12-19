"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, FileCheck2, FileUp, LoaderCircle } from "lucide-react";
import { isAxiosError } from "axios";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";
import { auth } from "../../../lib/firebase";
import { saveFileProtectionResult } from "../../../lib/protection-summary";

type FileRecord = { file_id?: string; filename?: string; name?: string; created_at?: string; size_bytes?: number; status?: string };
type Validation = {
  filename: string;
  size_bytes: number;
  message: string;
  sha256: string;
  scan: { status: "submitted" } | {
    status: "report_found";
    stats: { malicious?: number; suspicious?: number; harmless?: number; undetected?: number };
  };
};

const MAX_FILE_SIZE = 200 * 1024 * 1024;

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

export default function FileSafetyPage() {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [validation, setValidation] = useState<Validation | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    api.get<{ files: FileRecord[] }>("/files/my-files")
      .then(({ data }) => setFiles(data.files ?? []))
      .catch((requestError) => setError(getApiError(requestError, "Your file records could not be loaded.")))
      .finally(() => setLoading(false));
  }, []);

  function selectFile(file?: File) {
    if (!file) return;
    setValidation(null);
    setSelectedFile(null);
    if (file.size > MAX_FILE_SIZE || file.size === 0) {
      setError(file.size === 0 ? "The selected file is empty." : "File exceeds the 200 MB size limit.");
      return;
    }
    setError("");
    setSelectedFile(file);
  }

  async function scanFile() {
    if (!selectedFile || uploading) return;
    setUploading(true);
    setProgress(0);
    setError("");
    setValidation(null);
    const uid = auth.currentUser?.uid;
    const form = new FormData();
    form.append("file", selectedFile);
    try {
      const { data } = await api.post<Validation>("/files/validate", form, {
        params: { scan: true },
        onUploadProgress: ({ progress }) => {
          if (progress !== undefined) setProgress(Math.floor(progress * 100));
        },
      });
      setValidation(data);
      saveFileProtectionResult(uid, data.scan);
      setSelectedFile(null);
    } catch (requestError) {
      const fallback = isAxiosError(requestError) && requestError.response?.status === 413
        ? "The connection rejected this upload as too large. Try a smaller file or use a connection that supports 200 MB uploads."
        : "This file could not be checked. Please try again.";
      setError(getApiError(requestError, fallback));
    } finally {
      setUploading(false);
    }
  }

  return <FeatureFrame title="File safety" description="Check a file of up to 200 MB with VirusTotal.">
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <label htmlFor="safety-file" className="group flex min-h-54 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-linear-to-b from-blue-50 to-white p-5 text-center transition hover:border-blue-500">
        {uploading ? <LoaderCircle className="h-7 w-7 animate-spin text-sky-700" /> : <span className="grid size-14 place-items-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-200 transition-transform motion-safe:group-hover:translate-x-1"><FileUp size={25} /></span>}
        <span className="mt-4 text-base font-semibold text-blue-950">{uploading ? "Checking file…" : "Choose a file to scan"}</span>
        <span className="mt-1 text-xs text-slate-500">Any file extension · maximum 200 MB</span>
        <input id="safety-file" type="file" disabled={uploading} className="sr-only" onChange={(event) => { selectFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      </label>
      <p className="mt-4 text-xs leading-5 text-slate-600">
        We check for an existing report by file hash. If there is no report, the file is sent to public VirusTotal and may be shared. Choose only files you’re allowed to share.
      </p>
      {selectedFile && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-blue-950">{selectedFile.name}</p>
          <p className="mt-0.5 text-xs text-slate-600">{formatSize(selectedFile.size)}</p>
          {uploading && <p role="status" className="mt-1 text-xs text-blue-800">
            {progress === 100 ? "Checking with VirusTotal…" : progress > 0 ? `Uploading… ${progress}%` : "Uploading…"}
          </p>}
        </div>
        <button type="button" onClick={() => void scanFile()} disabled={uploading}
          className="min-h-11 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          Scan with VirusTotal
        </button>
      </div>}
      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {validation && <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
        <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
        <div className="min-w-0 text-sm text-blue-950">
          <p className="font-semibold">{validation.scan.status === "submitted" ? "Scan pending" : "Existing report found"}</p>
          <p className="mt-1">{validation.filename} · {formatSize(validation.size_bytes)}</p>
          <p className="mt-1 text-xs text-slate-700">{validation.message}</p>
          {validation.scan.status === "report_found" && validation.scan.stats.malicious !== undefined && <p className="mt-2 text-xs font-medium">
            Malicious detections {validation.scan.stats.malicious} · Suspicious detections {validation.scan.stats.suspicious ?? 0}
          </p>}
          <a href={`https://www.virustotal.com/gui/file/${encodeURIComponent(validation.sha256)}`} target="_blank" rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline">
            Open VirusTotal report <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </div>}
    </div>
    <section className="mt-7"><h2 className="mb-3 text-base font-semibold text-slate-900">Previously stored file records</h2>{loading ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Loading records…</p> : files.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No stored file records.</p> : <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">{files.map((file, index) => <li key={file.file_id ?? index} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:justify-between sm:gap-4"><span className="truncate text-sm font-medium text-slate-800">{file.filename ?? file.name ?? "File"}</span><span className="shrink-0 text-xs text-slate-500">{file.status ?? displayDate(file.created_at)}</span></li>)}</ul>}</section>
  </FeatureFrame>;
}
