import { auth } from "./firebase";

export const protectionTools = ["url", "qr", "ip", "file"] as const;
export type ProtectionTool = typeof protectionTools[number];
const outcomes = ["malicious", "suspicious", "pending", "no_flags", "unknown", "unsupported"] as const;
export type Outcome = typeof outcomes[number];
export const detectionTiers = ["gemini", "groq", "cerebras", "openrouter", "mistral", "local"] as const;
export type DetectionTier = typeof detectionTiers[number];

export type ProtectionResult = {
  tool: ProtectionTool;
  outcome: Outcome;
  checkedAt: number;
  provider?: DetectionTier;
  pending?: boolean;
  score?: number;
};

const storageKey = (uid: string) => `rakshak:protection-summary:v1:${uid}`;
const RESULTS_CHANGED = "rakshak:protection-results-changed";

export function subscribeToProtectionResults(onChange: () => void) {
  window.addEventListener(RESULTS_CHANGED, onChange);
  return () => window.removeEventListener(RESULTS_CHANGED, onChange);
}

export function readProtectionResults(uid: string): ProtectionResult[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(storageKey(uid)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ProtectionResult =>
      item != null && protectionTools.includes(item.tool) && outcomes.includes(item.outcome) &&
      Number.isFinite(item.checkedAt) && item.checkedAt > 0
    );
  } catch {
    return [];
  }
}

export function saveProtectionResult(uid: string | undefined, result: Omit<ProtectionResult, "checkedAt">) {
  if (!uid || auth.currentUser?.uid !== uid) return;
  try {
    const recent = readProtectionResults(uid).filter(item => item.tool !== result.tool);
    sessionStorage.setItem(storageKey(uid), JSON.stringify([...recent, { ...result, checkedAt: Date.now() }]));
    window.dispatchEvent(new Event(RESULTS_CHANGED));
  } catch {
    // Optional browser storage must never interrupt a protection check.
  }
}

export function clearProtectionResults(uid: string): boolean {
  if (auth.currentUser?.uid !== uid) return false;
  try {
    sessionStorage.removeItem(storageKey(uid));
    window.dispatchEvent(new Event(RESULTS_CHANGED));
    return true;
  } catch {
    return false;
  }
}

export function getProtectionScore(results: ProtectionResult[]) {
  const noFlags = results.filter(item => item.outcome === "no_flags").length;
  const flagged = results.filter(item => item.outcome === "malicious" || item.outcome === "suspicious").length;
  const conclusive = noFlags + flagged;
  return {
    noFlags,
    flagged,
    uncertain: results.length - conclusive,
    score: conclusive > 0 ? Math.round(100 * noFlags / conclusive) : null,
  };
}

export function saveLinkProtectionResult(uid: string | undefined, tool: "url" | "qr", scan: {
  verdict: string;
  result?: { analysis_pending?: boolean; sources?: Record<string, unknown> } | null;
}) {
  const ai = scan.result?.sources?.ai as { provider?: DetectionTier; status?: string } | null;
  const provider = ai?.status === "success" && ai.provider && detectionTiers.includes(ai.provider) ? ai.provider : undefined;
  const pending = scan.result?.analysis_pending === true;
  let outcome: Outcome = "unknown";
  if (scan.verdict === "malicious" || scan.verdict === "suspicious") outcome = scan.verdict;
  else if (pending) outcome = "pending";
  else if (scan.verdict === "safe") outcome = "no_flags";
  saveProtectionResult(uid, { tool, outcome, provider, pending });
}

export function saveFileProtectionResult(uid: string | undefined, scan: {
  status: "submitted" | "report_found";
  stats?: { malicious?: number; suspicious?: number; undetected?: number; harmless?: number };
}) {
  const stats = scan.stats;
  let outcome: Outcome = "unknown";
  if (scan.status === "submitted") outcome = "pending";
  else if ((stats?.malicious ?? 0) > 0) outcome = "malicious";
  else if ((stats?.suspicious ?? 0) > 0) outcome = "suspicious";
  else if ((stats?.undetected ?? 0) + (stats?.harmless ?? 0) > 0) outcome = "no_flags";
  saveProtectionResult(uid, { tool: "file", outcome });
}
