"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { Camera, X } from "lucide-react";
import { api } from "../../lib/api";
import { auth } from "../../lib/firebase";
import { displayDate, getApiError } from "../../lib/feature-api";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
const PHOTO_EDGE = 256;

type Profile = {
  name?: string;
  username?: string;
  email?: string;
  email_verified?: boolean;
  role: string;
  status: string;
};

type PhotoResult = { photo: string | null };

async function resizeProfilePhoto(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_EDGE;
    canvas.height = PHOTO_EDGE;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Image processing is unavailable.");
    const edge = Math.min(image.width, image.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, PHOTO_EDGE, PHOTO_EDGE);
    context.drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge,
      0, 0, PHOTO_EDGE, PHOTO_EDGE);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("The photo could not be resized."));
      }, "image/jpeg", 0.88);
    });
  } finally {
    image.close();
  }
}

export function ProfileControl({ user, displayName, accountRole, onPhotoChange }: {
  user: User;
  displayName: string;
  accountRole?: string;
  onPhotoChange?: (photo: string | null) => void;
}) {
  const { uid } = user;
  const dialog = useRef<HTMLDialogElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoRequest = useRef<AbortController | null>(null);
  const photoChangeCallback = useRef(onPhotoChange);
  photoChangeCallback.current = onPhotoChange;
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    photoRequest.current = controller;
    const options = { signal: controller.signal, sessionUid: uid, timeout: 15000 };
    api.get<PhotoResult>("/auth/profile-photo", options)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setPhoto(data.photo);
        photoChangeCallback.current?.(data.photo || (user.photoURL?.startsWith("https://") ? user.photoURL : null));
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhotoError("Your saved photo could not be loaded.");
      })
      .finally(() => { if (!controller.signal.aborted) setPhotoLoading(false); });
    return () => controller.abort();
  }, [uid]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, sessionUid: uid, timeout: 15000 };
    api.get<{ user: Profile }>("/auth/me", options)
      .then(({ data }) => { if (!controller.signal.aborted) setProfile(data.user); })
      .catch(() => { if (!controller.signal.aborted) setProfileError(true); });
    return () => controller.abort();
  }, [open, uid]);

  async function uploadPhoto(file?: File) {
    const signal = photoRequest.current?.signal;
    if (!file || !signal || signal.aborted || uploading) return;
    setPhotoError("");
    setSaved(false);
    if (!PHOTO_TYPES.includes(file.type) || file.size === 0 || file.size > MAX_ORIGINAL_BYTES) {
      setPhotoError("Choose a JPEG, PNG, or WebP image up to 10 MB.");
      return;
    }

    setUploading(true);
    try {
      const jpeg = await resizeProfilePhoto(file);
      if (signal.aborted || auth.currentUser?.uid !== uid) return;
      const options = { signal, sessionUid: uid, timeout: 20000, headers: { "Content-Type": "image/jpeg" } };
      const { data } = await api.put<PhotoResult>("/auth/profile-photo", jpeg, options);
      if (signal.aborted || auth.currentUser?.uid !== uid) return;
      setBrokenPhoto(null);
      setPhoto(data.photo);
      photoChangeCallback.current?.(data.photo);
      setSaved(true);
    } catch (error) {
      if (!signal.aborted) setPhotoError(getApiError(error, "Your photo could not be saved. Try another image."));
    } finally {
      if (!signal.aborted) setUploading(false);
    }
  }

  const accountName = profile?.name || displayName;
  const email = profile?.email || user.email;
  const verified = profile?.email_verified ?? user.emailVerified;
  const role = profile?.role || accountRole;
  const photoSrc = photo || (user.photoURL?.startsWith("https://") ? user.photoURL : null);
  const hasPhoto = Boolean(photoSrc && photoSrc !== brokenPhoto);
  const fields = [
    ["Display name", accountName],
    ["Email", email || "No email on file"],
    ["Email verification", verified ? "Verified" : "Unverified"],
    ...(profile?.username ? [["Username", profile.username]] : []),
    ...(user.phoneNumber ? [["Phone", user.phoneNumber]] : []),
    ...(role ? [["Account type", role.replaceAll("_", " ")]] : []),
    ...(profile?.status ? [["Account status", profile.status]] : []),
    ...(user.metadata.creationTime ? [["Member since", displayDate(user.metadata.creationTime)]] : []),
    ...(user.metadata.lastSignInTime ? [["Last sign-in", displayDate(user.metadata.lastSignInTime)]] : []),
    ["Account ID", uid],
  ];

  function avatar(size: number) {
    if (!photoSrc || !hasPhoto) return accountName.slice(0, 1).toUpperCase();
    return <Image src={photoSrc} alt="" width={size} height={size} unoptimized referrerPolicy="no-referrer"
      className="h-full w-full rounded-full object-cover" onError={() => setBrokenPhoto(photoSrc)} />;
  }

  const openProfile = useCallback(() => {
    setProfileError(false);
    if (!dialog.current?.open) dialog.current?.showModal();
    setOpen(true);
  }, []);

  useEffect(() => {
    window.addEventListener("raksha:open-profile", openProfile);
    return () => window.removeEventListener("raksha:open-profile", openProfile);
  }, [openProfile]);

  return <>
    <button type="button" aria-label="Your profile" title="Your profile" aria-haspopup="dialog" aria-expanded={open}
      onClick={openProfile}
      className="ml-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-blue-50">
      <span className="workspace-avatar h-9">{avatar(36)}</span>
    </button>

    <dialog ref={dialog} onClose={() => { setOpen(false); setSaved(false); }} aria-labelledby="workspace-profile-title"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-blue-100 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/45">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-3">
        <h2 id="workspace-profile-title" className="text-lg font-semibold text-blue-950">Your profile</h2>
        <button type="button" aria-label="Close profile" className="icon-action" onClick={() => dialog.current?.close()}><X size={20} /></button>
      </div>
      <div className="p-5">
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid size-[4.5rem] shrink-0 place-items-center rounded-full bg-linear-to-br from-blue-500 to-blue-700 text-2xl font-semibold text-white">{avatar(72)}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold break-words text-blue-950">{accountName}</p>
            <button type="button" disabled={uploading || photoLoading} onClick={() => photoInput.current?.click()}
              className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60">
              <Camera size={16} aria-hidden="true" /> {uploading ? "Saving photo…" : hasPhoto ? "Change photo" : "Add photo"}
            </button>
            <input ref={photoInput} type="file" accept={PHOTO_TYPES.join(",")} hidden onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void uploadPhoto(file);
            }} />
          </div>
        </div>
        {photoError && <p role="alert" className="mt-3 text-sm text-rose-700">{photoError}</p>}
        {saved && <p role="status" className="mt-3 text-sm text-emerald-700">Profile photo saved.</p>}
        <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
          {fields.map(([label, value]) => <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-2.5">
            <dt className="text-slate-500">{label}</dt>
            <dd className="wrap-anywhere text-slate-800">{value}</dd>
          </div>)}
        </dl>
        {profileError && <p role="status" className="mt-2 text-sm text-slate-600">Some account details could not be loaded.</p>}
      </div>
    </dialog>
  </>;
}
