"use client";

import { registerWorker } from "@/lib/push-notifications";
import { startAppUpdates } from "@/lib/app-updates";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** The event Chrome fires when the app meets its install criteria. */
type InstallPromptEvent = Event & {
  prompt: () => Promise<{ outcome?: "accepted" | "dismissed" | "unsupported" }>;
};

interface PwaApi {
  /** Ready to install: the browser's own prompt, or the iOS walk-through. */
  canInstall: boolean;
  /** iPhone/iPad Safari, where the only way in is Add to Home Screen. */
  manualInstall: boolean;
  /** True when `install()` walks the reader to the sheet instead of prompting. */
  installViaSheet: boolean;
  /** Running as its own app on the device rather than as a tab in a browser. */
  installed: boolean;
  /** Install touched, waiting on the device to confirm it. */
  installing: boolean;
  install: () => Promise<void>;
  /** The step-by-step sheet Safari's menu leads to. */
  sheetOpen: boolean;
  closeSheet: () => void;
}

const PwaContext = createContext<PwaApi>({
  canInstall: false,
  manualInstall: false,
  installViaSheet: false,
  installed: false,
  installing: false,
  install: async () => {},
  sheetOpen: false,
  closeSheet: () => {},
});

export function usePwa(): PwaApi {
  return useContext(PwaContext);
}

/**
 * Whether the app itself is running — its own window, icon and lifecycle —
 * rather than a page inside a browser tab. Every engine says it differently.
 */
const appDisplayModes = "(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)";

export function readsAsApp(): boolean {
  if (typeof window === "undefined") return false;
  if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return !document.fullscreenElement && window.matchMedia(appDisplayModes).matches;
}

/**
 * iPhone and iPad get no `beforeinstallprompt` and no install call at all: the
 * app is added through Safari's own Share menu, and nothing on the page can
 * open that menu for them. Other browsers on iOS are all the same WebKit engine
 * wearing a different badge, and none of them surface that menu to a page, so
 * the walk-through is offered in Safari only.
 */
function readsAsIOSSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|MBFirefox/.test(ua)) return false;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  /* iPadOS 13 onwards asks for the desktop site by default, which leaves the
     platform reading as a Mac. Only the touch points give it away. */
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

/**
 * A tab cannot look at the home screen and see the icon, so the app remembers
 * the two moments it can prove an install: the device confirming one, and a
 * launch that starts as an app. Both write the same mark.
 */
const INSTALLED_MARK = "zyrava:installed";

let busyTasks = 0;

/** Protect in-memory work while the new release downloads. */
export function useDeferAppUpdate(busy: boolean) {
  useEffect(() => {
    if (!busy) return;
    busyTasks++;
    return () => { busyTasks--; };
  }, [busy]);
}

function markInstalled(): void {
  try {
    window.localStorage.setItem(INSTALLED_MARK, "1");
  } catch {
    /* Storage turned off costs the reminder its memory, nothing more. */
  }
}

function readInstalled(): boolean {
  if (typeof window === "undefined") return false;
  if (readsAsApp()) {
    markInstalled();
    return true;
  }
  try {
    return window.localStorage.getItem(INSTALLED_MARK) === "1";
  } catch {
    return false;
  }
}

/**
 * Registers the worker for push delivery and manages the install prompt.
 * The worker also caches the offline shell in production.
 */
export function PwaProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [manualInstall, setManualInstall] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [installed, setInstalled] = useState(readInstalled);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    /*
     * Asked for after the first paint: the server cannot know it is answering
     * an iPhone, so a synchronous answer would hydrate against the wrong HTML.
     */
    const frame = requestAnimationFrame(() => {
      if (!readsAsApp() && readsAsIOSSafari()) setManualInstall(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) void registerWorker().catch(() => {
      /* An unavailable worker costs offline only, never the app itself. */
    });
    return startAppUpdates(() => busyTasks > 0);
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      // Preventing the default keeps Chrome from installing silently in the
      // background and hands the timing to the dock button instead.
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setPrompt(null);
      setInstalling(false);
      setSheetOpen(false);
      setManualInstall(false);
      markInstalled();
      setInstalled(true);
    };

    const appDisplay = window.matchMedia(appDisplayModes);
    const onMode = () => setInstalled(readInstalled());
    appDisplay.addEventListener("change", onMode);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      appDisplay.removeEventListener("change", onMode);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (prompt) {
      setPrompt(null);
      setInstalling(true);
      try {
        const choice = await prompt.prompt();
        if (choice?.outcome !== "accepted") setInstalling(false);
      } catch {
        setInstalling(false);
      }
      return;
    }
    /* Nothing to fire on iOS: the sheet is the flow, and the device finishes
       it from Safari's menu. Nothing is "installing" until it says otherwise. */
    if (manualInstall) setSheetOpen(true);
  }, [manualInstall, prompt]);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const value = useMemo<PwaApi>(
    () => ({
      canInstall: Boolean(prompt) || manualInstall || installing,
      manualInstall,
      installViaSheet: manualInstall && !prompt,
      installed,
      installing,
      install,
      sheetOpen,
      closeSheet,
    }),
    [install, installed, installing, manualInstall, prompt, sheetOpen, closeSheet]
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}
