"use client";

import { accentByName } from "@/lib/listener-accents";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/** Layout effect on the client, plain effect during SSR (avoids React's warning). */
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export type ThemeMode = "light" | "dark" | "system";

const ACCENT_KEY = "music-accent";

const STORAGE_KEY = "music-theme";
const CHANGE_EVENT = "music:theme-change";

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: "light" | "dark";
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
  accent: string;
  savedAccent: string;
  previewAccent: (accent: string | null) => void;
  saveAccent: (accent: string) => boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStored(): ThemeMode {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    /* storage can be unavailable in private mode */
  }
  /* Music-first default: the player opens dark, like Spotify. */
  return "dark";
}

/** The DOM attributes the pre-paint script and this provider keep in sync. */
function apply(mode: ThemeMode, scheme: "light" | "dark") {
  const root = document.documentElement;
  const resolved = mode === "system" ? scheme : mode;
  root.dataset.theme = resolved;
  root.classList.add(resolved);
  root.classList.remove(resolved === "dark" ? "light" : "dark");
}

function subscribe(onChange: () => void) {
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  query.addEventListener("change", onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    query.removeEventListener("change", onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** A single primitive snapshot so React can compare by value. */
function getSnapshot(): string {
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  let accent: string = "Default";
  try {
    const stored = window.localStorage.getItem(ACCENT_KEY);
    accent = stored && accentByName.has(stored) ? stored : "Default";
  } catch {
    /* storage can be unavailable in private mode */
  }
  return `${readStored()}|${dark ? "dark" : "light"}|${accent}`;
}

function getServerSnapshot(): string {
  return "dark|dark|Default";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [mode, scheme, savedAccent] = snapshot.split("|") as [ThemeMode, "light" | "dark", string];

  const [draftAccent, previewAccent] = useState<string | null>(null);
  const accent = draftAccent ?? savedAccent;

  useIsomorphicLayoutEffect(() => {
    apply(mode, scheme);
    const root = document.documentElement;
    const colour = accentByName.get(accent);
    if (colour) {
      root.style.setProperty("--listener-light", colour.light);
      root.style.setProperty("--listener-dark", colour.dark);
      root.dataset.userAccent = colour.name;
    } else {
      delete root.dataset.userAccent;
      root.style.removeProperty("--listener-light");
      root.style.removeProperty("--listener-dark");
    }
  }, [mode, scheme, accent]);

  const saveAccent = useCallback((next: string) => {
    try {
      if (next === "Default") window.localStorage.removeItem(ACCENT_KEY);
      else window.localStorage.setItem(ACCENT_KEY, next);
    } catch {
      return false;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
    previewAccent(null);
    return true;
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const resolved: "light" | "dark" = mode === "system" ? scheme : mode;

  const toggle = useCallback(() => {
    setMode(resolved === "dark" ? "light" : "dark");
  }, [resolved, setMode]);

  const value = useMemo(
    () => ({ mode, resolved, setMode, toggle, accent, savedAccent, previewAccent, saveAccent }),
    [mode, resolved, setMode, toggle, accent, savedAccent, previewAccent, saveAccent]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
