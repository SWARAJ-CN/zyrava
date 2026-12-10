"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, AudioLines, ChevronRight, Pause, Play, Radio, Search } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { CenteredSpinner, EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import { formatSeconds } from "@/lib/lyrics";
import type { DiscoveryItem, Song } from "@/lib/saavn";

function StationArt({ station, large = false }: { station: DiscoveryItem; large?: boolean }) {
  const [failed, setFailed] = useState("");
  return <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-linear-to-br from-[#294a50] to-[#13272c] text-[#89efd3]",
    large ? "size-20 sm:size-32" : "size-14 sm:size-16")}>
    {station.image && station.image !== failed
      ? <Image src={station.image} alt="" fill sizes={large ? "(min-width:640px) 128px, 80px" : "64px"} className="object-cover" onError={() => setFailed(station.image)} />
      : <Radio className="size-1/2" />}
  </span>;
}

interface RadioProps {
  selected: DiscoveryItem | null;
  onSelect: (station: DiscoveryItem | null) => void;
  items: DiscoveryItem[];
  songs: Song[];
  loading: boolean;
  error?: string;
  retry: () => void;
}

export function RadioView({ selected, onSelect, items, songs, loading, error, retry }: RadioProps) {
  const [query, setQuery] = useState("");
  const { startQueue, current, playing, togglePlay } = useMusicPlayer();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStation = useRef("");
  const currentIndex = songs.findIndex(song => song.id === current?.id);
  const stationPlaying = currentIndex >= 0 && playing;

  useEffect(() => {
    if (selected) {
      heading.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: "start" });
    }
  }, [selected]);

  useEffect(() => {
    if (!selected && !loading && previousStation.current) {
      const selector = '[data-station="' + CSS.escape(previousStation.current) + '"]';
      const stationButton = section.current?.querySelector<HTMLButtonElement>(selector);
      if (stationButton) {
        stationButton.focus();
        previousStation.current = "";
      }
    }
  }, [selected, loading]);

  function playTrack(index: number) {
    if (!selected || !songs[index]) return;
    if (index === currentIndex) togglePlay();
    else startQueue(songs, selected.title, index);
  }

  const filter = query.trim().toLowerCase();
  const stations = items.filter(station =>
    [station.title, station.language, station.subtitle].some(value => value?.toLowerCase().includes(filter))
  );

  let content;
  if (loading) {
    content = <CenteredSpinner label={selected ? "Loading station tracks…" : "Loading stations…"} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load this station" : "Couldn’t load stations"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section aria-label="Station tracks">
      <h3 className="mb-3 text-xl font-bold tracking-tight">Station tracks</h3>
      <ol className="snow-card divide-y divide-separator overflow-hidden rounded-2xl border border-separator bg-surface">
        {songs.map((song, index) => {
          const active = index === currentIndex;
          const action = active && playing ? "Pause" : active ? "Resume" : "Play";
          return <li key={song.id}>
            <button type="button" aria-label={action + " " + song.title} onClick={() => playTrack(index)}
              className={cn("flex min-h-16 w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-secondary focus-visible:-outline-offset-2 sm:px-5", active && "bg-brand-soft")}>
              <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full", active ? "bg-accent text-accent-foreground" : "bg-surface-secondary text-muted")}>
                {active && playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere text-sm font-semibold">{song.title}</span>
                {song.artist && <span className="block truncate text-xs text-muted">{song.artist}</span>}
              </span>
              {active && <AudioLines aria-label={playing ? "Playing" : "Paused"} className="size-4 shrink-0 text-brand" />}
              {song.duration > 0 && <span className="text-xs tabular-nums text-muted">{formatSeconds(song.duration)}</span>}
            </button>
          </li>;
        })}
      </ol>
    </section>;
  } else if (selected || !items.length) {
    content = <EmptyState icon={<Radio />} title={selected ? "No station tracks available" : "No stations available"} />;
  } else if (!stations.length) {
    content = <EmptyState title="No matching stations" action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} />;
  } else {
    content = <ul aria-label="Radio stations" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {stations.map(station => <li key={station.id} className="min-w-0">
        <button type="button" data-station={station.id} aria-label={"Open station " + station.title}
          onClick={() => { previousStation.current = station.id; onSelect(station); }}
          className="snow-card group flex h-full w-full items-center gap-3 rounded-2xl border border-separator bg-surface p-3 text-start transition-colors hover:border-brand hover:bg-surface-secondary">
          <StationArt station={station} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 wrap-anywhere text-base font-bold leading-tight">{station.title}</span>
            {station.subtitle && <span className="mt-1 block truncate text-xs text-muted">{station.subtitle}</span>}
            {station.language && station.language.toLowerCase() !== station.subtitle?.toLowerCase() &&
              <span className="mt-1 block truncate text-xs font-medium text-brand capitalize">{station.language}</span>}
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted group-hover:text-foreground" />
        </button>
      </li>)}
    </ul>;
  }

  return <section ref={section} aria-label="Radio" className="mt-5 min-w-0 scroll-mt-4">
    {selected && <Button variant="ghost" size="sm" className="mb-3" onClick={() => onSelect(null)}><ArrowLeft aria-hidden size={16} />Back to stations</Button>}
    <header className="winter-music-header mb-5 overflow-hidden rounded-3xl bg-linear-to-br from-[#254342] via-[#14312f] to-[#0c2026] text-white">
      <div className="flex flex-wrap items-center gap-4 p-5 sm:gap-6 sm:p-7">
        {selected && <StationArt station={selected} large />}
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="wrap-anywhere text-2xl font-bold leading-tight tracking-tight sm:text-4xl">{selected?.title ?? "Station directory"}</h2>
          {selected?.subtitle && <p className="mt-1 text-sm text-white/80">{selected.subtitle}</p>}
          {selected?.language && selected.language.toLowerCase() !== selected.subtitle?.toLowerCase() &&
            <p className="mt-1 text-xs font-medium text-[#a1ebcb] capitalize">{selected.language}</p>}
          {selected && songs.length > 0 && <Button size="sm" className="mt-3" onClick={() => playTrack(Math.max(0, currentIndex))}>
            {stationPlaying ? <Pause aria-hidden size={15} /> : <Play aria-hidden size={15} fill="currentColor" />}
            {stationPlaying ? "Pause station" : currentIndex >= 0 ? "Resume station" : "Play station"}
          </Button>}
        </div>
        {!selected && <label className="music-search-field flex min-h-11 w-full items-center gap-2 rounded-xl border border-white/25 bg-black/25 px-3 sm:w-64">
          <Search aria-hidden size={16} />
          <input type="search" aria-label="Find a station" placeholder="Search stations or languages" value={query}
            onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-white/70" />
        </label>}
      </div>
      <div aria-hidden className="relative mx-5 h-4 border-b border-white/20 bg-[repeating-linear-gradient(90deg,rgba(171,220,205,.45)_0_1px,transparent_1px_9px)] sm:mx-7">
        <span className="absolute bottom-0 start-[38%] h-5 w-1 rounded-t-full bg-[#88f2c8]" />
      </div>
    </header>
    {content}
  </section>;
}
