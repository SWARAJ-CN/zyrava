"use client";

import Image from "next/image";
import { useRef } from "react";
import { useMediaQuery } from "@heroui/react";
import { useExitAnimation } from "@react-aria/utils";
import { ShareSongButton } from "@/components/features/music/ShareSongButton";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icons";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { NowPlayingTabs, useNowPlayingTab } from "@/components/features/music/NowPlayingTabs";
import { BeatGlow, songHueSeed } from "@/components/features/music/BeatGlow";
import { PlaylistPosition } from "./PlaylistPosition";
import { playlistRow } from "@/lib/playlist-playback";

/**
 * The Spotify-style "Now playing" preview — a fixed glass card docked to the
 * right edge on wide screens, above the player bar. Big artwork, the full
 * song card and quick playback, mirroring the desktop client's side panel.
 */
export function NowPlayingPanel() {
  // Leaving the desktop layout can cancel a running exit transition.
  const desktop = useMediaQuery("(min-width: 80rem)", { initializeWithValue: false });
  return desktop ? <DesktopNowPlayingPanel /> : null;
}

function DesktopNowPlayingPanel() {
  const {
    queue,
    index,
    current,
    playing,
    queueLabel,
    queuePlaylist,
    nowPlayingOpen,
    setNowPlayingOpen,
    togglePlay,
    progress,
    duration,
    getAnalyser,
  } = useMusicPlayer();

  const [tab, chooseTab] = useNowPlayingTab();
  const panel = useRef<HTMLElement>(null);
  const exiting = useExitAnimation(panel, nowPlayingOpen && !!current);

  if (!current || (!nowPlayingOpen && !exiting)) return null;

  return (
    <aside
      ref={panel}
      inert={exiting}
      aria-label="Now playing"
      className="now-playing-panel fixed end-0 top-[calc(env(safe-area-inset-top,0px)+var(--home-top-gap))] bottom-[var(--player-bar-height,0px)] z-30 flex w-[var(--now-playing-width)] flex-none flex-col overflow-x-hidden overflow-y-auto rounded-t-xl border border-separator bg-surface-secondary/85 shadow-pop backdrop-blur-xl"
    >
      {/* Beat-driven RGB lights behind the card's surface. */}
      <BeatGlow getAnalyser={getAnalyser} playing={playing} hueSeed={songHueSeed(current.id)} />
      {/* Header — Spotify's light top row */}
      <div className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 pb-3 pt-4">
        <p className="truncate text-sm font-bold text-foreground">{queueLabel || "Now playing"}</p>
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          aria-label="Close now playing panel"
          title="Hide panel"
          className="grid size-8 flex-none place-items-center rounded-full text-muted transition-colors hover:bg-surface-secondary hover:text-foreground"
        >
          <Icon name="x" className="size-4" />
        </button>
      </div>

      {/* Artwork card with the play overlay */}
      <div className="relative z-10 shrink-0 px-5">
        <div className="group relative aspect-square w-full overflow-hidden rounded-lg border border-separator bg-surface-muted">
          {current.imageLarge || current.image ? (
            <Image
              src={current.imageLarge || current.image}
              alt=""
              fill
              sizes="(min-width:1280px) 340px, 0px"
              className="object-cover"
            />
          ) : (
            <span className="grid h-full place-items-center text-faint-foreground">
              <Icon name="music" className="size-10" />
            </span>
          )}
          {playing ? (
            <span className="absolute start-3 top-3 eq text-white drop-shadow">
              <span />
              <span />
              <span />
            </span>
          ) : null}
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className={cn(
              "absolute inset-0 grid place-items-center bg-black/40 transition-opacity duration-200",
              playing ? "opacity-0 group-hover:opacity-100" : "opacity-100"
            )}
          >
            <span className="grid size-12 place-items-center rounded-full bg-white text-black shadow-field transition-transform hover:scale-105">
              <Icon name={playing ? "pause" : "play"} size={22} className="fill-black text-black" />
            </span>
          </button>
        </div>
      </div>

      {/* Song card — title, artist, album, position */}
      <div className="relative z-10 flex min-h-[24rem] flex-1 flex-col px-5 pb-4 pt-4">
        <h2 className="truncate text-2xl font-black tracking-tight text-foreground" title={current.title}>
          {current.title}
        </h2>
        <p className="mt-1 truncate text-sm font-medium text-muted" title={current.artist}>
          {current.artist}
        </p>
        <p className="mt-0.5 truncate text-xs text-faint-foreground" title={current.album}>
          {current.album}
          {current.year ? ` · ${current.year}` : ""}
        </p>

        <div className="mt-4 flex items-center gap-2">
          {queuePlaylist && playlistRow(queuePlaylist, index) >= 0 ? <PlaylistPosition /> :
          <span className="rounded-full border border-separator px-2.5 py-1 text-[11px] font-semibold text-muted">
            {index + 1} of {queue.length}
          </span>}
          <span className="text-[11px] tabular-nums text-faint-foreground">
            {playing ? `${Math.floor(progress)}s elapsed` : "Paused"}
          </span>
        </div>

        {/* Slim progress read */}
        <div className="mt-2.5">
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-secondary">
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-200"
              style={{ width: `${duration ? Math.min(100, (progress / duration) * 100) : 0}%` }}
            />
          </div>
        </div>

        {/* Lyrics and catalogue radio for whatever is playing, one at a time. */}
        <NowPlayingTabs song={current} tab={tab} onTab={chooseTab} />

        {/* Quick actions pinned at the bottom, Spotify style */}
        <div className="mt-auto flex items-center gap-2 border-t border-separator pt-3">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className={cn(
              "grid size-10 place-items-center rounded-full bg-accent text-accent-foreground transition-transform duration-150 hover:scale-105 active:scale-95",
              !playing && ""
            )}
          >
            <Icon name={playing ? "pause" : "play"} size={18} className="fill-current" />
          </button>
          <ShareSongButton song={current} />
          <span className="ms-auto truncate text-[11px] font-medium text-faint-foreground">
            ZYRAVA
          </span>
        </div>
      </div>
    </aside>
  );
}
