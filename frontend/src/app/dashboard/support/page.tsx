"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { LifeBuoy, LoaderCircle, Send } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type TicketReply = { reply_id: string; message: string; admin_email?: string | null; created_at: string };
type Ticket = { ticket_id: string; subject: string; message: string; category: string; status: string; created_at: string; replies?: TicketReply[] };

export default function SupportPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState("general");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api.get<{ tickets: Ticket[] }>("/support/tickets")
      .then(({ data }) => setTickets(data.tickets ?? []))
      .catch((requestError) => setError(getApiError(requestError, "Your support tickets could not be loaded.")))
      .finally(() => setLoading(false));
  }, []);

  async function createTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ ticket: Ticket; message: string }>("/support/tickets", { subject: subject.trim(), message: message.trim(), category });
      setTickets((current) => [data.ticket, ...current]);
      setSubject("");
      setMessage("");
      setNotice(data.message ?? "Support request submitted.");
    } catch (requestError) {
      setError(getApiError(requestError, "Your support request could not be submitted."));
    } finally {
      setSending(false);
    }
  }

  return <FeatureFrame title="Support center" description="Submit a support ticket and review requests linked to your account.">
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <form onSubmit={createTicket} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <h2 className="mb-5 text-lg font-bold text-blue-950">New ticket</h2>
      <label htmlFor="ticket-subject" className="block text-sm font-semibold text-slate-800">Subject</label>
      <input id="ticket-subject" required minLength={3} maxLength={150} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="How can we help?" className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100" />
      <label htmlFor="ticket-category" className="mt-4 block text-sm font-semibold text-slate-800">Category</label>
      <select id="ticket-category" value={category} onChange={(event) => setCategory(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm sm:max-w-sm"><option value="general">General</option><option value="account">Account</option><option value="security">Security</option><option value="technical">Technical issue</option></select>
      <label htmlFor="ticket-message" className="mt-4 block text-sm font-semibold text-slate-800">Message</label>
      <textarea id="ticket-message" required minLength={10} maxLength={5000} rows={5} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Describe the issue (10–5,000 characters)" className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100" />
      <button disabled={sending} className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60">{sending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Submit ticket</button>
      {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}{notice && <p role="status" className="mt-4 text-sm text-emerald-700">{notice}</p>}
    </form>

    <section className="min-w-0 lg:pt-5">
      <div className="mb-4 flex items-center gap-2"><LifeBuoy className="h-4 w-4 text-sky-700" /><h2 className="text-lg font-bold text-blue-950">Your tickets</h2></div>
      {loading ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Loading tickets…</p> : tickets.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No support tickets yet.</p> : <div className="space-y-3">{tickets.map((ticket) => <article key={ticket.ticket_id} className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold text-slate-900">{ticket.subject}</h3><span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold capitalize text-sky-800">{ticket.status.replace(/_/g, " ")}</span></div>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{ticket.message}</p><p className="mt-3 text-xs text-slate-500">{ticket.category} · {displayDate(ticket.created_at)}</p>
        {ticket.replies?.map((reply) => <div key={reply.reply_id} className="mt-4 rounded-xl border border-sky-100 bg-sky-50/70 p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">Support team · {displayDate(reply.created_at)}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{reply.message}</p></div>)}
      </article>)}</div>}
    </section>
    </div>
  </FeatureFrame>;
}
