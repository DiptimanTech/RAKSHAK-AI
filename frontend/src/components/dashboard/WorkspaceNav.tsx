"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, LogOut, Menu, Search, X } from "lucide-react";
import type { navigation } from "./navigation";
import { VersionBadge } from "../ui/VersionBadge";

type NavProps = {
  groups: typeof navigation;
  pathname: string;
  displayName: string;
  email: string | null;
  signOut: () => Promise<void>;
  photo: string | null;
  onOpenProfile: () => void;
};

function Sidebar({ groups, pathname, displayName, email, signOut, photo, onOpenProfile, close }: NavProps & { close?: () => void }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = groups.map(group => ({
    ...group,
    items: group.items.filter(item => item.name.toLowerCase().includes(term)),
  })).filter(group => group.items.length);

  return <>
    <div className="flex h-17 shrink-0 items-center justify-between gap-2 px-5">
      <Link href="/dashboard" onClick={close} className="flex items-center gap-3">
        <Image src="/logo/raksha-ai-logo.svg" alt="" width={38} height={38} priority className="rounded-xl shadow-sm" />
        <span className="text-sm font-extrabold tracking-widest text-blue-950">
          <span className="flex items-center gap-2">
            <span>RAKSHAK <span className="text-blue-600">AI</span></span>
            <VersionBadge compact />
          </span>
          <span className="mt-0.5 block text-[10px] font-semibold tracking-wider text-slate-500">Security workspace</span>
        </span>
      </Link>
      {close && <button type="button" onClick={close} aria-label="Close navigation" className="icon-action"><X size={19} /></button>}
    </div>
    <div className="relative mx-4 mb-2 mt-1">
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
      <input aria-label="Find a tool" type="search" placeholder="Find a tool" value={query}
        onChange={event => setQuery(event.target.value)}
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm outline-none focus:border-blue-400 focus:bg-white focus:ring-3 focus:ring-blue-100" />
    </div>
    <nav aria-label="Main navigation" className="workspace-links min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
      {matches.map(({label, items}) => <section key={label}>
        <h2 className="px-3 pb-1 text-[10px] font-bold tracking-[0.14em] text-slate-500">{label}</h2>
        {items.map(({ name, href, icon: Icon }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
          return <Link key={href} href={href} onClick={close} aria-current={active ? "page" : undefined}>
            <Icon size={18} aria-hidden="true" />{name}
            {active && <ChevronRight className="ml-auto" size={16} />}
          </Link>;
        })}
      </section>)}
      {!matches.length && <p role="status" className="p-4 text-sm text-slate-600">No matching tools.</p>}
    </nav>
    <div className="flex shrink-0 items-center gap-2 border-t border-slate-100 bg-white px-3 py-3">
      <button type="button" onClick={onOpenProfile} aria-label="Open your profile" title="Your profile"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1 text-left hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
        <span className="workspace-avatar overflow-hidden">
          {photo ? <Image src={photo} alt="" width={36} height={36} unoptimized referrerPolicy="no-referrer" className="h-full w-full rounded-full object-cover" /> : displayName.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-blue-950">{displayName}</span>
          <span className="block truncate text-xs text-slate-500">{email}</span>
        </span>
      </button>
      <button type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"
        className="icon-action shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><LogOut size={18} /></button>
    </div>
  </>;
}

export function WorkspaceNav(props: NavProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const dialog = drawer.current!;
    dialog.showModal();
    const desktop = window.matchMedia("(min-width: 64rem)");
    const onResize = () => { if (desktop.matches) dialog.close(); };
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, [open]);

  return <>
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-blue-100/80 bg-white lg:flex xl:w-68">
      <Sidebar {...props} />
    </aside>
    <button aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={open} type="button"
      className="icon-action fixed top-3 left-3 z-40 lg:hidden" onClick={() => setOpen(true)}>
      <Menu size={22} />
    </button>
    {open && <dialog ref={drawer} aria-label="Workspace navigation" className="workspace-drawer"
      onClose={() => setOpen(false)} onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <div className="flex h-full flex-col bg-white">
        <Sidebar {...props} close={() => drawer.current?.close()} />
      </div>
    </dialog>}
  </>;
}
