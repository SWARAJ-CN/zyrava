"use client";

import Image from "next/image";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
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
import { ShareSongButton } from "./ShareSongButton";
import { SaveToDevice } from "./SongRows";
import { Waveform } from "./Waveform";

export type ViewMode = "small" | "large" | "list";

export const GRID_COLS: Record<Exclude<ViewMode, "list">, string> = {
  small: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
  large: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4",
};

const IMAGE_SIZES: Record<ViewMode, string> = {
  small: "(min-width:1024px) 13vw, (min-width:640px) 22vw, 30vw",
  large: "(min-width:1280px) 24vw, (min-width:640px) 30vw, 50vw",
  list: "56px",
};

export function HomeTrackSkeleton({ view }: { view: ViewMode }) {
  return (
    <CardContent
      className={cn("p-3 sm:p-4", view === "list" ? "flex flex-col gap-1.5" : cn("grid gap-3 sm:gap-4", GRID_COLS[view]))}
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

function TrackActions({ song, className }: { song: Song; className: string }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { isLiked, toggleLike, openPicker } = useLibrary();
  const liked = isLiked(song);
  const buttonClass = "grid place-items-center rounded-full text-muted hover:bg-surface-secondary hover:text-foreground";

  return (
    <div role="group" aria-label={`Actions for ${song.title}`}
      className={cn("grid items-center justify-items-center [&>button]:h-11 md:[&>button]:h-10 [&>button]:w-full", className)}>
      <button type="button" onClick={() => toggleLike(song)} aria-pressed={liked}
        aria-label={liked ? `Remove ${song.title} from Liked songs` : `Like ${song.title}`}
        title={liked ? "Liked" : "Like this song"} className={buttonClass}>
        <Icon name="heart" className={cn("size-4", liked && "fill-danger text-danger")} />
      </button>
      <button type="button" aria-label={`More actions for ${song.title}`} aria-haspopup="dialog"
        aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className={cn(buttonClass, "md:hidden")}>
        <Ellipsis aria-hidden className="size-5" />
      </button>
      <div className="hidden md:contents [&>button]:h-10 [&>button]:w-full">
        <button type="button" onClick={() => openPicker(song)} aria-label={`Add ${song.title} to a playlist`}
        title="Add to playlist" className={buttonClass}>
          <Icon name="plus" className="size-4" />
        </button>
        <ShareSongButton song={song} />
        <SaveToDevice song={song} />
      </div>
      {moreOpen && <Modal open onClose={() => setMoreOpen(false)} size="sm" title={song.title} description={song.artist}>
        <div className="grid gap-2">
          <button type="button" onClick={() => { setMoreOpen(false); openPicker(song); }}
            className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-semibold hover:bg-surface-secondary">
            <Icon name="plus" className="size-5" />Add to playlist
          </button>
          <ShareSongButton song={song} showLabel />
          <SaveToDevice song={song} showLabel />
        </div>
      </Modal>}
    </div>
  );
}

export function HomeTrackCards({ songs, activeId, onPlay, view = "list", fallbackArtwork }: {
  songs: Song[];
  activeId: string | null;
  onPlay: (index: number) => void;
  view?: ViewMode;
  fallbackArtwork?: string;
}) {
  const { playing, visualizerReady, getAnalyser } = useMusicPlayer();

  /** Live bars with a CSS mimic fallback where CORS blocks the analyser. */
  const renderWave = (className: string, tone: string) => (
    <span className={cn("grid place-items-center p-1", className)}>
      {visualizerReady ? (
        <Waveform
          getAnalyser={getAnalyser}
          active={playing}
          className={cn("h-full w-full", tone)}
        />
      ) : (
        <span className={cn("eq", tone)}>
          <span />
          <span />
          <span />
        </span>
      )}
    </span>
  );

  return (
    <CardContent
      className={cn(
        view === "list" ? "flex flex-col gap-1 p-2 sm:p-3" : cn("grid p-3 sm:p-4", GRID_COLS[view], "gap-3 sm:gap-4")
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
                <button
                  type="button"
                  onClick={() => onPlay(songIndex)}
                  aria-label={`${action} ${song.title} by ${song.artist}`}
                  className="group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-start transition-colors hover:bg-surface-secondary sm:px-3"
                >
                  <span className="relative size-12 flex-none overflow-hidden rounded-xl bg-surface-muted sm:size-[52px]">
                    <span className="grid h-full place-items-center text-faint-foreground">
                      <Icon name="music" size={16} />
                    </span>
                    {artwork && <Image key={artwork} src={artwork} alt="" width={112} height={112}
                      sizes={IMAGE_SIZES.list} className="absolute inset-0 h-full w-full object-cover"
                      onError={event => { event.currentTarget.hidden = true; }} />}
                    <span
                      className={cn(
                        "absolute inset-0 grid place-items-center bg-black/50 transition-opacity duration-200",
                        active ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                      )}
                    >
                      {active && playing ? (
                        renderWave("h-full w-full", "text-white")
                      ) : (
                        <Icon name="play" size={16} className="fill-white text-white" />
                      )}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-sm font-semibold sm:text-[15px]",
                        active ? "text-brand" : "text-foreground"
                      )}
                    >
                      {song.title}
                    </span>
                    <span className="block truncate text-xs text-muted sm:text-[13px]">
                      {song.artist}
                      {song.album ? ` · ${song.album}` : ""}
                    </span>
                  </span>
                  {active ? (
                    <span className="hidden h-6 w-16 shrink-0 @min-[40rem]:block">
                      {renderWave("h-full w-full", "text-brand")}
                    </span>
                  ) : null}
                  <span className="hidden flex-none text-xs font-medium tabular-nums text-muted-foreground @min-[28rem]:block sm:text-[13px]">
                    {formatSeconds(song.duration)}
                  </span>
                </button>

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
              className="snow-card relative aspect-square h-auto w-full overflow-hidden rounded-lg p-0 shadow-field transition-transform duration-300 hover:scale-[1.02]"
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
                  renderWave("h-2/3 w-2/3", "text-white")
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
