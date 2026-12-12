"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight, Pause, Play, Search, UserRound } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { HomeTrackCards, type ViewMode } from "./HomeTrackCards";
import { DiscoverySkeleton } from "./DiscoverySkeleton";
import { EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import type { DiscoveryItem, Song } from "@/lib/saavn";

import styles from "./TopArtistsView.module.css";

function ArtistPortrait({ artist, className, sizes }: {
  artist: DiscoveryItem;
  className: string;
  sizes: string;
}) {
  const [failedImage, setFailedImage] = useState("");
  const initials = artist.title.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("");
  return <span aria-hidden className={cn("grid place-items-center overflow-hidden bg-linear-to-br from-[#326858] to-[#14242e] font-bold text-white", className)}>
    {artist.image && artist.image !== failedImage
      ? <Image src={artist.image} alt="" fill sizes={sizes} className="object-cover object-[center_30%]" onError={() => setFailedImage(artist.image)} />
      : <span>{initials || <UserRound />}</span>}
  </span>;
}

function SleevePortrait({ artist }: { artist: DiscoveryItem }) {
  return <span aria-hidden className={styles.record}>
    <ArtistPortrait artist={artist} sizes="(max-width: 640px) 100px, 160px" className={styles.recordLabel} />
  </span>;
}

interface TopArtistsProps {
  selected: DiscoveryItem | null;
  onSelect: (artist: DiscoveryItem | null) => void;
  items: DiscoveryItem[];
  songs: Song[];
  view: ViewMode;
  loading: boolean;
  error?: string;
  retry: () => void;
}

export function TopArtistsView({ selected, onSelect, items, songs, view, loading, error, retry }: TopArtistsProps) {
  const { startQueue, current, playing, togglePlay } = useMusicPlayer();
  const [query, setQuery] = useState("");
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef("");
  const activeIndex = songs.findIndex(song => song.id === current?.id);
  const activePlaying = activeIndex >= 0 && playing;
  const filter = query.trim().toLowerCase();

  useEffect(() => {
    if (selected) {
      heading.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: "start" });
    }
  }, [selected]);

  useEffect(() => {
    if (!selected && !loading && returnTo.current) {
      const card = section.current?.querySelector<HTMLButtonElement>(`[data-artist-id="${CSS.escape(returnTo.current)}"]`);
      card?.focus();
      if (card) returnTo.current = "";
    }
  }, [selected, loading]);

  function playTrack(index: number) {
    if (!selected || !songs[index]) return;
    if (index === activeIndex) togglePlay();
    else startQueue(songs, selected.title, index);
  }

  let content;
  if (loading) {
    content = <DiscoverySkeleton section="artists" detail={!!selected} view={view} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load popular tracks" : "Couldn’t load artists"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section className="mt-6" aria-label="Popular tracks">
      <h3 className="mb-3 text-xl font-bold tracking-tight">Popular tracks</h3>
      <Card className="rounded-2xl border border-separator">
        <HomeTrackCards songs={songs} view={view} activeId={current?.id ?? null} onPlay={playTrack} />
      </Card>
    </section>;
  } else if (selected || !items.length) {
    content = <EmptyState icon={<UserRound />} title={selected ? "No popular tracks available" : "No artists available"} />;
  } else {
    const matches = items.map((artist, index) => ({ artist, rank: index + 1 }))
      .filter(({ artist }) => artist.title.toLowerCase().includes(filter));
    content = <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <label className="music-search-field flex min-h-11 w-full items-center gap-2 rounded-full border border-separator bg-surface px-4 text-muted sm:w-80">
          <Search aria-hidden size={16} />
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Find an artist"
            placeholder="Find an artist" className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted" />
        </label>
      </div>
      {matches.length ? <ol className={styles.grid}>
        {matches.map(({ artist, rank }) => {
          const featured = rank === 1 && !filter;
          return <li key={artist.id} value={rank} className={featured ? styles.featured : "min-w-0"}>
            <button type="button" data-artist-id={artist.id} aria-label={`View ${artist.title}, ranked ${rank}`}
              onClick={() => { returnTo.current = artist.id; onSelect(artist); }}
              className={cn("snow-card group w-full text-start", featured ? styles.sleeve : styles.artistRow)}>
              {featured ? <SleevePortrait artist={artist} /> : <ArtistPortrait artist={artist} sizes="52px"
                className="relative size-[52px] shrink-0 rounded-full text-lg" />}
              <span className={featured ? styles.sleeveCopy : "min-w-0 flex-1"}>
                <span className={featured ? styles.leadRank : "block text-xs font-semibold tabular-nums text-brand"}>#{rank}</span>
                <span className={featured ? styles.sleeveTitle : "block truncate text-base font-semibold"}>{artist.title}</span>
                {artist.subtitle && <span className={featured ? styles.subtitle : "block truncate text-xs text-muted"}>{artist.subtitle}</span>}
              </span>
              {featured ? <ArrowUpRight aria-hidden className={styles.openIcon} /> :
                <ChevronRight aria-hidden size={16} className="shrink-0 text-muted group-hover:text-brand" />}
            </button>
          </li>;
        })}
      </ol> : <EmptyState title="No matching artists" action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} />}
    </>;
  }

  return <section ref={section} aria-label="Top Artists" className="mt-5 min-w-0 scroll-mt-4">
    {selected && <>
      <Button variant="ghost" size="sm" className="mb-3" onClick={() => onSelect(null)}><ArrowLeft aria-hidden size={16} />Back to artists</Button>
      <header className={cn("snow-card", styles.sleeve)}>
        <SleevePortrait artist={selected} />
        <div className={styles.sleeveCopy}>
          <h2 ref={heading} tabIndex={-1} className={styles.sleeveTitle}>{selected.title}</h2>
          {selected.subtitle && <p className={styles.subtitle}>{selected.subtitle}</p>}
          {!!songs.length && <Button className="mt-3" size="sm" onClick={() => playTrack(Math.max(0, activeIndex))}>
            {activePlaying ? <Pause aria-hidden size={15} /> : <Play aria-hidden size={15} fill="currentColor" />}
            {activePlaying ? "Pause" : activeIndex >= 0 ? "Resume" : "Play top tracks"}
          </Button>}
        </div>
      </header>
    </>}
    {content}
  </section>;
}
