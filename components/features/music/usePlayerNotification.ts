"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { preferPush } from "@/lib/push-notifications";

/** Optional local shortcut. The browser-owned Media Session has no Like action. */
export function usePlayerNotification() {
  const { current, playing, playPlayback, pausePlayback } = useMusicPlayer();
  const { isLiked, toggleLike } = useLibrary();
  const { user } = useAuth();
  const liked = current && isLiked(current);
  const [worker, setWorker] = useState<ServiceWorker | null>(null);
  const [error, setError] = useState("");
  const version = useRef("");
  const supported = typeof Notification !== "undefined" && "serviceWorker" in navigator &&
    ((Notification as typeof Notification & { maxActions?: number }).maxActions ?? 0) >= 1;

  async function toggle() {
    setError("");
    if (worker) {
      setWorker(null);
      return;
    }
    try {
      // Granting a local music shortcut must not subscribe the user to push.
      if (Notification.permission === "default") preferPush(false);
      if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") {
        setError("Allow notifications in your browser to use the music shortcut.");
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      if (!registration?.active) throw new Error();
      setWorker(registration.active);
    } catch {
      setError("The music shortcut is unavailable. Please try again later.");
    }
  }

  const onAction = useEffectEvent((event: MessageEvent) => {
    const data = event.data;
    if (!worker || !current || data?.type !== "zyrava:player-action" || data.version !== version.current) return;
    switch (data.action) {
      case "like": if (user && !liked) toggleLike(current); break;
      case "unlike": if (user && liked) toggleLike(current); break;
      case "play": playPlayback(); break;
      case "pause": pausePlayback(); break;
      case "dismiss": setWorker(null); break;
      case "failed":
        setWorker(null);
        setError("The browser couldn’t show the music shortcut.");
    }
  });

  useEffect(() => {
    if (!worker) return;
    const onMessage = (event: MessageEvent) => onAction(event);
    const changed = () => setWorker(navigator.serviceWorker.controller);
    const close = () => {
      const active = navigator.serviceWorker.controller ?? worker;
      if (active.state !== "redundant") active.postMessage({ type: "zyrava:player-close" });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    window.addEventListener("pagehide", close);
    return () => {
      close();
      navigator.serviceWorker.removeEventListener("message", onMessage);
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      window.removeEventListener("pagehide", close);
    };
  }, [worker]);

  useEffect(() => {
    if (!worker || !current || worker.state === "redundant") return;
    version.current = crypto.randomUUID();
    worker.postMessage({
      type: "zyrava:player-show", version: version.current, playing,
      title: current.title, artist: current.artist, liked: user ? liked : null,
    });
  }, [worker, current, playing, liked, user]);

  return { enabled: !!worker, supported, toggle, error };
}
