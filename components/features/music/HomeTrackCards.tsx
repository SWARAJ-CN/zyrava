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
import { FeedTrackButton, PlayingWave, type TrackHint } from "./FeedTrackButton";

export type ViewMode = "small" | "large" | "list";

export const GRID_COLS: Record<Exclude<ViewMode, "list">, string> = {
  // The results card can share the panel with playlist suggestions.
  small: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 @max-[48rem]/results:grid-cols-4 @max-[34rem]/results:grid-cols-3",
  large: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 @max-[56rem]/results:grid-cols-3 @max-[36rem]/results:grid-cols-2",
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

export function TrackActions({ song, className, compact, resolveSong, row }: {
  song: Song;
  className: string;
  compact?: boolean;
  row?: boolean;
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
        aria-busy={busy === "more"} aria-expanded={!!menu} onClick={() => void act("more")}
        className={cn(buttonClass, !compact && (row ? "md:@min-[28rem]:hidden" : "md:@min-[10rem]:hidden"))}>
        {busy === "more" ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Ellipsis aria-hidden className="size-5" />}
      </button>
      {!compact && <div className={cn("hidden [&>button]:h-10 [&>button]:w-full", row ? "md:@min-[28rem]:contents" : "md:@min-[10rem]:contents")}>
        <button type="button" onClick={() => openPicker(song)} aria-label={`Add ${song.title} to a playlist`}
        title="Add to playlist" className={buttonClass}>
          <Icon name="plus" className="size-4" />
        </button>
        <ShareSongButton song={song} />
        <SaveToDevice song={song} />
      </div>}
      {menu && <Modal open onClose={() => setMenu(null)} size="sm"
        title={<span className="block truncate pe-7" title={menu.title}>{menu.title}</span>}
        description={menu.artist && <span className="block truncate" title={menu.artist}>{menu.artist}</span>}>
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
  return <FeedTrackCards activeId={activeId} view={view} fallbackArtwork={fallbackArtwork}
    tracks={songs.map((song, index) => ({ track: song, onSelect: () => onPlay(index) }))} />;
}

type TrackEntry = { track: Song | TrackHint; onSelect: () => void };

/** A screenshot can interleave playable songs with titles still needing a search.
 * Keep those titles in display order without adding them to a playback queue. */
export function FeedTrackCards({ tracks, activeId, view = "list", fallbackArtwork, numbered }: {
  tracks: TrackEntry[];
  activeId: string | null;
  view?: ViewMode;
  fallbackArtwork?: string;
  numbered?: boolean;
}) {
  const { playing } = useMusicPlayer();

  return (
    <ol className={view === "list" ? "flex min-w-0 flex-col gap-1 p-2 sm:p-3" : cn(feedGrid, GRID_COLS[view])}>
      {tracks.map(({ track, onSelect }, index) => {
        const song = "id" in track ? track : null;
        const key = numbered ? index : song?.id ?? index;
        const active = song?.id === activeId;
        const action = !song ? "Search for" : active ? (playing ? "Pause" : "Resume") : "Play";
        if (view === "list") {
          const artwork = track.image || song?.imageLarge || fallbackArtwork;
          return (
            <li key={key} className="@container">
              <div className={cn("home-song-row grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-lg", active && "bg-accent-soft")}>
                <FeedTrackButton song={track} active={active} playing={playing} artwork={artwork} onPlay={onSelect}
                  position={numbered ? index + 1 : undefined} status={song ? undefined : "No verified recording"} />
                {song && <TrackActions song={song} row
                  className="me-1 grid-cols-[repeat(2,2.75rem)] justify-self-end @max-[19rem]:grid-cols-[repeat(2,2.25rem)] md:@min-[28rem]:grid-cols-[repeat(4,2.25rem)]" />}
              </div>
            </li>
          );
        }

        const cover = view === "large" ? 500 : 300;
        const src = song?.imageLarge || track.image || fallbackArtwork;
        return (
          <li key={key} className="@container group relative flex min-w-0 flex-col gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={onSelect}
              aria-label={`${action} ${track.title}${track.artist ? " by " + track.artist : ""}`}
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
                  <Icon name={song ? "play" : "search"} size={view === "large" ? 22 : 18} className={cn("text-white", song && "fill-white")} />
                )}
              </span>
              {song && view === "large" ? (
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
                {track.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted" title={track.artist}>
                {track.artist}
              </p>
              {!song && <p className="mt-1 text-xs text-muted">No verified recording</p>}
            </div>
            {song ? <TrackActions song={song} className="mt-auto grid-cols-2 border-t border-separator md:@min-[10rem]:grid-cols-4" />
              : <button type="button" onClick={onSelect} className="mt-auto min-h-11 border-t border-separator text-xs font-semibold text-brand">
                Find song
              </button>}
          </li>
        );
      })}
    </ol>
  );
}
