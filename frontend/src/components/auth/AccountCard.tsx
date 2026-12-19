import Image from "next/image";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { VersionBadge } from "../ui/VersionBadge";

export const accountInput = "min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-500 hover:border-blue-300 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100";
export const accountButton = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-blue-600 to-blue-700 px-4 text-sm font-bold text-white shadow-lg shadow-blue-700/15 hover:shadow-blue-700/30 disabled:opacity-60";

type AccountCardProps = {
  title: string;
  description: string;
  support?: boolean;
  children: ReactNode;
};

export function AccountCard({ title, description, support = false, children }: AccountCardProps) {
  return (
    <main className="account-page">
      <section className="w-full max-w-116 rounded-3xl border border-white/80 bg-white p-5 shadow-2xl shadow-blue-950/25 sm:p-9">
        <div className="flex items-center gap-2 min-[22rem]:gap-3">
          <Image src="/logo/raksha-ai-logo.svg" alt="" width={44} height={44} priority className="size-9 rounded-xl min-[22rem]:size-11" />
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm font-extrabold tracking-widest text-blue-950 min-[22rem]:tracking-[0.14em]">RAKSHAK <span className="text-blue-600">AI</span></p>
              <VersionBadge />
            </div>
            <p className="mt-0.5 text-[10px] font-semibold tracking-[0.14em] text-slate-500">{support ? "SUPPORT WORKSPACE" : "SECURITY WORKSPACE"}</p>
          </div>
          <span className="ml-auto hidden items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 sm:inline-flex">
            <ShieldCheck size={15} />{support ? "Team access" : "Secure access"}
          </span>
        </div>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-blue-950 sm:text-[1.7rem]">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        {children}
      </section>
    </main>
  );
}
