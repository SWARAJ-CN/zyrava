"use client";
import Link from "next/link";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { PushSettings } from "@/components/features/settings/PushSettings";
import { ProfileSettings } from "@/components/features/settings/ProfileSettings";
import { cn } from "@/lib/cn";
export default function SettingsPage() {
  const { user, status } = useAuth();
  const { sidebarWide, setMobileNavOpen, current } = useMusicPlayer();
  return <main data-playing={current ? "true" : undefined} className={cn("customize-page dock-offset", !sidebarWide && "dock-offset--rail")}>
    <button type="button" className="customize-mobile-menu mb-6" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">Menu</button>
    <div className="px-3 md:px-0">{status === "loading" ? <p role="status" className="py-12 text-muted">Loading your profile…</p> : user ? <ProfileSettings key={user.id} /> : <section className="w-full py-12"><h1 className="text-3xl font-bold">Settings</h1><p className="my-4 text-muted">Sign in to manage your profile and privacy.</p><Link href="/login?next=/settings" className="text-brand">Sign in</Link><PushSettings guest /></section>}</div>
  </main>;
}
