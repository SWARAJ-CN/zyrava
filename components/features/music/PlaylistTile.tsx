"use client";

import { cn } from "@/lib/cn";
import type { PlaylistSummary } from "@/lib/saavn";
import { PlaylistCover, PlaylistMeta } from "./PlaylistCover";
import { PlaylistActions } from "./PlaylistActions";

interface PlaylistTileProps {
  playlist: PlaylistSummary;
  onOpen: (playlist: PlaylistSummary) => void;
  compact?: boolean;
}

export function PlaylistTile({ playlist, onOpen, compact = false }: PlaylistTileProps) {
  const { title, image, imageFallback } = playlist;
  return (
    <article className={cn("flex min-w-0 flex-col gap-2.5", compact && "w-36 flex-none")}>
      <button type="button" onClick={() => onOpen(playlist)} aria-label={`Open playlist ${title}`} title={title}
        className="group flex w-full min-w-0 flex-col items-stretch rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
        <span className="snow-card block overflow-hidden rounded-xl">
          <PlaylistCover images={[image]} fallbackImage={imageFallback}
            sizes={compact ? "144px" : "(max-width: 640px) 45vw, 230px"}
            className="aspect-square w-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.035]" />
        </span>
        <span className="mt-2.5 line-clamp-2 wrap-anywhere text-sm font-semibold leading-snug text-foreground group-hover:text-brand">{title}</span>
        <span className="mt-1 truncate text-xs text-muted"><PlaylistMeta playlist={playlist} /></span>
      </button>
      <div className="mt-auto"><PlaylistActions playlist={playlist} /></div>
    </article>
  );
}

export function PlaylistRow({ playlist, onOpen, compact = false }: PlaylistTileProps) {
  return <div className={cn("flex min-w-0 items-center rounded-xl pe-1",
    compact ? "bg-surface-secondary/60 @min-[42rem]:bg-transparent" : "border border-separator bg-surface")}>
    <button type="button" aria-label={`Open playlist ${playlist.title}`} title={playlist.title}
      onClick={() => onOpen(playlist)}
      className="flex min-h-[60px] min-w-0 flex-1 items-center gap-2 rounded-xl p-2 text-start transition-colors hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-offset-[-2px]">
      <PlaylistCover images={[playlist.image]} fallbackImage={playlist.imageFallback}
        sizes={compact ? "44px" : "56px"} className={compact ? "size-11 rounded-lg" : "size-14 rounded-lg"} />
      <span className="min-w-0 flex-1">
        <span className={cn("text-sm font-semibold", compact ? "block truncate leading-5" : "line-clamp-2 wrap-anywhere leading-[18px]")}>{playlist.title}</span>
        <span className="block truncate text-xs leading-5 text-muted"><PlaylistMeta playlist={playlist} /></span>
      </span>
    </button>
    <PlaylistActions playlist={playlist} compact />
  </div>;
}
