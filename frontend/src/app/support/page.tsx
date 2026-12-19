"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  Inbox,
  LoaderCircle,
  LogOut,
  MapPin,
  MapPinned,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Siren,
  UserRoundCheck,
  UsersRound,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { PageBanner, WorkspaceLoading } from "../../components/dashboard/FeatureLayout";
import { isAccessDenied, VerificationUnavailable } from "../../components/dashboard/FeatureFrame";
import { SignInCard } from "../../components/auth/SignInCard";
import { VersionBadge } from "../../components/ui/VersionBadge";
import { displayDate, getApiError } from "../../lib/feature-api";
import { friendlyAuthError, loginUser, logoutUser, useAuthUser } from "../../lib/auth";

type TicketStatus = "open" | "in_progress" | "waiting_on_user" | "resolved" | "closed";
type TicketReply = { reply_id: string; message: string; support_email?: string | null; created_at: string };
type SupportTicket = {
  ticket_id: string;
  owner_uid: string;
  owner_email?: string | null;
  owner_name?: string | null;
  subject: string;
  message: string;
  category: string;
  status: TicketStatus;
  assigned_uid?: string | null;
  assigned_to?: string | null;
  created_at: string;
  replies?: TicketReply[];
};
type QueueFilter = "active" | "mine" | "unassigned" | "resolved";
type SupportSosStatus = "new" | "acknowledged" | "in_progress" | "resolved" | "cancelled";
type SupportSosUpdate = { update_id: string; message: string; support_email?: string | null; created_at: string };
type SupportSosAlert = {
  alert_id: string;
  user_id: string;
  owner_email?: string | null;
  owner_name?: string | null;
  contact_phone?: string | null;
  latitude: number;
  longitude: number;
  accuracy_m?: number | null;
  location_source?: "device" | "address";
  location_label?: string | null;
  emergency_type: string;
  message?: string | null;
  status: SupportSosStatus;
  assigned_uid?: string | null;
  assigned_to?: string | null;
  created_at: string;
  support_updates?: SupportSosUpdate[];
};
type NearbyStation = { name: string; latitude: number; longitude: number; distance_m: number; phone?: string | null; address?: { full?: string | null; city?: string | null }; osm_url?: string };

function statusTone(status: TicketStatus) {
  if (status === "open") return "bg-amber-50 text-amber-800 ring-amber-200";
  if (status === "in_progress") return "bg-sky-50 text-sky-800 ring-sky-200";
  if (status === "waiting_on_user") return "bg-violet-50 text-violet-800 ring-violet-200";
  if (status === "resolved") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function sosStatusTone(status: SupportSosStatus) {
  if (status === "new") return "bg-rose-50 text-rose-800 ring-rose-200";
  if (status === "acknowledged") return "bg-amber-50 text-amber-800 ring-amber-200";
  if (status === "in_progress") return "bg-sky-50 text-sky-800 ring-sky-200";
  if (status === "resolved") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function phoneHref(value?: string | null) {
  return value?.replace(/[^\d+]/g, "") ?? "";
}

export default function SupportDeskPage() {
  const { user, loading: authLoading } = useAuthUser();
  const [accessState, setAccessState] = useState<"checking" | "signed-out" | "authorized" | "unavailable">("checking");
  const [accessError, setAccessError] = useState("");
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SupportSosAlert[]>([]);
  const [ticketLoading, setTicketLoading] = useState(true);
  const [sosLoading, setSosLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [queueView, setQueueView] = useState<"tickets" | "sos">("tickets");
  const [filter, setFilter] = useState<QueueFilter>("active");
  const [search, setSearch] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedSosAlertId, setSelectedSosAlertId] = useState<string | null>(null);
  const [sosFilter, setSosFilter] = useState("active");
  const [sosSearch, setSosSearch] = useState("");
  const [sosBusy, setSosBusy] = useState("");
  const [sosUpdateDrafts, setSosUpdateDrafts] = useState<Record<string, string>>({});
  const [nearbyStations, setNearbyStations] = useState<NearbyStation[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [ticketBusy, setTicketBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const handleAuthorizationFailure = useCallback(async (requestError: unknown) => {
    const requestStatus = (requestError as { response?: { status?: number } })?.response?.status;
    if (requestStatus !== 401 && requestStatus !== 403) return false;
    await logoutUser();
    setTickets([]);
    setSosAlerts([]);
    setAccessError("Support access has changed or expired. Sign in again, or ask an administrator to restore your Support team role.");
    setAccessState("signed-out");
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function verifySupportAccess() {
      if (authLoading) return;
      if (!user) {
        setAccessState("signed-out");
        return;
      }

      setAccessState("checking");
      try {
        const token = await user.getIdTokenResult();
        if (cancelled) return;
        if (token.claims.support !== true || token.claims.admin === true) {
          setAccessError("This account does not have support-desk access. Ask an administrator to assign the Support team role.");
          setAccessState("signed-out");
          await logoutUser();
          return;
        }
        await api.get("/support-team/me", { timeout: 15000 });
        if (!cancelled) {
          setAccessError("");
          setAccessState("authorized");
        }
      } catch (error) {
        if (cancelled) return;
        if (!isAccessDenied(error)) {
          setAccessState("unavailable");
          return;
        }
        setAccessError("We could not verify this support account. Sign in again or contact an administrator.");
        setAccessState("signed-out");
        await logoutUser();
      }
    }
    void verifySupportAccess();
    return () => { cancelled = true; };
  }, [authLoading, user]);

  useEffect(() => {
    if (accessState !== "authorized") return;
    let cancelled = false;
    async function loadTickets(showSpinner: boolean) {
      if (showSpinner) setTicketLoading(true);
      try {
        const { data } = await api.get<{ tickets: SupportTicket[] }>("/support-team/tickets");
        if (!cancelled) setTickets(data.tickets ?? []);
      } catch (requestError) {
        if (!cancelled && !(await handleAuthorizationFailure(requestError))) setError(getApiError(requestError, "The ticket queue could not be loaded."));
      } finally {
        if (!cancelled) {
          setTicketLoading(false);
          setRefreshing(false);
        }
      }
    }
    void loadTickets(true);
    const timer = window.setInterval(() => { void loadTickets(false); }, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accessState, handleAuthorizationFailure]);

  useEffect(() => {
    if (accessState !== "authorized") return;
    let cancelled = false;
    async function loadSosAlerts(showSpinner: boolean) {
      if (showSpinner) setSosLoading(true);
      try {
        const { data } = await api.get<{ alerts: SupportSosAlert[] }>("/support-team/sos-alerts");
        if (!cancelled) setSosAlerts(data.alerts ?? []);
      } catch (requestError) {
        if (!cancelled && !(await handleAuthorizationFailure(requestError))) setError(getApiError(requestError, "The SOS alert queue could not be loaded."));
      } finally {
        if (!cancelled) {
          setSosLoading(false);
          setRefreshing(false);
        }
      }
    }
    void loadSosAlerts(true);
    const timer = window.setInterval(() => { void loadSosAlerts(false); }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accessState, handleAuthorizationFailure]);

  useEffect(() => {
    if (!selectedTicketId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedTicketId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedTicketId]);

  useEffect(() => {
    if (!selectedSosAlertId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedSosAlertId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedSosAlertId]);

  const visibleTickets = useMemo(() => tickets.filter((ticket) => {
    const matchesFilter = filter === "active"
      ? ticket.status !== "resolved" && ticket.status !== "closed"
      : filter === "mine"
        ? ticket.assigned_uid === user?.uid
        : filter === "unassigned"
          ? !ticket.assigned_uid
          : ticket.status === "resolved" || ticket.status === "closed";
    const query = search.trim().toLowerCase();
    const searchable = [ticket.ticket_id, ticket.subject, ticket.owner_name, ticket.owner_email, ticket.category, ticket.message]
      .filter(Boolean).join(" ").toLowerCase();
    return matchesFilter && (!query || searchable.includes(query));
  }), [tickets, filter, user, search]);

  const visibleSosAlerts = useMemo(() => sosAlerts.filter((alert) => {
    const isClosed = alert.status === "resolved" || alert.status === "cancelled";
    const matchesFilter = sosFilter === "active"
      ? !isClosed
      : sosFilter === "mine"
        ? alert.assigned_uid === user?.uid
        : sosFilter === "unassigned"
          ? !alert.assigned_uid && !isClosed
          : isClosed;
    const query = sosSearch.trim().toLowerCase();
    const searchable = [alert.alert_id, alert.owner_name, alert.owner_email, alert.contact_phone, alert.emergency_type, alert.message]
      .filter(Boolean).join(" ").toLowerCase();
    return matchesFilter && (!query || searchable.includes(query));
  }), [sosAlerts, sosFilter, user, sosSearch]);

  const activeCount = tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed").length;
  const myCount = tickets.filter((ticket) => ticket.assigned_uid === user?.uid).length;
  const unassignedCount = tickets.filter((ticket) => !ticket.assigned_uid && ticket.status !== "resolved" && ticket.status !== "closed").length;
  const resolvedCount = tickets.filter((ticket) => ticket.status === "resolved" || ticket.status === "closed").length;
  const activeSosCount = sosAlerts.filter((alert) => alert.status !== "resolved" && alert.status !== "cancelled").length;
  const unassignedSosCount = sosAlerts.filter((alert) => !alert.assigned_uid && alert.status !== "resolved" && alert.status !== "cancelled").length;
  const selectedTicket = tickets.find((ticket) => ticket.ticket_id === selectedTicketId) ?? null;
  const selectedSosAlert = sosAlerts.find((alert) => alert.alert_id === selectedSosAlertId) ?? null;

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSignInError("");
    setAccessError("");
    setSigningIn(true);
    try {
      await loginUser(email.trim(), password);
    } catch (loginError) {
      setSignInError(friendlyAuthError(loginError));
    } finally {
      setSigningIn(false);
    }
  }

  async function signOut() {
    await logoutUser();
    setTickets([]);
    setSosAlerts([]);
    setNotice("");
  }

  async function refreshTickets() {
    setRefreshing(true);
    setError("");
    try {
      const { data } = await api.get<{ tickets: SupportTicket[] }>("/support-team/tickets");
      setTickets(data.tickets ?? []);
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) setError(getApiError(requestError, "The ticket queue could not be refreshed."));
    } finally {
      setRefreshing(false);
      setTicketLoading(false);
    }
  }

  async function refreshSosAlerts() {
    setRefreshing(true);
    setError("");
    try {
      const { data } = await api.get<{ alerts: SupportSosAlert[] }>("/support-team/sos-alerts");
      setSosAlerts(data.alerts ?? []);
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) setError(getApiError(requestError, "The SOS alert queue could not be refreshed."));
    } finally {
      setRefreshing(false);
      setSosLoading(false);
    }
  }

  async function updateSosAlert(alert: SupportSosAlert, update: { status?: SupportSosStatus; assigned?: boolean }) {
    setSosBusy(alert.alert_id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch<{ alert: Partial<SupportSosAlert>; message: string }>(`/support-team/sos-alerts/${encodeURIComponent(alert.alert_id)}`, update);
      setSosAlerts((current) => current.map((item) => item.alert_id === alert.alert_id ? { ...item, ...data.alert } : item));
      setNotice(data.message ?? "SOS alert updated.");
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) {
        setError(getApiError(requestError, "The SOS alert could not be updated."));
        void refreshSosAlerts();
      }
    } finally {
      setSosBusy("");
    }
  }

  async function addSosUpdate(event: FormEvent<HTMLFormElement>, alert: SupportSosAlert) {
    event.preventDefault();
    const message = sosUpdateDrafts[alert.alert_id]?.trim();
    if (!message) return;
    setSosBusy(alert.alert_id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ update: SupportSosUpdate }>(`/support-team/sos-alerts/${encodeURIComponent(alert.alert_id)}/updates`, { message });
      setSosAlerts((current) => current.map((item) => item.alert_id === alert.alert_id ? {
        ...item,
        assigned_uid: user?.uid,
        assigned_to: user?.displayName || user?.email || undefined,
        support_updates: [...(item.support_updates ?? []), data.update],
      } : item));
      setSosUpdateDrafts((current) => ({ ...current, [alert.alert_id]: "" }));
      setNotice("Internal SOS update logged.");
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) setError(getApiError(requestError, "The SOS update could not be saved."));
    } finally {
      setSosBusy("");
    }
  }

  useEffect(() => {
    if (!selectedSosAlert) {
      setNearbyStations([]);
      setNearbyError("");
      return;
    }
    let cancelled = false;
    setNearbyLoading(true);
    setNearbyError("");
    api.get<{ stations: NearbyStation[] }>("/police/nearby", { params: { latitude: selectedSosAlert.latitude, longitude: selectedSosAlert.longitude, radius: 10000 } })
      .then(({ data }) => { if (!cancelled) setNearbyStations((data.stations ?? []).slice(0, 5)); })
      .catch((requestError) => { if (!cancelled) setNearbyError(getApiError(requestError, "Nearby stations could not be loaded.")); })
      .finally(() => { if (!cancelled) setNearbyLoading(false); });
    return () => { cancelled = true; };
  }, [selectedSosAlert?.alert_id, selectedSosAlert?.latitude, selectedSosAlert?.longitude]);

  async function updateTicket(ticket: SupportTicket, update: { status?: TicketStatus; assigned?: boolean }) {
    setTicketBusy(ticket.ticket_id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch<{ ticket: Partial<SupportTicket>; message: string }>(`/support-team/tickets/${encodeURIComponent(ticket.ticket_id)}`, update);
      setTickets((current) => current.map((item) => item.ticket_id === ticket.ticket_id ? { ...item, ...data.ticket } : item));
      setNotice(data.message ?? "Ticket updated.");
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) {
        setError(getApiError(requestError, "The ticket could not be updated."));
        void refreshTickets();
      }
    } finally {
      setTicketBusy("");
    }
  }

  async function sendReply(event: FormEvent<HTMLFormElement>, ticket: SupportTicket) {
    event.preventDefault();
    const message = replyDrafts[ticket.ticket_id]?.trim();
    if (!message) return;
    setTicketBusy(ticket.ticket_id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ reply: TicketReply; message: string }>(`/support-team/tickets/${encodeURIComponent(ticket.ticket_id)}/replies`, { message });
      setTickets((current) => current.map((item) => item.ticket_id === ticket.ticket_id
        ? { ...item, status: "waiting_on_user", assigned_uid: user?.uid, assigned_to: user?.email ?? undefined, replies: [...(item.replies ?? []), data.reply] }
        : item));
      setReplyDrafts((current) => ({ ...current, [ticket.ticket_id]: "" }));
      setNotice("Reply sent to the customer.");
    } catch (requestError) {
      if (!(await handleAuthorizationFailure(requestError))) {
        setError(getApiError(requestError, "The reply could not be sent."));
        void refreshTickets();
      }
    } finally {
      setTicketBusy("");
    }
  }

  if (authLoading || accessState === "checking") {
    return <WorkspaceLoading message="Checking support access…" />;
  }

  if (accessState === "unavailable") return <VerificationUnavailable onSignOut={signOut} />;

  if (accessState !== "authorized") {
    return <SignInCard support email={email} password={password} setEmail={setEmail} setPassword={setPassword}
      onSubmit={signIn} busy={signingIn} error={signInError || accessError} />;
  }

  return <main className="portal min-h-dvh text-slate-900">
    <header className="sticky top-0 z-40 border-b border-white/70 bg-white/75 shadow-sm shadow-blue-950/5 backdrop-blur-xl">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-sky-500 to-blue-700 text-white shadow-md shadow-blue-700/20"><ShieldCheck className="h-5 w-5" /></span>
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <p className="text-sm font-bold tracking-wide text-slate-900">RAKSHAK AI</p>
              <VersionBadge compact />
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-sky-700">Support desk</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3"><span className="hidden max-w-48 truncate text-xs font-medium text-slate-600 sm:inline">{user?.displayName || user?.email}</span><button type="button" onClick={() => void signOut()} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-sky-100 bg-white/80 px-4 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"><LogOut className="h-3.5 w-3.5" />Sign out</button></div>
      </div>
    </header>

    <div className="portal-content mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
      <PageBanner section="Support operations" icon={queueView === "tickets" ? Inbox : Siren}
        title={queueView === "tickets" ? "Customer ticket queue" : "SOS alert queue"}
        description={queueView === "tickets" ? "Work through customer requests. Claim a ticket before replying or changing its status." : "Review urgent location-based alerts, claim an alert, and record the support actions taken."}
        action={<button type="button" onClick={() => queueView === "tickets" ? void refreshTickets() : void refreshSosAlerts()} disabled={refreshing} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-sky-100 bg-white/90 px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />Refresh {queueView === "tickets" ? "queue" : "SOS alerts"}</button>}
      />

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Support queues">
        <button type="button" role="tab" aria-selected={queueView === "tickets"} onClick={() => { setQueueView("tickets"); setSelectedSosAlertId(null); }} className={`inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 ${queueView === "tickets" ? "bg-linear-to-r from-sky-600 to-blue-700 text-white shadow-lg shadow-blue-700/20" : "border border-white/80 bg-white/75 text-slate-600 shadow-sm backdrop-blur hover:border-sky-200 hover:bg-white hover:text-sky-800"}`}><Inbox className="h-4 w-4" />Support tickets</button>
        <button type="button" role="tab" aria-selected={queueView === "sos"} onClick={() => { setQueueView("sos"); setSelectedTicketId(null); }} className={`inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 ${queueView === "sos" ? "bg-linear-to-r from-sky-600 to-blue-700 text-white shadow-lg shadow-blue-700/20" : "border border-white/80 bg-white/75 text-slate-600 shadow-sm backdrop-blur hover:border-sky-200 hover:bg-white hover:text-sky-800"}`}><Siren className="h-4 w-4" />SOS alerts <span className={`rounded-full px-2 py-0.5 text-[10px] ${queueView === "sos" ? "bg-white/20 text-white" : "bg-rose-50 text-rose-800"}`}>{activeSosCount}</span></button>
      </div>

      {queueView === "tickets" ? <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Active tickets</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Inbox className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{activeCount}</p><p className="mt-1 text-xs text-slate-500">Not yet resolved</p></article>
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Assigned to me</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><UserRoundCheck className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{myCount}</p><p className="mt-1 text-xs text-slate-500">Your active and completed tickets</p></article>
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Unassigned</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><UsersRound className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{unassignedCount}</p><p className="mt-1 text-xs text-slate-500">Ready to be claimed</p></article>
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Resolved</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{resolvedCount}</p><p className="mt-1 text-xs text-slate-500">Resolved or closed</p></article>
      </div> : <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Active SOS alerts</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><Siren className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{activeSosCount}</p><p className="mt-1 text-xs text-slate-500">Awaiting resolution</p></article>
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Unassigned</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><UsersRound className="h-4 w-4" /></span></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{unassignedSosCount}</p><p className="mt-1 text-xs text-slate-500">Ready for a support agent</p></article>
        <article className="rounded-2xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-blue-950/5 backdrop-blur-xl"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">Team coverage</p><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><ShieldCheck className="h-4 w-4" /></span></div><p className="mt-2 text-lg font-bold tracking-tight text-slate-950">Support queue</p><p className="mt-1 text-xs text-slate-500">Refreshes every 15 seconds while open</p></article>
      </div>}

      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {queueView === "tickets" && <section className="mt-5 overflow-hidden rounded-3xl border border-white/80 bg-white/85 shadow-xl shadow-blue-950/5 backdrop-blur-xl">
        <div className="flex flex-col gap-3 border-b border-sky-100/80 bg-white/70 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-semibold text-slate-900">Ticket worklist</h2><p className="mt-1 text-xs text-slate-500">Oldest requests appear first. Queue refreshes every 30 seconds.</p></div><div className="flex flex-col gap-2 sm:flex-row"><label className="relative block"><span className="sr-only">Search tickets</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tickets or customers" className="min-h-10 w-full rounded-lg border border-sky-100 bg-white/90 pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100 sm:w-64" /></label><label className="text-xs font-semibold text-slate-600"><span className="sr-only">Filter ticket queue</span><select aria-label="Filter ticket queue" value={filter} onChange={(event) => setFilter(event.target.value as QueueFilter)} className="min-h-10 w-full rounded-lg border border-sky-100 bg-white/90 px-3 text-sm font-medium text-slate-700 transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 sm:w-48"><option value="active">All active</option><option value="mine">Assigned to me</option><option value="unassigned">Unassigned</option><option value="resolved">Resolved / closed</option></select></label></div></div>

        {ticketLoading ? <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin text-sky-700" />Loading the ticket queue…</div> : visibleTickets.length === 0 ? <div className="px-5 py-14 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><CheckCircle2 className="h-5 w-5" /></span><p className="mt-3 text-sm font-semibold text-slate-900">{tickets.length ? "No matching tickets" : "Your queue is clear"}</p><p className="mt-1 text-sm text-slate-500">{tickets.length ? "Try another search or queue filter." : "New customer requests will appear here automatically."}</p></div> : <div className="overflow-x-auto">
          <table className="adaptive-table w-full min-w-[900px] border-collapse text-left">
            <thead className="bg-sky-50/80 text-[11px] font-semibold uppercase tracking-[0.1em] text-sky-900/70"><tr><th scope="col" className="px-5 py-3">Customer / request</th><th scope="col" className="px-4 py-3">Category</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Assigned agent</th><th scope="col" className="px-4 py-3">Received</th><th scope="col" className="px-5 py-3 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleTickets.map((ticket, index) => {
              const assignedToMe = ticket.assigned_uid === user?.uid;
              const assignedAgent = assignedToMe ? user?.displayName || user?.email : ticket.assigned_to;
              return <tr key={ticket.ticket_id} className="transition hover:bg-sky-50/80">
                <td data-label="Customer / request" className="max-w-[350px] px-5 py-4"><p className="truncate text-sm font-semibold text-slate-900">{ticket.subject || "Support request"}</p><p className="mt-1 truncate text-xs text-slate-600">{ticket.owner_name || "Customer"} <span className="text-slate-400">·</span> {ticket.owner_email || ticket.owner_uid}</p><p className="mt-1 font-mono text-[10px] text-slate-400">Queue {index + 1} <span className="mx-1">·</span> #{ticket.ticket_id.slice(0, 8)}</p></td>
                <td data-label="Category" className="px-4 py-4"><span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{ticket.category || "General"}</span></td>
                <td data-label="Status" className="px-4 py-4"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusTone(ticket.status)}`}>{ticket.status.replace(/_/g, " ")}</span></td>
                <td data-label="Assigned agent" className="px-4 py-4 text-sm text-slate-700"><div className="min-w-0">{assignedAgent || <span className="text-amber-700">Unassigned</span>}{assignedToMe && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">You</span>}</div></td>
                <td data-label="Received" className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">{displayDate(ticket.created_at)}</td>
                <td data-label="Action" className="px-5 py-4 text-right"><button type="button" onClick={() => setSelectedTicketId(ticket.ticket_id)} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-sky-200 bg-white/90 px-4 text-xs font-semibold text-sky-800 shadow-sm transition hover:-translate-y-0.5 hover:border-sky-400 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"><Eye className="h-3.5 w-3.5" />Open ticket</button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      </section>}

      {queueView === "tickets" && selectedTicket && (() => {
        const assignedToOther = Boolean(selectedTicket.assigned_uid && selectedTicket.assigned_uid !== user?.uid);
        const assignedToMe = selectedTicket.assigned_uid === user?.uid;
        const busy = ticketBusy === selectedTicket.ticket_id;
        return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTicketId(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="support-ticket-detail-title" className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/80 bg-white/95 shadow-2xl shadow-blue-950/20">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-6"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-700">Queue #{selectedTicket.ticket_id.slice(0, 8)} <span className="font-normal text-slate-400">· {displayDate(selectedTicket.created_at)}</span></p><h2 id="support-ticket-detail-title" className="mt-1 truncate text-lg font-semibold text-slate-900">{selectedTicket.subject || "Support request"}</h2></div><button type="button" aria-label="Close ticket details" onClick={() => setSelectedTicketId(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"><X className="h-4 w-4" /></button></div>
            <div className="space-y-5 p-5 sm:p-6">
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer</p><p className="mt-1 text-sm font-semibold text-slate-900">{selectedTicket.owner_name || "Customer"}</p><p className="mt-0.5 break-all text-xs text-slate-600">{selectedTicket.owner_email || selectedTicket.owner_uid}</p></div><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Category and status</p><div className="mt-1 flex flex-wrap items-center gap-2"><span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{selectedTicket.category || "General"}</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusTone(selectedTicket.status)}`}>{selectedTicket.status.replace(/_/g, " ")}</span></div></div></div>
              <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer message</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selectedTicket.message}</p></div>
              <div><h3 className="text-sm font-semibold text-slate-900">Conversation <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{selectedTicket.replies?.length ?? 0}</span></h3>{selectedTicket.replies?.length ? <div className="mt-3 space-y-3">{selectedTicket.replies.map((reply) => <article key={reply.reply_id} className="rounded-xl border border-sky-100 bg-sky-50/70 p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">Support team <span className="font-normal normal-case text-slate-500">· {reply.support_email || "Agent"} · {displayDate(reply.created_at)}</span></p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{reply.message}</p></article>)}</div> : <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No replies yet.</p>}</div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-900">Ticket actions</h3>
                {!selectedTicket.assigned_uid && <div className="mt-3"><p className="mb-3 text-xs text-slate-600">Claim the ticket to update its status or reply to the customer.</p><button type="button" disabled={busy} onClick={() => void updateTicket(selectedTicket, { assigned: true })} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-linear-to-r from-sky-600 to-blue-700 px-5 text-sm font-semibold text-white shadow-md shadow-blue-700/20 transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-200 disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UserRoundCheck className="h-4 w-4" />}Take this ticket</button></div>}
                {assignedToMe && <><div className="mt-3 flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-slate-700">Update status<select value={selectedTicket.status} disabled={busy} onChange={(event) => void updateTicket(selectedTicket, { status: event.target.value as TicketStatus })} className="mt-1.5 block min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium capitalize outline-none focus:border-sky-500 disabled:opacity-60"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting_on_user">Waiting on user</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><button type="button" disabled={busy} onClick={() => void updateTicket(selectedTicket, { assigned: false })} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Release ticket</button></div><form onSubmit={(event) => void sendReply(event, selectedTicket)} className="mt-5 border-t border-slate-100 pt-4"><label htmlFor={`support-reply-${selectedTicket.ticket_id}`} className="text-sm font-semibold text-slate-900">Reply to customer</label><p className="mt-1 text-xs text-slate-500">Your response will appear in the customer’s Support Center.</p><textarea id={`support-reply-${selectedTicket.ticket_id}`} required minLength={1} maxLength={5000} rows={4} value={replyDrafts[selectedTicket.ticket_id] ?? ""} onChange={(event) => setReplyDrafts((current) => ({ ...current, [selectedTicket.ticket_id]: event.target.value }))} placeholder="Write a clear, helpful response…" disabled={busy} className="mt-3 w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm outline-none transition focus:border-sky-500 focus:ring-4 focus:ring-sky-100 disabled:bg-slate-50" /><div className="mt-3 flex justify-end"><button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-linear-to-r from-sky-600 to-blue-700 px-5 text-sm font-semibold text-white shadow-md shadow-blue-700/20 transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-200 disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Send reply</button></div></form></>}
                {assignedToOther && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">This ticket is assigned to {selectedTicket.assigned_to || "another agent"}. You can review it, but only the assigned agent can change it or reply.</p>}
              </div>
            </div>
          </section>
        </div>;
      })()}
      {queueView === "sos" && <section className="mt-5 overflow-hidden rounded-3xl border border-white/80 bg-white/85 shadow-xl shadow-blue-950/5 backdrop-blur-xl">
        <div className="flex flex-col gap-3 border-b border-sky-100/80 bg-white/70 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-semibold text-slate-900">SOS alert worklist</h2><p className="mt-1 text-xs text-slate-500">New alerts appear automatically while the desk is open. Claim an alert before managing it.</p></div><div className="flex flex-col gap-2 sm:flex-row"><label className="relative block"><span className="sr-only">Search SOS alerts</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={sosSearch} onChange={(event) => setSosSearch(event.target.value)} placeholder="Search customer or alert" className="min-h-10 w-full rounded-lg border border-sky-100 bg-white/90 pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100 sm:w-64" /></label><label className="text-xs font-semibold text-slate-600"><span className="sr-only">Filter SOS alerts</span><select aria-label="Filter SOS alerts" value={sosFilter} onChange={(event) => setSosFilter(event.target.value)} className="min-h-10 w-full rounded-lg border border-sky-100 bg-white/90 px-3 text-sm font-medium text-slate-700 transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 sm:w-48"><option value="active">All active</option><option value="mine">Assigned to me</option><option value="unassigned">Unassigned</option><option value="closed">Resolved / cancelled</option></select></label></div></div>

        {sosLoading ? <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin text-rose-600" />Loading SOS alerts…</div> : visibleSosAlerts.length === 0 ? <div className="px-5 py-14 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700"><Siren className="h-5 w-5" /></span><p className="mt-3 text-sm font-semibold text-slate-900">{sosAlerts.length ? "No matching SOS alerts" : "No SOS alerts in the queue"}</p><p className="mt-1 text-sm text-slate-500">{sosAlerts.length ? "Try a different search or filter." : "New customer SOS alerts will appear here automatically."}</p></div> : <div className="overflow-x-auto">
          <table className="adaptive-table w-full min-w-[920px] border-collapse text-left">
            <thead className="bg-sky-50/80 text-[11px] font-semibold uppercase tracking-[0.1em] text-sky-900/70"><tr><th scope="col" className="px-5 py-3">Customer / alert</th><th scope="col" className="px-4 py-3">Type</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Assigned agent</th><th scope="col" className="px-4 py-3">Location</th><th scope="col" className="px-4 py-3">Received</th><th scope="col" className="px-5 py-3 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleSosAlerts.map((alert, index) => {
              const assignedToMe = alert.assigned_uid === user?.uid;
              const assignedAgent = assignedToMe ? user?.displayName || user?.email : alert.assigned_to;
              return <tr key={alert.alert_id} className="transition hover:bg-rose-50/40">
                <td data-label="Customer / alert" className="max-w-[300px] px-5 py-4"><p className="truncate text-sm font-semibold text-slate-900">{alert.owner_name || "Customer SOS"}</p><p className="mt-1 truncate text-xs text-slate-600">{alert.owner_email || alert.user_id}</p>{alert.contact_phone && <a href={`tel:${phoneHref(alert.contact_phone)}`} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"><Phone className="h-3 w-3" />{alert.contact_phone}</a>}<p className="mt-1 font-mono text-[10px] text-slate-400">Queue {index + 1} · #{alert.alert_id.slice(0, 8)}</p></td>
                <td data-label="Type" className="px-4 py-4"><span className="inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium capitalize text-rose-800">{alert.emergency_type.replace(/_/g, " ")}</span></td>
                <td data-label="Status" className="px-4 py-4"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${sosStatusTone(alert.status)}`}>{alert.status.replace(/_/g, " ")}</span></td>
                <td data-label="Assigned agent" className="px-4 py-4 text-sm text-slate-700"><div className="min-w-0">{assignedAgent || <span className="text-amber-700">Unassigned</span>}{assignedToMe && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">You</span>}</div></td>
                <td data-label="Location" className="px-4 py-4"><div className="min-w-0"><a href={`https://www.google.com/maps?q=${alert.latitude},${alert.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900"><MapPin className="h-3.5 w-3.5" />Open map</a><p className="mt-1 font-mono text-[10px] text-slate-400">{alert.latitude.toFixed(4)}, {alert.longitude.toFixed(4)}</p></div></td>
                <td data-label="Received" className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">{displayDate(alert.created_at)}</td>
                <td data-label="Action" className="px-5 py-4 text-right"><button type="button" onClick={() => setSelectedSosAlertId(alert.alert_id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-800 transition hover:border-rose-400 hover:bg-rose-50"><Eye className="h-3.5 w-3.5" />Open alert</button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      </section>}

      {queueView === "sos" && selectedSosAlert && (() => {
        const assignedToOther = Boolean(selectedSosAlert.assigned_uid && selectedSosAlert.assigned_uid !== user?.uid);
        const assignedToMe = selectedSosAlert.assigned_uid === user?.uid;
        const busy = sosBusy === selectedSosAlert.alert_id;
        return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedSosAlertId(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="support-sos-detail-title" className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/80 bg-white/95 shadow-2xl shadow-blue-950/20">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-6"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-rose-700">SOS alert · #{selectedSosAlert.alert_id.slice(0, 8)} <span className="font-normal text-slate-400">· {displayDate(selectedSosAlert.created_at)}</span></p><h2 id="support-sos-detail-title" className="mt-1 truncate text-lg font-semibold capitalize text-slate-900">{selectedSosAlert.emergency_type.replace(/_/g, " ")} assistance</h2></div><button type="button" aria-label="Close SOS alert details" onClick={() => setSelectedSosAlertId(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"><X className="h-4 w-4" /></button></div>
            <div className="space-y-5 p-5 sm:p-6">
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer</p><p className="mt-1 text-sm font-semibold text-slate-900">{selectedSosAlert.owner_name || "Customer"}</p>{selectedSosAlert.owner_email && <a href={`mailto:${selectedSosAlert.owner_email}`} className="mt-0.5 block break-all text-xs text-sky-700 hover:underline">{selectedSosAlert.owner_email}</a>}{selectedSosAlert.contact_phone && <a href={`tel:${phoneHref(selectedSosAlert.contact_phone)}`} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-50"><Phone className="h-3.5 w-3.5" />Call customer: {selectedSosAlert.contact_phone}</a>}</div><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Alert status</p><div className="mt-1 flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ${sosStatusTone(selectedSosAlert.status)}`}>{selectedSosAlert.status.replace(/_/g, " ")}</span>{selectedSosAlert.accuracy_m != null && <span className="text-xs text-slate-500">GPS accuracy ±{Math.round(selectedSosAlert.accuracy_m)} m</span>}</div></div></div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-rose-800">Customer message</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{selectedSosAlert.message || "No additional message was provided."}</p></div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-800"><MapPinned className="h-3.5 w-3.5" />{selectedSosAlert.location_source === "address" ? "Approximate address location" : "Captured GPS location"}</p>{selectedSosAlert.location_label && <p className="mt-2 text-xs leading-5 text-slate-600">{selectedSosAlert.location_label}</p>}<p className="mt-2 font-mono text-sm text-slate-800">{selectedSosAlert.latitude.toFixed(6)}, {selectedSosAlert.longitude.toFixed(6)}</p></div><a href={`https://www.google.com/maps/dir/?api=1&destination=${selectedSosAlert.latitude},${selectedSosAlert.longitude}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800"><MapPin className="h-4 w-4" />Directions</a></div></div>

              <section><div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-900">Nearby mapped police stations</h3><p className="mt-1 text-xs text-slate-500">Mapped results can be incomplete and may not be cybercrime units.</p></div>{nearbyLoading && <LoaderCircle className="h-4 w-4 animate-spin text-sky-700" />}</div>{nearbyError && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{nearbyError}</p>}{!nearbyLoading && nearbyStations.length === 0 && !nearbyError && <p className="mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500">No mapped stations were found nearby.</p>}{nearbyStations.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{nearbyStations.map((station, index) => { const phone = phoneHref(station.phone); return <article key={`${station.name}-${index}`} className="rounded-xl border border-slate-200 p-3"><div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{station.name}</p><span className="shrink-0 text-[10px] text-slate-500">{station.distance_m < 1000 ? `${station.distance_m} m` : `${(station.distance_m / 1000).toFixed(1)} km`}</span></div>{station.address?.full && <p className="mt-1 text-xs text-slate-500">{station.address.full}</p>}<div className="mt-2 flex flex-wrap gap-3 text-xs">{phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-1 font-semibold text-sky-700"><Phone className="h-3 w-3" />{station.phone}</a>}<a href={`https://www.google.com/maps/dir/?api=1&destination=${station.latitude},${station.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-slate-600">Directions <ArrowUpRight className="h-3 w-3" /></a>{station.osm_url && <a href={station.osm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-500">Map source <ExternalLink className="h-3 w-3" /></a>}</div></article>; })}</div>}</section>

              <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Support actions</h3>{!selectedSosAlert.assigned_uid && <div className="mt-3"><p className="mb-3 text-xs text-slate-600">Claim this alert to coordinate the response and add internal updates.</p><button type="button" disabled={busy} onClick={() => void updateSosAlert(selectedSosAlert, { assigned: true })} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-linear-to-r from-sky-600 to-blue-700 px-5 text-sm font-semibold text-white shadow-md shadow-blue-700/20 transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-200 disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UserRoundCheck className="h-4 w-4" />}Take this SOS alert</button></div>}{assignedToMe && <div className="mt-3 flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-slate-700">Update status<select value={selectedSosAlert.status} disabled={busy} onChange={(event) => void updateSosAlert(selectedSosAlert, { status: event.target.value as SupportSosStatus })} className="mt-1.5 block min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium capitalize outline-none focus:border-sky-500 disabled:opacity-60"><option value="acknowledged">Acknowledged</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="cancelled">Cancelled</option></select></label><button type="button" disabled={busy} onClick={() => void updateSosAlert(selectedSosAlert, { assigned: false })} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Release alert</button></div>}{assignedToOther && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">This alert is assigned to {selectedSosAlert.assigned_to || "another agent"}. You can review it, but only the assigned agent can update it.</p>}
                <div className="mt-5 border-t border-slate-100 pt-4"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Internal response log</h4>{selectedSosAlert.support_updates?.length ? <div className="mt-3 space-y-2">{selectedSosAlert.support_updates.map((update) => <article key={update.update_id} className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-sky-800">{update.support_email || "Support team"} · {displayDate(update.created_at)}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-700">{update.message}</p></article>)}</div> : <p className="mt-2 text-xs text-slate-500">No internal updates yet.</p>}{assignedToMe && <form onSubmit={(event) => void addSosUpdate(event, selectedSosAlert)} className="mt-3"><label htmlFor={`sos-update-${selectedSosAlert.alert_id}`} className="sr-only">Add an internal response update</label><textarea id={`sos-update-${selectedSosAlert.alert_id}`} value={sosUpdateDrafts[selectedSosAlert.alert_id] ?? ""} onChange={(event) => setSosUpdateDrafts((current) => ({ ...current, [selectedSosAlert.alert_id]: event.target.value }))} required maxLength={2000} rows={3} disabled={busy} placeholder="Log a call attempt, advice given, or handoff…" className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-sky-500 disabled:bg-slate-50" /><div className="mt-2 flex justify-end"><button type="submit" disabled={busy} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-linear-to-r from-sky-600 to-blue-700 px-4 text-xs font-semibold text-white shadow-sm shadow-blue-700/20 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-200 disabled:opacity-60">{busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Log update</button></div></form>}</div>
              </div>
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p>This desk records and coordinates the response. It does not dispatch emergency services. For an immediate emergency in India, call <a href="tel:112" className="font-bold underline">112</a>.</p></div>
            </div>
          </section>
        </div>;
      })()}
      <div className="mt-8 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-xs leading-5 text-sky-900"><UsersRound className="mt-0.5 h-4 w-4 shrink-0" /><p>{queueView === "tickets" ? "Tickets can be claimed by one agent at a time. Releasing a ticket returns it to the shared queue for another team member." : "SOS alerts can be claimed by one agent at a time. Record calls and handoffs in the internal response log. The queue refreshes every 15 seconds while this desk is open."}</p></div>
    </div>
  </main>;
}
