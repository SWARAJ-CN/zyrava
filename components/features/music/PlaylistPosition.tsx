"use client";

import { useRouter } from "next/navigation";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Icon } from "@/components/ui/icons";
import { playlistKey, playlistRow } from "@/lib/playlist-playback";
import { cn } from "@/lib/cn";
import { selectHomeTab } from "./home-tab";

export function PlaylistPosition({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  const { queuePlaylist, index, current } = useMusicPlayer();
  const router = useRouter();
  if (!queuePlaylist || !current) return null;
  const row = playlistRow(queuePlaylist, index);
  if (row < 0) return null;
  const key = playlistKey(queuePlaylist);
  const total = queuePlaylist.detail.songs.length;
  const label = `Show ${current.title} in ${queuePlaylist.detail.title}, track ${row + 1} of ${total}`;

  return <button type="button" title={label} aria-label={label}
    className={cn("inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-full bg-accent-soft px-2 text-[11px] font-semibold tabular-nums text-brand transition-colors hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-accent", className)}
    onClick={() => {
      onNavigate?.();
      if (window.location.pathname === "/") selectHomeTab("playlists", true, key, true);
      else router.push("/?tab=playlists&playlist=" + encodeURIComponent(key) + "&focus=playing", { scroll: false });
    }}>
    <Icon name="list" aria-hidden className="size-3.5" />
    <span dir="ltr">{row + 1}/{total}</span>
  </button>;
}
