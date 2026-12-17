"use client";

import { type Ref, useRef, useState } from "react";
import { ChristmasIcon } from "@/components/ui/ChristmasIcon";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/components/providers/AuthProvider";
import { useTaste } from "@/components/providers/TasteProvider";
import { mixPlaylistPicks, personalPlaylistQuery } from "@/lib/playlist-recommendations";
import { Recommendations } from "./Recommendations";
import { usePlaylistPreview, type PlaylistPreviewProps } from "./PlaylistStrip";
import { PlaylistRow } from "./PlaylistTile";
import type { Region } from "./regions";
import { LanguagePicker } from "./LanguagePicker";
import styles from "./QuickAccess.module.css";

const shortcuts = [
  { id: "for-you", label: "Made for you", motif: "gift", icon: "sparkles" },
  { id: "on-repeat", label: "On repeat", motif: "wreath", icon: "repeat" },
  { id: "region-library", label: "Explore languages", motif: "globe", icon: "globe" },
] as const;

export type Shortcut = typeof shortcuts[number]["id"];

export function usePlaylistPicksPreference() {
  const { user } = useAuth();
  const storageKey = `zyrava:playlist-picks-hidden:${user?.id ?? "guest"}`;
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem(storageKey) === "1"; } catch { return false; }
  });
  function togglePicks(hide: boolean) {
    setHidden(hide);
    try {
      if (hide) sessionStorage.setItem(storageKey, "1");
      else sessionStorage.removeItem(storageKey);
    } catch { /* Keep the preference in memory when storage is unavailable. */ }
  }
  return { hidden, togglePicks };
}

type PlaylistPicksProps = PlaylistPreviewProps & { topic: string };

function PlaylistPicks({ topic, playlists: catalogue, onPickPlaylist, onShowPlaylists, onClose, closeRef }: PlaylistPicksProps & {
  onClose: () => void;
  closeRef: Ref<HTMLButtonElement>;
}) {
  const { vector } = useTaste();
  const personalQuery = personalPlaylistQuery(vector, topic);
  const personal = usePlaylistPreview(personalQuery);
  const picks = mixPlaylistPicks(personal ?? [], catalogue ?? []);
  const loading = !catalogue || (personalQuery !== null && !personal);
  if (!picks.length && !loading) return null;

  return <section aria-labelledby="playlist-picks-heading" className="@container mt-4">
    <div className="mb-2 flex items-center gap-1">
      <h2 id="playlist-picks-heading" className="me-auto text-sm font-semibold tracking-tight md:text-lg">Playlists for you</h2>
      <button type="button" aria-label="See all playlists" onClick={onShowPlaylists}
        className="flex min-h-10 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold text-brand hover:bg-surface-secondary sm:text-sm">
        See all<span className="hidden @min-[19rem]:inline"> playlists</span>
        <Icon name="chevron-right" aria-hidden className="size-4" />
      </button>
      <button ref={closeRef} type="button" onClick={onClose} aria-label="Close playlist recommendations" title="Close playlist recommendations"
        className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-secondary hover:text-foreground">
        <Icon name="x" aria-hidden className="size-5" />
      </button>
    </div>
    <ul aria-busy={!picks.length} className="scrollbar-none grid snap-x auto-cols-[min(92%,21rem)] grid-flow-col grid-rows-2 gap-2 overflow-x-auto overscroll-x-contain @min-[38rem]:grid-flow-row @min-[38rem]:grid-cols-2 @min-[38rem]:grid-rows-none @min-[58rem]:grid-cols-3">
      {picks.length ? picks.map(playlist => <li key={playlist.id} className="min-w-0 snap-start">
        <PlaylistRow playlist={playlist} onOpen={onPickPlaylist} />
      </li>) : Array.from({ length: 6 }, (_, index) => (
        <li key={index} aria-hidden className="h-[74px] rounded-xl bg-surface-secondary motion-safe:animate-pulse" />
      ))}
    </ul>
  </section>;
}

interface QuickAccessProps {
  regions: Region[];
  active: Shortcut | null;
  onChange: (id: Shortcut | null) => void;
  covers: Record<string, string>;
  nowPlaying: string;
  onPlay: (label: string) => void;
  playlistPicks?: PlaylistPicksProps & ReturnType<typeof usePlaylistPicksPreference>;
}

export function QuickAccess({ regions, active, onChange, covers, nowPlaying, onPlay, playlistPicks }: QuickAccessProps) {
  const { showXmasUi } = useAuth();
  const toggleRef = useRef<HTMLButtonElement>(null);
  function togglePicks(hide: boolean) {
    playlistPicks?.togglePicks(hide);
    requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
  }
  return (
    <>
      {playlistPicks && !playlistPicks.hidden && <PlaylistPicks {...playlistPicks} closeRef={toggleRef} onClose={() => togglePicks(true)} />}
      <section aria-labelledby="quick-access-heading" className={styles.section}>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 id="quick-access-heading" className="text-sm font-semibold tracking-tight md:text-lg">Quick access</h2>
          {playlistPicks?.hidden && <button ref={toggleRef} type="button" onClick={() => togglePicks(false)}
            className="min-h-10 text-xs font-semibold text-brand hover:underline sm:text-sm">Show playlists</button>}
        </div>
        <div className={styles.list}>
          <div className={styles.row}>
            {shortcuts.map(item => (
              <button key={item.id} type="button" id={item.id} aria-expanded={active === item.id}
                aria-controls={`${item.id}-panel`} className={styles.shortcut}
                onClick={() => onChange(active === item.id ? null : item.id)}>
                <span aria-hidden="true" className={styles.icon}>
                  {showXmasUi ? <ChristmasIcon motif={item.motif} className="size-5" /> : <Icon name={item.icon} className="size-[18px]" />}
                </span>
                <span>{item.label}</span>
                <Icon name="chevron-right" aria-hidden className={styles.chevron} />
              </button>
            ))}
          </div>
          {shortcuts.map(item => (
            <div key={item.id} id={`${item.id}-panel`} hidden={active !== item.id} role="region"
              aria-labelledby={item.id} className={styles.panel}>
              {active === item.id && (item.id === "region-library"
                ? <LanguagePicker regions={regions} covers={covers} nowPlaying={nowPlaying} onPick={onPlay} />
                : <Recommendations view={item.id} />)}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
