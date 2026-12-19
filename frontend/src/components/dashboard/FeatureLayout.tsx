"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, LoaderCircle, LogOut, ShieldCheck, type LucideIcon } from "lucide-react";
import { navigation } from "./navigation";
import { VersionBadge } from "../ui/VersionBadge";

export function WorkspaceLoading({ message = "Loading your workspace…" }: { message?: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-blue-50/60 p-5">
      <div role="status" className="flex flex-col items-center gap-4 text-center text-sm font-medium text-blue-950">
        <Image src="/logo/raksha-ai-logo.svg" width={48} height={48} alt="RAKSHAK AI" priority className="rounded-2xl shadow-lg shadow-blue-800/15" />
        <span className="flex items-center gap-2"><LoaderCircle size={17} className="animate-spin text-blue-600" />{message}</span>
      </div>
    </main>
  );
}

type BannerProps = {
  title: string;
  description: string;
  section: string;
  icon: LucideIcon;
  action?: ReactNode;
};

export function PageBanner({ title, description, section, icon: Icon, action }: BannerProps) {
  return (
    <div className="page-banner">
      <div className="flex min-w-0 items-start gap-4">
        <span className="hidden size-13 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15 sm:flex">
          <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.15em] text-blue-100 uppercase">
            <Icon size={16} className="sm:hidden" aria-hidden="true" />{section}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-50">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

type FeatureLayoutProps = {
  title: string;
  description: string;
  children: ReactNode;
  showDashboardLink?: boolean;
  onSignOut?: () => void;
  wide?: boolean;
};

export function FeatureLayout({ title, description, children, showDashboardLink = true, onSignOut, wide }: FeatureLayoutProps) {
  const pathname = usePathname();
  const sectionPath = pathname.split("/").slice(0, 3).join("/");
  const group = navigation.find(group => group.items.some(item => item.href === sectionPath));
  const item = group?.items.find(item => item.href === sectionPath);
  const width = wide ? "max-w-7xl" : "max-w-6xl";

  return (
    <main className="portal min-h-dvh text-slate-900">
      <header className="border-b border-blue-100 bg-white">
        <div className={`mx-auto flex min-h-16 items-center justify-between gap-3 px-4 sm:px-8 ${width}`}>
          <div className="flex items-center gap-2.5">
            <Image src="/logo/raksha-ai-logo.svg" alt="" width={34} height={34} className="rounded-xl" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-xs font-extrabold tracking-widest whitespace-nowrap text-blue-950 sm:text-sm">RAKSHAK <span className="text-blue-600">AI</span></span>
              <VersionBadge compact />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {showDashboardLink && <Link href="/dashboard" className="group inline-flex min-h-10 items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/60 px-3 text-sm font-semibold text-blue-800 hover:bg-blue-100">
              <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-0.5" />Dashboard
            </Link>}
            {onSignOut && <button type="button" onClick={onSignOut} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-sky-50">
              <LogOut size={16} />Sign out
            </button>}
          </div>
        </div>
      </header>
      <div className={`portal-content mx-auto px-4 py-5 sm:px-8 sm:py-8 ${width}`}>
        <PageBanner title={title} description={description} section={group?.label ?? "RAKSHAK AI workspace"} icon={item?.icon ?? ShieldCheck} />
        {children}
      </div>
    </main>
  );
}
