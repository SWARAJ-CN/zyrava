"use client";

import { useEffect, useState } from "react";
import { cataloguePlaylistCover, PlaylistCover, PlaylistCoverCaption } from "./PlaylistCover";

interface ApiPlaylist {
  id: string;
  title: string;
  songCount: number;
}

/**
 * A small row of catalogue playlists matching the current search, shown in
 * the Songs tab. Tapping one opens the Playlists tab with the same query.
 */
export function PlaylistStrip({ query, onOpen }: { query: string; onOpen: () => void }) {
  const [playlists, setPlaylists] = useState<ApiPlaylist[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const frame = requestAnimationFrame(() => setLoading(true));

    fetch(`/api/music/playlists?q=${encodeURIComponent(query)}&limit=6`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { playlists?: ApiPlaylist[] } | null) => {
        if (alive) setPlaylists(Array.isArray(data?.playlists) ? data.playlists : []);
      })
      .catch(() => {
        if (alive) setPlaylists([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [query]);

  if (!loading && !playlists.length) return null;

  return (
    <section className="mt-5">
      <div className="flex items-center justify-between gap-3 pb-2.5">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
          Playlists for “{query}”
        </h3>
        <button
          type="button"
          onClick={onOpen}
          className="text-[11px] font-medium text-muted transition-colors hover:text-foreground"
        >
          See all →
        </button>
      </div>

      <div className="scrollbar-none flex gap-3 overflow-x-auto pb-1">
        {loading
          ? Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="aspect-square w-32 flex-none rounded-lg bg-surface-secondary motion-safe:animate-pulse" />
            ))
          : playlists.map((playlist) => (
              <button
                key={playlist.id}
                type="button"
                onClick={onOpen}
                title={`Open ${playlist.title}`}
                aria-label={`Open playlist ${playlist.title}`}
                className="group w-32 flex-none text-start"
              >
                <span className="snow-card relative block aspect-square overflow-hidden rounded-lg border border-separator bg-surface-secondary">
                  <PlaylistCover images={[cataloguePlaylistCover]} sizes="128px"
                    className="size-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.04]" />
                  <span className="absolute top-1.5 end-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {playlist.songCount}
                  </span>
                  <PlaylistCoverCaption title={playlist.title} />
                </span>
              </button>
            ))}
      </div>
    </section>
  );
}
