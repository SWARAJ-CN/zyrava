"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Pause, Play, Radio, Search } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { DiscoverySkeleton } from "./DiscoverySkeleton";
import { EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import { Card } from "@/components/ui/Card";
import { HomeTrackCards } from "./HomeTrackCards";
import type { DiscoveryItem, Song } from "@/lib/saavn";
import styles from "./RadioView.module.css";

// Each trace repeats after 240 units, so the dial can scroll without a jump.
const signalTrace = "c20 0 20 -14 40 -14s20 32 40 32 20 -46 40 -46 20 38 40 38 20 -18 40 -18 20 8 40 8";

function SignalBackground() {
  return <div aria-hidden="true" className={styles.signal}>
    <svg viewBox="0 0 480 76" preserveAspectRatio="none" className={styles.traces}>
      <g className={styles.farTrace}><path d={`M-240 42 ${signalTrace} ${signalTrace} ${signalTrace} ${signalTrace}`} /></g>
      <g className={styles.nearTrace}><path d={`M0 34 ${signalTrace} ${signalTrace} ${signalTrace}`} /></g>
    </svg>
    <span className={styles.scale} />
  </div>;
}

function StationArt({ station, large = false }: { station: DiscoveryItem; large?: boolean }) {
  const [failed, setFailed] = useState("");
  return <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-linear-to-br from-[#294a50] to-[#13272c] text-[color:var(--listener-dark,#89efd3)]",
    large ? "size-20 sm:size-32" : "size-14 sm:size-16")}>
    {station.image && station.image !== failed
      ? <Image src={station.image} alt="" fill sizes={large ? "(min-width:640px) 128px, 80px" : "64px"} className="object-cover" onError={() => setFailed(station.image)} />
      : <span className="text-lg font-bold">{station.title.trim().slice(0, 1)}</span>}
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
  const { startQueue, current, playing, togglePlay, radioStation } = useMusicPlayer();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStation = useRef("");
  const currentIndex = selected && selected.id === radioStation?.id ? songs.findIndex(song => song.id === current?.id) : -1;
  const stationPlaying = currentIndex >= 0 && playing;
  const tuned = !!current && !!radioStation && (!selected || selected.id === radioStation.id);

  const heroStation = selected ?? (tuned ? radioStation : null);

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
    else startQueue(songs, selected.title, index, { station: selected });
  }

  const filter = query.trim().toLowerCase();
  const stations = items.filter(station =>
    [station.title, station.language, station.subtitle].some(value => value?.toLowerCase().includes(filter))
  );

  let content;
  if (loading) {
    content = <DiscoverySkeleton section="radio" detail={!!selected} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load this station" : "Couldn’t load stations"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section aria-label="Station tracks">
      <h3 className="mb-3 text-xl font-bold tracking-tight">Station tracks</h3>
      <Card className="rounded-2xl border border-separator">
        <HomeTrackCards songs={songs} activeId={songs[currentIndex]?.id ?? null} onPlay={playTrack} />
      </Card>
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
    <header className={cn(styles.hero, "winter-music-header mb-5 overflow-hidden rounded-3xl text-white")} data-state={tuned ? playing ? "playing" : "paused" : "idle"}>
      <SignalBackground />
      <div className="relative flex flex-wrap items-center gap-3 p-4 sm:gap-5 sm:px-7 sm:py-6">
        {heroStation && <StationArt station={heroStation} large />}
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="wrap-anywhere text-2xl font-bold leading-tight tracking-tight sm:text-4xl">{heroStation?.title ?? "Station directory"}</h2>
          {tuned && <p className="mt-1 truncate text-sm text-emerald-100">{current.title}</p>}
          {selected?.subtitle && <p className="mt-1 text-sm text-white/80">{selected.subtitle}</p>}
          {selected?.language && selected.language.toLowerCase() !== selected.subtitle?.toLowerCase() &&
            <p className="mt-1 text-xs font-medium text-[color:var(--listener-dark,#a1ebcb)] capitalize">{selected.language}</p>}
          {selected && songs.length > 0 && <Button size="sm" className="mt-3" onClick={() => playTrack(Math.max(0, currentIndex))}>
            {stationPlaying ? <Pause aria-hidden size={15} /> : <Play aria-hidden size={15} fill="currentColor" />}
            {stationPlaying ? "Pause station" : currentIndex >= 0 ? "Resume station" : "Play station"}
          </Button>}
          {!selected && tuned && <Button variant="secondary" size="sm" className="mt-2" onClick={togglePlay}>
            {playing ? <Pause aria-hidden size={15} /> : <Play aria-hidden size={15} />}
            {playing ? "Pause station" : "Resume station"}
          </Button>}
        </div>
        {!selected && <label className="music-search-field flex min-h-11 w-full items-center gap-2 rounded-xl border border-white/25 bg-black/25 px-3 sm:w-64">
          <Search aria-hidden size={16} />
          <input type="search" aria-label="Find a station" placeholder="Search stations or languages" value={query}
            onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-white/70" />
        </label>}
      </div>
    </header>
    {content}
  </section>;
}
