"use client";

import { Popover, Switch } from "@heroui/react";
import Image from "next/image";
import Link from "next/link";
import { SettingsLink, openSettingsTab } from "@/components/features/settings/SettingsView";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { ZYRAVA_ICON_URL } from "@/lib/branding";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "@/components/ui/icons";
import { InstagramLink } from "@/components/ui/InstagramLink";
import { AnimatePresence, motion } from "framer-motion";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuth } from "@/components/providers/AuthProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { selectHomeTab } from "./home-tab";
import { useCommunity } from "@/components/providers/CommunityProvider";
import { usePwa } from "@/components/providers/PwaProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import styles from "./SideBar.module.css";

type DockEntry = "browse" | "liked" | "console" | "chat" | "settings";

const TABS: Array<{
  value: DockEntry;
  label: string;
  icon: IconName;
  group: "Music" | "Studio" | "For you";
}> = [
  { value: "browse", label: "Discover", icon: "music", group: "Music" },
  { value: "liked", label: "Liked songs", icon: "heart", group: "Music" },
  { value: "chat", label: "Community", icon: "message", group: "Music" },
  { value: "console", label: "Console", icon: "sliders", group: "Studio" },
  { value: "settings", label: "Settings", icon: "settings", group: "For you" },
];

/** Rows share one rhythm so every list in the dock reads as a single column. */
const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** Quiet uppercase heading above a group of controls. */
function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="px-3 pb-2 pt-1 text-[10px] font-semibold uppercase leading-none tracking-[0.12em] text-muted">
      {children}
    </h2>
  );
}

/** Small square control used in the dock's header and footer. */
function DockIcon({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="relative grid size-10 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-dock-hover hover:text-foreground active:scale-95 focus-visible:outline-2 focus-visible:outline-accent"
    >
      {children}
    </button>
  );
}

/**
 * The dock column itself. `wide` draws the full panel, `false` the icon rail.
 * The mobile drawer renders the same column at full width, which keeps both
 * presentations from drifting apart.
 */
type DockProps = {
  wide: boolean;
  mobile: boolean;
  onSignOut: () => void;
  closeDrawer: () => void;
};

function DockBody(props: DockProps) {
  const { wide, mobile, closeDrawer } = props;
  const requestedTab = useSearchParams().get("tab");
  const pathname = usePathname();
  const router = useRouter();
  const paymentsOpen = pathname === "/payments";
  const likedOpen = pathname === "/" && requestedTab === "liked";
  const settingsOpen = pathname === "/settings";
  const accountPageOpen = paymentsOpen || settingsOpen;
  const { chatOpen, badge: chatBadge, openChat } = useCommunity();
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    setSidebarWide,
    setMixerOpen,
    setMobileNavOpen,
  } = useMusicPlayer();
  const { personalExperience, personalThemeEnabled } = useAuth();
  const { requireAuth } = useGuestLock();
  const closeDock = mobile ? () => setMobileNavOpen(false) : () => setSidebarWide(false);
  const logo = (
    <Image
      src={ZYRAVA_ICON_URL}
      alt=""
      width={40}
      height={40}
      className={cn("max-w-none flex-none object-contain", wide ? "size-10" : "size-9")}
    />
  );

  return (
    <>
      {/* Brand head — the dock's own switch lives up here. */}
      <div
        className={cn(
          "flex flex-none items-center",
          wide ? "sidebar-brand min-h-20 gap-3 px-5" : "justify-center"
        )}
      >
        {wide ? (
          <>
            {logo}
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-extrabold leading-none tracking-[0.14em] text-foreground">
                ZYRAVA
              </p>
              <p className="mt-1.5 truncate text-[11px] font-medium leading-none text-muted">
                {personalThemeEnabled ? "Your listening room" : "Find your next favourite"}
              </p>
            </div>
            <DockIcon label={mobile ? "Close the dock" : "Collapse dock (M)"} onClick={closeDock}>
              <Icon name={mobile ? "x" : "sidebar"} className="size-4" strokeWidth={1.9} />
            </DockIcon>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarWide(true)}
            title="Expand dock (M)"
            aria-label="Expand dock (M)"
            className={cn("sidebar-surface", styles.logo)}
          >
            {logo}
          </button>
        )}
      </div>

      <div className={wide ? "dock-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4" : "contents"}>
      {/* Sections */}
      <nav
        aria-label="Dock sections"
        className={wide ? "flex flex-none flex-col gap-1 px-3 pb-4 pt-1" : cn("sidebar-surface", styles.group)}
      >
        {TABS.filter((entry) => !personalExperience || entry.value === "browse" || entry.value === "liked" || entry.value === "settings").map((entry, entryIndex, entries) => {
          const active = entry.value === "settings" ? settingsOpen : entry.value === "chat" ? chatOpen : !chatOpen && !accountPageOpen && (likedOpen ? entry.value === "liked" : entry.value === "browse");
          const badge = entry.value === "chat" ? chatBadge : 0;
          return (
            <Fragment key={entry.value}>
            {wide && (entryIndex === 0 || entries[entryIndex - 1].group !== entry.group) ? (
              <p className={cn("px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-muted", entryIndex ? "pt-5" : "pt-2")}>{entry.group}</p>
            ) : null}
            <button
              type="button"
              title={wide ? undefined : entry.label}
              aria-label={wide ? undefined : entry.label}
              aria-current={active ? "page" : undefined}
              aria-haspopup={entry.value === "console" ? "dialog" : undefined}
              onClick={() => {
                if (entry.value === "settings") {
                  if (mobile) closeDrawer();
                  if (requireAuth("tab")) openSettingsTab();
                  return;
                }
                if (entry.value === "chat") {
                  if (!requireAuth("community")) return;
                  openChat();
                  if (mobile) setMobileNavOpen(false);
                  return;
                }
                if (entry.value === "console") {
                  if (!requireAuth("mixer")) return;
                  if (mobile) setMobileNavOpen(false);
                  setMixerOpen(true);
                  return;
                }
                if (entry.value === "liked") {
                  if (!requireAuth("tab")) return;
                  if (pathname === "/") {
                    selectHomeTab("liked", true);
                    window.scrollTo({ top: 0 });
                  } else router.push("/?tab=liked");
                  if (mobile) setMobileNavOpen(false);
                  return;
                }
                if (pathname !== "/") router.push("/");
                else selectHomeTab("songs");
                if (!wide) setSidebarWide(true);
              }}
              className={cn(
                "sidebar-nav-item relative flex items-center text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                wide
                  ? cn(
                      "min-h-11 w-full gap-3 rounded-xl px-3",
                      active
                        ? "sidebar-nav-active bg-accent-soft font-semibold text-brand"
                        : "font-medium text-muted hover:bg-dock-hover hover:text-foreground"
                    )
                  : styles.control
              )}
            >
              <Icon
                name={entry.icon}
                className={cn("flex-none", wide ? "size-4.5" : "size-5", active && "text-brand")}
                strokeWidth={active ? 2.2 : 1.9}
              />
              {wide ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-start">{entry.label}</span>
                  {badge ? (
                    <span className="grid h-5 min-w-5 flex-none place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground tabular-nums">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  ) : active ? (
                    <span aria-hidden className="size-1.5 flex-none rounded-full bg-accent" />
                  ) : null}
                </>
              ) : badge ? (
                <span
                  aria-hidden
                  className="absolute end-1.5 top-1.5 size-2 rounded-full bg-accent"
                />
              ) : null}
            </button>
            </Fragment>
          );
        })}
      </nav>

      {/* Panel body — the rail shows navigation only. */}
      {wide && !likedOpen ? (
        <div className="mx-3 border-t border-dock-line pt-4">
          {accountPageOpen ? (
            <div className="px-2.5 py-2">
              <SectionLabel>Your listening room</SectionLabel>
              <p className="text-xs leading-relaxed text-muted">{settingsOpen ? "Manage your account details and choose who can find you." : "Review your payments, their status, and what each checkout was for."}</p>
              <button type="button" className="mt-4 text-xs font-semibold text-brand" onClick={() => { router.push("/"); if (mobile) setMobileNavOpen(false); }}>Back to music</button>
            </div>
          ) : null}
          {!accountPageOpen ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
                aria-pressed={nowPlayingOpen}
                className={cn(
                  ROW,
                  nowPlayingOpen
                    ? "bg-dock-active text-foreground"
                    : "text-muted hover:bg-dock-hover hover:text-foreground"
                )}
              >
                <Icon
                  name="waves"
                  className={cn("size-4 flex-none", nowPlayingOpen && "text-brand")}
                  strokeWidth={nowPlayingOpen ? 2.1 : 1.9}
                />
                <span className="truncate">Now playing panel</span>
              </button>
            </div>
          ) : null}

        </div>
      ) : null}
      </div>

      <DockFooter {...props} />
    </>
  );
}

function DockFooter({ wide, mobile, onSignOut, closeDrawer }: DockProps) {
  const { playing, current, nowPlayingOpen, setNowPlayingOpen, setMobileNavOpen } = useMusicPlayer();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const { resolved, setMode } = useTheme();
  const { user, status: authStatus, personalExperience } = useAuth();
  const { canInstall, installed, installing, installViaSheet, install } = usePwa();
  const accountName = user?.name ?? user?.email ?? user?.phone ?? "Account";
  const accountInitial = accountName.slice(0, 1).toUpperCase();
  const avatar = user?.avatarUrl
    ? <Image src={user.avatarUrl} alt="" width={72} height={72} className="size-full rounded-full object-cover" />
    : accountInitial;

  // The popover lives outside the rail, so hiding the rail alone leaves it open.
  useEffect(() => {
    if (!optionsOpen) return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const close = () => setOptionsOpen(false);
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, [optionsOpen]);

  const showInstall = !installed && canInstall;
  const socialLinkClass = cn(
    "flex min-h-9 items-center justify-center gap-2 rounded-lg text-xs font-medium text-muted transition-colors hover:bg-dock-hover hover:text-brand focus-visible:outline-2 focus-visible:outline-accent",
    "px-2", !wide && "flex-1"
  );

  const options = (
    <div className="grid flex-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 border-t border-dock-line px-2 py-2">
      {(mobile || !wide) && current ? <button
        type="button"
        onClick={() => {
          setNowPlayingOpen(!nowPlayingOpen);
          if (mobile) setMobileNavOpen(false);
          else setOptionsOpen(false);
        }}
        aria-pressed={nowPlayingOpen}
        aria-label={wide ? undefined : "Now playing panel"}
        title={`Now playing: ${current.title}`}
        className="group col-span-full flex w-full items-center gap-2.5 rounded-lg p-1.5 text-start transition-colors hover:bg-dock-hover"
      >
        <span className="relative grid size-8 flex-none place-items-center overflow-clip rounded-md bg-surface">
          <Icon name="music" className="size-3.5 text-faint-foreground" aria-hidden />
          {current.image ? (
            <Image
              src={current.image}
              alt=""
              width={64}
              height={64}
              sizes="32px"
              className="absolute inset-0 size-full object-cover"
            />
          ) : null}
          {playing ? (
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />
          ) : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold leading-tight text-foreground">
            {current.title}
          </span>
          <span className="mt-1 block truncate text-[10px] font-medium leading-none text-faint-foreground">
            {playing ? "Playing" : "Paused"} · {current.artist}
          </span>
        </span>
        {playing ? (
          <span aria-hidden className="eq flex-none text-brand">
            <span />
            <span />
            <span />
          </span>
        ) : null}
      </button> : null}

      <div className="flex min-w-0 items-center">
        {authStatus === "loading" ? (
          <span aria-hidden className="h-9" />
        ) : authStatus === "authenticated" && user ? (
          <div className="flex min-w-0 flex-1 items-center">
            <SettingsLink
              onOpen={mobile ? closeDrawer : () => setOptionsOpen(false)}
              aria-label="Open profile settings"
              className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1 transition-colors hover:bg-dock-hover focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span
                aria-hidden
                className="grid size-7 flex-none place-items-center rounded-full bg-accent-soft text-[10px] font-bold uppercase text-brand"
              >
                {avatar}
              </span>
              <span
                className="min-w-0 truncate text-xs font-semibold text-foreground"
                title={accountName}
              >
                {accountName}
              </span>
            </SettingsLink>
            {wide && <DockIcon label="Sign out" onClick={onSignOut}>
              <Icon name="log-out" className="size-4" strokeWidth={1.9} />
            </DockIcon>}
          </div>
        ) : wide ? (
          <Link
            href="/login"
            className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-dock-hover hover:text-foreground"
          >
            <Icon name="user" className="size-4" strokeWidth={1.9} />
            Sign in
          </Link>
        ) : null}
      </div>
      {(showInstall || !personalExperience) && (
        <div className="flex items-center gap-3">
          {showInstall && (
            <button
              type="button"
              aria-label="Install app"
              title="Install app"
              disabled={installing}
              aria-busy={installing}
              onClick={event => {
                if (mobile && installViaSheet) {
                  event.currentTarget.closest("dialog")?.close();
                  setMobileNavOpen(false);
                }
                void install();
              }}
              className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-accent-soft px-2 text-[11px] font-semibold text-brand transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
            >
              <Icon name="download" className="size-4" aria-hidden />
              {installing ? "Installing…" : "Install app"}
            </button>
          )}
          {!personalExperience && (
            <Switch aria-label="Dark mode" isSelected={resolved === "dark"}
              onChange={dark => setMode(dark ? "dark" : "light")} className="shrink-0">
              <Switch.Content className="min-h-10">
                <Switch.Control title={resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
                  <Switch.Thumb>
                    <span aria-hidden><Icon name={resolved === "dark" ? "moon" : "sun"} className="size-3" /></span>
                  </Switch.Thumb>
                </Switch.Control>
              </Switch.Content>
            </Switch>
          )}
        </div>
      )}
      <div className="col-span-full mt-1 flex w-full items-center gap-1 border-t border-dock-line pt-1">
        <InstagramLink className={socialLinkClass}>
          <span>@zyrav_a</span>
        </InstagramLink>
        <a
          href="https://www.threads.com/@zyrav_a?xmt=AQG0qoTSH9a48-HPMuBOVlDQBAR36EYFGJWHlod7Pw-W0ls"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="@zyrav_a on Threads (opens in a new tab)"
          title="@zyrav_a on Threads"
          className={socialLinkClass}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-4 shrink-0">
            <path d="M19.5 7.4C18.3 3.9 15.8 2.5 12 2.5c-5.3 0-8.2 3.6-8.2 9.5s2.8 9.5 8.4 9.5c4.1 0 7.7-2.2 7.7-5.8 0-3.2-3.5-5.3-7.6-4.9-2.5.2-4.1 1.4-4 3.2.1 1.7 1.5 2.6 3.3 2.5 2.9-.1 4-2.6 4-5.8 0-2.9-1.2-4.7-3.7-4.7-1.4 0-2.6.6-3.3 1.6" />
          </svg>
          <span>Threads</span>
        </a>
      </div>
    </div>
  );

  if (wide) return options;

  return (
    <div className={cn("sidebar-surface", styles.group, "mt-auto")}>
      <Popover isOpen={optionsOpen} onOpenChange={setOptionsOpen}>
        <Popover.Trigger aria-label="Help and options" title="Help and options" className={styles.control}>
          {user ? (
            <span aria-hidden className="grid size-9 place-items-center rounded-full bg-accent-soft text-[11px] font-bold uppercase text-brand">
              {avatar}
            </span>
          ) : <Icon name="info" className="size-5" strokeWidth={1.9} />}
        </Popover.Trigger>
        <Popover.Content placement="end bottom" offset={10} className="w-72 rounded-2xl border border-separator bg-surface text-foreground shadow-pop">
          <Popover.Dialog aria-label="Help and options" className="p-1">
            <div className="flex items-center justify-between px-3 py-2 text-xs text-muted">
              Expand or collapse the dock
              <kbd className="rounded-md border border-separator px-1.5 py-0.5">M</kbd>
            </div>
            {options}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      {authStatus === "authenticated" ? (
        <button type="button" className={styles.control} aria-label="Sign out" title="Sign out" onClick={onSignOut}>
          <Icon name="log-out" className="size-4" strokeWidth={1.9} />
        </button>
      ) : authStatus === "anonymous" ? (
        <Link href="/login" className={styles.control} aria-label="Sign in" title="Sign in">
          <Icon name="user" className="size-4" strokeWidth={1.9} />
        </Link>
      ) : null}
    </div>
  );
}

/**
 * The left dock: a collapsed icon rail on narrow desktops, a wide panel on
 * wider ones, and a slide-in drawer on phones. The header carries the dock's
 * own open/close switch, so it never moves out of reach.
 */
/** How long the drawer's exit runs before the modal itself closes. */
const DRAWER_MS = 260;

export function SideBar() {
  const { sidebarWide, setSidebarWide, mobileNavOpen, setMobileNavOpen } = useMusicPlayer();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { logout } = useAuth();
  const [logoutOpen, setLogoutOpen] = useState(false);

  // Release the native modal immediately before switching views or opening
  // another dialog so the drawer cannot intercept the next tap.
  const closeDrawer = () => {
    dialogRef.current?.close();
    setMobileNavOpen(false);
  };
  const requestLogout = () => {
    closeDrawer();
    setLogoutOpen(true);
  };

  /* The native modal gives Escape, focus trapping and the backdrop for free;
   * only the panel is styled — and it slides, so the drawer leaves the way it
   * arrived instead of vanishing mid-gesture. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mobileNavOpen && !dialog.open) dialog.showModal();
    else if (!mobileNavOpen && dialog.open) {
      const timer = setTimeout(() => dialog.close(), DRAWER_MS);
      return () => clearTimeout(timer);
    }
  }, [mobileNavOpen]);

  // The drawer is a phone affordance; a resize to desktop closes it.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 48rem)");
    const onChange = () => {
      if (query.matches) setMobileNavOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [setMobileNavOpen]);

  // Keyboard: M toggles the dock like a pro DAW.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) {
        return;
      }
      if (event.key.toLowerCase() === "m" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setSidebarWide(!sidebarWide);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarWide, setSidebarWide]);

  // Restart the fade when the dock changes width.
  const morphRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = morphRef.current;
    if (!body) return;
    body.classList.remove("dock-morph-run");
    void body.offsetWidth;
    body.classList.add("dock-morph-run");
  }, [sidebarWide]);

  return (
    <>
      <aside
        aria-label="ZYRAVA dock"
        data-wide={sidebarWide || undefined}
        style={{ bottom: "var(--player-bar-height, 0px)" }}
        className={cn(
          "dock-width fixed top-0 start-0 z-30 hidden flex-col md:flex",
          sidebarWide ? "sidebar-shell w-[var(--dock-wide)] overflow-clip border-e border-dock-line bg-dock" : styles.rail
        )}
      >
        {sidebarWide && <div className="winter-sky" aria-hidden="true" />}
        {/* The body cross-fades over the width spring (class re-triggered by
            the effect below), so the rail reads as one body easing wide. */}
        <div ref={morphRef} className="dock-morph">
          <DockBody wide={sidebarWide} mobile={false} onSignOut={requestLogout} closeDrawer={closeDrawer} />
        </div>
      </aside>

      <dialog
        ref={dialogRef}
        aria-label="ZYRAVA dock"
        onClose={() => setMobileNavOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setMobileNavOpen(false);
        }}
        className="sidebar-dialog fixed inset-0 z-50 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-black/45 md:hidden"
      >
        <AnimatePresence>
          {mobileNavOpen ? (
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 40 }}
              className="sidebar-shell flex h-full w-[min(21rem,88vw)] flex-col rounded-e-3xl border-e border-dock-line bg-dock shadow-pop"
              style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
            >
              <div className="winter-sky" aria-hidden="true" />
              <DockBody wide mobile onSignOut={requestLogout} closeDrawer={closeDrawer} />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </dialog>
      {logoutOpen ? <ConfirmDialog
        open title="Sign out of ZYRAVA?"
        description="You'll need to sign in again to access your account."
        confirmLabel="Sign out" cancelLabel="Stay signed in"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => { setLogoutOpen(false); void logout(); }}
      /> : null}
    </>
  );
}
