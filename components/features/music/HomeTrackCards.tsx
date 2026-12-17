"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Ellipsis, LoaderCircle } from "lucide-react";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Feedback";
import { CardContent } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { formatSeconds } from "@/lib/lyrics";
import type { Song } from "@/lib/saavn";
import { FeedActions, feedArtwork, feedGrid } from "./FeedCard";
import { ShareSongButton } from "./ShareSongButton";
import { SaveToDevice } from "./SongRows";
import { FeedTrackButton, PlayingWave } from "./FeedTrackButton";

export type ViewMode = "small" | "large" | "list";

export const GRID_COLS: Record<Exclude<ViewMode, "list">, string> = {
  small: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
  large: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4",
};

const IMAGE_SIZES: Record<Exclude<ViewMode, "list">, string> = {
  small: "(min-width:1024px) 13vw, (min-width:640px) 22vw, 30vw",
  large: "(min-width:1280px) 24vw, (min-width:640px) 30vw, 50vw",
};

export function HomeTrackSkeleton({ view }: { view: ViewMode }) {
  return (
    <CardContent
      className={view === "list" ? "flex flex-col gap-1.5 p-3 sm:p-4" : cn(feedGrid, GRID_COLS[view])}
    >
      {Array.from({ length: view === "large" ? 6 : 12 }).map((_, tileIndex) =>
        view === "list" ? (
          <Skeleton key={tileIndex} className="h-16 rounded-xl" />
        ) : (
          <div key={tileIndex} className="flex flex-col gap-2.5">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        )
      )}
    </CardContent>
  );
}

export function TrackActions({ song, className, compact, resolveSong }: {
  song: Song;
  className: string;
  compact?: boolean;
  resolveSong?: (signal: AbortSignal) => Promise<Song | null>;
}) {
  const [menu, setMenu] = useState<Song | null>(null);
  const [busy, setBusy] = useState<"like" | "more" | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const { isLiked, toggleLike, openPicker } = useLibrary();
  const liked = isLiked(song);
  const buttonClass = "grid place-items-center rounded-full text-muted hover:bg-surface-secondary hover:text-foreground";

  async function act(action: "like" | "more") {
    if (pending.current) return;
    const apply = action === "like" ? toggleLike : setMenu;
    if (!resolveSong) return apply(song);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(action);
    try {
      const recording = await resolveSong(controller.signal);
      if (!controller.signal.aborted && recording) apply(recording);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  return (
    <FeedActions title={song.title} className={className}>
      <button type="button" onClick={() => void act("like")} aria-pressed={liked} aria-busy={busy === "like"}
        aria-label={liked ? `Remove ${song.title} from Liked songs` : `Like ${song.title}`}
        title={liked ? "Liked" : "Like this song"} className={buttonClass}>
        {busy === "like" ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> :
          <Icon name="heart" className={cn("size-4", liked && "fill-danger text-danger")} />}
      </button>
      <button type="button" aria-label={`More actions for ${song.title}`} aria-haspopup="dialog"
        aria-busy={busy === "more"} aria-expanded={!!menu} onClick={() => void act("more")} className={cn(buttonClass, !compact && "md:hidden")}>
        {busy === "more" ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Ellipsis aria-hidden className="size-5" />}
      </button>
      {!compact && <div className="hidden md:contents [&>button]:h-10 [&>button]:w-full">
        <button type="button" onClick={() => openPicker(song)} aria-label={`Add ${song.title} to a playlist`}
        title="Add to playlist" className={buttonClass}>
          <Icon name="plus" className="size-4" />
        </button>
        <ShareSongButton song={song} />
        <SaveToDevice song={song} />
      </div>}
      {menu && <Modal open onClose={() => setMenu(null)} size="sm" title={menu.title} description={menu.artist}>
        <div className="grid gap-2">
          <button type="button" onClick={() => { setMenu(null); openPicker(menu); }}
            className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-semibold hover:bg-surface-secondary">
            <Icon name="plus" className="size-5" />Add to playlist
          </button>
          <ShareSongButton song={menu} showLabel />
          <SaveToDevice song={menu} showLabel />
        </div>
      </Modal>}
    </FeedActions>
  );
}

export function HomeTrackCards({ songs, activeId, onPlay, view = "list", fallbackArtwork }: {
  songs: Song[];
  activeId: string | null;
  onPlay: (index: number) => void;
  view?: ViewMode;
  fallbackArtwork?: string;
}) {
  const { playing } = useMusicPlayer();

  return (
    <CardContent
      className={cn(
        view === "list" ? "flex flex-col gap-1 p-2 sm:p-3" : cn(feedGrid, GRID_COLS[view])
      )}
    >
      {songs.map((song, songIndex) => {
        const active = song.id === activeId;
        const action = active ? (playing ? "Pause" : "Resume") : "Play";
        if (view === "list") {
          const artwork = song.image || song.imageLarge || fallbackArtwork;
          return (
            <div key={song.id} className="@container">
              <div className={cn("home-song-row grid items-center rounded-lg max-md:grid-cols-[minmax(0,1fr)_auto] @min-[28rem]:grid-cols-[minmax(0,1fr)_auto]", active && "bg-accent-soft")}>
                <FeedTrackButton song={song} active={active} playing={playing} artwork={artwork} onPlay={() => onPlay(songIndex)} />
                <TrackActions song={song} className="me-1 grid-cols-[repeat(2,2.75rem)] justify-self-end md:grid-cols-[repeat(4,2.25rem)]" />
              </div>
            </div>
          );
        }

        const cover = view === "large" ? 500 : 300;
        const src = song.imageLarge || song.image || fallbackArtwork;
        return (
          <div key={song.id} className="@container group relative flex min-w-0 flex-col gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onPlay(songIndex)}
              aria-label={`${action} ${song.title} by ${song.artist}`}
              className={cn(feedArtwork, "h-auto p-0")}
            >
              {src ? (
                <Image
                  src={src}
                  alt=""
                  width={cover}
                  height={cover}
                  sizes={IMAGE_SIZES[view]}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <Icon name="music" className="size-7 text-faint-foreground" />
              )}
              <span
                className={cn(
                  "absolute inset-0 grid place-items-center bg-black/45 transition-opacity duration-200",
                  active ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
              >
                {active && playing ? (
                  <PlayingWave className="h-2/3 w-2/3 text-white" />
                ) : (
                  <Icon name="play" size={view === "large" ? 22 : 18} className="fill-white text-white" />
                )}
              </span>
              {view === "large" ? (
                <span className="pointer-events-none absolute end-1.5 top-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                  {formatSeconds(song.duration)}
                </span>
              ) : null}
            </Button>
            <div className="min-w-0 pb-1">
              <p
                className={cn(
                  "truncate text-sm font-semibold",
                  active ? "text-brand" : "text-foreground",
                  view === "small" && "text-xs sm:text-sm"
                )}
              >
                {song.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted" title={song.artist}>
                {song.artist}
              </p>
            </div>
            <TrackActions song={song} className="mt-auto grid-cols-2 border-t border-separator md:@min-[10rem]:grid-cols-4" />
          </div>
        );
      })}
    </CardContent>
  );
}
