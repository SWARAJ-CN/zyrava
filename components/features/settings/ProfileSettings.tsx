"use client";
import Image from "next/image";
import { PushSettings } from "./PushSettings";
import { useEffect, useRef, useState } from "react";
import { Camera, Check, LockKeyhole, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ImagePreview } from "@/components/ui/ImagePreview";
import { useAuth } from "@/components/providers/AuthProvider";
import { ProfilePhotoCropper } from "./ProfilePhotoCropper";
import { ApiError, type ProfileChanges } from "@/lib/api";
import { PHOTO_ACCEPT, discardMedia, uploadMedia, validateFile, type MediaAttachment } from "@/lib/media";

export function ProfileSettings() {
  const { user, updateProfile } = useAuth();
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const pending = useRef<MediaAttachment | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<MediaAttachment | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [operation, setOperation] = useState<"photo" | "settings" | null>(null);
  const saving = operation !== null;
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => () => { abort.current?.abort(); if (pending.current) void discardMedia(pending.current.id); }, []);
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [hidePublicProfile, setHidePublicProfile] = useState(!!user?.hidePublicProfile);
  const [hideFromChat, setHideFromChat] = useState(!!user?.hideFromChat);
  const [settingsError, setSettingsError] = useState("");
  const [settingsSaved, setSettingsSaved] = useState(false);
  const changes: ProfileChanges = {};
  if (name.trim() !== (user?.name ?? "")) changes.name = name.trim();
  if (email.trim().toLowerCase() !== (user?.email ?? "")) changes.email = email.trim().toLowerCase();
  if (hidePublicProfile !== !!user?.hidePublicProfile) changes.hidePublicProfile = hidePublicProfile;
  if (hideFromChat !== !!user?.hideFromChat) changes.hideFromChat = hideFromChat;
  const changed = Object.keys(changes).length > 0;
  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed || saving) return;
    setOperation("settings");
    setSettingsError("");
    setSettingsSaved(false);
    try {
      await updateProfile(changes.email === undefined ? changes : { ...changes, currentPassword: password });
      setName(name.trim());
      setEmail(email.trim().toLowerCase());
      setPassword("");
      setSettingsSaved(true);
    } catch (cause) {
      const detail = cause instanceof ApiError ? cause.details?.[0]?.message : undefined;
      setSettingsError(detail ?? (cause instanceof Error ? cause.message : "Couldn’t save your settings."));
    } finally {
      setOperation(null);
    }
  };
  const cancel = () => {
    abort.current?.abort(); abort.current = null;
    if (pending.current) void discardMedia(pending.current.id);
    pending.current = null; setPhoto(null); setUploading(false); setError("");
  };
  const selectFile = (file: File) => {
    setError("");
    setSaved(false);
    try {
      validateFile(file, true);
      setCropFile(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Choose a supported photo.");
    }
  };
  const choose = async (file: File) => {
    setCropFile(null);
    cancel(); setSaved(false); setProgress(0); setUploading(true);
    const controller = new AbortController(); abort.current = controller;
    try {
      const image = await uploadMedia(file, { purpose: "avatar", signal: controller.signal, onProgress: setProgress });
      if (controller.signal.aborted) { void discardMedia(image.id); return; }
      pending.current = image; setPhoto(image);
    } catch(cause) { if (!(cause instanceof Error && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Upload failed."); }
    finally { if (abort.current === controller) setUploading(false); }
  };
  const save = async (remove = false) => {
    if (saving) return;
    setOperation("photo"); setError(""); setSaved(false);
    // The profile request owns this asset while saving; navigation must not discard it.
    const selected = photo; pending.current = null;
    try {
      await updateProfile({ uploadId: remove ? null : selected?.id ?? null });
      if (remove && selected) void discardMedia(selected.id);
      setPhoto(null); setSaved(true);
    } catch(cause) { pending.current = selected; setError(cause instanceof Error ? cause.message : "Couldn't save your photo."); }
    finally { setOperation(null); }
  };
  const url = photo?.url || user?.avatarUrl;
  return <section aria-labelledby="profile-title" className="w-full min-w-0">
    {cropFile && <ProfilePhotoCropper file={cropFile} onChoose={choose} onCancel={() => setCropFile(null)} />}
    <header className="winter-profile-header mb-6">
      <p className="text-xs font-medium text-muted">Settings</p>
      <h1 id="profile-title" className="mt-1 text-3xl font-semibold tracking-tight">Your profile</h1>
    </header>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
    <Card className="overflow-hidden rounded-3xl border border-separator bg-surface shadow-none">
      <div className="flex flex-col items-center gap-4 px-5 py-7 text-center sm:flex-row sm:gap-6 sm:px-8 sm:py-8 sm:text-left xl:flex-col xl:text-center">
        <div className="relative grid size-28 shrink-0">
          {url ? <ImagePreview key={url} src={url} alt="Your profile photo" title="Profile photo" label="View your profile photo" width={600} height={600} className="size-28 overflow-hidden rounded-full ring-4 ring-background">
            <Image src={url} width={224} height={224} alt="Your profile photo" className="size-full object-cover" />
          </ImagePreview> : <span className="grid size-28 shrink-0 place-items-center rounded-full bg-accent-soft text-3xl font-semibold text-accent-soft-foreground ring-4 ring-background">{(user?.name || "You").slice(0,1).toUpperCase()}</span>}
          {uploading && <div role="progressbar" aria-label="Profile photo upload" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={progress} aria-valuetext={progress >= 95 ? "Finishing upload" : undefined}
            className="pointer-events-none absolute -inset-1.5">
            <svg aria-hidden="true" viewBox="0 0 100 100" fill="none" strokeWidth="3" className="size-full -rotate-90">
              <circle cx="50" cy="50" r="48" className="stroke-separator" />
              <circle cx="50" cy="50" r="48" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - progress}
                strokeLinecap="round" className="stroke-accent motion-safe:transition-[stroke-dashoffset]" />
            </svg>
            <span aria-hidden="true" className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/75 px-2 py-0.5 text-xs font-medium tabular-nums text-white">
              {progress >= 95 ? "Finishing…" : `${progress}%`}
            </span>
          </div>}
        </div>
        <div className="min-w-0 max-w-full sm:flex-1">
          <h2 className="break-words text-xl font-semibold tracking-tight">{user?.name || "Music lover"}</h2>
          <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{user?.email || user?.phone}</p>
        </div>
      </div>
      <div className="border-t border-separator px-5 py-5 sm:px-8 sm:py-6">
        <h3 className="text-sm font-semibold">Profile photo</h3>
        <p className="mt-1 text-xs text-muted">Your photo in community chats.</p>
        <input ref={picker} type="file" accept={PHOTO_ACCEPT} aria-label="Choose profile photo" className="hidden" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) selectFile(file); }} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {uploading ? <Button variant="secondary" onClick={cancel} className="min-h-11 gap-2 rounded-xl px-4 text-sm"><X aria-hidden className="size-4" />Cancel upload</Button>
            : <Button disabled={saving} onClick={() => picker.current?.click()} className="min-h-11 gap-2 rounded-xl px-4 text-sm"><Camera aria-hidden className="size-4" />{url ? "Change photo" : "Upload photo"}</Button>}
          {!photo && user?.avatarUrl ? <Button variant="ghost" disabled={uploading || saving} loading={operation === "photo"} onClick={() => void save(true)} className="min-h-11 gap-2 rounded-xl px-3 text-sm text-danger-soft-foreground">{operation !== "photo" ? <Trash2 aria-hidden className="size-4" /> : null}{operation === "photo" ? "Removing…" : "Remove photo"}</Button> : null}
        </div>
        {photo ? <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-separator pt-5"><Button onClick={() => void save()} disabled={saving} loading={operation === "photo"} className="min-h-11 gap-2 rounded-xl px-4 text-sm">{operation !== "photo" ? <Check aria-hidden className="size-4" /> : null}{operation === "photo" ? "Saving…" : "Save photo"}</Button><Button variant="ghost" disabled={saving} onClick={cancel} className="min-h-11 rounded-xl text-sm text-muted">Cancel</Button></div> : null}
        {error ? <p role="alert" className="mt-4 text-sm text-danger-soft-foreground">{error}</p> : null}
        {saved ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-brand"><Check aria-hidden className="size-4" />Photo updated.</p> : null}
      </div>
    </Card>
    <form onSubmit={saveSettings} onChange={() => { setSettingsError(""); setSettingsSaved(false); }} className="min-w-0">
      <Card className="rounded-3xl border border-separator bg-surface shadow-none">
        <fieldset disabled={saving} className="min-w-0 space-y-5 p-5 sm:p-8">
          <h2 className="text-xl font-semibold tracking-tight">Account details</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">Username
              <input className={fieldClass} autoComplete="nickname" maxLength={80} minLength={2} required={!!user?.name} value={name} onChange={event => setName(event.target.value)} />
            </label>
            <label className="grid gap-2 text-sm font-medium">Email address
              <input className={fieldClass} type="email" autoComplete="email" maxLength={254} required={!!user?.email} value={email} onChange={event => setEmail(event.target.value)} />
            </label>
          </div>
          {changes.email !== undefined && <label className="grid gap-2 text-sm font-medium">Current password
            <input className={fieldClass} type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
            <span className="text-xs font-normal text-muted">Confirm your password to change your sign-in email.</span>
          </label>}
        </fieldset>
        <fieldset disabled={saving} className="min-w-0 border-t border-separator p-5 sm:p-8">
          <h2 className="mb-2 flex items-center gap-2 text-xl font-semibold tracking-tight"><LockKeyhole className="size-5 text-muted" aria-hidden />Privacy</h2>
          <PrivacyOption label="Hide my public profile" description="Remove me from listener and gift recipient searches." checked={hidePublicProfile} onChange={setHidePublicProfile} />
          <PrivacyOption label="Hide me from public chat" description="Hide me from the People list, online status, and new chat requests. Existing conversations stay available." checked={hideFromChat} onChange={setHideFromChat} />
        </fieldset>
        <PushSettings />
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-separator px-5 py-4 sm:px-8">
          {settingsError && <p role="alert" className="mr-auto text-sm text-danger-soft-foreground">{settingsError}</p>}
          {settingsSaved && <p role="status" className="mr-auto flex items-center gap-2 text-sm text-brand"><Check className="size-4" aria-hidden />Settings saved.</p>}
          <Button type="submit" disabled={!changed || saving} loading={operation === "settings"} className="min-h-11 rounded-xl px-5">Save changes</Button>
        </div>
      </Card>
    </form>
    </div>
  </section>;
}

const fieldClass = "min-h-11 w-full min-w-0 rounded-xl border border-separator bg-background px-3 text-base font-normal text-foreground focus-visible:outline-2 focus-visible:outline-brand";

function PrivacyOption({ label, description, checked, onChange }: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="flex cursor-pointer items-center justify-between gap-5 border-b border-separator py-4 last:border-0">
    <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span>
      <span className="mt-1 block text-sm font-normal leading-relaxed text-muted">{description}</span></span>
    <span className="relative flex shrink-0">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={event => onChange(event.target.checked)} className="peer sr-only" />
      <span aria-hidden className="h-6 w-11 rounded-full border border-separator bg-default transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
      <span aria-hidden className="pointer-events-none absolute left-1 top-1 size-4 rounded-full bg-foreground transition-transform peer-checked:translate-x-5 peer-checked:bg-accent-foreground" />
    </span>
  </label>;
}
