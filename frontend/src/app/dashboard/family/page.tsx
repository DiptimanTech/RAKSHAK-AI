"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, ChevronRight, LoaderCircle, Mail, Phone, Plus, ShieldCheck, Trash2, UserPlus, UsersRound } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { displayDate, getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";
import { useAuthUser } from "../../../lib/auth";

type FamilyMember = { member_id: string; name: string; phone: string; email: string; verified: boolean; verification_channel: "email" | "sms"; verified_at: string };
type Invitation = { invitation_id: string; name: string; phone: string; email: string; verification_channel: "email" | "sms"; masked_destination: string; expires_at: string; status: string };
type AccountFamilyMember = { uid: string; name: string; is_owner: boolean; attempts_detected: number; safety_score: number; risk_percent: number; risk_band: "low" | "medium" | "high" | "critical"; attack_types: Record<string, number> };
type Family = { family_id: string; family_name: string; owner_uid: string; member_uids: string[]; members?: FamilyMember[]; account_members?: AccountFamilyMember[]; member_count?: number; created_at: string };

export default function FamilyPage() {
  const { user } = useAuthUser();
  const [families, setFamilies] = useState<Family[]>([]);
  const [selectedFamily, setSelectedFamily] = useState<Family | null>(null);
  const [confirmDeleteFamily, setConfirmDeleteFamily] = useState<Family | null>(null);
  const [confirmDeleteMember, setConfirmDeleteMember] = useState<FamilyMember | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [accountMembers, setAccountMembers] = useState<AccountFamilyMember[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [name, setName] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [accountInviteName, setAccountInviteName] = useState("");
  const [accountInviteEmail, setAccountInviteEmail] = useState("");
  const [accountInviteLink, setAccountInviteLink] = useState("");
  const [channel, setChannel] = useState<"email" | "sms">("email");
  const [otpValues, setOtpValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [verifyingId, setVerifyingId] = useState("");
  const [deletingFamily, setDeletingFamily] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState("");
  const [error, setError] = useState("");
  const [memberError, setMemberError] = useState("");
  const [notice, setNotice] = useState("");
  const [memberNotice, setMemberNotice] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleteMemberError, setDeleteMemberError] = useState("");
  const [accountActionUid, setAccountActionUid] = useState("");

  useEffect(() => {
    api.get<{ families: Family[] }>("/family/my-families")
      .then(({ data }) => setFamilies(data.families ?? []))
      .catch((requestError) => setError(getApiError(requestError, "Family groups could not be loaded.")))
      .finally(() => setLoading(false));
  }, []);

  async function openFamily(family: Family) {
    setSelectedFamily(family);
    setMemberError("");
    setMemberNotice("");
    setMembersLoading(true);
    try {
      const { data } = await api.get<{ members: FamilyMember[]; account_members: AccountFamilyMember[]; pending_invitations: Invitation[]; owner_uid: string }>(`/family/${encodeURIComponent(family.family_id)}/members`);
      setMembers(data.members ?? []);
      setAccountMembers(data.account_members ?? []);
      setInvitations(data.pending_invitations ?? []);
      const memberCount = (family.member_uids?.length ?? 1) + (data.members?.length ?? 0);
      setSelectedFamily({ ...family, owner_uid: data.owner_uid, member_count: memberCount });
      setFamilies((current) => current.map((item) => item.family_id === family.family_id ? { ...item, owner_uid: data.owner_uid, member_count: memberCount } : item));
    } catch (requestError) {
      setMemberError(getApiError(requestError, "Family members could not be loaded."));
    } finally {
      setMembersLoading(false);
    }
  }

  async function createFamily(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post<{ family: Family; message: string }>("/family/create", { family_name: name.trim() });
      const createdFamily = { ...data.family, member_count: 1, members: [] };
      setFamilies((current) => [createdFamily, ...current]);
      setName("");
      setNotice(data.message ?? "Family group created.");
      void openFamily(createdFamily);
    } catch (requestError) {
      setError(getApiError(requestError, "Family group could not be created."));
    } finally {
      setSaving(false);
    }
  }

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFamily) return;
    setSendingInvite(true);
    setMemberError("");
    setMemberNotice("");
    try {
      const { data } = await api.post<{ invitation_id: string; masked_destination: string; verification_channel: string; message: string }>(
        `/family/${encodeURIComponent(selectedFamily.family_id)}/members/invite`,
        { name: memberName.trim(), phone: memberPhone.trim(), email: memberEmail.trim(), verification_channel: channel },
      );
      setMemberName("");
      setMemberPhone("");
      setMemberEmail("");
      setOtpValues((current) => ({ ...current, [data.invitation_id]: "" }));
      await openFamily(selectedFamily);
      setMemberNotice(`${data.message} Code sent to ${data.masked_destination}. It expires in 10 minutes.`);
    } catch (requestError) {
      setMemberError(getApiError(requestError, "The member invitation could not be sent."));
    } finally {
      setSendingInvite(false);
    }
  }

  async function verifyMember(event: FormEvent<HTMLFormElement>, invitationId: string) {
    event.preventDefault();
    if (!selectedFamily) return;
    setVerifyingId(invitationId);
    setMemberError("");
    setMemberNotice("");
    try {
      const { data } = await api.post<{ message: string }>(
        `/family/${encodeURIComponent(selectedFamily.family_id)}/members/verify`,
        { invitation_id: invitationId, otp: otpValues[invitationId]?.trim() ?? "" },
      );
      setOtpValues((current) => ({ ...current, [invitationId]: "" }));
      await openFamily(selectedFamily);
      setMemberNotice(data.message);
    } catch (requestError) {
      setMemberError(getApiError(requestError, "The verification code could not be confirmed."));
    } finally {
      setVerifyingId("");
    }
  }

  async function deleteFamily() {
    const family = confirmDeleteFamily;
    if (!family || deletingFamily) return;

    setDeletingFamily(true);
    setDeleteError("");
    try {
      const { data } = await api.delete<{ message: string }>(`/family/${encodeURIComponent(family.family_id)}`);
      setFamilies((current) => current.filter((item) => item.family_id !== family.family_id));
      if (selectedFamily?.family_id === family.family_id) {
        setSelectedFamily(null);
        setMembers([]);
        setAccountMembers([]);
        setInvitations([]);
        setMemberError("");
        setMemberNotice("");
      }
      setConfirmDeleteFamily(null);
      setNotice(data.message ?? "Family group deleted.");
    } catch (requestError) {
      setDeleteError(getApiError(requestError, "The family group could not be deleted."));
    } finally {
      setDeletingFamily(false);
    }
  }

  async function deleteMember() {
    const family = selectedFamily;
    const member = confirmDeleteMember;
    if (!family || !member || deletingMemberId) return;

    setDeletingMemberId(member.member_id);
    setDeleteMemberError("");
    try {
      const { data } = await api.delete<{ message: string }>(
        `/family/${encodeURIComponent(family.family_id)}/members/${encodeURIComponent(member.member_id)}`,
      );
      setMembers((current) => current.filter((item) => item.member_id !== member.member_id));
      const ownerCount = family.member_uids?.length ?? 1;
      const memberCount = Math.max((family.member_count ?? ownerCount + members.length) - 1, ownerCount);
      setSelectedFamily((current) => current?.family_id === family.family_id ? { ...current, member_count: memberCount } : current);
      setFamilies((current) => current.map((item) => item.family_id === family.family_id ? { ...item, member_count: memberCount } : item));
      setConfirmDeleteMember(null);
      setMemberNotice(data.message ?? "Family member removed.");
    } catch (requestError) {
      setDeleteMemberError(getApiError(requestError, "The family member could not be removed."));
    } finally {
      setDeletingMemberId("");
    }
  }

  async function inviteAccountMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFamily) return;
    setSendingInvite(true); setMemberError(""); setMemberNotice(""); setAccountInviteLink("");
    try {
      const { data } = await api.post<{ message: string; invitation_url?: string; email_sent: boolean }>(`/family/${encodeURIComponent(selectedFamily.family_id)}/account-invites`, { name: accountInviteName.trim(), email: accountInviteEmail.trim() });
      setAccountInviteName(""); setAccountInviteEmail(""); setAccountInviteLink(data.invitation_url ?? "");
      setMemberNotice(data.message);
    } catch (requestError) { setMemberError(getApiError(requestError, "The account invitation could not be created.")); }
    finally { setSendingInvite(false); }
  }

  async function removeAccountMember(member: AccountFamilyMember) {
    if (!selectedFamily || !window.confirm(`Remove ${member.name} from this family? Their family access will end immediately.`)) return;
    setAccountActionUid(member.uid); setMemberError("");
    try {
      await api.delete(`/family/${encodeURIComponent(selectedFamily.family_id)}/accounts/${encodeURIComponent(member.uid)}`);
      await openFamily(selectedFamily); setMemberNotice(`${member.name} was removed from the family.`);
    } catch (requestError) { setMemberError(getApiError(requestError, "The family account could not be removed.")); }
    finally { setAccountActionUid(""); }
  }

  async function transferFamilyOwner(member: AccountFamilyMember) {
    if (!selectedFamily || !window.confirm(`Make ${member.name} the family owner? You will become a regular family member.`)) return;
    setAccountActionUid(member.uid); setMemberError("");
    try {
      await api.post(`/family/${encodeURIComponent(selectedFamily.family_id)}/transfer-owner`, { member_uid: member.uid });
      await openFamily(selectedFamily); setMemberNotice(`${member.name} is now the family owner.`);
    } catch (requestError) { setMemberError(getApiError(requestError, "Ownership could not be transferred.")); }
    finally { setAccountActionUid(""); }
  }

  async function leaveFamily() {
    if (!selectedFamily || !window.confirm(`Leave ${selectedFamily.family_name}? Your family access will end immediately.`)) return;
    setAccountActionUid("leave"); setMemberError("");
    try {
      await api.delete(`/family/${encodeURIComponent(selectedFamily.family_id)}/leave`);
      setFamilies((current) => current.filter((family) => family.family_id !== selectedFamily.family_id));
      setSelectedFamily(null); setAccountMembers([]); setMembers([]); setInvitations([]);
    } catch (requestError) { setMemberError(getApiError(requestError, "You could not leave this family.")); }
    finally { setAccountActionUid(""); }
  }

  return <FeatureFrame title="Family safety" description="Create family groups, invite members, and verify their contact details with a one-time code.">
    {families.length === 0 && <form onSubmit={createFamily} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
      <label htmlFor="family-name" className="block text-lg font-bold text-blue-950">Create a family group</label>
      <p className="mt-1 text-xs text-slate-500">You’ll be added as the owner. Add members and verify their email or phone after creating the group.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row"><input id="family-name" required minLength={2} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="Family name" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100" /><button disabled={saving || !name.trim()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create group</button></div>
      {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}{notice && <p role="status" className="mt-4 text-sm text-emerald-700">{notice}</p>}
    </form>}

    <section className="mt-7"><div className="mb-3 flex items-center gap-2"><UsersRound className="h-4 w-4 text-sky-700" /><h2 className="text-base font-semibold text-slate-900">Your family groups</h2></div>
      {loading ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Loading family groups…</p> : families.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No family groups yet.</p> : <div className="grid gap-3 sm:grid-cols-2">{families.map((family) => <button type="button" key={family.family_id} onClick={() => void openFamily(family)} className={`rounded-2xl border bg-linear-to-br from-white to-blue-50 p-5 text-left shadow-sm transition hover:border-blue-400 hover:shadow-md motion-safe:hover:translate-x-1 ${selectedFamily?.family_id === family.family_id ? "border-sky-400 ring-2 ring-sky-100" : "border-slate-200"}`}><span className="flex flex-wrap items-center justify-between gap-3"><span className="font-semibold text-slate-900">{family.family_name}</span><ChevronRight className="h-4 w-4 text-sky-700" /></span><span className="mt-2 block text-xs text-slate-500">{family.member_count ?? (family.member_uids?.length ?? 1)} member(s) · Created {displayDate(family.created_at)}</span><span className="mt-3 inline-block text-xs font-semibold text-sky-700">Manage members</span></button>)}</div>}
    </section>

    {selectedFamily && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-7">
      <div className="mb-6 flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Family group</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{selectedFamily.family_name}</h2></div><div className="flex flex-wrap items-center gap-2"><span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800"><UsersRound className="h-3.5 w-3.5" /> {selectedFamily.member_count ?? selectedFamily.member_uids?.length ?? 1} members</span>{selectedFamily.owner_uid === user?.uid ? <button type="button" onClick={() => { setDeleteError(""); setConfirmDeleteFamily(selectedFamily); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /> Delete family</button> : <button type="button" disabled={accountActionUid === "leave"} onClick={() => void leaveFamily()} className="min-h-9 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700">{accountActionUid === "leave" ? "Leaving…" : "Leave family"}</button>}</div></div>

      {membersLoading ? <p className="flex items-center gap-2 py-5 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading members…</p> : <>
        <div className={`grid gap-6 ${selectedFamily.owner_uid === user?.uid ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : "lg:grid-cols-1"}`}>
          {selectedFamily.owner_uid === user?.uid && <div className="space-y-4"><form onSubmit={(event) => void inviteAccountMember(event)} className="rounded-2xl border border-blue-100 bg-linear-to-br from-blue-50 to-white p-4 sm:p-5"><div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-sky-700"><UserPlus className="h-4 w-4" /></span><h3 className="text-sm font-semibold text-slate-900">Invite a family account</h3></div><p className="mt-2 text-xs leading-5 text-slate-600">They use their own RAKSHAK AI account and accept the invitation after signing in with this email.</p><label htmlFor="account-member-name" className="mt-3 block text-xs font-semibold text-slate-700">Member name</label><input id="account-member-name" required minLength={2} value={accountInviteName} onChange={(event) => setAccountInviteName(event.target.value)} placeholder="Full name" className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" /><label htmlFor="account-member-email" className="mt-3 block text-xs font-semibold text-slate-700">Account email</label><input id="account-member-email" required type="email" value={accountInviteEmail} onChange={(event) => setAccountInviteEmail(event.target.value)} placeholder="name@example.com" className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" /><button disabled={sendingInvite} className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{sendingInvite ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Send account invitation</button>{accountInviteLink && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Email delivery is unavailable. Copy this one-time link now.</p><input readOnly value={accountInviteLink} aria-label="One-time family invitation link" className="mt-2 min-h-9 w-full rounded-md border border-amber-200 bg-white px-2 text-xs" /></div>}</form>
          <form onSubmit={inviteMember} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-100 text-sky-700"><UserPlus className="h-4 w-4" /></span><h3 className="text-sm font-semibold text-slate-900">Add a family member</h3></div>
            <p className="mt-2 text-xs leading-5 text-slate-500">We’ll send a one-time code to the selected contact. Ask the member for that code to finish verification.</p>
            <label htmlFor="member-name" className="mt-4 block text-xs font-semibold text-slate-700">Member name</label><input id="member-name" required minLength={2} maxLength={100} value={memberName} onChange={(event) => setMemberName(event.target.value)} placeholder="Full name" className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500" />
            <label htmlFor="member-phone" className="mt-3 block text-xs font-semibold text-slate-700">Phone number</label><input id="member-phone" type="tel" required pattern="\+[1-9][0-9]{7,14}" value={memberPhone} onChange={(event) => setMemberPhone(event.target.value)} placeholder="+919876543210" className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500" /><p className="mt-1 text-[11px] text-slate-500">Include the country code with no spaces, for example +91.</p>
            <label htmlFor="member-email" className="mt-3 block text-xs font-semibold text-slate-700">Gmail or email address</label><input id="member-email" type="email" required maxLength={254} value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)} placeholder="name@gmail.com" className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500" />
            <label htmlFor="verification-channel" className="mt-3 block text-xs font-semibold text-slate-700">Send verification code by</label><select id="verification-channel" value={channel} onChange={(event) => setChannel(event.target.value as "email" | "sms")} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500"><option value="email">Email</option><option value="sms">SMS text message</option></select>
            <button disabled={sendingInvite} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60">{sendingInvite ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Send verification code</button>
          </form></div>}

          <div className="space-y-5">
            <section><div className="mb-2 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-sky-700" /><h3 className="text-sm font-semibold text-slate-900">Family account safety</h3></div><p className="mb-3 text-xs text-slate-500">Risk scores use each member’s own detected suspicious or malicious scans. Scan contents are private.</p>{accountMembers.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-500">No linked family accounts yet.</p> : <div className="space-y-2">{accountMembers.map((member) => <article key={member.uid} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-semibold text-slate-900">{member.name}{member.is_owner && <span className="ml-2 rounded-full bg-sky-50 px-2 py-1 text-[10px] font-semibold uppercase text-sky-800">Owner</span>}</h4><p className="mt-2 text-xs text-slate-600">Risk {member.risk_percent}% <span className="mx-1 text-slate-300">·</span> Score {member.safety_score}/100 <span className="mx-1 text-slate-300">·</span> {member.attempts_detected} attempts</p><p className="mt-1 text-xs capitalize text-slate-500">{member.risk_band} risk</p>{Object.keys(member.attack_types).length > 0 && <p className="mt-2 text-[11px] text-slate-500">Types: {Object.entries(member.attack_types).map(([type, count]) => `${type} (${count})`).join(", ")}</p>}</div>{selectedFamily.owner_uid === user?.uid && !member.is_owner && <div className="flex flex-wrap gap-2"><button type="button" disabled={!!accountActionUid} onClick={() => void transferFamilyOwner(member)} className="rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] font-semibold text-slate-700">Make owner</button><button type="button" disabled={!!accountActionUid} onClick={() => void removeAccountMember(member)} className="rounded-lg border border-rose-200 px-2.5 py-2 text-[11px] font-semibold text-rose-700">Remove</button></div>}</div></article>)}</div>}</section>
            {selectedFamily.owner_uid === user?.uid && <>
            <section><div className="mb-2 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-700" /><h3 className="text-sm font-semibold text-slate-900">Verified members</h3></div>{members.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-500">No invited members verified yet.</p> : <div className="space-y-2">{members.map((member) => <article key={member.member_id} className="rounded-2xl border border-emerald-100 bg-linear-to-r from-emerald-50/60 to-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h4 className="text-sm font-semibold text-slate-900">{member.name}</h4><div className="flex items-center gap-2"><span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" /> Verified</span><button type="button" aria-label={`Remove ${member.name} from family`} title="Remove family member" onClick={() => { setMemberError(""); setMemberNotice(""); setDeleteMemberError(""); setConfirmDeleteMember(member); }} className="inline-flex size-10 items-center justify-center rounded-lg text-slate-500 transition hover:bg-rose-100 hover:text-rose-700"><Trash2 className="h-4 w-4" /></button></div></div><p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{member.phone}</span><span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{member.email}</span></p><p className="mt-2 text-[11px] text-slate-500">Verified by {member.verification_channel} · {displayDate(member.verified_at)}</p></article>)}</div>}</section>

            <section><div className="mb-2 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-slate-900">Pending verification</h3>{invitations.length > 0 && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{invitations.length}</span>}</div>{invitations.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-500">No pending invitations.</p> : <div className="space-y-3">{invitations.map((invitation) => <form key={invitation.invitation_id} onSubmit={(event) => void verifyMember(event, invitation.invitation_id)} className="rounded-xl border border-amber-200 bg-amber-50/60 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold text-slate-900">{invitation.name}</h4><p className="mt-1 text-xs text-slate-600">Code sent by {invitation.verification_channel} to {invitation.masked_destination}</p><p className="mt-1 text-[11px] text-slate-500">Expires {displayDate(invitation.expires_at)} · 5 attempts</p></div><div className="flex flex-wrap gap-2"><input aria-label={`Verification code for ${invitation.name}`} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otpValues[invitation.invitation_id] ?? ""} onChange={(event) => setOtpValues((current) => ({ ...current, [invitation.invitation_id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))} placeholder="6-digit code" className="min-h-10 min-w-0 w-32 rounded-lg border border-slate-300 bg-white px-3 text-sm tracking-[0.18em] outline-none focus:border-sky-500" /><button disabled={verifyingId === invitation.invitation_id} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60">{verifyingId === invitation.invitation_id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} Verify</button></div></div></form>)}</div>}</section>
            </>}
          </div>
        </div>
        {memberError && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{memberError}</p>}{memberNotice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{memberNotice}</p>}
        <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">Verification codes expire after 10 minutes and allow up to 5 attempts. Member contact details are visible to family owners. Never share a verification code with anyone outside your family.</p>
      </>}
    </section>}
    {confirmDeleteFamily && <div className="fixed inset-0 z-[100] flex items-center justify-center p-4"><button type="button" aria-label="Cancel family deletion" onClick={() => { if (!deletingFamily) setConfirmDeleteFamily(null); }} className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" /><section role="dialog" aria-modal="true" aria-labelledby="delete-family-title" className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><Trash2 className="h-5 w-5" /></span><h2 id="delete-family-title" className="mt-4 text-lg font-semibold text-slate-900">Delete {confirmDeleteFamily.family_name}?</h2><p className="mt-2 text-sm leading-6 text-slate-600">This permanently deletes the family group, its verified members, and its pending invitations. This action can’t be undone.</p>{deleteError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{deleteError}</p>}<div className="mt-6 flex justify-end gap-2"><button type="button" disabled={deletingFamily} onClick={() => setConfirmDeleteFamily(null)} className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button><button type="button" disabled={deletingFamily} onClick={() => void deleteFamily()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">{deletingFamily && <LoaderCircle className="h-4 w-4 animate-spin" />}Delete family</button></div></section></div>}
    {confirmDeleteMember && <div className="fixed inset-0 z-[100] flex items-center justify-center p-4"><button type="button" aria-label="Cancel member removal" onClick={() => { if (!deletingMemberId) setConfirmDeleteMember(null); }} className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" /><section role="dialog" aria-modal="true" aria-labelledby="delete-member-title" className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><Trash2 className="h-5 w-5" /></span><h2 id="delete-member-title" className="mt-4 text-lg font-semibold text-slate-900">Remove {confirmDeleteMember.name}?</h2><p className="mt-2 text-sm leading-6 text-slate-600">This removes this verified member from {selectedFamily?.family_name ?? "the family"}. The family group will remain.</p>{deleteMemberError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{deleteMemberError}</p>}<div className="mt-6 flex justify-end gap-2"><button type="button" disabled={!!deletingMemberId} onClick={() => setConfirmDeleteMember(null)} className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button><button type="button" disabled={!!deletingMemberId} onClick={() => void deleteMember()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">{deletingMemberId && <LoaderCircle className="h-4 w-4 animate-spin" />}Remove member</button></div></section></div>}
  </FeatureFrame>;
}
