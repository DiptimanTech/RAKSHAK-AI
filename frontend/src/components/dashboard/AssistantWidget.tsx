"use client";

// @refresh reset

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { BotMessageSquare, LifeBuoy, LoaderCircle, Send, X } from "lucide-react";
import { api } from "../../lib/api";
import { getApiError } from "../../lib/feature-api";

type Message = { role: "user" | "assistant"; content: string; handoffRecommended?: boolean };
type ChatResponse = { reply: string; handoff_recommended: boolean };

export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi! I can help you find your way around RAKSHAK AI or answer a quick question. What do you need help with?" },
  ]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const conversationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) conversationRef.current?.scrollTo({ top: conversationRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading, open, error]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = message.trim();
    if (!content || loading) return;
    const nextMessages = [...messages, { role: "user" as const, content }];
    setMessages(nextMessages);
    setMessage("");
    setError("");
    setLoading(true);
    try {
      const conversation = nextMessages.slice(1).slice(-12).map(({ role, content: text }) => ({ role, content: text }));
      const { data } = await api.post<ChatResponse>("/chatbot/message", { messages: conversation });
      setMessages((current) => [...current, { role: "assistant", content: data.reply, handoffRecommended: data.handoff_recommended }]);
    } catch (requestError) {
      setError(getApiError(requestError, "The AI agent is unavailable. Please try the Support Center."));
    } finally {
      setLoading(false);
    }
  }

  const lastMessage = messages[messages.length - 1];

  return <div className="workspace-agent pointer-events-none fixed inset-x-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 ml-auto flex flex-col-reverse items-end gap-2 sm:inset-x-6">
    <button type="button" aria-expanded={open} aria-controls={open ? "dashboard-ai-agent" : undefined}
      aria-label={open ? "Close AI agent" : "Open AI agent"} title={open ? "Close AI agent" : "AI agent"}
      onClick={() => setOpen((current) => !current)}
      className="workspace-agent-button pointer-events-auto relative isolate inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-blue-500 to-blue-700 text-white shadow-lg shadow-blue-900/25 ring-2 ring-white hover:shadow-xl hover:shadow-blue-900/30">
      {open ? <X size={21} aria-hidden="true" /> : <Image src="/agent/ai-agent.png" alt="" aria-hidden="true" width={52} height={52} priority unoptimized className="size-[3.25rem] object-contain" />}
    </button>

    {open && <section id="dashboard-ai-agent" aria-label="AI agent chat" className="workspace-agent-panel pointer-events-auto flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/15">
      <header className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-sky-50/70 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-700"><BotMessageSquare size={17} aria-hidden="true" /></span>
          <h2 className="text-sm font-semibold text-slate-900">AI agent</h2>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close AI agent chat" className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"><X className="h-4 w-4" /></button>
      </header>

      <div ref={conversationRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3.5" aria-live="polite">
        {messages.map((entry, index) => <div key={`${index}-${entry.role}`} className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}>
          <p className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-xs leading-5 ${entry.role === "user" ? "rounded-br-sm bg-blue-600 text-white" : "rounded-bl-sm bg-blue-50 text-slate-800 ring-1 ring-blue-100"}`}>{entry.content}</p>
        </div>)}
        {loading && <p className="inline-flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Thinking…</p>}
        {lastMessage?.role === "assistant" && lastMessage.handoffRecommended && <div className="rounded-xl border border-amber-100 bg-amber-50 p-3"><p className="text-xs leading-5 text-amber-900">This may need the support team.</p><div className="mt-2 flex gap-3"><Link href="/dashboard/support" onClick={() => setOpen(false)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:text-sky-950"><LifeBuoy className="h-3.5 w-3.5" /> Open Support Center</Link><Link href="/dashboard/chatbot" onClick={() => setOpen(false)} className="text-xs font-medium text-slate-600 hover:text-slate-900">Continue in full chat</Link></div></div>}
        {error && <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800">{error} <Link href="/dashboard/support" onClick={() => setOpen(false)} className="font-semibold underline">Support Center</Link></div>}
      </div>

      <div className="shrink-0 border-t border-slate-100 px-3 py-2">
        <form onSubmit={(event) => void send(event)} className="flex items-end gap-2"><textarea aria-label="Ask the AI agent" rows={2} maxLength={3000} value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Ask a quick question…" className="min-h-10 min-w-0 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-100" /><button aria-label="Send message" disabled={loading || !message.trim()} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50">{loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></form>
      </div>
    </section>}
  </div>;
}
