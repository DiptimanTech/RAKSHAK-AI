"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CheckCircle2,
  Check,
  ChevronDown,
  Clock3,
  Eye,
  FileText,
  Image as ImageIcon,
  Inbox,
  LoaderCircle,
  LogOut,
  MapPinned,
  Mail,
  MessageSquareText,
  Newspaper,
  Plus,
  RefreshCw,
  ShieldAlert,
  Search,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";
import { logoutUser } from "../../../lib/auth";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "../../../lib/firebase";
import { OrganizationManagement } from "../../../components/dashboard/OrganizationManagement";

type AdminTab = "overview" | "tickets" | "news" | "heatmap" | "intel" | "users" | "organizations";
type TicketStatus = "open" | "in_progress" | "waiting_on_user" | "resolved" | "closed";
type TicketReply = { reply_id: string; message: string; admin_email?: string | null; created_at: string };
type Ticket = {
  ticket_id: string;
  owner_uid: string;
  owner_email?: string | null;
  owner_name?: string | null;
  subject: string;
  message: string;
  category: string;
  status: TicketStatus;
  assigned_to?: string | null;
  created_at: string;
  replies?: TicketReply[];
};
type ManagedNews = {
  news_id: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  publisher: string;
  original_url: string;
  image_url?: string | null;
  status: "draft" | "published";
  created_at: string;
};
type ManagedThreatIntel = {
  threat_id: string;
  title: string;
  threat_type: string;
  severity: "critical" | "high" | "medium" | "low" | "informational";
  summary: string;
  description: string;
  indicators: string[];
  recommendations: string[];
  source: string;
  source_url?: string | null;
  status: "draft" | "published";
  created_at: string;
  updated_at?: string;
};
type AdminUser = { uid: string; email?: string | null; display_name?: string | null; disabled: boolean; status?: "active" | "blocked"; role?: string; admin: boolean; support: boolean; email_verified: boolean; created_at?: number | null };
type AccountRole = "customer" | "support" | "admin";
type NewsDraft = Omit<ManagedNews, "news_id" | "created_at">;
type ThreatIntelDraft = Omit<ManagedThreatIntel, "threat_id" | "created_at" | "updated_at" | "indicators" | "recommendations"> & {
  indicators: string;
  recommendations: string;
};
type HeatmapRegion = {
  region_id: string;
  region: string;
  state: string;
  latitude: number;
  longitude: number;
  reported_cases: number;
  severity: "critical" | "watch";
  tags: string[];
  description: string;
  updated_at?: string;
};
type HeatmapDraft = Omit<HeatmapRegion, "region_id" | "latitude" | "longitude" | "reported_cases" | "updated_at" | "tags"> & {
  latitude: string;
  longitude: string;
  reported_cases: string;
  tags: string;
};

const emptyNews: NewsDraft = {
  title: "",
  summary: "",
  content: "",
  category: "Phishing & scams",
  publisher: "RAKSHAK AI",
  original_url: "https://",
  image_url: "",
  status: "draft",
};

const emptyThreatIntel: ThreatIntelDraft = {
  title: "",
  threat_type: "Phishing & scams",
  severity: "medium",
  summary: "",
  description: "",
  indicators: "",
  recommendations: "",
  source: "RAKSHAK AI",
  source_url: "",
  status: "draft",
};

const emptyHeatmapDraft: HeatmapDraft = {
  region: "",
  state: "",
  latitude: "",
  longitude: "",
  reported_cases: "",
  severity: "watch",
  tags: "",
  description: "",
};

const tabs: { id: AdminTab; label: string; icon: typeof Newspaper }[] = [
  { id: "overview", label: "Overview", icon: ShieldCheck },
  { id: "tickets", label: "Support tickets", icon: MessageSquareText },
  { id: "news", label: "Threat news", icon: Newspaper },
  { id: "heatmap", label: "Threat heatmap", icon: MapPinned },
  { id: "intel", label: "Threat intelligence", icon: ShieldAlert },
  { id: "users", label: "Users & roles", icon: UsersRound },
  { id: "organizations", label: "Organizations", icon: BriefcaseBusiness },
];

const statusOptions: TicketStatus[] = ["open", "in_progress", "waiting_on_user", "resolved", "closed"];

function toUserDate(value?: number | null) {
  return value ? displayDate(new Date(value).toISOString()) : "Date unavailable";
}

function ticketStatusTone(status: TicketStatus) {
  if (status === "open") return "bg-amber-50 text-amber-800 ring-amber-200";
  if (status === "in_progress") return "bg-sky-50 text-sky-800 ring-sky-200";
  if (status === "waiting_on_user") return "bg-violet-50 text-violet-800 ring-violet-200";
  if (status === "resolved") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

export default function AdminPage() {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [counts, setCounts] = useState({ open_tickets: 0, total_tickets: 0, total_users: 0, active_users: 0, published_news: 0, draft_news: 0, published_intel: 0, draft_intel: 0 });
  const [systemHealth, setSystemHealth] = useState<"checking" | "healthy" | "degraded" | "unavailable">("checking");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [news, setNews] = useState<ManagedNews[]>([]);
  const [threatIntel, setThreatIntel] = useState<ManagedThreatIntel[]>([]);
  const [heatmapRegions, setHeatmapRegions] = useState<HeatmapRegion[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [nextUserPage, setNextUserPage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ticketFilter, setTicketFilter] = useState("all");
  const [ticketSearch, setTicketSearch] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketBusy, setTicketBusy] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newsDraft, setNewsDraft] = useState<NewsDraft>(emptyNews);
  const [newsImageFile, setNewsImageFile] = useState<File | null>(null);
  const [newsImagePreview, setNewsImagePreview] = useState("");
  const [uploadingNewsImage, setUploadingNewsImage] = useState(false);
  const newsImageInputRef = useRef<HTMLInputElement>(null);
  const newsImagePreviewUrlRef = useRef("");
  const [editingNewsId, setEditingNewsId] = useState("");
  const [savingNews, setSavingNews] = useState(false);
  const [intelDraft, setIntelDraft] = useState<ThreatIntelDraft>(emptyThreatIntel);
  const [editingIntelId, setEditingIntelId] = useState("");
  const [savingIntel, setSavingIntel] = useState(false);
  const [deletingIntelId, setDeletingIntelId] = useState("");
  const [heatmapDraft, setHeatmapDraft] = useState<HeatmapDraft>(emptyHeatmapDraft);
  const [editingHeatmapId, setEditingHeatmapId] = useState("");
  const [savingHeatmap, setSavingHeatmap] = useState(false);
  const [deletingHeatmapId, setDeletingHeatmapId] = useState("");
  const [roleBusy, setRoleBusy] = useState("");
  const [roleDrafts, setRoleDrafts] = useState<Record<string, AccountRole>>({});
  const [supportName, setSupportName] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [creatingSupport, setCreatingSupport] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [adminAccessVerified, setAdminAccessVerified] = useState(false);
  const [currentAdminRole, setCurrentAdminRole] = useState<"legacy_admin" | "super_admin">("legacy_admin");
  const [currentAdminUid, setCurrentAdminUid] = useState("");
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const signingOutRef = useRef(false);

  async function loadAdminData(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError("");
    try {
      const { data: adminProfile } = await api.get<{ admin: { uid: string; role?: "legacy_admin" | "super_admin" } }>("/admin/me");
      setCurrentAdminRole(adminProfile.admin.role === "super_admin" ? "super_admin" : "legacy_admin");
      setCurrentAdminUid(adminProfile.admin.uid);
      setAdminAccessVerified(true);
      const [dashboardResult, ticketResult, newsResult, heatmapResult, intelResult, userResult] = await Promise.all([
        api.get<{ counts: typeof counts }>("/admin/dashboard"),
        api.get<{ tickets: Ticket[] }>("/admin/tickets"),
        api.get<{ articles: ManagedNews[] }>("/admin/news"),
        api.get<{ regions: HeatmapRegion[] }>("/admin/heatmap"),
        api.get<{ threats: ManagedThreatIntel[] }>("/admin/threat-intel"),
        api.get<{ users: AdminUser[]; next_page_token: string | null }>("/admin/users", { params: { page_size: 100 } }),
      ]);
      setCounts(dashboardResult.data.counts);
      setTickets(ticketResult.data.tickets ?? []);
      setNews(newsResult.data.articles ?? []);
      setHeatmapRegions(heatmapResult.data.regions ?? []);
      setThreatIntel(intelResult.data.threats ?? []);
      setUsers(userResult.data.users ?? []);
      setNextUserPage(userResult.data.next_page_token ?? null);
    } catch (requestError) {
      const responseStatus = (requestError as { response?: { status?: number } })?.response?.status;
      if (responseStatus === 401 || responseStatus === 403) {
        await logoutUser();
        router.replace("/login");
        return;
      }
      setError(getApiError(requestError, "Admin workspace could not be loaded."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => { void loadAdminData(); }, []);

  useEffect(() => {
    if (!adminAccessVerified) return;
    let active = true;
    const refreshCounts = () => {
      api.get<{ counts: typeof counts }>("/admin/dashboard")
        .then(({ data }) => { if (active) setCounts(data.counts); })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refreshCounts, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [adminAccessVerified]);

  useEffect(() => () => {
    if (newsImagePreviewUrlRef.current) URL.revokeObjectURL(newsImagePreviewUrlRef.current);
  }, []);

  function chooseNewsImage(file: File | null) {
    if (newsImagePreviewUrlRef.current) URL.revokeObjectURL(newsImagePreviewUrlRef.current);
    newsImagePreviewUrlRef.current = file ? URL.createObjectURL(file) : "";
    setNewsImagePreview(newsImagePreviewUrlRef.current);
    setNewsImageFile(file);
    if (!file && newsImageInputRef.current) newsImageInputRef.current.value = "";
  }

  useEffect(() => {
    let active = true;
    const checkServer = () => {
      api.get<{ status: string }>("/health")
        .then(({ data }) => {
          if (active) setSystemHealth(data.status === "healthy" ? "healthy" : data.status === "degraded" ? "degraded" : "unavailable");
        })
        .catch(() => { if (active) setSystemHealth("unavailable"); });
    };
    checkServer();
    const timer = window.setInterval(checkServer, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!adminAccessVerified) return;

    const adminUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.pushState({ ...window.history.state, rakshakAdminExitGuard: true }, "", adminUrl);
    const handleBackNavigation = (event: PopStateEvent) => {
      if (signingOutRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.history.pushState({ ...window.history.state, rakshakAdminExitGuard: true }, "", adminUrl);
      setConfirmSignOut(true);
    };

    window.addEventListener("popstate", handleBackNavigation, true);
    return () => window.removeEventListener("popstate", handleBackNavigation, true);
  }, [adminAccessVerified]);

  useEffect(() => {
    if (!selectedTicketId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedTicketId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedTicketId]);

  async function refreshAdminData() {
    setRefreshing(true);
    await loadAdminData(false);
  }

  async function updateTicket(ticket: Ticket, values: { status?: TicketStatus; assigned_to?: string | null }) {
    setTicketBusy(ticket.ticket_id);
    setError("");
    setNotice("");
    try {
      await api.patch(`/admin/tickets/${encodeURIComponent(ticket.ticket_id)}`, values);
      setTickets((current) => current.map((item) => item.ticket_id === ticket.ticket_id ? { ...item, ...values } : item));
      setNotice("Ticket updated.");
      await refreshAdminData();
    } catch (requestError) {
      setError(getApiError(requestError, "Ticket could not be updated."));
    } finally {
      setTicketBusy("");
    }
  }

  async function sendTicketReply(event: FormEvent<HTMLFormElement>, ticket: Ticket) {
    event.preventDefault();
    const reply = replyDrafts[ticket.ticket_id]?.trim();
    if (!reply) return;
    setTicketBusy(ticket.ticket_id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ reply: TicketReply }>(`/admin/tickets/${encodeURIComponent(ticket.ticket_id)}/replies`, { message: reply });
      setTickets((current) => current.map((item) => item.ticket_id === ticket.ticket_id ? { ...item, status: "waiting_on_user", replies: [...(item.replies ?? []), data.reply] } : item));
      setReplyDrafts((current) => ({ ...current, [ticket.ticket_id]: "" }));
      setNotice("Reply added. The customer can see it in their Support Center.");
      await refreshAdminData();
    } catch (requestError) {
      setError(getApiError(requestError, "Reply could not be added."));
    } finally {
      setTicketBusy("");
    }
  }

  function startNewsEdit(article: ManagedNews) {
    setEditingNewsId(article.news_id);
    chooseNewsImage(null);
    setNewsDraft({
      title: article.title,
      summary: article.summary,
      content: article.content,
      category: article.category,
      publisher: article.publisher,
      original_url: article.original_url,
      image_url: article.image_url ?? "",
      status: article.status,
    });
    setTab("news");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveNews(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingNews(true);
    setError("");
    setNotice("");
    try {
      let imageUrl = newsDraft.image_url?.trim() || "";
      if (newsImageFile) {
        setUploadingNewsImage(true);
        const formData = new FormData();
        formData.append("image", newsImageFile);
        try {
          const { data } = await api.post<{ image_url: string }>("/admin/news/image", formData);
          imageUrl = data.image_url;
        } finally {
          setUploadingNewsImage(false);
        }
      }
      const payload = { ...newsDraft, image_url: imageUrl || null };
      if (editingNewsId) {
        await api.put(`/admin/news/${encodeURIComponent(editingNewsId)}`, payload);
        setNotice("News article updated.");
      } else {
        await api.post("/admin/news", payload);
        setNotice(newsDraft.status === "published" ? "News article published." : "News draft saved.");
      }
      setNewsDraft(emptyNews);
      chooseNewsImage(null);
      setEditingNewsId("");
      await refreshAdminData();
      setTab("news");
    } catch (requestError) {
      setError(getApiError(requestError, "News article could not be saved."));
    } finally {
      setSavingNews(false);
    }
  }

  function startIntelEdit(record: ManagedThreatIntel) {
    setEditingIntelId(record.threat_id);
    setIntelDraft({
      title: record.title,
      threat_type: record.threat_type,
      severity: record.severity,
      summary: record.summary,
      description: record.description,
      indicators: (record.indicators ?? []).join("\n"),
      recommendations: (record.recommendations ?? []).join("\n"),
      source: record.source || "RAKSHAK AI",
      source_url: record.source_url ?? "",
      status: record.status,
    });
    setTab("intel");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveThreatIntel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingIntel(true);
    setError("");
    setNotice("");
    const toList = (value: string) => value.split("\n").map((item) => item.trim()).filter(Boolean);
    const payload = {
      ...intelDraft,
      indicators: toList(intelDraft.indicators),
      recommendations: toList(intelDraft.recommendations),
      source_url: intelDraft.source_url?.trim() || null,
    };
    try {
      if (editingIntelId) {
        await api.put(`/admin/threat-intel/${encodeURIComponent(editingIntelId)}`, payload);
        setNotice("Threat intelligence record updated.");
      } else {
        await api.post("/admin/threat-intel", payload);
        setNotice(intelDraft.status === "published" ? "Threat intelligence published." : "Threat intelligence draft saved.");
      }
      setIntelDraft(emptyThreatIntel);
      setEditingIntelId("");
      await refreshAdminData();
      setTab("intel");
    } catch (requestError) {
      setError(getApiError(requestError, "Threat intelligence record could not be saved."));
    } finally {
      setSavingIntel(false);
    }
  }

  async function deleteThreatIntel(record: ManagedThreatIntel) {
    if (!window.confirm(`Delete “${record.title}”?`)) return;
    setDeletingIntelId(record.threat_id);
    setError("");
    setNotice("");
    try {
      await api.delete(`/admin/threat-intel/${encodeURIComponent(record.threat_id)}`);
      if (editingIntelId === record.threat_id) {
        setEditingIntelId("");
        setIntelDraft(emptyThreatIntel);
      }
      setNotice("Threat intelligence record deleted.");
      await refreshAdminData();
      setTab("intel");
    } catch (requestError) {
      setError(getApiError(requestError, "Threat intelligence record could not be deleted."));
    } finally {
      setDeletingIntelId("");
    }
  }

  function startHeatmapEdit(region: HeatmapRegion) {
    setEditingHeatmapId(region.region_id);
    setHeatmapDraft({
      region: region.region,
      state: region.state,
      latitude: String(region.latitude),
      longitude: String(region.longitude),
      reported_cases: String(region.reported_cases),
      severity: region.severity,
      tags: region.tags.join(", "),
      description: region.description,
    });
    setTab("heatmap");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveHeatmapRegion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingHeatmap(true);
    setError("");
    setNotice("");
    const payload = {
      ...heatmapDraft,
      latitude: Number(heatmapDraft.latitude),
      longitude: Number(heatmapDraft.longitude),
      reported_cases: Number(heatmapDraft.reported_cases),
      tags: heatmapDraft.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
    };
    try {
      if (editingHeatmapId) {
        await api.put(`/admin/heatmap/${encodeURIComponent(editingHeatmapId)}`, payload);
        setNotice("Threat heatmap region updated.");
      } else {
        await api.post("/admin/heatmap", payload);
        setNotice("Threat heatmap region added.");
      }
      setHeatmapDraft(emptyHeatmapDraft);
      setEditingHeatmapId("");
      await refreshAdminData();
      setTab("heatmap");
    } catch (requestError) {
      setError(getApiError(requestError, "Threat heatmap region could not be saved."));
    } finally {
      setSavingHeatmap(false);
    }
  }

  async function deleteHeatmapRegion(region: HeatmapRegion) {
    if (!window.confirm(`Delete the threat heatmap entry for ${region.region}?`)) return;
    setDeletingHeatmapId(region.region_id);
    setError("");
    setNotice("");
    try {
      await api.delete(`/admin/heatmap/${encodeURIComponent(region.region_id)}`);
      if (editingHeatmapId === region.region_id) {
        setEditingHeatmapId("");
        setHeatmapDraft(emptyHeatmapDraft);
      }
      setNotice("Threat heatmap region deleted.");
      await refreshAdminData();
      setTab("heatmap");
    } catch (requestError) {
      setError(getApiError(requestError, "Threat heatmap region could not be deleted."));
    } finally {
      setDeletingHeatmapId("");
    }
  }

  async function deleteNews(article: ManagedNews) {
    if (!window.confirm(`Delete “${article.title}”?`)) return;
    setError("");
    try {
      await api.delete(`/admin/news/${encodeURIComponent(article.news_id)}`);
      setNews((current) => current.filter((item) => item.news_id !== article.news_id));
      setNotice("News article deleted.");
      await refreshAdminData();
    } catch (requestError) {
      setError(getApiError(requestError, "News article could not be deleted."));
    }
  }

  async function updateAccountRole(account: AdminUser, nextRole: AccountRole) {
    const currentRole: AccountRole = account.admin ? "admin" : account.support ? "support" : "customer";
    if (nextRole === currentRole) return;
    if (!window.confirm(`Change ${account.email ?? account.uid} from ${currentRole} to ${nextRole}? They will need to sign in again.`)) return;
    setRoleBusy(account.uid);
    setError("");
    setNotice("");
    try {
      if (nextRole === "admin") {
        await api.patch(`/admin/users/${encodeURIComponent(account.uid)}/admin`, { admin: true });
      } else if (nextRole === "support") {
        await api.patch(`/admin/users/${encodeURIComponent(account.uid)}/support`, { support: true });
      } else if (account.admin) {
        await api.patch(`/admin/users/${encodeURIComponent(account.uid)}/admin`, { admin: false });
      } else {
        await api.patch(`/admin/users/${encodeURIComponent(account.uid)}/support`, { support: false });
      }
      setUsers((current) => current.map((user) => user.uid === account.uid
        ? { ...user, role: nextRole === "admin" ? "legacy_admin" : nextRole, admin: nextRole === "admin", support: nextRole === "support" }
        : user));
      setRoleDrafts((current) => { const next = { ...current }; delete next[account.uid]; return next; });
      setNotice(`Role updated to ${nextRole}. The user must sign in again to open the correct workspace.`);
    } catch (requestError) {
      setError(getApiError(requestError, "The user role could not be updated."));
    } finally {
      setRoleBusy("");
    }
  }

  async function setAccountBlocked(account: AdminUser) {
    const blocked = account.status !== "blocked";
    const action = blocked ? "block" : "unblock";
    if (!window.confirm(`Are you sure you want to ${action} ${account.email ?? account.uid}? ${blocked ? "They will lose access immediately." : "They will be able to sign in again."}`)) return;
    setRoleBusy(account.uid);
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch<{ status: "active" | "blocked" }>(`/admin/users/${encodeURIComponent(account.uid)}/block`, { blocked });
      setUsers((current) => current.map((user) => user.uid === account.uid
        ? { ...user, disabled: data.status === "blocked", status: data.status }
        : user));
      setNotice(`${account.email ?? account.uid} is ${data.status}.`);
    } catch (requestError) {
      setError(getApiError(requestError, `The account could not be ${action}ed.`));
      await refreshAdminData();
    } finally {
      setRoleBusy("");
    }
  }

  async function createSupportAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingSupport(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ user: AdminUser }>("/admin/support-agents", {
        display_name: supportName.trim(),
        email: supportEmail.trim(),
      });
      const account = data.user;
      setUsers((current) => [account, ...current.filter((user) => user.uid !== account.uid)]);
      setSupportName("");
      setSupportEmail("");
      try {
        await sendPasswordResetEmail(auth, account.email!);
        setNotice(`Support account created. Password setup instructions were emailed to ${account.email}. They can sign in at /support.`);
      } catch {
        setError(`Support account created for ${account.email}, but Firebase could not send its password setup email. Use “Send setup email” on this account after checking Firebase email settings.`);
      }
    } catch (requestError) {
      setError(getApiError(requestError, "The support account could not be created."));
    } finally {
      setCreatingSupport(false);
    }
  }

  async function sendSupportSetupEmail(account: AdminUser) {
    if (!account.email) return;
    setRoleBusy(account.uid);
    setError("");
    setNotice("");
    try {
      await sendPasswordResetEmail(auth, account.email);
      setNotice(`Password setup instructions were emailed to ${account.email}.`);
    } catch {
      setError("Firebase could not send the setup email. Check the Authentication email template and authorized domains in Firebase.");
    } finally {
      setRoleBusy("");
    }
  }

  async function loadMoreUsers() {
    if (!nextUserPage) return;
    setRoleBusy("page");
    try {
      const { data } = await api.get<{ users: AdminUser[]; next_page_token: string | null }>("/admin/users", { params: { page_token: nextUserPage } });
      setUsers((current) => [...current, ...(data.users ?? [])]);
      setNextUserPage(data.next_page_token ?? null);
    } catch (requestError) {
      setError(getApiError(requestError, "More users could not be loaded."));
    } finally {
      setRoleBusy("");
    }
  }

  async function signOutAdmin() {
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      await logoutUser();
      router.replace("/login");
      router.refresh();
    } catch {
      signingOutRef.current = false;
      setError("Could not sign out. Please try again.");
      setSigningOut(false);
    }
  }

  const normalizedTicketSearch = ticketSearch.trim().toLowerCase();
  const filteredTickets = tickets.filter((ticket) => {
    const matchesStatus = ticketFilter === "all" || ticket.status === ticketFilter;
    const searchable = [ticket.ticket_id, ticket.subject, ticket.owner_name, ticket.owner_email, ticket.category, ticket.message]
      .filter(Boolean).join(" ").toLowerCase();
    return matchesStatus && (!normalizedTicketSearch || searchable.includes(normalizedTicketSearch));
  });
  const selectedTicket = tickets.find((ticket) => ticket.ticket_id === selectedTicketId) ?? null;
  const activeTicketCount = tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed").length;
  const unassignedTicketCount = tickets.filter((ticket) => !ticket.assigned_to && ticket.status !== "resolved" && ticket.status !== "closed").length;
  const inProgressTicketCount = tickets.filter((ticket) => ticket.status === "in_progress").length;
  const resolvedTicketCount = tickets.filter((ticket) => ticket.status === "resolved" || ticket.status === "closed").length;
  const ticketHandlers = users.filter((user) => !user.disabled && (user.admin || user.support));
  const healthCard = {
    checking: { label: "Checking", tone: "border-slate-200 bg-slate-50 text-slate-700", dot: "bg-slate-400" },
    healthy: { label: "Online", tone: "border-emerald-200 bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
    degraded: { label: "Degraded", tone: "border-amber-200 bg-amber-50 text-amber-800", dot: "bg-amber-500" },
    unavailable: { label: "Offline", tone: "border-rose-200 bg-rose-50 text-rose-800", dot: "bg-rose-500" },
  }[systemHealth];

  return <FeatureFrame title="Admin panel" description="Manage support requests, publish threat news and intelligence, maintain heatmap data, and control account access." showDashboardLink={false} accessRole="admin" wide>
    <div className="mb-6 rounded-3xl border border-white/80 bg-white/70 p-3 shadow-lg shadow-blue-950/5 backdrop-blur-xl sm:p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 xl:mx-0 xl:flex-wrap xl:overflow-visible xl:px-0 xl:pb-0" role="tablist" aria-label="Admin sections">
          {tabs.filter(({ id }) => id !== "organizations" || currentAdminRole === "super_admin").map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition duration-200 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 ${tab === id ? "bg-linear-to-r from-sky-600 to-blue-700 text-white shadow-md shadow-blue-700/20" : "border border-sky-100 bg-white/80 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"}`}><Icon className="h-4 w-4" />{label}</button>)}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          <button type="button" onClick={() => void refreshAdminData()} disabled={refreshing || loading} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-sky-100 bg-white/90 px-4 text-sm font-semibold text-slate-700 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />Refresh</button>
          <button type="button" onClick={() => setConfirmSignOut(true)} disabled={signingOut} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-sky-200 bg-white px-4 text-sm font-semibold text-sky-800 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-sky-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 disabled:opacity-60">{signingOut ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}{signingOut ? "Signing out…" : "Sign out"}</button>
        </div>
      </div>
    </div>

    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800">{error}{error.toLowerCase().includes("administrator") && <span className="mt-1 block">Ask the Firebase project administrator to grant your account the administrator claim, then sign out and sign in again.</span>}</p>}
    {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {loading ? <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin text-sky-700" />Loading admin workspace…</div> : <>
      {tab === "overview" && <section>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <article className="group rounded-3xl border border-amber-200/80 bg-linear-to-br from-amber-50 to-white p-5 shadow-md shadow-amber-900/5 transition-all duration-200 hover:-translate-y-1 hover:shadow-xl active:scale-[0.985]"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-amber-700 shadow-sm ring-1 ring-amber-100 transition-transform duration-200 group-hover:scale-105"><UsersRound className="h-5 w-5" /></span><p className="mt-4 text-sm font-semibold text-amber-900">Total users</p><p className="mt-1 text-3xl font-bold tracking-tight text-amber-950">{counts.total_users}</p><p className="mt-1 text-xs text-amber-800">Firebase accounts</p></article>
          <article className="group rounded-3xl border border-emerald-200/80 bg-linear-to-br from-emerald-50 to-white p-5 shadow-md shadow-emerald-900/5 transition-all duration-200 hover:-translate-y-1 hover:shadow-xl active:scale-[0.985]"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100 transition-transform duration-200 group-hover:scale-105"><UsersRound className="h-5 w-5" /></span><p className="mt-4 text-sm font-semibold text-emerald-900">Active users</p><p className="mt-1 text-3xl font-bold tracking-tight text-emerald-950">{counts.active_users}</p><p className="mt-1 text-xs text-emerald-800">Online sessions · last 90 seconds</p></article>
          <article className={`group rounded-3xl border p-5 shadow-md transition-all duration-200 hover:-translate-y-1 hover:shadow-xl active:scale-[0.985] ${healthCard.tone}`}><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-white/80"><Server className="h-5 w-5" /></span><p className="mt-4 text-sm font-semibold">Server status</p><p className="mt-1 flex items-center gap-2 text-2xl font-bold"><span className={`h-2.5 w-2.5 rounded-full ${healthCard.dot}`} />{healthCard.label}</p><p className="mt-1 text-xs">Based on the backend health response</p></article>
          <article className="group rounded-3xl border border-sky-200/80 bg-linear-to-br from-sky-50 to-white p-5 shadow-md shadow-sky-900/5 transition-all duration-200 hover:-translate-y-1 hover:shadow-xl active:scale-[0.985]"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-sky-700 shadow-sm ring-1 ring-sky-100 transition-transform duration-200 group-hover:scale-105"><ShieldCheck className="h-5 w-5" /></span><p className="mt-4 text-sm font-semibold text-sky-900">Administrative access</p><p className="mt-1 text-2xl font-bold text-sky-950">Full access</p><p className="mt-1 text-xs text-sky-800">Tickets · news · user roles</p></article>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4 xl:grid-cols-6">
          {[
            { label: "Needs attention", value: counts.open_tickets, icon: MessageSquareText, tone: "bg-amber-50 text-amber-700" },
            { label: "All tickets", value: counts.total_tickets, icon: FileText, tone: "bg-sky-50 text-sky-700" },
            { label: "Published news", value: counts.published_news, icon: Newspaper, tone: "bg-emerald-50 text-emerald-700" },
            { label: "News drafts", value: counts.draft_news, icon: FileText, tone: "bg-violet-50 text-violet-700" },
            { label: "Published threat intel", value: counts.published_intel, icon: ShieldAlert, tone: "bg-rose-50 text-rose-700" },
            { label: "Threat intel drafts", value: counts.draft_intel, icon: FileText, tone: "bg-sky-50 text-sky-700" },
          ].map(({ label, value, icon: Icon, tone }) => <article key={label} className="group rounded-3xl border border-white/80 bg-white/85 p-5 shadow-md shadow-blue-950/5 backdrop-blur-xl transition-all duration-200 hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl active:scale-[0.985]"><span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${tone} shadow-sm transition-transform duration-200 group-hover:scale-105`}><Icon className="h-5 w-5" /></span><p className="mt-4 text-sm font-medium text-slate-600">{label}</p><p className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{value}</p></article>)}
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <button type="button" onClick={() => setTab("tickets")} className="group rounded-3xl border border-sky-100 bg-white/90 p-5 text-left shadow-md shadow-blue-950/5 transition-all duration-200 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl active:scale-[0.985] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"><span className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-700 shadow-sm transition-transform duration-200 group-hover:scale-105"><MessageSquareText className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span><h2 className="mt-4 font-semibold text-slate-900">Support queue</h2><p className="mt-1 text-sm leading-6 text-slate-600">Review customer requests, assign an admin, update status, and reply in the customer portal.</p></button>
          <button type="button" onClick={() => setTab("news")} className="group rounded-3xl border border-sky-100 bg-white/90 p-5 text-left shadow-md shadow-blue-950/5 transition-all duration-200 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl active:scale-[0.985] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"><span className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 shadow-sm transition-transform duration-200 group-hover:scale-105"><Newspaper className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span><h2 className="mt-4 font-semibold text-slate-900">Threat news</h2><p className="mt-1 text-sm leading-6 text-slate-600">Write short advisories, upload a cover photo, preview, save drafts, and publish to the news page.</p></button>
          <button type="button" onClick={() => setTab("intel")} className="group rounded-3xl border border-sky-100 bg-white/90 p-5 text-left shadow-md shadow-blue-950/5 transition-all duration-200 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl active:scale-[0.985] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"><span className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-violet-700 shadow-sm transition-transform duration-200 group-hover:scale-105"><ShieldAlert className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span><h2 className="mt-4 font-semibold text-slate-900">Threat intelligence</h2><p className="mt-1 text-sm leading-6 text-slate-600">Publish threat reports with indicators, severity, source references, and recommended actions.</p></button>
        </div>
      </section>}

      {tab === "tickets" && <section>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Customer care workspace</p><h2 className="mt-1 text-xl font-semibold text-slate-900">Support ticket queue</h2><p className="mt-1 text-sm text-slate-600">Triage requests, route them to your support team, and keep customers updated.</p></div><div className="rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-800"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-sky-500" />Current queue <span className="ml-1 font-semibold">{tickets.length}</span></div></div>

        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-amber-900">Active queue</p><Inbox className="h-4 w-4 text-amber-700" /></div><p className="mt-3 text-3xl font-semibold tracking-tight text-amber-950">{activeTicketCount}</p><p className="mt-1 text-xs text-amber-800">Not yet resolved</p></article>
          <article className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-rose-900">Unassigned</p><UserRound className="h-4 w-4 text-rose-700" /></div><p className="mt-3 text-3xl font-semibold tracking-tight text-rose-950">{unassignedTicketCount}</p><p className="mt-1 text-xs text-rose-800">Waiting for an owner</p></article>
          <article className="rounded-2xl border border-sky-200 bg-sky-50 p-4 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-sky-900">In progress</p><Clock3 className="h-4 w-4 text-sky-700" /></div><p className="mt-3 text-3xl font-semibold tracking-tight text-sky-950">{inProgressTicketCount}</p><p className="mt-1 text-xs text-sky-800">Being handled now</p></article>
          <article className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-emerald-900">Resolved</p><CheckCircle2 className="h-4 w-4 text-emerald-700" /></div><p className="mt-3 text-3xl font-semibold tracking-tight text-emerald-950">{resolvedTicketCount}</p><p className="mt-1 text-xs text-emerald-800">Resolved or closed</p></article>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
            <div><h3 className="font-semibold text-slate-900">Ticket queue</h3><p className="mt-1 text-xs text-slate-500">Showing {filteredTickets.length} of {tickets.length} tickets</p></div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="relative block"><span className="sr-only">Search tickets</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={ticketSearch} onChange={(event) => setTicketSearch(event.target.value)} placeholder="Search tickets or customers" className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100 sm:w-64" /></label>
              <label className="text-xs font-semibold text-slate-600"><span className="sr-only">Filter by status</span><select aria-label="Filter by status" value={ticketFilter} onChange={(event) => setTicketFilter(event.target.value)} className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 sm:w-44"><option value="all">All statuses</option>{statusOptions.map((value) => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}</select></label>
            </div>
          </div>

          {filteredTickets.length === 0 ? <div className="px-5 py-14 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><Inbox className="h-5 w-5" /></span><p className="mt-3 text-sm font-semibold text-slate-900">{tickets.length ? "No matching tickets" : "Your queue is clear"}</p><p className="mt-1 text-sm text-slate-500">{tickets.length ? "Try another search term or status filter." : "New customer support requests will appear here."}</p></div> : <div className="overflow-x-auto">
            <table className="adaptive-table w-full min-w-[900px] border-collapse text-left">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500"><tr><th scope="col" className="px-5 py-3">Customer / request</th><th scope="col" className="px-4 py-3">Category</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Assigned agent</th><th scope="col" className="px-4 py-3">Received</th><th scope="col" className="px-5 py-3 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{filteredTickets.map((ticket) => {
                const assignedHandler = ticketHandlers.find((handler) => (handler.email || handler.uid) === ticket.assigned_to);
                return <tr key={ticket.ticket_id} className="transition hover:bg-sky-50/50">
                  <td data-label="Customer / request" className="max-w-[330px] px-5 py-4"><p className="truncate text-sm font-semibold text-slate-900">{ticket.subject || "Support request"}</p><p className="mt-1 truncate text-xs text-slate-600">{ticket.owner_name || "Customer"} <span className="text-slate-400">·</span> {ticket.owner_email || ticket.owner_uid}</p><p className="mt-1 font-mono text-[10px] text-slate-400">#{ticket.ticket_id.slice(0, 8)}</p></td>
                  <td data-label="Category" className="px-4 py-4"><span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{ticket.category || "General"}</span></td>
                  <td data-label="Status" className="px-4 py-4"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${ticketStatusTone(ticket.status)}`}>{ticket.status.replace(/_/g, " ")}</span></td>
                  <td data-label="Assigned agent" className="px-4 py-4 text-sm text-slate-700">{assignedHandler?.display_name || assignedHandler?.email || ticket.assigned_to || <span className="text-amber-700">Unassigned</span>}</td>
                  <td data-label="Received" className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">{displayDate(ticket.created_at)}</td>
                  <td data-label="Action" className="px-5 py-4 text-right"><button type="button" onClick={() => setSelectedTicketId(ticket.ticket_id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-sky-200 bg-white px-3 text-xs font-semibold text-sky-800 transition hover:border-sky-400 hover:bg-sky-50"><Eye className="h-3.5 w-3.5" />Open ticket</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
        </div>
      </section>}

      {selectedTicket && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTicketId(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="ticket-detail-title" className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-6"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-700">Ticket details <span className="font-mono text-slate-400">· #{selectedTicket.ticket_id.slice(0, 8)}</span></p><h2 id="ticket-detail-title" className="mt-1 truncate text-lg font-semibold text-slate-900">{selectedTicket.subject || "Support request"}</h2></div><button type="button" aria-label="Close ticket details" onClick={() => setSelectedTicketId(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"><X className="h-4 w-4" /></button></div>
          <div className="space-y-5 p-5 sm:p-6">
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer</p><p className="mt-1 text-sm font-semibold text-slate-900">{selectedTicket.owner_name || "Customer"}</p><p className="mt-0.5 break-all text-xs text-slate-600">{selectedTicket.owner_email || selectedTicket.owner_uid}</p></div><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Received</p><p className="mt-1 text-sm font-medium text-slate-800">{displayDate(selectedTicket.created_at)}</p><p className="mt-0.5 text-xs capitalize text-slate-600">{selectedTicket.category || "General"}</p></div></div>
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Ticket status<select value={selectedTicket.status} disabled={ticketBusy === selectedTicket.ticket_id} onChange={(event) => void updateTicket(selectedTicket, { status: event.target.value as TicketStatus })} className="mt-1.5 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium capitalize outline-none focus:border-sky-500 disabled:opacity-60"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting_on_user">Waiting on user</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><label className="text-xs font-semibold text-slate-700">Assigned agent<select value={selectedTicket.assigned_to ?? ""} disabled={ticketBusy === selectedTicket.ticket_id} onChange={(event) => void updateTicket(selectedTicket, { assigned_to: event.target.value || null })} className="mt-1.5 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium outline-none focus:border-sky-500 disabled:opacity-60"><option value="">Unassigned</option>{ticketHandlers.map((handler) => <option key={handler.uid} value={handler.email || handler.uid}>{handler.display_name || handler.email || handler.uid}</option>)}</select></label></div>
            <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer message</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selectedTicket.message}</p></div>
            <div><h3 className="text-sm font-semibold text-slate-900">Conversation <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{selectedTicket.replies?.length ?? 0}</span></h3>{selectedTicket.replies?.length ? <div className="mt-3 space-y-3">{selectedTicket.replies.map((reply) => <article key={reply.reply_id} className="rounded-xl border border-sky-100 bg-sky-50/70 p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">Support team reply <span className="font-normal normal-case text-slate-500">· {reply.admin_email || "Team"} · {displayDate(reply.created_at)}</span></p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{reply.message}</p></article>)}</div> : <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No replies yet.</p>}</div>
            <form onSubmit={(event) => void sendTicketReply(event, selectedTicket)} className="rounded-xl border border-slate-200 bg-white p-4"><label htmlFor={`reply-${selectedTicket.ticket_id}`} className="text-sm font-semibold text-slate-900">Reply to customer</label><p className="mt-1 text-xs text-slate-500">Your response will appear in the customer’s Support Center.</p><textarea id={`reply-${selectedTicket.ticket_id}`} required minLength={1} maxLength={5000} rows={4} value={replyDrafts[selectedTicket.ticket_id] ?? ""} onChange={(event) => setReplyDrafts((current) => ({ ...current, [selectedTicket.ticket_id]: event.target.value }))} placeholder="Write a helpful response…" className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-sky-500 focus:ring-4 focus:ring-sky-100" /><div className="mt-3 flex justify-end"><button disabled={ticketBusy === selectedTicket.ticket_id} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 disabled:opacity-60">{ticketBusy === selectedTicket.ticket_id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}Send reply</button></div></form>
          </div>
        </section>
      </div>}

      {tab === "news" && <section className="grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={saveNews} className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">News studio</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{editingNewsId ? "Edit article" : "Create an article"}</h2></div>{editingNewsId && <button type="button" onClick={() => { setEditingNewsId(""); setNewsDraft(emptyNews); chooseNewsImage(null); }} className="text-xs font-semibold text-slate-500 hover:text-slate-900">Cancel edit</button>}</div>
          <label className="mt-4 block text-xs font-semibold text-slate-700">Headline<input required minLength={5} maxLength={180} value={newsDraft.title} onChange={(event) => setNewsDraft((current) => ({ ...current, title: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Clear, specific threat headline" /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Short summary<textarea required minLength={10} maxLength={500} rows={2} value={newsDraft.summary} onChange={(event) => setNewsDraft((current) => ({ ...current, summary: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-sky-500" placeholder="A concise summary shown on the news card" /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Full content<textarea required minLength={10} maxLength={12000} rows={5} value={newsDraft.content} onChange={(event) => setNewsDraft((current) => ({ ...current, content: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-sky-500" placeholder="Explain the threat and practical safety steps" /></label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Threat category<input required maxLength={60} value={newsDraft.category} onChange={(event) => setNewsDraft((current) => ({ ...current, category: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal" /></label><label className="text-xs font-semibold text-slate-700">Publisher<input required maxLength={100} value={newsDraft.publisher} onChange={(event) => setNewsDraft((current) => ({ ...current, publisher: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal" /></label></div>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Source article URL<input required type="url" value={newsDraft.original_url} onChange={(event) => setNewsDraft((current) => ({ ...current, original_url: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" /></label>
          <div className="mt-3"><p className="text-xs font-semibold text-slate-700">Cover photo</p><div className="mt-1.5 flex flex-wrap items-center gap-3"><label htmlFor="news-cover-image" className={`inline-flex min-h-10 items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 text-sm font-semibold text-sky-800 transition ${savingNews ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-sky-400 hover:bg-sky-100"}`}><Upload className="h-4 w-4" />Choose photo<input ref={newsImageInputRef} id="news-cover-image" type="file" accept="image/jpeg,image/png,image/webp" disabled={savingNews} className="sr-only" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (!file) return; if (file.size > 5 * 1024 * 1024) { setError("Cover photo must be 5 MB or smaller."); event.currentTarget.value = ""; return; } if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setError("Choose a JPEG, PNG, or WebP photo."); event.currentTarget.value = ""; return; } setError(""); chooseNewsImage(file); }} /></label><span className="text-xs text-slate-500">JPEG, PNG, or WebP · up to 5 MB</span>{newsImageFile && <span className="max-w-full truncate text-xs font-medium text-slate-700">{newsImageFile.name}</span>}{(newsImagePreview || newsDraft.image_url) && <button type="button" disabled={savingNews} onClick={() => { chooseNewsImage(null); setNewsDraft((current) => ({ ...current, image_url: "" })); }} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"><X className="h-3.5 w-3.5" />Remove photo</button>}</div></div>
          {(newsImagePreview || newsDraft.image_url) && <div className="relative mt-3 h-40 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={newsImagePreview || newsDraft.image_url || ""} alt="News cover preview" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} /><span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-medium text-slate-600"><ImageIcon className="mr-1 inline h-3 w-3" />Cover preview</span></div>}
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Publication state<select value={newsDraft.status} onChange={(event) => setNewsDraft((current) => ({ ...current, status: event.target.value as "draft" | "published" }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="draft">Save as draft</option><option value="published">Publish now</option></select></label><div className="flex items-end"><button disabled={savingNews} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{savingNews ? <LoaderCircle className="h-4 w-4 animate-spin" /> : editingNewsId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{uploadingNewsImage ? "Uploading photo…" : editingNewsId ? "Save changes" : newsDraft.status === "published" ? "Publish article" : "Save draft"}</button></div></div>
        </form>

        <div>
          <div className="mb-3 flex items-end justify-between gap-2"><div><h2 className="text-lg font-semibold text-slate-900">Managed articles</h2><p className="mt-1 text-sm text-slate-600">Drafts are private; published stories appear in Threat news.</p></div><span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">{news.length} total</span></div>
          {news.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><Newspaper className="mx-auto h-6 w-6 text-sky-700" /><p className="mt-3 text-sm font-semibold text-slate-900">No managed articles yet</p><p className="mt-1 text-xs text-slate-500">Create a draft or publish the first update.</p></div> : <div className="space-y-3">{news.map((article) => <article key={article.news_id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {article.image_url && <div className="h-32 bg-slate-100">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={article.image_url} alt="" className="h-full w-full object-cover" /></div>}
            <div className="p-4"><div className="flex items-center justify-between gap-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${article.status === "published" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{article.status}</span><span className="text-[11px] text-slate-500">{displayDate(article.created_at)}</span></div><h3 className="mt-3 line-clamp-2 font-semibold text-slate-900">{article.title}</h3><p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{article.summary}</p><div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" onClick={() => startNewsEdit(article)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><FileText className="h-3.5 w-3.5" />Edit</button>{article.status === "published" && <a href={`/dashboard/news/MANAGED-${encodeURIComponent(article.news_id)}`} target="_blank" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">Preview <ArrowUpRight className="h-3.5 w-3.5" /></a>}<button type="button" onClick={() => void deleteNews(article)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Delete</button></div></div>
          </article>)}</div>}
        </div>
      </section>}

      {tab === "intel" && <section className="grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={saveThreatIntel} className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Intelligence studio</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{editingIntelId ? "Edit threat report" : "Add a threat report"}</h2></div>{editingIntelId && <button type="button" onClick={() => { setEditingIntelId(""); setIntelDraft(emptyThreatIntel); }} className="text-xs font-semibold text-slate-500 hover:text-slate-900">Cancel edit</button>}</div>
          <p className="mt-2 text-xs leading-5 text-slate-600">Drafts stay private. Published reports appear in customer Threat intelligence. Add source references so readers can verify the report.</p>
          <label className="mt-4 block text-xs font-semibold text-slate-700">Title<input required minLength={5} maxLength={180} value={intelDraft.title} onChange={(event) => setIntelDraft((current) => ({ ...current, title: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Short, specific threat report title" /></label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Threat category<input required minLength={2} maxLength={80} value={intelDraft.threat_type} onChange={(event) => setIntelDraft((current) => ({ ...current, threat_type: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Phishing & scams" /></label><label className="text-xs font-semibold text-slate-700">Severity<select value={intelDraft.severity} onChange={(event) => setIntelDraft((current) => ({ ...current, severity: event.target.value as ThreatIntelDraft["severity"] }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium outline-none focus:border-sky-500"><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="informational">Informational</option></select></label></div>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Summary<textarea required minLength={10} maxLength={500} rows={2} value={intelDraft.summary} onChange={(event) => setIntelDraft((current) => ({ ...current, summary: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-sky-500" placeholder="Briefly explain what is happening and who may be affected." /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Report details<textarea required minLength={10} maxLength={8000} rows={5} value={intelDraft.description} onChange={(event) => setIntelDraft((current) => ({ ...current, description: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal leading-6 outline-none focus:border-sky-500" placeholder="Describe the observed threat, its impact, and relevant context." /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Indicators of compromise <span className="font-normal text-slate-500">(one per line, optional)</span><textarea maxLength={10000} rows={3} value={intelDraft.indicators} onChange={(event) => setIntelDraft((current) => ({ ...current, indicators: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-xs outline-none focus:border-sky-500" placeholder={'example-suspicious-domain.com\n192.0.2.10'} /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Recommended actions <span className="font-normal text-slate-500">(one per line, optional)</span><textarea maxLength={5000} rows={3} value={intelDraft.recommendations} onChange={(event) => setIntelDraft((current) => ({ ...current, recommendations: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-sky-500" placeholder={'Block the listed indicators at your gateway.\nReset exposed credentials and enable MFA.'} /></label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Source name<input required minLength={2} maxLength={120} value={intelDraft.source} onChange={(event) => setIntelDraft((current) => ({ ...current, source: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="CERT-In, vendor advisory, etc." /></label><label className="text-xs font-semibold text-slate-700">Source URL <span className="font-normal text-slate-500">(optional)</span><input type="url" value={intelDraft.source_url ?? ""} onChange={(event) => setIntelDraft((current) => ({ ...current, source_url: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="https://..." /></label></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label className="text-xs font-semibold text-slate-700">Visibility<select value={intelDraft.status} onChange={(event) => setIntelDraft((current) => ({ ...current, status: event.target.value as ThreatIntelDraft["status"] }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium outline-none focus:border-sky-500"><option value="draft">Save as draft</option><option value="published">Publish now</option></select></label><button type="submit" disabled={savingIntel} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{savingIntel ? <LoaderCircle className="h-4 w-4 animate-spin" /> : editingIntelId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{savingIntel ? "Saving report…" : editingIntelId ? "Save changes" : intelDraft.status === "published" ? "Publish report" : "Save draft"}</button></div>
        </form>

        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Managed threat reports</h2><p className="mt-1 text-sm text-slate-600">Published entries are visible to customers; drafts remain admin-only.</p></div><div className="flex gap-2 text-xs font-semibold"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">{threatIntel.filter((record) => record.status === "published").length} published</span><span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">{threatIntel.filter((record) => record.status === "draft").length} drafts</span></div></div>
          {threatIntel.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><ShieldAlert className="mx-auto h-6 w-6 text-sky-700" /><p className="mt-3 text-sm font-semibold text-slate-900">No threat reports yet</p><p className="mt-1 text-xs text-slate-500">Add a verified report to start building your intelligence feed.</p></div> : <div className="space-y-3">{threatIntel.map((record) => {
            const severityTone = record.severity === "critical" || record.severity === "high" ? "bg-rose-50 text-rose-800" : record.severity === "medium" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800";
            return <article key={record.threat_id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${severityTone}`}>{record.severity}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${record.status === "published" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{record.status}</span><span className="text-[11px] font-medium text-slate-500">{record.threat_type}</span><span className="ml-auto text-[11px] text-slate-500">{displayDate(record.created_at)}</span></div><h3 className="mt-3 font-semibold text-slate-900">{record.title}</h3><p className="mt-1 line-clamp-3 text-sm leading-5 text-slate-600">{record.summary}</p>{record.indicators?.length > 0 && <p className="mt-2 text-xs text-slate-500">{record.indicators.length} indicator{record.indicators.length === 1 ? "" : "s"}</p>}<div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => startIntelEdit(record)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><FileText className="h-3.5 w-3.5" />Edit</button>{record.status === "published" && <a href={`/dashboard/threats/admin-${encodeURIComponent(record.threat_id)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">View public record <ArrowUpRight className="h-3.5 w-3.5" /></a>}<button type="button" disabled={deletingIntelId === record.threat_id} onClick={() => void deleteThreatIntel(record)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">{deletingIntelId === record.threat_id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Delete</button></div></article>;
          })}</div>}
        </div>
      </section>}

      {tab === "heatmap" && <section className="grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={saveHeatmapRegion} className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Threat data studio</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{editingHeatmapId ? "Edit region" : "Add a threat region"}</h2></div>{editingHeatmapId && <button type="button" onClick={() => { setEditingHeatmapId(""); setHeatmapDraft(emptyHeatmapDraft); }} className="text-xs font-semibold text-slate-500 hover:text-slate-900">Cancel edit</button>}</div>
          <p className="mt-2 text-xs leading-5 text-slate-600">Only the regions entered here appear in the customer threat heatmap. Add the reported figures and threat notes your team wants to publish.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Area / region<input required minLength={2} maxLength={100} value={heatmapDraft.region} onChange={(event) => setHeatmapDraft((current) => ({ ...current, region: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Jamtara & Dhanbad" /></label><label className="text-xs font-semibold text-slate-700">State / territory<input required minLength={2} maxLength={80} value={heatmapDraft.state} onChange={(event) => setHeatmapDraft((current) => ({ ...current, state: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Jharkhand" /></label></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Latitude<input required type="number" min={-90} max={90} step="any" value={heatmapDraft.latitude} onChange={(event) => setHeatmapDraft((current) => ({ ...current, latitude: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="23.96" /></label><label className="text-xs font-semibold text-slate-700">Longitude<input required type="number" min={-180} max={180} step="any" value={heatmapDraft.longitude} onChange={(event) => setHeatmapDraft((current) => ({ ...current, longitude: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="86.80" /></label></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Reported cases<input required type="number" min={0} max={100000000} step={1} value={heatmapDraft.reported_cases} onChange={(event) => setHeatmapDraft((current) => ({ ...current, reported_cases: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="14250" /><span className="mt-1 block text-[11px] font-normal text-slate-500">Displayed as reported complaints.</span></label><label className="text-xs font-semibold text-slate-700">Threat level<select value={heatmapDraft.severity} onChange={(event) => setHeatmapDraft((current) => ({ ...current, severity: event.target.value as HeatmapDraft["severity"] }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium outline-none focus:border-sky-500"><option value="critical">Critical · Red zone</option><option value="watch">Watch · Yellow watch</option></select></label></div>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Threat tags<input required value={heatmapDraft.tags} onChange={(event) => setHeatmapDraft((current) => ({ ...current, tags: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Bank OTP phishing, KYC expiry fraud, SIM swap" /><span className="mt-1 block text-[11px] font-normal text-slate-500">Separate each tag with a comma. Up to 8 tags.</span></label>
          <label className="mt-3 block text-xs font-semibold text-slate-700">Area summary<textarea required minLength={10} maxLength={500} rows={3} value={heatmapDraft.description} onChange={(event) => setHeatmapDraft((current) => ({ ...current, description: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-sky-500" placeholder="Describe the threat pattern reported in this area." /></label>
          <button type="submit" disabled={savingHeatmap} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 disabled:opacity-60">{savingHeatmap ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MapPinned className="h-4 w-4" />}{savingHeatmap ? "Saving region…" : editingHeatmapId ? "Save region changes" : "Add threat region"}</button>
        </form>

        <div>
          <div className="mb-3 flex items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Published heatmap regions</h2><p className="mt-1 text-sm text-slate-600">These entries appear on the customer Threat heatmap.</p></div><span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">{heatmapRegions.length} regions</span></div>
          {heatmapRegions.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><MapPinned className="mx-auto h-6 w-6 text-sky-700" /><p className="mt-3 text-sm font-semibold text-slate-900">No threat regions yet</p><p className="mt-1 text-xs text-slate-500">Add a region to publish the first heatmap entry.</p></div> : <div className="space-y-3">{heatmapRegions.map((region) => <article key={region.region_id} className={`rounded-2xl border bg-white p-4 shadow-sm ${region.severity === "critical" ? "border-rose-200" : "border-amber-200"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-slate-900">{region.region}</h3><p className="mt-1 text-xs text-slate-500">{region.state} · {region.latitude.toFixed(2)}°N, {Math.abs(region.longitude).toFixed(2)}°{region.longitude < 0 ? "W" : "E"}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${region.severity === "critical" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800"}`}>{region.severity === "critical" ? "Red zone" : "Yellow watch"}</span></div>
            <p className="mt-3 text-sm font-semibold text-slate-800">Reported cases: {region.reported_cases.toLocaleString()} complaints</p><div className="mt-2 flex flex-wrap gap-1.5">{region.tags.map((tag) => <span key={tag} className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">{tag}</span>)}</div><p className="mt-3 rounded-lg bg-sky-50 px-3 py-2.5 text-xs leading-5 text-slate-700">{region.description}</p>
            <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => startHeatmapEdit(region)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><FileText className="h-3.5 w-3.5" />Edit</button><button type="button" disabled={deletingHeatmapId === region.region_id} onClick={() => void deleteHeatmapRegion(region)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">{deletingHeatmapId === region.region_id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Delete</button><span className="ml-auto text-[10px] text-slate-400">Updated {displayDate(region.updated_at)}</span></div>
          </article>)}</div>}
        </div>
      </section>}

      {tab === "users" && <section>
        <div className="mb-4"><h2 className="text-lg font-semibold text-slate-900">Users & roles</h2><p className="mt-1 text-sm text-slate-600">Create a support account here or change an existing account’s role. Support team members can only use the ticket desk at <span className="font-semibold">/support</span>.</p></div>
        <form onSubmit={createSupportAccount} className="mb-5 rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><UsersRound className="h-5 w-5" /></span><div><h3 className="text-sm font-semibold text-slate-900">Add a support team member</h3><p className="mt-1 text-xs leading-5 text-slate-600">We’ll create a support-only account and email a secure password setup link. The member signs in at <span className="font-semibold">/support</span>.</p></div></div>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end"><label className="text-xs font-semibold text-slate-700">Full name<input required maxLength={100} value={supportName} onChange={(event) => setSupportName(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="Support agent name" /></label><label className="text-xs font-semibold text-slate-700">Email address<input required type="email" value={supportEmail} onChange={(event) => setSupportEmail(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-normal outline-none focus:border-sky-500" placeholder="agent@example.com" /></label><button type="submit" disabled={creatingSupport} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{creatingSupport ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UsersRound className="h-4 w-4" />}{creatingSupport ? "Creating account…" : "Add support member"}</button></div>
        </form>
        {users.length === 0 ? <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No accounts returned.</p> : <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="divide-y divide-slate-100">{users.map((account) => {
          const currentRole: AccountRole = account.role === "super_admin" || account.role === "legacy_admin" || account.admin ? "admin" : account.role === "support" || account.support ? "support" : "customer";
          const isOrganizationRole = account.role === "org_admin" || account.role === "employee";
          const selectedRole = roleDrafts[account.uid] ?? currentRole;
          const roleTone = currentRole === "admin" ? "bg-violet-50 text-violet-800" : currentRole === "support" ? "bg-sky-50 text-sky-800" : "bg-slate-100 text-slate-600";
          const isBlocked = account.status === "blocked" || account.disabled;
          return <article key={account.uid} className="flex flex-col justify-between gap-3 p-4 sm:px-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700"><UsersRound className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{account.display_name || account.email || account.uid}</p><p className="truncate text-xs text-slate-500">{account.email || account.uid} · Joined {toUserDate(account.created_at)}</p></div></div>
            <div className="flex flex-wrap items-center gap-2 lg:max-w-[65%] lg:justify-end"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${roleTone}`}>{account.role === "super_admin" ? "super admin" : isOrganizationRole ? account.role : currentRole}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${isBlocked ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{isBlocked ? "blocked" : "active"}</span>
              {!isOrganizationRole && <><label className="sr-only" htmlFor={`role-${account.uid}`}>Access role for {account.email || account.uid}</label>
              <select id={`role-${account.uid}`} value={selectedRole} disabled={account.disabled || account.role === "super_admin" || roleBusy === account.uid} onChange={(event) => setRoleDrafts((current) => ({ ...current, [account.uid]: event.target.value as AccountRole }))} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 disabled:opacity-60"><option value="customer">Customer</option><option value="support">Support team</option><option value="admin">Administrator</option></select></>}
              {account.support && <button type="button" disabled={roleBusy === account.uid || !account.email} onClick={() => void sendSupportSetupEmail(account)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{roleBusy === account.uid ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}Send setup email</button>}
              {!isOrganizationRole && <button type="button" disabled={account.disabled || account.role === "super_admin" || roleBusy === account.uid || selectedRole === currentRole} onClick={() => void updateAccountRole(account, selectedRole)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50">{roleBusy === account.uid ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Save role</button>}
              {currentAdminRole === "super_admin" && <button type="button" disabled={roleBusy === account.uid || account.uid === currentAdminUid} title={account.uid === currentAdminUid ? "You cannot block your own account." : undefined} onClick={() => void setAccountBlocked(account)} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${isBlocked ? "border-emerald-200 text-emerald-800 hover:bg-emerald-50" : "border-rose-200 text-rose-800 hover:bg-rose-50"}`}>{isBlocked ? "Unblock" : "Block"}</button>}
            </div>
          </article>;
        })}</div></div>}
        {nextUserPage && <button type="button" disabled={roleBusy === "page"} onClick={() => void loadMoreUsers()} className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{roleBusy === "page" && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}Load more users<ChevronDown className="h-3.5 w-3.5" /></button>}
      </section>}
      {tab === "organizations" && currentAdminRole === "super_admin" && <OrganizationManagement />}
    </>}
    {confirmSignOut && <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <button type="button" aria-label="Cancel sign out" onClick={() => setConfirmSignOut(false)} className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm" />
      <section role="dialog" aria-modal="true" aria-labelledby="admin-signout-title" className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><LogOut className="h-5 w-5" /></span>
        <h2 id="admin-signout-title" className="mt-4 text-lg font-semibold text-slate-900">Do you want to sign out as admin?</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">You’ll be signed out of RAKSHAK AI and returned to the login page. Use your other account credentials if you want to continue as a regular user.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" disabled={signingOut} onClick={() => setConfirmSignOut(false)} className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Stay in admin</button>
          <button type="button" disabled={signingOut} onClick={() => void signOutAdmin()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">{signingOut && <LoaderCircle className="h-4 w-4 animate-spin" />}Sign out</button>
        </div>
      </section>
    </div>}
  </FeatureFrame>;
}
