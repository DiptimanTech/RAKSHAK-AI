"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, LoaderCircle, RefreshCw } from "lucide-react";
import { initializeRecaptchaConfig } from "firebase/auth";
import { auth } from "../../lib/firebase";
import { AccountCard, accountButton, accountInput } from "./AccountCard";
import { PasswordField } from "./PasswordField";
import { PasswordResetCard } from "./PasswordResetCard";

type SignInProps = {
  email: string;
  password: string;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  busy: boolean;
  error: string;
  support?: boolean;
};

function newQuestion() {
  const [first, second] = crypto.getRandomValues(new Uint8Array(2));
  return { a: 2 + first % 9, b: 1 + second % 9, expires: Date.now() + 5 * 60_000 };
}

export function SignInCard({ email, password, setEmail, setPassword, onSubmit, busy, error, support = false }: SignInProps) {
  const prefix = support ? "support" : "login";
  const [question, setQuestion] = useState<ReturnType<typeof newQuestion> | null>(null);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState("");
  const [recovery, setRecovery] = useState<"hidden" | "available" | "open">("hidden");
  const answerField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuestion(newQuestion());
    // Organization invitations reuse /login and keep their existing setup flow.
    const destination = new URLSearchParams(window.location.search).get("continue");
    if (!destination?.startsWith("/organization/")) setRecovery("available");
    // Firebase also requests the provider configuration during sign-in if preload fails.
    void initializeRecaptchaConfig(auth).catch(() => undefined);
  }, []);

  function renew(message = "") {
    setQuestion(newQuestion());
    setFeedback(message);
    setAnswer("");
    answerField.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !question) return;
    if (Date.now() >= question.expires) {
      renew("That question expired. Please answer the new one.");
      return;
    }
    if (!answer || Number(answer) !== question.a + question.b) {
      renew("That answer was incorrect. Try the new question.");
      return;
    }
    setFeedback("");
    setAnswer("");
    setQuestion(newQuestion());
    void onSubmit(event);
  }

  if (recovery === "open") {
    return <PasswordResetCard email={email} setEmail={setEmail} support={support}
      onBack={() => { setRecovery("available"); renew(""); }} />;
  }

  return (
    <AccountCard support={support} title={support ? "Sign in to the support desk" : "Sign in to your account"}
      description={support ? "Manage customer tickets and SOS alerts with your team account." : "Use your personal or organization email to continue."}>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor={prefix + "-email"} className="mb-1.5 block text-sm font-semibold text-slate-700">Email address</label>
          <input id={prefix + "-email"} name="email" type="email" autoComplete="username" placeholder="you@example.com"
            required value={email} onChange={event => setEmail(event.target.value)} className={accountInput} />
        </div>
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2">
            <label htmlFor={prefix + "-password"} className="text-sm font-semibold text-slate-700">Password</label>
            {recovery === "available" && <button type="button" disabled={busy}
              onClick={() => { setPassword(""); setRecovery("open"); }}
              className="rounded text-xs font-semibold text-blue-700 hover:underline disabled:opacity-60 sm:text-sm">
              Forgot password?
            </button>}
          </div>
          <PasswordField id={prefix + "-password"} name="password" autoComplete="current-password" placeholder="Enter your password"
            required value={password} onChange={setPassword} inputClassName={accountInput} />
        </div>
        <div className="rounded-xl border border-blue-100 bg-blue-50/65 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={prefix + "-answer"} className="min-w-20 flex-1 text-xs font-semibold text-blue-900">
              Human check
              <span aria-live="polite" aria-atomic="true" className="mt-0.5 block text-base font-bold tracking-wide tabular-nums">
                {question ? `${question.a} + ${question.b} = ?` : "Loading…"}
              </span>
            </label>
            <input ref={answerField} id={prefix + "-answer"} inputMode="numeric" autoComplete="off" required maxLength={2}
              placeholder="Answer" disabled={busy || !question} value={answer}
              onChange={event => { setAnswer(event.target.value.replace(/\D/g, "")); setFeedback(""); }}
              aria-describedby={feedback ? prefix + "-feedback" : undefined}
              className="h-11 w-22 rounded-lg border border-blue-200 bg-white px-2 text-center text-sm text-slate-900" />
            <button type="button" aria-label="Get a new question" disabled={busy} onClick={() => renew()}
              className="grid size-11 place-items-center rounded-lg text-blue-700 hover:bg-blue-100">
              <RefreshCw size={17} />
            </button>
          </div>
          {feedback && <p role="alert" id={prefix + "-feedback"} className="mt-1.5 text-xs text-rose-800">{feedback}</p>}
        </div>
        {error && !feedback && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
        <button type="submit" disabled={busy || !question} className={accountButton}>
          {busy ? <><LoaderCircle size={17} className="animate-spin" /> Signing in…</> : <>{support ? "Sign in to support desk" : "Sign in"} <ArrowRight size={17} /></>}
        </button>
      </form>
      <div className="mt-5 border-t border-slate-100 pt-4 text-center text-sm leading-6 text-slate-600">
        {support ? <>
          <p>New team member? <Link href="/register" className="font-semibold text-blue-700 hover:underline">Create an account</Link> and ask an administrator for the Support team role.</p>
          <Link href="/login" className="mt-2 inline-block font-semibold text-blue-700 hover:underline">Customer sign-in</Link>
        </> : <>
          <p>New to RAKSHAK AI? <Link href="/register" className="font-semibold text-blue-700 hover:underline">Create an account</Link></p>
          <Link href="/support" className="mt-2 inline-block text-xs font-semibold text-blue-700 hover:underline">Open the support desk</Link>
        </>}
      </div>
    </AccountCard>
  );
}
