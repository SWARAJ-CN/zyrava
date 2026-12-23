"use client";

import Image from "next/image";
import { FolderOpen, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ImportSongsModal } from "./ImportSongsModal";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import {
  CollectionHero,
  OutlineAction,
  RoundPlay,
} from "@/components/features/music/CollectionHero";
import { SongRows, SongTableHead } from "@/components/features/music/SongRows";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useOffline } from "@/components/providers/OfflineProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { formatBytes, formatRuntime } from "@/lib/format";
import { toSong, type OfflineTrack } from "@/lib/offline";

/** Play, shuffle and the running totals every device-held list reports. */
function useDevicePlayback(tracks: OfflineTrack[], label: string) {
  const songs = useMemo(() => tracks.map(toSong), [tracks]);
  const { startQueue, shuffle, toggleShuffle } = useMusicPlayer();
  const { toast } = useToast();

  const empty = {
    title: "Nothing to play yet",
    description: `${label} has no songs in it.`,
  };

  const playAll = () => {
    if (!songs.length) {
      toast(empty);
      return;
    }
    startQueue(songs, label, 0);
  };

  /** Mix a copy first, so turning shuffle on never dead-ends. */
  const shufflePlay = () => {
    if (!songs.length) {
      toast(empty);
      return;
    }
    const mixed = [...songs];
    for (let i = mixed.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
    if (!shuffle) toggleShuffle();
    startQueue(mixed, label, 0);
  };

  const runtime = formatRuntime(songs.reduce((sum, song) => sum + (song.duration || 0), 0));
  const bytes = formatBytes(tracks.reduce((sum, track) => sum + track.bytes, 0));
  const count = `${tracks.length} ${tracks.length === 1 ? "song" : "songs"}`;

  return { songs, playAll, shufflePlay, shuffle, runtime, bytes, count };
}

function DeviceHeroArt({ src }: { src: string }) {
  return (
    <Image src={src} alt="" width={600} height={400} unoptimized
      className="hero-illustration pointer-events-none ms-auto h-auto w-[min(30%,6rem)] select-none @lg:absolute @lg:end-[3%] @lg:top-1/2 @lg:w-[26%] @lg:max-w-60 @lg:max-h-[85%] @lg:-translate-y-1/2 @lg:object-contain" />
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="snow-card mt-4 rounded-xl border border-separator bg-surface p-2 sm:p-3">{children}</div>
  );
}

function EmptyPanel({
  glyph,
  headline,
  body,
  action,
}: {
  glyph: "download" | "music";
  headline: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <Panel>
      <div className="grid place-items-center gap-3 px-6 py-16 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-surface-secondary text-muted">
          <Icon name={glyph} className="size-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-foreground">{headline}</p>
          <p className="mt-1 text-xs text-muted">{body}</p>
        </div>
        {action}
      </div>
    </Panel>
  );
}

/** One playback queue for linked files, manual imports and earlier saves. */
export function DownloadsView() {
  const { downloads, removeSaved, folderName, ready, scanning, needsAccess, refreshFolder, saving } = useOffline();
  const [importOpen, setImportOpen] = useState(false);
  const browserCopies = useMemo(() => new Set(downloads.filter(t => !("path" in t)).map(t => t.id)), [downloads]);

  useEffect(() => {
    if (!folderName || needsAccess || saving) return;
    const check = () => { if (!document.hidden) void refreshFolder(); };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 30000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [folderName, needsAccess, refreshFolder, saving]);
  const { songs, playAll, shufflePlay, shuffle, runtime, bytes, count } = useDevicePlayback(
    downloads,
    "Downloads"
  );

  return (
    <section className="@container mt-8 @lg:[&_.collection-hero]:pe-[32%]">
      <CollectionHero
        eyebrow="On this device"
        title="Downloads"
        glyph="download"
        image={downloads[0]?.image}
        meta={`${count}${runtime ? ` · ${runtime}` : ""} · ${bytes}`}
      >
        <RoundPlay onClick={playAll} disabled={!songs.length} label="Play every saved song">
          <Icon name="play" size={18} className="fill-current" />
        </RoundPlay>
        <OutlineAction
          onClick={shufflePlay}
          disabled={!songs.length}
          active={shuffle}
          label="Shuffle saved songs"
        >
          <Icon name="shuffle" className="size-4.5" />
        </OutlineAction>
        <DeviceHeroArt src="/downloads-player.webp" />
      </CollectionHero>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-separator bg-surface p-3 sm:p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-brand">
          <FolderOpen aria-hidden size={20} />
        </span>
        <div className="min-w-0 flex-1 basis-36">
          <h2 className="truncate text-sm font-semibold">{folderName || "Music on this device"}</h2>
          <p role="status" className="mt-0.5 text-xs text-muted">
            {saving ? `Downloading ${Math.min(saving.done + 1, saving.total)} of ${saving.total}…`
              : scanning ? "Checking for songs…" : needsAccess ? "Reconnect to play songs from this folder."
              : folderName ? "New songs appear here automatically." : "Add a music folder or select audio files."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {folderName && <Button variant="outline" size="sm" disabled={!!saving || scanning}
            onClick={() => void refreshFolder(true)}>
            <RefreshCw size={14} aria-hidden className={scanning ? "motion-safe:animate-spin" : undefined} />
            {needsAccess ? "Reconnect" : "Refresh"}
          </Button>}
          <Button variant={folderName ? "outline" : "primary"} size="sm"
            disabled={!!saving} onClick={() => setImportOpen(true)}>
            <Icon name="plus" className="size-4" />Add songs
          </Button>
        </div>
      </div>
      <ImportSongsModal open={importOpen} onClose={() => setImportOpen(false)} />
      {songs.length ? (
        <Panel>
          <SongTableHead />
          <SongRows
            songs={songs}
            label="Downloads"
            table
            device
            canRemove={song => browserCopies.has(song.id)}
            onRemove={(song) => void removeSaved(song.id)}
          />
        </Panel>
      ) : (
        <EmptyPanel
          glyph="download"
          headline={!ready || scanning ? "Finding songs…" : needsAccess ? "Folder access needed" : "No songs here yet"}
          body={needsAccess ? "Reconnect your music folder above to listen offline."
            : "Download a song or add music from this device to listen here offline."}
        />
      )}
    </section>
  );
}
