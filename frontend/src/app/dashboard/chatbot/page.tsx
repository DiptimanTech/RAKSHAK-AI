"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { Bot, LifeBuoy, LoaderCircle, Send, ShieldCheck, UserRound } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type ChatTurn = { role: "user" | "assistant"; content: string; handoffRecommended?: boolean; handoffReason?: string };
type ChatResponse = { reply: string; handoff_recommended: boolean; handoff_reason?: string; provider?: string };
type Ticket = { ticket_id: string; status: string; message?: string };

const suggestions = [
  "How do I check a suspicious link?",
  "What does a QR scan check?",
  "What should I do if I think I was scammed?",
];

export default function ChatbotPage() {
  const [messages, setMessages] = useState<ChatTurn[]>([
    { role: "assistant", content: "Hi! I’m the RAKSHAK AI support assistant. I can help you use the website, understand our safety tools, or find the right next step. What can I help with?" },
  ]);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("checking");
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketSubject, setTicketSubject] = useState("Help requested from AI assistant");
  const [ticketMessage, setTicketMessage] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [ticketError, setTicketError] = useState("");

  useEffect(() => {
    api.get("/chatbot/status")
      .then(({ data }) => setStatus(data.api_status === "ready" ? "available" : "unavailable"))
      .catch(() => setStatus("unavailable"));
  }, []);

  async function sendMessage(event?: FormEvent<HTMLFormElement>, suggestedMessage?: string) {
    event?.preventDefault();
    const content = (suggestedMessage ?? prompt).trim();
    if (!content || loading) return;
    const nextMessages = [...messages, { role: "user" as const, content }];
    setMessages(nextMessages);
    setPrompt("");
    setError("");
    setTicketOpen(false);
    setLoading(true);
    try {
      const history = nextMessages.slice(1).slice(-12).map(({ role, content: text }) => ({ role, content: text }));
      const { data } = await api.post<ChatResponse>("/chatbot/message", { messages: history });
      setMessages((current) => [...current, {
        role: "assistant",
        content: data.reply,
        handoffRecommended: data.handoff_recommended,
        handoffReason: data.handoff_reason,
      }]);
    } catch (requestError) {
      setError(getApiError(requestError, "The AI assistant is unavailable. You can still contact support by submitting a ticket."));
    } finally {
      setLoading(false);
    }
  }

  function prepareTicket() {
    const transcript = messages.slice(-10).map((message) => `${message.role === "user" ? "Customer" : "RAKSHAK AI"}: ${message.content}`).join("\n\n");
    setTicketMessage(transcript.slice(-4800));
    setTicketError("");
    setTicketOpen(true);
  }

  async function submitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ticketLoading) return;
    setTicketLoading(true);
    setTicketError("");
    try {
      const { data } = await api.post<{ ticket: Ticket }>("/support/tickets", {
        subject: ticketSubject.trim(),
        message: ticketMessage.trim(),
        category: "general",
      });
      setTicket(data.ticket);
      setTicketOpen(false);
    } catch (requestError) {
      setTicketError(getApiError(requestError, "The support ticket could not be submitted."));
    } finally {
      setTicketLoading(false);
    }
  }

  const lastMessage = messages[messages.length - 1];
  const handoffMessage = lastMessage?.role === "assistant" && lastMessage.handoffRecommended ? lastMessage : null;

  return <FeatureFrame title="AI support assistant" description="Ask about RAKSHAK AI features, account-safe troubleshooting, and cybersecurity guidance. If more help is needed, prepare a support ticket from this conversation.">
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-white px-4 py-3 text-xs text-sky-900"><Bot className="h-4 w-4" /> Assistant status: <span className="font-semibold capitalize">{status}</span><span className="ml-auto hidden text-sky-800 sm:inline">Product help · safety guidance · support handoff</span></div>

    <section aria-label="Chat conversation" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50">
      <div className="max-h-[58dvh] min-h-[min(18rem,40dvh)] space-y-4 overflow-y-auto overscroll-contain bg-blue-50/40 p-4 sm:p-6" aria-live="polite">
        {messages.map((message, index) => <div key={`${index}-${message.role}`} className={`flex gap-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
          {message.role === "assistant" && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700"><Bot className="h-4 w-4" /></span>}
          <div className={`min-w-0 max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm sm:max-w-[75%] ${message.role === "user" ? "rounded-br-sm bg-blue-600 text-white" : "rounded-bl-sm bg-white text-slate-800 ring-1 ring-blue-100"}`}>
            <p className="whitespace-pre-wrap wrap-anywhere">{message.content}</p>
            {message.handoffRecommended && <p className="mt-2 border-t border-slate-200 pt-2 text-xs font-medium text-sky-800">This may need help from the support team.</p>}
          </div>
          {message.role === "user" && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><UserRound className="h-4 w-4" /></span>}
        </div>)}
        {loading && <div className="flex items-center gap-3 text-sm text-slate-500"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 text-sky-700"><Bot className="h-4 w-4" /></span><span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" /> Thinking…</span></div>}
      </div>

      <div className="border-t border-slate-100 p-4 sm:p-5">
        {messages.length === 1 && <div className="mb-4 flex flex-wrap gap-2">{suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => void sendMessage(undefined, suggestion)} disabled={loading} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600 transition hover:border-sky-200 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-50">{suggestion}</button>)}</div>}
        <form onSubmit={(event) => void sendMessage(event)} className="flex items-end gap-2">
          <textarea aria-label="Message the support assistant" rows={2} maxLength={3000} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder="Ask about a feature or describe the issue…" className="min-h-12 min-w-0 flex-1 resize-y rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100" />
          <button disabled={loading || !prompt.trim()} aria-label="Send message" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50">{loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button>
        </form>
        <p className="mt-2 text-[11px] leading-5 text-slate-500">Messages are processed by the configured AI provider. Don’t share passwords, payment details, or another customer’s private information.</p>
        {error && <div role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error} <Link href="/dashboard/support" className="font-semibold underline">Open Support Center</Link></div>}
      </div>
    </section>

    {handoffMessage && !ticket && <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-6"><div className="flex items-start gap-3"><LifeBuoy className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" /><div className="flex-1"><h2 className="text-sm font-semibold text-amber-950">Would you like the support team to review this?</h2><p className="mt-1 text-sm leading-6 text-amber-900">{handoffMessage.handoffReason || "I may not be able to resolve this fully here."} You can review the recent conversation and submit it as a support ticket.</p><button type="button" onClick={prepareTicket} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"><LifeBuoy className="h-4 w-4" /> Prepare support ticket</button></div></div></section>}

    {ticketOpen && !ticket && <form onSubmit={submitTicket} className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><h2 className="text-base font-semibold text-slate-900">Review your support request</h2><p className="mt-1 text-xs leading-5 text-slate-500">The recent chat is included below. Remove anything private before submitting. This creates a ticket; live agent assignment and response-time tracking are not available here.</p><label htmlFor="assistant-ticket-subject" className="mt-4 block text-sm font-medium text-slate-800">Subject</label><input id="assistant-ticket-subject" required minLength={3} maxLength={150} value={ticketSubject} onChange={(event) => setTicketSubject(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-sky-500" /><label htmlFor="assistant-ticket-message" className="mt-4 block text-sm font-medium text-slate-800">Message</label><textarea id="assistant-ticket-message" required minLength={10} maxLength={5000} rows={8} value={ticketMessage} onChange={(event) => setTicketMessage(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm leading-6 outline-none focus:border-sky-500" />{ticketError && <p role="alert" className="mt-3 text-sm text-rose-700">{ticketError}</p>}<div className="mt-4 flex flex-wrap gap-3"><button disabled={ticketLoading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60">{ticketLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Submit ticket</button><button type="button" onClick={() => setTicketOpen(false)} className="rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button></div></form>}

    {ticket && <section role="status" className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-700" /><div><h2 className="text-sm font-semibold text-emerald-950">Support ticket submitted</h2><p className="mt-1 text-sm text-emerald-900">Ticket {ticket.ticket_id} is {ticket.status}. The support team can review it in the Support Center; this page cannot show agent assignment or promise a response time.</p><Link href="/dashboard/support" className="mt-3 inline-block text-sm font-semibold text-emerald-900 underline">View Support Center</Link></div></div></section>}
  </FeatureFrame>;
}
