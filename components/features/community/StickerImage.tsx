"use client";

import { useState } from "react";
import Image from "next/image";
import { RefreshCw, Volume2 } from "lucide-react";
import { Skeleton } from "@/components/ui/Feedback";
import type { ChatSticker } from "@/lib/chat-stickers";

export function StickerImage({ sticker, onPick, disabled, onMediaLoad }: {
  sticker: ChatSticker;
  onPick?: (sticker: ChatSticker) => void;
  disabled?: boolean;
  onMediaLoad?: () => void;
}) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const size = onPick ? 64 : 192;
  const label = `${sticker.label} sticker`;
  const box = onPick ? "relative mx-auto size-16 rounded-xl" : "relative aspect-square w-full rounded-xl";

  if (state === "error") {
    return <button type="button" className={`${box} grid place-items-center bg-surface-secondary text-muted`}
      aria-label={`Retry loading ${label}`} title={`Retry loading ${label}`} onClick={() => setState("loading")}>
      <span className="grid justify-items-center gap-1 text-xs"><RefreshCw aria-hidden className="size-4" />Retry</span>
    </button>;
  }

  const artwork = <>
    {state === "loading" && <Skeleton aria-hidden className="absolute inset-1 rounded-xl motion-reduce:animate-none motion-reduce:after:animate-none" />}
    <Image unoptimized src={sticker.image} alt={onPick ? "" : sticker.label} width={size} height={size}
      className={`size-full rounded-xl object-contain motion-safe:transition-opacity ${state === "ready" ? "opacity-100" : "opacity-0"}`}
      onLoad={() => { setState("ready"); onMediaLoad?.(); }} onError={() => setState("error")} />
  </>;

  if (!onPick) return <div className={box} aria-busy={state === "loading"}>{artwork}</div>;
  const action = `Send ${label}${sticker.audio ? " with sound" : ""}`;
  return <button type="button" aria-label={action} title={action} disabled={disabled || state !== "ready"}
    aria-busy={state === "loading"} onClick={() => onPick(sticker)}
    className={`${box} self-center enabled:hover:bg-surface-secondary focus-visible:outline-accent ${disabled ? "opacity-40" : ""}`}>
    {artwork}
    {sticker.audio && state === "ready" && (
      <span className="absolute bottom-0 right-0 grid size-5 place-items-center rounded-full bg-black/75 text-white">
        <Volume2 aria-hidden className="size-3" />
      </span>
    )}
  </button>;
}
