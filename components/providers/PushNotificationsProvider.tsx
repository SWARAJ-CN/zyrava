"use client";

import { userMessage } from "@/lib/user-error";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./AuthProvider";
import { detachPushDevice, preferPush, pushDisabled, supportsPush, syncDevice } from "@/lib/push-notifications";

type PushState = "off" | "on" | "blocked" | "unsupported";
const Context = createContext<{ state: PushState; busy: boolean; error: string; toggle: () => Promise<void> } | null>(null);
export function usePushNotifications() {
  const value = useContext(Context);
  if (!value) throw new Error("Push notifications require the app provider.");
  return value;
}

export function PushNotificationsProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const userId = user?.id;
  const [state, setState] = useState<PushState>("off");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const working = useRef(false);

  useEffect(() => {
    const version = ++generation.current;
    const current = () => version === generation.current;
    let syncing = false;
    const refresh = async () => {
      if (status === "loading" || syncing || working.current || document.hidden) return;
      if (!supportsPush()) { setState("unsupported"); return; }
      if (Notification.permission === "denied") { setState("blocked"); return; }
      if (Notification.permission !== "granted" || pushDisabled()) { setState("off"); return; }
      syncing = true;
      try {
        const enabled = await syncDevice(userId, current);
        if (current() && !working.current) setState(enabled ? "on" : "off");
      } catch { /* An offline device retries when online, visible or on the next heartbeat. */ }
      finally { syncing = false; }
    };
    const timer = window.setInterval(() => void refresh(), 60_000);
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      generation.current = version + 1;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [userId, status]);

  async function toggle() {
    if (status === "loading" || working.current || !supportsPush()) return;
    const version = generation.current;
    const current = () => version === generation.current;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (state === "on") {
        preferPush(false);
        setState("off");
        await detachPushDevice();
      } else {
        // Request permission directly in the tap handler (including on iOS).
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "blocked" : "off");
          return;
        }
        preferPush(true);
        if (await syncDevice(userId, current, true) && current()) setState("on");
      }
    } catch (cause) {
      setError(userMessage(cause, "Could not update notifications. Try again."));
    } finally { working.current = false; setBusy(false); }
  }

  return <Context.Provider value={{ state, busy, error, toggle }}>{children}</Context.Provider>;
}
