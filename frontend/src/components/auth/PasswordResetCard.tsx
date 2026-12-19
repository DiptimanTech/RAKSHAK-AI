"use client";

import { useState, type FormEvent } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { ArrowLeft, LoaderCircle, Mail, MailCheck } from "lucide-react";
import { auth } from "../../lib/firebase";
import { AccountCard, accountButton, accountInput } from "./AccountCard";

type PasswordResetProps = {
  email: string;
  setEmail: (value: string) => void;
  support: boolean;
  onBack: () => void;
};

export function PasswordResetCard({ email, setEmail, support, onBack }: PasswordResetProps) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function requestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || sent) return;
    setError("");
    setSending(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSent(true);
    } catch (requestError) {
      const code = (requestError as { code?: string })?.code;
      // Give the same confirmation regardless of whether the address is registered.
      if (code === "auth/user-not-found" || code === "auth/user-disabled") {
        setSent(true);
      } else if (code === "auth/invalid-email") {
        setError("Enter a valid email address.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many requests. Please wait a few minutes before trying again.");
      } else if (code === "auth/network-request-failed") {
        setError("Check your internet connection and try again.");
      } else {
        setError("We couldn't send the reset email. Please try again later.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <AccountCard support={support} title={sent ? "Check your inbox" : "Reset your password"}
      description={sent
        ? "If this email is eligible for a reset, you’ll receive a link to choose a new password."
        : support
          ? "Enter your support team email to request a password reset link."
          : "Enter your account email to request a password reset link."}>
      {sent ? (
        <div className="mt-6">
          <div role="status" className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-blue-950">
            <MailCheck className="mt-0.5 shrink-0 text-blue-700" size={20} aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold">{email.trim()}</p>
              <p className="mt-1 leading-5 text-slate-600">Check your spam folder if the email doesn’t arrive in a few minutes.</p>
            </div>
          </div>
          <button type="button" onClick={() => setSent(false)} className="mt-2 min-h-11 text-sm font-semibold text-blue-700 hover:underline">
            Use another email
          </button>
        </div>
      ) : (
        <form onSubmit={requestReset} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reset-email" className="mb-1.5 block text-sm font-semibold text-slate-700">Email address</label>
            <input id="reset-email" name="email" type="email" autoComplete="email" placeholder="you@example.com"
              required autoFocus disabled={sending} value={email} className={accountInput}
              onChange={event => { setEmail(event.target.value); setError(""); }} />
          </div>
          {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
          <button type="submit" disabled={sending} className={accountButton}>
            {sending ? <><LoaderCircle size={17} className="animate-spin" /> Sending…</> : <><Mail size={17} /> Send reset link</>}
          </button>
        </form>
      )}
      <div className="mt-5 border-t border-slate-100 pt-3 text-center">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 hover:underline">
          <ArrowLeft size={16} /> Back to sign in
        </button>
      </div>
    </AccountCard>
  );
}
