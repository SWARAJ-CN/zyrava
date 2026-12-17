"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Earth, MapPin, Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Controls";
import { regionalPlaylistQueries, type MusicArea } from "@/lib/regional-catalogues";
import type { PlaylistSearch, PlaylistSummary } from "@/lib/saavn";
import { PlaylistTile } from "./PlaylistTile";

export interface PlaylistContext {
  query: string;
  area: MusicArea | null;
  locating: boolean;
  languages: string[];
  vibes: string[];
}

type OnOpen = (playlist: PlaylistSummary) => void;
const PAGE_SIZE = 24;
const grid = "grid grid-cols-2 gap-x-3 gap-y-6 @min-[32rem]:grid-cols-3 @min-[45rem]:grid-cols-4 @min-[56rem]:grid-cols-5 @min-[70rem]:grid-cols-6 @min-[45rem]:gap-x-5";
const topics = ["Hits", "New releases", "Romance", "Party", "Chill", "Workout", "Retro"];

function PlaylistPage({ query, page, onChange, onOpen, debounce, waiting }: {
  query: string;
  page: number;
  onChange: (page: number) => void;
  onOpen: OnOpen;
  debounce: boolean;
  waiting: boolean;
}) {
  const [result, setResult] = useState<PlaylistSearch | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (waiting) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (query) params.set("q", query);
    else params.set("mode", "featured");
    async function load() {
      try {
        const response = await fetch("/api/music/playlists?" + params, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data: PlaylistSearch = await response.json();
        if (!Array.isArray(data.playlists)) throw new Error();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    const timer = window.setTimeout(load, debounce && page === 1 && !attempt ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, page, attempt, debounce, waiting]);

  if (failed) return <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-separator p-4">
    <p role="status" className="text-sm text-muted">Couldn’t load playlists.</p>
    <Button variant="secondary" size="sm" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</Button>
    {page > 1 && <Button variant="ghost" size="sm" onClick={() => onChange(page - 1)}>Previous page</Button>}
  </div>;

  if (!result) return <div className={grid + " pt-12"} aria-busy="true" aria-label="Loading playlists">
    {Array.from({ length: 12 }, (_, i) => <div key={i} className="motion-safe:animate-pulse">
      <div className="aspect-square rounded-xl bg-surface-secondary" />
      <div className="mt-3 h-3 w-2/3 rounded bg-surface-secondary" />
      <div className="mt-2 h-2 w-1/3 rounded bg-surface-secondary" />
    </div>)}
  </div>;

  const { playlists, total, hasMore } = result;
  const offset = (page - 1) * PAGE_SIZE;
  const pageCount = total === undefined ? page + Number(hasMore) : Math.ceil(total / PAGE_SIZE);
  const arrow = "grid size-9 place-items-center rounded-full border border-separator hover:bg-surface-secondary disabled:pointer-events-none disabled:opacity-40";
  return <>
    <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
      <p role="status" className="text-sm text-muted">
        {!playlists.length ? (query ? `No playlists found for “${query}”.` : "No playlists on this page.")
          : total === undefined ? `${query ? "Playlists" : "Featured playlists"} · Page ${page}`
          : `${offset + 1}–${offset + playlists.length} of ${total.toLocaleString("en")} ${total === 1 ? "playlist" : "playlists"}`}
      </p>
      {(page > 1 || hasMore) && <div className="flex shrink-0 gap-2">
        <button type="button" className={arrow} aria-label="Previous playlists" disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeft aria-hidden size={17} /></button>
        <button type="button" className={arrow} aria-label="Next playlists" disabled={!hasMore} onClick={() => onChange(page + 1)}><ChevronRight aria-hidden size={17} /></button>
      </div>}
    </div>
    <div className={grid}>
      {playlists.map(playlist => <PlaylistTile key={playlist.id} playlist={playlist} onOpen={onOpen} />)}
    </div>
    {pageCount > 1 && <Pagination page={page} pageCount={pageCount} total={total} count={playlists.length}
      offset={offset} onChange={onChange} className="mx-auto mt-8" />}
  </>;
}

export function PlaylistExplorer({ query, area, locating, languages, vibes, onOpen }: PlaylistContext & { onOpen: OnOpen }) {
  const [search, setSearch] = useState(query);
  const [category, setCategory] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const section = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const regional = regionalPlaylistQueries(area);
  const choices = [...new Set([...regional, ...languages, ...vibes, "", ...topics])];
  const selected = category ?? choices[0];
  const term = search.trim() || selected;

  useEffect(() => {
    if (query) section.current?.scrollIntoView({ block: "start" });
  }, [query]);

  function changePage(next: number) {
    setPage(next);
    section.current?.querySelector("h2")?.focus({ preventScroll: true });
    section.current?.scrollIntoView({ block: "start" });
  }
  function changeSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  return <section ref={section} aria-labelledby="catalogue-playlists" className="@container scroll-mt-[calc(5rem+env(safe-area-inset-top))]">
    <div className="flex flex-col gap-3 @min-[38rem]:flex-row @min-[38rem]:items-center @min-[38rem]:justify-between">
      <h2 id="catalogue-playlists" tabIndex={-1} className="text-2xl font-bold tracking-tight sm:text-3xl">Explore playlists</h2>
      <div className="music-search-field flex min-h-11 items-center gap-2 rounded-full border border-separator bg-surface px-4 @min-[38rem]:w-80">
        <Search aria-hidden size={17} className="shrink-0 text-muted" />
        <input id="playlist-search" ref={input} type="text" role="searchbox" aria-label="Search playlists"
          placeholder="Search playlists" value={search} onChange={e => changeSearch(e.target.value)}
          onKeyDown={e => { if (e.key === "Escape") changeSearch(""); }}
          className="h-10 min-w-0 flex-1 bg-transparent text-base sm:text-sm" />
        {search && <button type="button" aria-label="Clear playlist search" className="grid size-8 place-items-center rounded-full hover:bg-surface-secondary"
          onClick={() => { changeSearch(""); input.current?.focus(); }}><X aria-hidden size={16} /></button>}
      </div>
    </div>
    <div role="group" aria-label="Browse playlists" className="scrollbar-none -mx-1 mb-2 mt-4 flex gap-2 overflow-x-auto px-1 py-1">
      {choices.map(choice => <button type="button" key={choice} aria-pressed={!search.trim() && choice === selected}
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-surface-secondary px-4 text-sm font-medium hover:bg-surface-tertiary aria-pressed:bg-foreground aria-pressed:text-background"
        onClick={() => { setCategory(choice); changeSearch(""); }}>
        {!choice ? <Earth aria-hidden size={16} /> : regional.includes(choice) ? <MapPin aria-hidden size={16} /> : null}
        {regional.includes(choice) && area?.state ? area.name + " · " : ""}{choice || "Featured"}
      </button>)}
    </div>
    <PlaylistPage key={`${page}:${term}`} query={term} page={page} onOpen={onOpen} onChange={changePage}
      debounce={!!search.trim()} waiting={locating && !search.trim() && category === null} />
  </section>;
}
