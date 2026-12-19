"use client";

import { FormEvent, useState } from "react";
import { AccountCard, accountButton, accountInput } from "../../components/auth/AccountCard";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { PasswordField } from "../../components/auth/PasswordField";
import { registerUser, friendlyAuthError } from "../../lib/auth";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerUser(name, email, password);
      const requestedContinue = new URLSearchParams(window.location.search).get("continue");
      const safeContinue = requestedContinue?.startsWith("/organization/invite?") || requestedContinue?.startsWith("/dashboard/family/invite?") ? requestedContinue : "";
      router.push(safeContinue || "/dashboard");
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AccountCard title="Create your account" description="Set up your personal security workspace.">
      <form onSubmit={handleSubmit} className="mt-7 space-y-5">
        <label htmlFor="register-name" className="block text-sm font-semibold text-slate-700">Full name
          <input
            id="register-name"
            type="text"
            name="name"
            autoComplete="name"
            placeholder="Your full name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${accountInput} mt-2`}
          />
        </label>
        <label htmlFor="register-email" className="block text-sm font-semibold text-slate-700">Email address
          <input
            id="register-email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${accountInput} mt-2`}
          />
        </label>
        <div>
          <label htmlFor="register-password" className="block text-sm font-semibold text-slate-700">Password</label>
          <div className="mt-2">
            <PasswordField
              id="register-password"
              name="password"
              autoComplete="new-password"
              placeholder="At least 6 characters"
              required
              minLength={6}
              value={password}
              onChange={setPassword}
              inputClassName={accountInput}
            />
          </div>
          <span className="mt-2 block text-xs font-normal text-slate-500">Use at least 6 characters for your password.</span>
        </div>

        {error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className={accountButton}
        >
          {loading ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Creating your account…</> : <>Create account <ArrowRight className="h-4 w-4" /></>}
        </button>
      </form>

      <p className="mt-7 text-center text-sm text-slate-500">Already have an account? <Link href="/login" className="font-semibold text-sky-700 hover:text-sky-900">Sign in</Link></p>
    </AccountCard>
  );
}
