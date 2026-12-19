"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { VersionBadge } from "../../../components/ui/VersionBadge";
import { sendEmailVerification } from "firebase/auth";
import { BriefcaseBusiness, LoaderCircle, MailCheck } from "lucide-react";
import { api } from "../../../lib/api";
import { getApiError } from "../../../lib/feature-api";
import { useAuthUser } from "../../../lib/auth";

export default function OrganizationInvitePage() {
  const router = useRouter();
  const { user, loading } = useAuthUser();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  useEffect(() => { setToken(new URLSearchParams(window.location.search).get("token") ?? ""); }, []);
  useEffect(() => { setVerified(!!user?.emailVerified); }, [user?.emailVerified]);
  const continueUrl = typeof window === "undefined" ? "/organization/invite" : `${window.location.pathname}${window.location.search}`;
  const encodedContinue = encodeURIComponent(continueUrl);

  async function refreshVerification() {
    if (!user) return;
    setBusy(true); setError("");
    try { await user.reload(); await user.getIdToken(true); setVerified(user.emailVerified); if (!user.emailVerified) setNotice("Email is not verified yet. Open the verification email, then check again."); }
    catch (requestError) { setError(getApiError(requestError, "Verification status could not be refreshed.")); }
    finally { setBusy(false); }
  }

  async function sendVerification() {
    if (!user) return;
    setBusy(true); setError(""); setNotice("");
    try { await sendEmailVerification(user); setNotice(`Verification email sent to ${user.email}.`); }
    catch (requestError) { setError(getApiError(requestError, "Verification email could not be sent.")); }
    finally { setBusy(false); }
  }

  async function acceptInvite() {
    if (!token) { setError("This invitation link is incomplete."); return; }
    setBusy(true); setError(""); setNotice("");
    try { await api.post("/organization/invites/accept", { token }); router.replace("/dashboard/org-admin"); }
    catch (requestError) { setError(getApiError(requestError, "The organization invitation could not be accepted.")); }
    finally { setBusy(false); }
  }

  return <main className="account-page"><section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
    <div className="flex items-center justify-between gap-3">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><BriefcaseBusiness className="h-6 w-6" /></div>
      <VersionBadge />
    </div>
    <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-sky-700">Organization access</p><h1 className="mt-2 text-2xl font-bold text-slate-900">Accept administrator invitation</h1><p className="mt-2 text-sm leading-6 text-slate-600">Sign in with the invited email address, verify it, and accept the one-time link. The organization role is assigned by the server.</p>{!loading && !user ? <div className="mt-6 flex flex-col gap-3"><Link href={`/login?continue=${encodedContinue}`} className="rounded-lg bg-sky-700 px-4 py-3 text-center text-sm font-semibold text-white">Sign in</Link><Link href={`/register?continue=${encodedContinue}`} className="rounded-lg border border-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-700">Create account</Link></div> : user && <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-sm font-semibold text-slate-900">Signed in as {user.email}</p>{verified ? <button disabled={busy || !token} onClick={() => void acceptInvite()} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-60">{busy && <LoaderCircle className="h-4 w-4 animate-spin" />}Accept invitation</button> : <><p className="mt-2 text-xs leading-5 text-amber-800">Verify this email address before accepting the invitation.</p><button disabled={busy} onClick={() => void sendVerification()} className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-sky-200 bg-white px-4 text-sm font-semibold text-sky-800">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MailCheck className="h-4 w-4" />}Send verification email</button><button disabled={busy} onClick={() => void refreshVerification()} className="mt-2 min-h-9 w-full rounded-lg px-4 text-xs font-semibold text-slate-600">I verified it — check again</button></>}</div>}{error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{notice}</p>}</section></main>;
}
