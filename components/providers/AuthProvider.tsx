"use client";

import { usePathname } from "next/navigation";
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
import {
  apiFetch,
  loginRequest,
  subscribeSessionExpired,
  logoutRequest,
  refreshSession,
  registerRequest,
  socialLoginRequest,
  type SocialLoginInput,
  type AuthUser,
  type ProfileChanges,
  type LoginInput,
  type RegisterInput,
} from "@/lib/api";

import { detachPushDevice } from "@/lib/push-notifications";
import { readPersonalWelcome, subscribePersonalWelcome, rememberPersonalWelcome } from "@/lib/personal-welcome";

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  /** A member whose session has run out, as opposed to someone new. */
  expired: boolean;
  /** Permanent account restrictions; independent of the appearance toggle. */
  personalExperience: boolean;
  personalThemeEnabled: boolean;
  showXmasUi: boolean;
  returningPersonalEmail: string | null;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  loginSocial: (input: SocialLoginInput) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (changes: ProfileChanges | { uploadId: string | null }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/*
 * The refresh endpoint answers 401 the same way for a stranger and for a
 * member whose cookie went stale, so
 * "we have met before" can only be answered from this device's own memory.
 * The mark outlives signing out on purpose: a logged-out member belongs on the
 * sign-in screen, not in guest mode.
 */
const HAS_ACCOUNT_MARK = "zyrava:has-account";

function rememberDevice() {
  try {
    window.localStorage.setItem(HAS_ACCOUNT_MARK, "1");
  } catch {
    /* storage off costs only the shortcut back to the sign-in screen */
  }
}

function knownDevice(): boolean {
  try {
    return window.localStorage.getItem(HAS_ACCOUNT_MARK) === "1";
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [expired, setExpired] = useState(false);
  const rememberedPersonalEmail = useSyncExternalStore(subscribePersonalWelcome, readPersonalWelcome, () => null);
  const personalExperience = status === "authenticated" && user?.experience === "brown-burgundy";

  const [appearanceEnabled, setAppearanceEnabled] = useState<boolean | null>(null);
  const [showXmasUi, setShowXmasUi] = useState(false);
  const pathname = usePathname();
  const onAuthPage = pathname === "/login" || pathname === "/register";
  const personalThemeEnabled = personalExperience && appearanceEnabled === true;
  // Never trust a stale welcome hint before the server confirms the switch.
  const returningPersonalEmail = appearanceEnabled === true ? rememberedPersonalEmail : null;
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const settings = await apiFetch<{ vimithaThemeEnabled: boolean; showXmasUi: boolean }>("/api/appearance", { auth: false });
        if (!alive) return;
        setShowXmasUi(settings.showXmasUi === true);
        if (typeof settings.vimithaThemeEnabled === "boolean") {
          setAppearanceEnabled(settings.vimithaThemeEnabled);
        }
      } catch { /* Keep the last confirmed state during a transient failure. */ }
      finally { inFlight = false; }
    };
    void load();
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(onVisible, 5000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-christmas-app", showXmasUi && !onAuthPage);
    return () => { root.removeAttribute("data-christmas-app"); };
  }, [onAuthPage, showXmasUi]);

  // Scope tokens to this signed-in account, including portals; never persist them.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (personalThemeEnabled) root.dataset.experience = "brown-burgundy";
    else delete root.dataset.experience;
    return () => { delete root.dataset.experience; };
  }, [personalThemeEnabled]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    let lastReport = 0;
    const controller = new AbortController();
    async function report() {
      const endpoint = "/api/auth/devices/current/activity";
      const context = await apiFetch<{ sessionId: string; needsPublicIp: boolean } | undefined>(endpoint, { method: "POST" });
      if (!active || !context?.needsPublicIp) return;
      // A private proxy address cannot identify this browser's network.
      const response = await fetch("https://api64.ipify.org?format=json", {
        credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
      });
      if (!response.ok) return;
      const { ip } = await response.json();
      if (!active || typeof ip !== "string") return;
      await apiFetch(endpoint, { method: "POST", body: { sessionId: context.sessionId, publicIp: ip } });
      if (active) window.dispatchEvent(new Event("zyrava:device-location"));
    }
    const onVisible = () => {
      if (document.hidden || Date.now() - lastReport < 60_000) return;
      lastReport = Date.now();
      void report().catch(() => { /* Retry when the device next comes online or resumes. */ });
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      active = false;
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [status, user?.id]);

  // Recover a session from the httpOnly refresh cookie on first paint.
  useEffect(() => {
    let alive = true;
    const recover = async () => {
      try {
        const session = await refreshSession();
        if (!alive) return;
        if (session) {
          rememberPersonalWelcome(session.user);
          setUser(session.user);
          setExpired(false);
          setStatus("authenticated");
          return;
        }
      } catch {
        if (!alive) return;
        if (!navigator.onLine) {
          waitForNetwork();
          return;
        }
      }
      setExpired(knownDevice());
      setStatus("anonymous");
    };
    function waitForNetwork() {
      // On a cold offline launch, keep local playback available while the
      // refresh cookie waits for a connection. No account data is restored.
      setStatus("anonymous");
      window.addEventListener("online", recover, { once: true });
    }
    if (navigator.onLine) void recover();
    else waitForNetwork();
    return () => {
      alive = false;
      window.removeEventListener("online", recover);
    };
  }, []);

  useEffect(() => subscribeSessionExpired(() => {
    setUser(null); setStatus("anonymous"); setExpired(true);
  }), []);

  const finishSignIn = useCallback((nextUser: AuthUser) => {
    rememberPersonalWelcome(nextUser);
    setUser(nextUser);
    setStatus("authenticated");
    setExpired(false);
    rememberDevice();
  }, []);

  const login = useCallback(async (input: LoginInput) => finishSignIn(await loginRequest(input)), [finishSignIn]);
  const register = useCallback(async (input: RegisterInput) => finishSignIn(await registerRequest(input)), [finishSignIn]);
  const loginSocial = useCallback(async (input: SocialLoginInput) => finishSignIn(await socialLoginRequest(input)), [finishSignIn]);


  const logout = useCallback(async () => {
    // Leave the private shell immediately; revoking the cookie can happen
    // behind the redirect, so a slow API never makes the button feel dead.
    setUser(null);
    setStatus("anonymous");
    setExpired(true);
    await detachPushDevice().catch(() => undefined);
    await logoutRequest().catch(() => undefined);
  }, []);

  const updateProfile = useCallback(async (changes: ProfileChanges | { uploadId: string | null }) => {
    const path = "uploadId" in changes ? "/api/profile/avatar" : "/api/profile/settings";
    const result = await apiFetch<{ user: AuthUser }>(path, { method: "POST", body: changes });
    setUser(current => current?.id === result.user.id ? result.user : current);
  }, []);

  const value = useMemo(
    () => ({ user, status, expired, personalExperience, personalThemeEnabled, showXmasUi, returningPersonalEmail, login, register, loginSocial, logout, updateProfile }),
    [user, status, expired, personalExperience, personalThemeEnabled, showXmasUi, returningPersonalEmail, login, register, loginSocial, logout, updateProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
