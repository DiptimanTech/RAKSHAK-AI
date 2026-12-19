"use client";

import { FormEvent, useState } from "react";
import { SignInCard } from "../components/auth/SignInCard";
import { useRouter } from "next/navigation";
import { loginUser, friendlyAuthError } from "../lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const credential = await loginUser(email, password);
      const token = await credential.user.getIdTokenResult(true);
      router.replace(token.claims.admin === true ? "/dashboard/admin" : token.claims.support === true ? "/support" : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return <SignInCard email={email} password={password} setEmail={setEmail} setPassword={setPassword}
    onSubmit={handleSubmit} busy={loading} error={error} />;
}
