"use client";

import { useEffect, useState } from "react";
import type { PlaylistSummary } from "@/lib/saavn";
import { PlaylistTile } from "./PlaylistTile";

async function fetchPreview(query: string, signal: AbortSignal): Promise<PlaylistSummary[]> {
  const params = new URLSearchParams({ limit: "6" });
  if (query) params.set("q", query);
  else params.set("mode", "featured");
  try {
    const response = await fetch("/api/music/playlists?" + params, { signal });
    const data = response.ok ? await response.json() : null;
    return Array.isArray(data?.playlists) ? data.playlists : [];
  } catch {
    return [];
  }
}

/** A blank query requests featured playlists. Null disables the preview.
 * Only browse recommendations can substitute featured picks for missing results. */
export function usePlaylistPreview(query: string | null, fallbackToFeatured = false) {
  const [result, setResult] = useState<{ query: string; playlists: PlaylistSummary[] } | null>(null);

  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      let playlists = await fetchPreview(query, signal);
      if (!signal.aborted && fallbackToFeatured && query && !playlists.length) {
        playlists = await fetchPreview("", signal);
      }
      if (!signal.aborted) setResult({ query, playlists });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, fallbackToFeatured]);

  return result?.query === query ? result.playlists : null;
}

export interface PlaylistPreviewProps {
  playlists: PlaylistSummary[] | null;
  onPickPlaylist: (playlist: PlaylistSummary) => void;
  onShowPlaylists: () => void;
}

export function PlaylistStrip({ query, playlists, onPickPlaylist, onShowPlaylists }: PlaylistPreviewProps & { query: string }) {
  if (playlists?.length === 0) return null;
  return (
    <section className="mt-5">
      <div className="flex items-center justify-between gap-3 pb-2.5">
        <h3 className="min-w-0 break-words text-base font-bold tracking-tight">Playlists for “{query}”</h3>
        <button type="button" onClick={onShowPlaylists} className="min-h-10 shrink-0 text-sm font-medium text-muted hover:text-foreground">
          See all →
        </button>
      </div>
      <div className="scrollbar-none flex items-stretch gap-3 overflow-x-auto pb-1">
        {playlists ? playlists.map(playlist => (
          <PlaylistTile key={playlist.id} compact playlist={playlist} onOpen={onPickPlaylist} />
        )) : Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="aspect-square w-36 flex-none rounded-xl bg-surface-secondary motion-safe:animate-pulse" />
        ))}
      </div>
    </section>
  );
}
