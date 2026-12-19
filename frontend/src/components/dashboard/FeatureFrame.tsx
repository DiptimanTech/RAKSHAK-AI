"use client";

import { FeatureLayout, WorkspaceLoading } from "./FeatureLayout";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { logoutUser, useAuthUser } from "../../lib/auth";
import { api } from "../../lib/api";
import { auth } from "../../lib/firebase";

type AccessRole = "user" | "admin" | "support";

type FeatureFrameProps = {
  title: string;
  description: string;
  children: ReactNode;
  showDashboardLink?: boolean;
  showSignOut?: boolean;
  accessRole?: AccessRole;
  wide?: boolean;
};

export function isAccessDenied(error: unknown) {
  const { code, response } = (error ?? {}) as { code?: string; response?: { status?: number } };
  return response?.status === 401 || response?.status === 403 ||
    ["auth/user-disabled", "auth/user-token-expired", "auth/invalid-user-token", "auth/user-not-found"].includes(code ?? "");
}

export function VerificationUnavailable({ onSignOut }: { onSignOut: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-blue-50/60 p-5">
      <section className="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-6 text-center shadow-sm">
        <h1 className="text-lg font-bold text-blue-950">Unable to verify your session</h1>
        <p role="alert" className="mt-2 text-sm text-slate-600">Check your connection and try again. You’re still signed in.</p>
        <div className="mt-5 flex justify-center gap-3">
          <button type="button" className="rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800" onClick={() => window.location.reload()}>Try again</button>
          <button type="button" className="rounded-xl border border-blue-100 px-4 py-3 text-sm font-semibold text-blue-800 hover:bg-blue-50" onClick={onSignOut}>Sign out</button>
        </div>
      </section>
    </main>
  );
}

export function useWorkspaceAccess(accessRole: AccessRole | "overview" = "user") {
  const router = useRouter();
  const { user, loading } = useAuthUser();
  const [verified, setVerified] = useState<{ user: User; role: string; access: typeof accessRole } | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function verifyAccess() {
      if (loading) return;
      if (!user) {
        if (!cancelled) router.replace("/login");
        return;
      }

      setVerified(null);
      setUnavailable(false);
      try {
        const token = await user.getIdTokenResult();
        if (cancelled || user !== auth.currentUser) return;
        const isAdmin = token.claims.admin === true;
        const isSupport = token.claims.support === true;
        const roleMatches = accessRole === "admin"
          ? isAdmin && !isSupport
          : accessRole === "support"
            ? isSupport && !isAdmin
            : !isAdmin && !isSupport;
        if (!roleMatches) {
          await logoutUser();
          if (!cancelled) router.replace("/login");
          return;
        }
        let role = "customer";
        const options = { timeout: 15000 };
        if (accessRole === "overview") {
          const { data } = await api.get<{ user: { role: string } }>("/auth/session", options);
          role = data.user.role;
        }
        if (cancelled || user !== auth.currentUser) return;
        await api.get(accessRole === "admin" ? "/admin/me" : accessRole === "support" ? "/support-team/me" : "/auth/verify", options);
        if (!cancelled && user === auth.currentUser) setVerified({ user, role, access: accessRole });
      } catch (error) {
        if (cancelled || user !== auth.currentUser) return;
        if (!isAccessDenied(error)) {
          setUnavailable(true);
          return;
        }
        await logoutUser();
        if (!cancelled) router.replace("/login");
      }
    }
    void verifyAccess();
    return () => { cancelled = true; };
  }, [loading, user, router, accessRole]);

  async function signOut() {
    await logoutUser();
    router.replace("/login");
    router.refresh();
  }

  const ready = user && verified?.user === user && verified.access === accessRole;
  return {
    user: ready ? user : null,
    accountRole: verified?.role,
    signOut,
    fallback: unavailable && user ? <VerificationUnavailable onSignOut={signOut} /> : <WorkspaceLoading />,
  };
}

export function FeatureFrame({ title, description, children, showDashboardLink = true, showSignOut = false, accessRole = "user", wide = false }: FeatureFrameProps) {
  const { user, fallback, signOut } = useWorkspaceAccess(accessRole);
  if (!user) return fallback;

  return (
    <FeatureLayout title={title} description={description} wide={wide}
      showDashboardLink={showDashboardLink} onSignOut={showSignOut ? signOut : undefined}>
      {children}
    </FeatureLayout>
  );
}
