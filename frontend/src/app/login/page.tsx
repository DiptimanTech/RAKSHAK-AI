"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { SignInCard } from "../../components/auth/SignInCard";
import { api } from "../../lib/api";
import { friendlyAuthError, loginUser, logoutUser } from "../../lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginUser(email.trim(), password);
      const { data } = await api.get<{ user: { role: string; password_change_required?: boolean } }>("/auth/session");
      const role = data.user.role;
      const requestedContinue = new URLSearchParams(window.location.search).get("continue");
      const safeContinue = requestedContinue?.startsWith("/organization/invite?") || requestedContinue?.startsWith("/dashboard/family/invite?") ? requestedContinue : "";
      if (data.user.password_change_required) {
        router.replace("/first-login-password");
      } else if (safeContinue) {
        router.replace(safeContinue);
      } else if (role === "super_admin" || role === "legacy_admin") {
        router.replace("/dashboard/admin");
      } else if (role === "org_admin") {
        router.replace("/dashboard/org-admin");
      } else if (role === "employee") {
        router.replace("/dashboard");
      } else if (role === "support") {
        router.replace("/support");
      } else {
        router.replace("/dashboard");
      }
      router.refresh();
    } catch (loginError) {
      const detail = (loginError as { response?: { data?: { detail?: { code?: string } | string } } })?.response?.data?.detail;
      if (detail && typeof detail === "object" && detail.code === "account_blocked") {
        await logoutUser();
        setError("This account is blocked. Contact support for assistance.");
        setLoading(false);
        return;
      }
      if ((loginError as { response?: { status?: number } })?.response?.status) {
        await logoutUser();
      }
      setError(friendlyAuthError(loginError));
    } finally {
      setLoading(false);
    }
  }

  return <SignInCard email={email} password={password} setEmail={setEmail} setPassword={setPassword}
    onSubmit={handleSubmit} busy={loading} error={error} />;
}
