"use client";

import Link from "next/link";
import "./workspace.css";
import { useWorkspaceAccess } from "../../components/dashboard/FeatureFrame";
import { Notifications } from "../../components/dashboard/Notifications";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, Bot, ChevronRight, CircleHelp,
  FileCheck2, FileSearch, Lightbulb, Network, QrCode, ScanLine, ShieldAlert, type LucideIcon,
} from "lucide-react";
import { WorkspaceNav } from "../../components/dashboard/WorkspaceNav";
import { navigation } from "../../components/dashboard/navigation";
import { api } from "../../lib/api";
import { logoutUser } from "../../lib/auth";
import { AssistantWidget } from "../../components/dashboard/AssistantWidget";
import { ProfileControl } from "../../components/dashboard/ProfileControl";

const summaries: Record<string, string> = {
  "/dashboard/news": "Read the latest security advisories.",
  "/dashboard/heatmap": "See reported risks by region.",
  "/dashboard/threats": "Review threats and recommended actions.",
  "/dashboard/chatbot": "Ask a question about your workspace.",
  "/dashboard/family": "Manage members and check family safety scores.",
  "/dashboard/sos": "Share your location with the support team.",
  "/dashboard/police": "Find nearby police stations.",
  "/dashboard/organization": "View your organization and account details.",
  "/dashboard/support": "Create a ticket or review replies.",
};

const shortcuts: { name: string; description: string; href: string; icon: LucideIcon; tone: string }[] = [
  { name: "Scan a link", description: "Check a website before opening it.", href: "/dashboard/scan", icon: FileSearch, tone: "blue" },
  { name: "Check a QR code", description: "Inspect the destination of a QR code.", href: "/dashboard/qr", icon: QrCode, tone: "violet" },
  { name: "AI support assistant", description: "Get help with your security tools.", href: "/dashboard/chatbot", icon: Bot, tone: "teal" },
  { name: "IP validation", description: "Check an IP address for abuse reports.", href: "/dashboard/ip", icon: Network, tone: "blue" },
  { name: "Validate a file", description: "Check file type and size.", href: "/dashboard/files", icon: FileCheck2, tone: "sky" },
  { name: "Protection summary", description: "Understand your latest results and next steps.", href: "/dashboard/protection", icon: ShieldAlert, tone: "teal" },
];

export default function DashboardPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, accountRole, fallback } = useWorkspaceAccess("overview");
  const [status, setStatus] = useState<"checking" | "verified" | "failed">("checking");
  const [detail, setDetail] = useState("");
  const [profilePhoto, setProfilePhoto] = useState<{ uid: string; src: string | null } | null>(null);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    api.get("/health", { signal: controller.signal })
      .then((health) => {
        if (health.data.status !== "healthy") throw new Error("Backend health check failed.");
        setStatus("verified");
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setStatus("failed");
        setDetail(err?.response?.data?.detail ?? err.message ?? "Unknown error");
      });
    return () => controller.abort();
  }, [user]);

  if (!user) return fallback;

  const displayName = user.displayName || user.email?.split("@")[0] || "there";
  const openProfile = () => window.dispatchEvent(new Event("raksha:open-profile"));
  const updateProfilePhoto = (src: string | null) => setProfilePhoto({ uid: user.uid, src });
  const sidebarPhoto = profilePhoto?.uid === user.uid ? profilePhoto.src : null;
  const signOut = async () => {
    await logoutUser();
    router.replace("/login");
  };
  const visibleNavigation = accountRole === "employee"
    ? navigation.map((group) => ({ ...group, items: group.items.filter((item) => item.name !== "Family safety") }))
    : navigation;

  const directory = visibleNavigation.filter(group => group.label === "INTELLIGENCE" || group.label === "SAFETY & SUPPORT");

  return (
    <main className="workspace h-dvh bg-[#f3f7ff] text-slate-900 lg:flex">
      <WorkspaceNav groups={visibleNavigation} pathname={pathname} displayName={displayName} email={user.email}
        signOut={signOut} photo={sidebarPhoto} onOpenProfile={openProfile} />
      <div className="workspace-main min-w-0 flex-1 overflow-y-auto">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-blue-100/80 bg-white pr-3 pl-15 sm:pr-6 lg:h-17 lg:px-8">
          <div className="flex items-center gap-3">
            <p className="text-sm font-semibold text-blue-950">
              <span className="hidden font-medium text-slate-500 sm:inline">Workspace <ChevronRight size={15} className="mx-1 inline" /> </span>
              Overview
            </p>
          </div>
          <div className="flex items-center gap-0.5 sm:gap-2">
            <span className="mr-2 hidden border-r border-slate-200 pr-4 text-sm text-slate-500 md:block">Personal workspace</span>
            <button type="button" aria-label="Help and support" onClick={() => router.push("/dashboard/support")} className="icon-action"><CircleHelp size={19} /></button>
            <Notifications key={`notifications-${user.uid}`} userId={user.uid} />
            <ProfileControl key={`profile-${user.uid}`} user={user} displayName={displayName} accountRole={accountRole}
              onPhotoChange={updateProfilePhoto} />
          </div>
        </header>
        <div className="workspace-content mx-auto max-w-360 px-4 py-5 sm:px-6 sm:py-7 lg:px-8 xl:px-10">
          <section className="workspace-hero" aria-labelledby="welcome-title">
            <div className="workspace-hero-copy">
              <div role="status" className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold">
                <span className={`size-2 rounded-full ${status === "verified" ? "bg-emerald-300" : status === "checking" ? "bg-amber-300" : "bg-rose-300"}`} />
                {status === "verified" ? "All systems connected" : status === "checking" ? "Checking connection…" : "Connection issue"}
              </div>
              <h1 id="welcome-title" className="mt-4 text-[clamp(1.65rem,2.6vw,2.5rem)] leading-tight font-bold tracking-tight">Welcome back, {displayName}</h1>
              <p className="mt-2 max-w-lg text-sm leading-6 text-blue-50 sm:text-base">Check a link, scan a QR code or catch up on security updates.</p>
              <Link href="/dashboard/scan" className="group mt-5 inline-flex min-h-11 items-center gap-2.5 rounded-xl bg-white px-5 text-sm font-bold text-blue-800 shadow-lg shadow-blue-950/15 hover:bg-blue-50">
                <ScanLine size={18} /> Start a threat scan <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          </section>
          {status === "failed" && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">We couldn't verify the backend connection. {detail}</p>}

          <section className="mt-7" aria-labelledby="quick-title">
            <h2 id="quick-title" className="mb-3.5 text-xl font-bold tracking-tight text-blue-950">Quick access</h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 min-[54rem]:grid-cols-4 lg:grid-cols-2 min-[73rem]:grid-cols-4">
              {shortcuts.map(({ name, description, href, icon: Icon, tone }) =>
                <Link key={href} href={href} data-tone={tone} className="tool-card group">
                  <div className="flex items-start justify-between gap-2">
                    <span className="tool-glyph"><Icon size={22} /></span>
                    <ArrowUpRight size={18} className="mt-1 text-blue-900/50 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <h3 className="mt-4 text-sm leading-5 font-bold text-blue-950 sm:text-base">{name}</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-600 sm:text-[13px]">{description}</p>
                </Link>
              )}
            </div>
          </section>
          <div className="mt-6 grid gap-5 min-[50rem]:grid-cols-2">
            {directory.map(group => <section className="tool-directory" key={group.label}>
              <h2 className="border-b border-blue-50 px-5 py-4 text-lg font-bold tracking-tight text-blue-950">
                {group.label === "INTELLIGENCE" ? "Intelligence" : "Safety & support"}
              </h2>
              <div className="divide-y divide-slate-100 px-2 py-1">
                {group.items.map(({ name, href, icon: Icon }) => <Link key={href} href={href} className="group flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-blue-50/80">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${href === "/dashboard/sos" ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-blue-700"}`}><Icon size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-900">{name}</h3>
                    <p className="mt-0.5 text-xs leading-5 text-slate-500">{summaries[href]}</p>
                  </div>
                  <ChevronRight size={17} className="shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-blue-700" />
                </Link>)}
              </div>
            </section>)}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 sm:px-6">
            <Lightbulb size={20} className="text-blue-700" />
            <p className="min-w-40 flex-1 text-sm leading-6 text-blue-950">Pause before opening unexpected links or sharing personal information.</p>
            <Link href="/dashboard/news" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">Explore threat news <ArrowRight size={16} /></Link>
          </div>
        </div>
      </div>
      <AssistantWidget />
    </main>
  );
}

