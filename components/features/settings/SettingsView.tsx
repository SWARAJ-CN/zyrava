"use client";

import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { Menu, UserRound } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { PersonalisationSettings } from "@/components/features/settings/PersonalisationSettings";
import { PushSettings } from "@/components/features/settings/PushSettings";
import { ProfileSettings } from "@/components/features/settings/ProfileSettings";
import { AboutSettings } from "@/components/features/settings/AboutSettings";
import { DeveloperDetails } from "@/components/features/settings/DeveloperDetails";
import { SettingsSection } from "@/components/features/settings/SettingsSection";
import styles from "@/components/features/settings/Settings.module.css";
import { cn } from "@/lib/cn";

export function openSettingsTab() {
  if (window.location.pathname === "/settings") return;
  window.history.pushState(null, "", "/settings");
  window.scrollTo({ top: 0, behavior: "instant" });
}

type SettingsLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate" | "prefetch"> & {
  onOpen?: () => void;
};

export function SettingsLink({ onOpen, ...props }: SettingsLinkProps) {
  return <Link {...props} href="/settings" prefetch={false} onNavigate={event => {
    event.preventDefault();
    onOpen?.();
    openSettingsTab();
  }} />;
}

// A dock click updates browser history without fetching a new route. Direct
// visits and reloads already have the regular Settings page in the router.
export function SettingsTab({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const segment = useSelectedLayoutSegment();
  return pathname === "/settings" && segment !== "settings" ? <SettingsView /> : children;
}

export function SettingsView() {
  const { user, status } = useAuth();
  const { sidebarWide, setMobileNavOpen } = useMusicPlayer();

  return (
    <main className={cn("dock-offset min-h-dvh pb-36", !sidebarWide && "dock-offset--rail")}>
      <div className="w-full min-w-0 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <header className="winter-profile-header mb-5 flex items-center gap-3 sm:mb-6">
          <button type="button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}
            className="grid size-11 shrink-0 place-items-center rounded-full border border-separator bg-surface md:hidden">
            <Menu aria-hidden className="size-5" />
          </button>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Settings</h1>
        </header>
        {status === "loading" ? <p role="status" className="py-6 text-muted">Loading your profile…</p>
          : user ? <ProfileSettings key={user.id} />
          : <div className={styles.list}>
            <SettingsSection title="Account details" icon={UserRound}>
              <p className="mt-1 text-sm text-muted">Sign in to manage your profile and privacy.</p>
              <Link href="/login?next=/settings" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground">Sign in</Link>
            </SettingsSection>
            <PersonalisationSettings />
            <PushSettings />
            <AboutSettings />
            <DeveloperDetails />
          </div>}
      </div>
    </main>
  );
}
