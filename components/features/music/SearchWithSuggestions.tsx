"use client";

import Image from "next/image";
import { ListMusic } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/Feedback";
import { formatSeconds } from "@/lib/lyrics";
import { SearchInput } from "@/components/ui/Controls";
import { Icon } from "@/components/ui/icons";
import type { Song } from "@/lib/saavn";
import { PlaylistRow } from "./PlaylistTile";
import type { PlaylistPreviewProps } from "./PlaylistStrip";

interface SearchWithSuggestionsProps extends PlaylistPreviewProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  trigger: RefObject<HTMLButtonElement | null>;
  value: string;
  onChange: (value: string) => void;
  onPick: (song: Song) => void;
  /** Enter with a phrase: the page scrolls the list into view. */
  onCommit?: (value: string) => void;
}

function PlaylistSuggestions({ playlists, onPickPlaylist, onShowPlaylists }: PlaylistPreviewProps) {
  return (
    <section aria-label="Playlist recommendations"
      className="order-first min-w-0 border-b border-separator pb-2 @min-[42rem]:order-last @min-[42rem]:border-s @min-[42rem]:border-b-0 @min-[42rem]:ps-2 @min-[42rem]:pb-0">
      <header className="flex min-h-11 items-center gap-2.5 px-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground">
          <ListMusic aria-hidden className="size-4" />
        </span>
        <h2 className="text-[15px] font-semibold tracking-tight">Playlists</h2>
        <button type="button" aria-label="See all playlists" onClick={onShowPlaylists}
          className="ms-auto flex min-h-10 items-center gap-1 rounded-lg px-1 text-xs font-semibold text-muted hover:text-foreground">
          See all <Icon aria-hidden name="chevron-right" className="size-3.5" />
        </button>
      </header>
      <ul aria-busy={!playlists} className="scrollbar-none grid snap-x auto-cols-[min(94%,19rem)] grid-flow-col gap-x-2 overflow-x-auto overscroll-x-contain @min-[42rem]:grid-flow-row @min-[42rem]:auto-cols-auto">
        {playlists ? playlists.map(playlist => (
          <li key={playlist.id} className="min-w-0 snap-start">
            <PlaylistRow playlist={playlist} onOpen={onPickPlaylist} compact />
          </li>
        )) : [0, 1, 2].map(index => (
          <li key={index} aria-hidden className="flex h-[60px] items-center gap-3 px-2">
            <Skeleton className="size-11 shrink-0 rounded-lg" />
            <Skeleton className="h-3 w-1/2" />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SearchWithSuggestions({
  open, setOpen, trigger,
  value,
  onChange,
  onPick,
  playlists, onPickPlaylist, onShowPlaylists,
  onCommit,
}: SearchWithSuggestionsProps) {
  const [result, setResult] = useState<{ query: string; songs: Song[]; failed?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (open) rootRef.current?.querySelector("input")?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open, trigger]);
  const dismiss = () => {
    restoreFocus.current = true;
    setOpen(false);
  };
  const query = value.trim();
  const songs = result?.query === query ? result.songs : [];
  const pending = loading || result?.query !== query;
  const searching = query.length >= 2;
  const heading = searching ? "Songs" : "Trending near you";
  const showPlaylists = playlists?.length !== 0;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      const search = query.length >= 2 ? query : "trending songs";
      fetch(`/api/music/search?q=${encodeURIComponent(search)}&limit=6&mode=${query.length >= 2 ? "search" : "browse"}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { songs?: Song[] } | null) => {
          if (!controller.signal.aborted) setResult({ query, songs: (data?.songs ?? []).slice(0, 6), failed: data === null });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ query, songs: [], failed: true });
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, setOpen]);

  return (
    <div
      ref={rootRef}
      className="music-search" id="home-music-search" inert={!open}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDownCapture={event => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing && query.length >= 2) {
          dismiss();
          onCommit?.(query);
        }
      }}
    >
      <div className="home-search-field">
        <SearchInput
          value={value}
          onChange={(next) => {
            if (!next) rootRef.current?.querySelector("input")?.focus({ preventScroll: true });
            onChange(next);
            setOpen(true);
          }}
          placeholder="Songs, artists, playlists…"
          className="min-w-0 flex-1"
        />

        <button type="button" aria-label="Close search" onClick={dismiss} className="home-section-button text-sm font-medium">
          Close
        </button>
      </div>
      {open ? (
        <section aria-label="Search recommendations" className="home-search-panel @container absolute inset-x-0 top-full z-50 mt-2 flex max-h-[min(65dvh,31rem)] flex-col overflow-hidden rounded-[1.375rem] border border-separator bg-surface text-foreground shadow-pop">
          <div key={query} className={`grid min-h-0 gap-2 overflow-y-auto overscroll-contain p-2 ${showPlaylists ? "@min-[42rem]:grid-cols-2" : ""}`}>
            <section aria-label="Song recommendations" className="min-w-0">
              <header className="flex min-h-11 items-center gap-2.5 px-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground">
                  <Icon name={searching ? "search" : "activity"} aria-hidden className="size-4" />
                </span>
                <h2 className="text-[15px] font-semibold tracking-tight">{heading}</h2>
                {!!songs.length && <span className="ms-auto text-xs tabular-nums text-muted">{songs.length} {songs.length === 1 ? "track" : "tracks"}</span>}
              </header>
              {pending && !songs.length ? (
                <div role="status">
                  <span className="sr-only">Searching…</span>
                  <div aria-hidden className="grid">
                    {[0, 1, 2, 3].map(index => (
                      <div key={index} className="flex h-[60px] items-center gap-3 px-2">
                        <Skeleton className="size-11 shrink-0 rounded-lg" />
                        <div className="flex-1 space-y-2"><Skeleton className="h-3 w-3/5" /><Skeleton className="h-2 w-2/5" /></div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : !songs.length ? (
                <div role="status" className="flex flex-col items-center gap-2 rounded-xl bg-surface-secondary/60 px-4 py-6 text-center text-sm text-muted">
                  <Icon name={result?.failed ? "alert-triangle" : "music"} aria-hidden className="size-5" />
                  <p>{result?.failed ? "Song search is unavailable. Please try again." : searching ? "No matching songs. Try another song or artist." : "Nothing trending right now."}</p>
                </div>
              ) : (
                <ul className={showPlaylists ? "grid" : "grid gap-x-2 @2xl:grid-cols-2"}>
                  {songs.map(song => (
                    <li key={song.id} className="min-w-0">
                      <button type="button" aria-label={`Play ${song.title} by ${song.artist}`}
                        onClick={() => { onPick(song); dismiss(); }}
                        className="group flex min-h-[60px] w-full items-center gap-3 rounded-xl px-2 py-2 text-start transition-colors hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-offset-[-2px]">
                        <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-accent-soft text-accent-soft-foreground">
                          <Icon name="music" aria-hidden className="size-5" />
                          {song.image && <Image key={song.image} src={song.image} alt="" width={88} height={88} sizes="44px"
                            onError={event => { event.currentTarget.hidden = true; }} className="absolute inset-0 size-full object-cover" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold leading-5">{song.title}</span>
                          <span className="block truncate text-xs leading-5 text-muted">{song.artist}</span>
                        </span>
                        {song.duration > 0 && <span className="shrink-0 text-xs tabular-nums text-muted">{formatSeconds(song.duration)}</span>}
                        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-secondary text-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent-soft-foreground group-focus-visible:bg-accent-soft">
                          <Icon name="play" className="ms-0.5 size-3 fill-current" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {showPlaylists && <PlaylistSuggestions playlists={playlists}
              onPickPlaylist={playlist => { dismiss(); onPickPlaylist(playlist); }}
              onShowPlaylists={() => { dismiss(); onShowPlaylists(); }} />}
          </div>
          {searching && (
            <div className="shrink-0 border-t border-separator px-2 py-1.5">
              <button type="button" onClick={() => { dismiss(); onCommit?.(query); }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-accent-soft px-3 text-start text-sm font-semibold text-accent-soft-foreground focus-visible:outline-offset-[-2px]">
                <span className="truncate">See all results for “{query}”</span>
                <Icon name="chevron-right" aria-hidden className="size-4 shrink-0" />
              </button>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
