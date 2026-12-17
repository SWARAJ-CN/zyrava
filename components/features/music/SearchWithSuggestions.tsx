"use client";

import dynamic from "next/dynamic";
import { Ellipsis, ListMusic, X } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/Feedback";
import { FeedCard } from "./FeedCard";
import { HomeTrackCards, type ViewMode } from "./HomeTrackCards";
import { SearchInput } from "@/components/ui/Controls";
import { Icon } from "@/components/ui/icons";
import type { Song } from "@/lib/saavn";
import { PlaylistRow } from "./PlaylistTile";
import type { PlaylistPreviewProps } from "./PlaylistStrip";

const MediaSearch = dynamic(() => import("./MediaSearch").then(module => module.MediaSearch), {
  loading: () => <Skeleton className="h-72 rounded-2xl" />,
});

interface SearchWithSuggestionsProps extends PlaylistPreviewProps {
  open: boolean;
  more: boolean;
  setMore: (more: boolean) => void;
  setOpen: (open: boolean) => void;
  trigger: RefObject<HTMLButtonElement | null>;
  value: string;
  onChange: (value: string) => void;
  activeId: string | null;
  view: ViewMode;
  onPick: (song: Song) => void;
  onPickMatches: (songs: Song[], index: number) => void;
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

// Feed actions open dialogs in a portal outside the search panel. Keep the
// results mounted while using More, Share or the playlist picker.
function outsideSearch(root: HTMLElement | null, target: Node) {
  return !root?.contains(target) && !(target instanceof Element && target.closest(".modal__backdrop"));
}

export function SearchWithSuggestions({
  open, setOpen, trigger, more, setMore,
  value,
  onChange,
  onPick, onPickMatches, activeId, view,
  playlists, onPickPlaylist, onShowPlaylists,
  onCommit,
}: SearchWithSuggestionsProps) {
  const [result, setResult] = useState<{ query: string; songs: Song[]; failed?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  // Keep dropdown portals inside search but outside the scrolling results panel.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (open) root?.querySelector<HTMLElement>(more ? "[data-more]" : "input")?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open, more, root, trigger]);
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
    if (!open || more) return;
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
  }, [open, more, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && outsideSearch(root, event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, root, setOpen]);

  return (
    <div
      ref={setRoot}
      className="music-search" id="home-music-search" inert={!open}
      onBlur={event => {
        // A native file picker or microphone prompt temporarily takes focus.
        if (event.relatedTarget && outsideSearch(event.currentTarget, event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node)) return;
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          if (more) setMore(false);
          else dismiss();
          return;
        }
        if (!more && event.key === "Enter" && event.target instanceof HTMLInputElement && query.length >= 2) {
          dismiss();
          onCommit?.(query);
        }
      }}
    >
      <div className="home-search-field" onFocus={event => {
        if (event.target instanceof HTMLInputElement) setMore(false);
      }}>
        <SearchInput
          value={value}
          onChange={(next) => {
            if (!next) root?.querySelector("input")?.focus({ preventScroll: true });
            onChange(next);
            setOpen(true);
          }}
          placeholder={more ? "Search…" : "Songs, artists, playlists…"}
          className="min-w-0 flex-1"
        />

        <button type="button" data-more aria-expanded={more} aria-controls="music-search-panel" onClick={() => setMore(!more)}
          className="home-section-button gap-1 text-sm font-semibold" aria-current={more ? "true" : undefined}>
          <Ellipsis aria-hidden className="size-4" />More
        </button>
        <button type="button" aria-label="Close search" onClick={dismiss} className="home-section-button">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {open && more ? (
        <section id="music-search-panel" aria-label="More search options" className="home-search-panel home-media-search @container absolute inset-x-0 top-full z-50 mt-2 overflow-y-auto overscroll-contain rounded-[1.375rem] border border-separator bg-surface text-foreground shadow-pop">
          <MediaSearch portalContainer={root ?? undefined} activeId={activeId} view={view}
            onPick={onPickMatches} onDismiss={dismiss}
            onSearch={query => { onChange(query); setMore(false); }} />
        </section>
      ) : open ? (
        <section id="music-search-panel" aria-label="Search recommendations" className="home-search-panel @container absolute inset-x-0 top-full z-50 mt-2 flex max-h-[min(65dvh,31rem)] flex-col overflow-hidden rounded-[1.375rem] border border-separator bg-surface text-foreground shadow-pop">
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
                <FeedCard className="@container/results">
                  <HomeTrackCards songs={songs} activeId={activeId} view={view}
                    onPlay={index => { onPick(songs[index]); dismiss(); }} />
                </FeedCard>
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
