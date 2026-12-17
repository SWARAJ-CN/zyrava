"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MusicArea } from "@/lib/regional-catalogues";

const MIX_KEY = "zyrava:mix-mode";
type Mix =
  | { mode: "choose" | "requesting" | "restoring" | "locating" }
  | { mode: "worldwide"; notice?: string }
  | { mode: "regional"; area: MusicArea };

function initialMix(): Mix {
  if (typeof window === "undefined" || !window.isSecureContext || !navigator.geolocation) {
    return { mode: "worldwide" };
  }
  try {
    const saved = window.sessionStorage.getItem(MIX_KEY);
    if (saved === "worldwide") return { mode: "worldwide" };
    if (saved === "regional") return { mode: "restoring" };
  } catch { /* Ask for this visit if storage is unavailable. */ }
  return { mode: "choose" };
}

// Remember only the choice for this tab. Never persist coordinates or a region.
function rememberMix(mode: "worldwide" | "regional") {
  try { window.sessionStorage.setItem(MIX_KEY, mode); } catch { /* In memory only. */ }
}

export function useRegionalFeed(restoreEnabled: boolean) {
  const [mix, setMix] = useState(initialMix);
  const generation = useRef(0);
  const cancelLookup = useCallback(() => { generation.current++; }, []);
  useEffect(() => cancelLookup, [cancelLookup]);

  const showWorldwide = useCallback((notice?: string) => {
    cancelLookup();
    rememberMix("worldwide");
    setMix({ mode: "worldwide", notice });
  }, [cancelLookup]);

  const locate = useCallback(async () => {
    const version = ++generation.current;
    if (!window.isSecureContext || !navigator.geolocation) {
      showWorldwide("Location is unavailable in this browser. Showing the worldwide mix.");
      return;
    }
    try {
      const { coords } = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false, maximumAge: 0, timeout: 10000,
        });
      });
      if (version !== generation.current) return;
      const { locateMusicArea } = await import("@/lib/locate-music-area");
      const area = await locateMusicArea(coords.latitude, coords.longitude);
      if (version !== generation.current) return;
      if (!area) {
        showWorldwide("We couldn’t match your location to a region. Showing the worldwide mix.");
        return;
      }
      rememberMix("regional");
      setMix({ mode: "regional", area });
    } catch (error) {
      if (version !== generation.current) return;
      showWorldwide((error as GeolocationPositionError)?.code === 1
        ? "Showing the worldwide mix. Allow location in your browser settings to hear regional tracks."
        : "We couldn’t get your location. Showing the worldwide mix.");
    }
  }, [showWorldwide]);

  const restoring = mix.mode === "restoring";
  useEffect(() => {
    if (!restoring || !restoreEnabled) return;
    // Restore only with an existing grant, never a fresh browser prompt.
    const version = generation.current;
    async function restore() {
      let permission;
      try { permission = await navigator.permissions?.query({ name: "geolocation" }); }
      catch { /* This browser cannot verify the previous grant. */ }
      if (version !== generation.current) return;
      if (permission?.state === "granted") void locate();
      else showWorldwide();
    }
    void restore();
    return cancelLookup;
  }, [restoring, restoreEnabled, cancelLookup, locate, showWorldwide]);

  function turnOff() {
    cancelLookup();
    setMix({ mode: "worldwide" });
  }

  const choosing = mix.mode === "choose" || mix.mode === "requesting";
  const locating = restoring || mix.mode === "requesting" || mix.mode === "locating";
  function toggle() {
    if (mix.mode === "regional" || locating) {
      showWorldwide();
      return;
    }
    setMix({ mode: choosing ? "requesting" : "locating" });
    void locate();
  }

  return {
    area: mix.mode === "regional" ? mix.area : null,
    notice: mix.mode === "worldwide" ? mix.notice : "",
    choosing, locating, waiting: choosing || restoring,
    toggle, turnOff, showWorldwide,
  };
}
