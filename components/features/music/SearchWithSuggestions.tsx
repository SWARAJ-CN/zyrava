"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { SearchInput } from "@/components/ui/Controls";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { Song } from "@/lib/saavn";

interface SearchWithSuggestionsProps {
  value: string;
  onChange: (value: string) => void;
  onPick: (song: Song) => void;
  /** Enter with a phrase: the page scrolls the list into view. */
  onCommit?: (value: string) => void;
  className?: string;
}

/**
 * The home search box plus its instant suggestion tray. Empty query shows
 * what is trending; typing shows matching songs. Picking one starts it.
 */
export function SearchWithSuggestions({
  value,
  onChange,
  onPick,
  onCommit,
  className,
}: SearchWithSuggestionsProps) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ query: string; songs: Song[]; failed?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const query = value.trim();
  const songs = result?.query === query ? result.songs : [];
  const pending = loading || result?.query !== query;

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={cn("music-search relative", className)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing && query.length >= 2) {
          setOpen(false);
          onCommit?.(query);
        }
      }}
    >
      <div onFocus={() => setOpen(true)}>
        <SearchInput
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(true);
          }}
          placeholder="Search songs, artists or albums…"
          className="w-full"
        />
      </div>

      {open ? (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-separator bg-surface shadow-pop">
          <p className="px-3.5 pb-1.5 pt-2.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-faint-foreground">
            {query.length >= 2 ? "Best matches" : "Trending near you"}
          </p>
          <div className="max-h-80 overflow-y-auto pb-1">
            {pending && !songs.length ? (
              <p className="px-3.5 py-4 text-xs text-muted">Searching…</p>
            ) : null}
            {!pending && !songs.length ? (
              <p className="px-3.5 py-4 text-xs text-muted">
                {result?.failed ? "Search is unavailable. Please try again." : query.length >= 2 ? "No matches yet — keep typing." : "Nothing trending right now."}
              </p>
            ) : null}
            {songs.map((song) => (
              <button
                key={song.id}
                type="button"
                onClick={() => {
                  onPick(song);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-start transition-colors hover:bg-surface-secondary"
              >
                <span className="relative size-9 flex-none overflow-hidden rounded-md bg-surface-muted">
                  {song.image ? (
                    <Image
                      src={song.image}
                      alt=""
                      width={72}
                      height={72}
                      sizes="36px"
                      className="size-full object-cover"
                    />
                  ) : (
                    <Icon name="music" className="m-auto size-4 text-faint-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold text-foreground">
                    {song.title}
                  </span>
                  <span className="block truncate text-[10px] text-muted">{song.artist}</span>
                </span>
                <Icon name="play" className="size-3.5 flex-none fill-current text-faint-foreground" />
              </button>
            ))}
          </div>
          {query.length >= 2 ? (
            <button type="button" onClick={() => { setOpen(false); onCommit?.(query); }}
              className="flex min-h-11 w-full items-center gap-2 border-t border-separator px-3.5 text-start text-sm font-semibold text-brand hover:bg-surface-secondary">
              <Icon name="search" className="size-4 shrink-0" /><span className="truncate">See all results for “{query}”</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
