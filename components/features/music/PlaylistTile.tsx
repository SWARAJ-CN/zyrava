"use client";

import { ListMusic } from "lucide-react";
import { CardContent } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import type { PlaylistSummary } from "@/lib/saavn";
import { FeedActions, FeedCard, feedArtwork, feedGrid } from "./FeedCard";
import { PlaylistCover, PlaylistMeta } from "./PlaylistCover";
import { PlaylistActions, SavePlaylistButton, SharePlaylistButton } from "./PlaylistActions";

interface PlaylistTileProps {
  playlist: PlaylistSummary;
  onOpen: (playlist: PlaylistSummary) => void;
  compact?: boolean;
}

export function PlaylistResults({ playlists, onOpen, preview = false }: {
  playlists: PlaylistSummary[] | null;
  onOpen: PlaylistTileProps["onOpen"];
  preview?: boolean;
}) {
  return <FeedCard aria-label={playlists ? "Playlist results" : "Loading playlists"} aria-busy={!playlists}>
    <CardContent className={cn(feedGrid, preview
      ? "scrollbar-none snap-x scroll-px-5 grid-flow-col auto-cols-[max(9rem,calc((100%-5rem)/6))] overflow-x-auto overscroll-x-contain sm:scroll-px-4"
      : "grid-cols-2 @max-[20rem]:px-3 @min-[32rem]:grid-cols-3 @min-[45rem]:grid-cols-4 @min-[56rem]:grid-cols-5 @min-[70rem]:grid-cols-6")}>
      {playlists ? playlists.map(playlist => (
        <PlaylistTile key={playlist.id} playlist={playlist} onOpen={onOpen} compact={preview} />
      )) : Array.from({ length: preview ? 6 : 12 }, (_, index) => (
        <div key={index} aria-hidden className="flex min-w-0 flex-col gap-2.5">
          <Skeleton className="aspect-square w-full rounded-lg" />
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <div className="h-11 border-t border-separator md:h-10" />
        </div>
      ))}
    </CardContent>
  </FeedCard>;
}

function PlaylistTile({ playlist, onOpen, compact }: PlaylistTileProps) {
  const { title, image, imageFallback } = playlist;
  return (
    <article className="@container flex min-w-0 snap-start flex-col gap-2.5">
      <button type="button" onClick={() => onOpen(playlist)} aria-label={`Open playlist ${title}`} title={title}
        className="group flex w-full min-w-0 flex-col items-stretch gap-2.5 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
        <span className={feedArtwork}>
          <PlaylistCover images={[image]} fallbackImage={imageFallback}
            sizes={compact ? "(max-width: 1024px) 144px, 16vw" : "(max-width: 640px) 45vw, 230px"}
            className="size-full" />
          <span aria-hidden className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
            <ListMusic className="size-5" />
          </span>
        </span>
        <span className="min-w-0 pb-1">
          <span className="line-clamp-2 wrap-anywhere text-xs font-semibold text-foreground @min-[9rem]:text-sm">{title}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted @min-[9rem]:text-xs"><PlaylistMeta playlist={playlist} /></span>
        </span>
      </button>
      <FeedActions title={title} className="mt-auto grid-cols-2 border-t border-separator">
        <SavePlaylistButton playlist={playlist} compact />
        <SharePlaylistButton playlist={playlist} compact />
      </FeedActions>
    </article>
  );
}

export function PlaylistRow({ playlist, onOpen, compact = false }: PlaylistTileProps) {
  return <div className={cn("flex min-w-0 items-center rounded-xl pe-1",
    compact ? "bg-surface-secondary/60 @min-[42rem]:bg-transparent" : "border border-separator bg-surface")}>
    <button type="button" aria-label={`Open playlist ${playlist.title}`} title={playlist.title}
      onClick={() => onOpen(playlist)}
      className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-start transition-colors hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-offset-[-2px]">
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
