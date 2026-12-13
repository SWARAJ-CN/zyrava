"use client";
import { ImagePreview } from "@/components/ui/ImagePreview";
import { AudioMessagePlayer } from "./AudioMessagePlayer";
import { VideoMessagePlayer } from "./VideoMessagePlayer";
import Image from "next/image";
import type { MediaAttachment } from "@/lib/media";

/** URLs are optimized and signed on the server; transforming them again would invalidate their signatures. */
export function ChatMedia({ attachment, onLoad }: { attachment: MediaAttachment; onLoad?: () => void }) {
  if (attachment.kind === "audio") return <div className="mb-2 w-[min(20rem,62vw)]"><AudioMessagePlayer key={attachment.url} src={attachment.url} name={attachment.name} durationHint={attachment.duration} /></div>;
  if (attachment.kind === "image") return <ImagePreview src={attachment.url} alt={attachment.name} width={attachment.width || 800} height={attachment.height || 600} label={`Open image: ${attachment.name}`} className="mb-2 block h-auto w-[min(20rem,62vw)] overflow-hidden rounded-xl border-0 bg-transparent shadow-none">
    <Image unoptimized loading="eager" src={attachment.url} alt={attachment.name} width={attachment.width || 800} height={attachment.height || 600} sizes="(max-width: 640px) 75vw, 420px" className="max-h-80 w-full object-contain" onLoad={onLoad} />
  </ImagePreview>;
  return <div className="mb-2 w-[min(20rem,62vw)]">
    <VideoMessagePlayer key={attachment.url} src={attachment.url} name={attachment.name || "Chat video"}
      width={attachment.width} height={attachment.height} durationHint={attachment.duration} onLoad={onLoad} />
  </div>;
}
