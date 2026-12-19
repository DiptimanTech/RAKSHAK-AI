"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { VersionBadge } from "../../components/ui/VersionBadge";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { PasswordField } from "../../components/auth/PasswordField";
import { api } from "../../lib/api";
import { getApiError } from "../../lib/feature-api";
import { logoutUser, useAuthUser } from "../../lib/auth";

export default function FirstLoginPasswordPage() {
  const router = useRouter();
  const { user, loading } = useAuthUser();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 12) { setError("Choose a password with at least 12 characters."); return; }
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    setSaving(true);
    try {
      await api.post("/auth/password-change/complete", { new_password: password });
      setPassword(""); setConfirmation("");
      await logoutUser();
      router.replace("/login?passwordChanged=1");
    } catch (requestError) { setError(getApiError(requestError, "Password could not be updated.")); }
    finally { setSaving(false); }
  }

  if (!loading && !user) return <main className="account-page"><section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center"><ShieldCheck className="mx-auto h-8 w-8 text-sky-700" /><h1 className="mt-3 text-xl font-semibold">Sign in to continue</h1><p className="mt-2 text-sm text-slate-600">Use the employee email and temporary password supplied by your organization.</p><button onClick={() => router.replace("/login")} className="mt-5 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white">Go to sign in</button>
    <div className="mt-4"><VersionBadge /></div>
  </section></main>;

  return <main className="account-page"><section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
    <div className="flex items-center justify-between gap-3">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><KeyRound className="h-6 w-6" /></div>
      <VersionBadge />
    </div>
    <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-sky-700">Account security</p><h1 className="mt-2 text-2xl font-bold text-slate-900">Choose your password</h1><p className="mt-2 text-sm leading-6 text-slate-600">Your organization created this account with a temporary password. Set a private password before opening the workspace.</p><form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4"><div><label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="first-login-password">New password</label><PasswordField id="first-login-password" name="new-password" required minLength={12} autoComplete="new-password" value={password} onChange={setPassword} inputClassName="min-h-12 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-sky-500" buttonClassName="rounded-r-lg" /></div><div><label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="first-login-password-confirm">Confirm new password</label><PasswordField id="first-login-password-confirm" name="new-password-confirm" required minLength={12} autoComplete="new-password" value={confirmation} onChange={setConfirmation} inputClassName="min-h-12 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-sky-500" buttonClassName="rounded-r-lg" /></div>{error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{error}</p>}<button disabled={saving || loading || !user} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{saving && <LoaderCircle className="h-4 w-4 animate-spin" />}Save password</button></form></section></main>;
}
