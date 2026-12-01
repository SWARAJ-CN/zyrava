"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { focusMedia, MEDIA_FOCUS_EVENT } from "@/lib/media-focus";

export function StickerSound({ src }: { src: string }) {
  const id = useId();
  const ref = useRef<HTMLAudioElement>(null);
  const [audible, setAudible] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const audio = ref.current;
    const yieldSound = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) audio?.pause();
    };
    window.addEventListener(MEDIA_FOCUS_EVENT, yieldSound);
    return () => {
      window.removeEventListener(MEDIA_FOCUS_EVENT, yieldSound);
      audio?.pause();
    };
  }, [id]);

  async function toggle() {
    const audio = ref.current;
    if (!audio) return;
    if (!audio.paused) { audio.pause(); return; }
    setError(false);
    if (audio.error) audio.load();
    try { await audio.play(); }
    catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(true);
    }
  }

  const label = error ? "Retry sticker sound" : audible ? "Mute sticker" : "Unmute sticker";
  return <>
    <audio ref={ref} src={src} preload="none" onPlay={() => { focusMedia(id); setAudible(true); }}
      onPause={() => setAudible(false)} onEnded={() => setAudible(false)}
      onError={() => { setAudible(false); setError(true); }} />
    <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-full"
      aria-label={label} title={label} onClick={() => void toggle()}>
      <span className="grid size-7 place-items-center rounded-full bg-black/75 text-white">
        {audible ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
      </span>
    </button>
  </>;
}
