"use client";

import { useEffect, useRef, useState } from "react";
import type { MusicArea } from "@/lib/regional-catalogues";

export function useRegionalFeed() {
  const [area, setArea] = useState<MusicArea | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);

  function turnOff() {
    generation.current++;
    setArea(null);
    setLocating(false);
    setNotice("");
  }
  function toggle() {
    if (area || locating) { turnOff(); return; }
    if (!navigator.geolocation || !window.isSecureContext) {
      setNotice("Location is unavailable here. Open Zyrava over HTTPS to use regional tracks.");
      return;
    }
    const version = ++generation.current;
    setNotice("");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (version !== generation.current) return;
      try {
        const { locateMusicArea } = await import("@/lib/locate-music-area");
        const found = await locateMusicArea(coords.latitude, coords.longitude);
        if (version !== generation.current) return;
        if (found) setArea(found);
        else setNotice("No music region was found for this location.");
      } catch {
        if (version === generation.current) setNotice("Could not look up your region. Tap the pin to retry.");
      } finally {
        if (version === generation.current) setLocating(false);
      }
    }, error => {
      if (version !== generation.current) return;
      setLocating(false);
      setNotice(error.code === 1 ? "Allow location in your browser settings to use regional tracks."
        : "Could not get your location. Tap the pin to retry.");
    }, { enableHighAccuracy: false, maximumAge: 0, timeout: 10000 });
  }
  return { area, locating, notice, toggle, turnOff };
}
