"use client";

import Image from "next/image";
import { LoaderCircle } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { formatSeconds } from "@/lib/lyrics";
import type { Song } from "@/lib/saavn";
import { Waveform } from "./Waveform";

/** Live bars with a CSS fallback when the audio analyser is unavailable. */
export function PlayingWave({ className }: { className: string }) {
  const { playing, visualizerReady, getAnalyser } = useMusicPlayer();
  return <span className={cn("grid place-items-center p-1", className)}>
    {visualizerReady
      ? <Waveform getAnalyser={getAnalyser} active={playing} className="h-full w-full" />
      : <span className="eq"><span /><span /><span /></span>}
  </span>;
}

export type TrackHint = { title: string; artist?: string; image?: string };

export function FeedTrackButton({ song, onPlay, active, playing, artwork, position, loading, disabled, status, showDuration = !!position }: {
  song: Song | TrackHint;
  onPlay: () => void;
  active?: boolean;
  playing?: boolean;
  artwork?: string;
  position?: number;
  loading?: boolean;
  disabled?: boolean;
  status?: string;
  showDuration?: boolean;
}) {
  const recording = "id" in song ? song : null;
  const action = !recording ? "Search for" : active ? (playing ? "Pause" : "Resume") : "Play";
  const title = song.title + (song.artist ? " by " + song.artist : "");
  const duration = recording && recording.duration > 0 ? formatSeconds(recording.duration) : "";
  return (
    <button type="button" onClick={onPlay} disabled={disabled || loading} aria-busy={loading}
      aria-label={`${action} ${title}${status ? ", " + status : ""}`} title={title}
      aria-current={active ? "true" : undefined}
      className={cn("group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-start transition-colors focus-visible:outline-brand sm:px-3 @max-[22rem]:gap-2 @max-[22rem]:px-1",
        !active && "enabled:hover:bg-surface-secondary")}>
      {position && <span aria-hidden className="hidden w-6 shrink-0 text-center text-xs tabular-nums text-muted @min-[28rem]:block">{position}</span>}
      <span className="relative size-12 flex-none overflow-hidden rounded-xl bg-surface-muted sm:size-[52px] @max-[17rem]:size-10">
        <span className="grid h-full place-items-center text-faint-foreground"><Icon name="music" size={16} /></span>
        {artwork && <Image key={artwork} src={artwork} alt="" width={112} height={112}
          sizes="56px" className="absolute inset-0 h-full w-full object-cover"
          onError={event => { event.currentTarget.hidden = true; }} />}
        {recording && !disabled && <span aria-hidden className={cn(
          "absolute inset-0 grid place-items-center bg-black/50 text-white transition-opacity duration-200",
          active || loading ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        )}>
          {loading ? <LoaderCircle className="size-5 animate-spin" /> : active && playing ? (
            <PlayingWave className="h-full w-full" />
          ) : <Icon name="play" size={16} className="fill-current" />}
        </span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("text-sm font-semibold sm:text-[15px]", position ? "line-clamp-2 wrap-anywhere leading-snug @max-[17rem]:line-clamp-3 @max-[17rem]:text-[13px]" : "block truncate",
          active ? "text-brand" : "text-foreground")}>{song.title}</span>
        <span className="mt-0.5 flex min-w-0 items-baseline justify-between gap-1.5 text-xs text-muted sm:text-[13px]">
          <span className="truncate">{song.artist}{!position && recording?.album ? ` · ${recording.album}` : ""}</span>
          {showDuration && duration && <span className="shrink-0 tabular-nums @min-[28rem]:hidden">{duration}</span>}
        </span>
        {status && <span className="block wrap-anywhere text-xs font-medium text-muted">{status}</span>}
      </span>
      {active && <span className="hidden h-6 w-16 shrink-0 @min-[40rem]:block">
        <PlayingWave className="h-full w-full text-brand" />
      </span>}
      {!recording && <Icon name="search" size={17} className="shrink-0 text-brand" />}
      {duration && <span className="hidden flex-none text-xs font-medium tabular-nums text-muted-foreground @min-[28rem]:block sm:text-[13px]">
        {duration}
      </span>}
    </button>
  );
}
