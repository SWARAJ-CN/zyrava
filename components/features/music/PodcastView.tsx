"use client";

import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Mic, Pause, Play, Search } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { HomeTrackCards, type ViewMode } from "./HomeTrackCards";
import { DiscoverySkeleton } from "./DiscoverySkeleton";
import { EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import type { DiscoveryItem, Song } from "@/lib/saavn";

function PodcastArtwork({ src, className, sizes }: { src?: string; className: string; sizes: string }) {
  const [failedSource, setFailedSource] = useState("");
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-[#203f40] text-[color:var(--listener-dark,#91edc8)]", className)}>
      {src && src !== failedSource
        ? <Image src={src} alt="" fill sizes={sizes} className="object-cover" onError={() => setFailedSource(src)} />
        : <Mic className="size-1/3" />}
    </span>
  );
}

function ShowHeader({ show, featured, children }: { show: DiscoveryItem; featured: boolean; children?: ReactNode }) {
  return (
    <header className="mobile-art-hero podcast-hero snow-card relative isolate grid min-w-0 grid-cols-[minmax(0,1fr)_26%] items-center gap-x-3 gap-y-3 @lg:grid-cols-[auto_minmax(0,1fr)_20%] overflow-hidden rounded-3xl bg-[#10292d] p-5 text-white @lg:gap-x-6 @lg:p-7">
      <span aria-hidden className="winter-podcast-backdrop pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,#305c58,transparent_65%),linear-gradient(120deg,#173436,#091b23)]" />
      <PodcastArtwork src={show.image} sizes="(max-width: 640px) 56px, 112px" className="podcast-hero-cover col-start-1 row-start-1 size-14 shadow-lg @lg:size-28 @lg:rounded-2xl" />
      <div className="col-start-1 row-start-2 min-w-0 @lg:col-start-2 @lg:row-start-1">
        {featured && <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--listener-dark,#a2edd1)]"><Mic aria-hidden size={14} />Featured show</p>}
        <h2 className="wrap-anywhere text-xl font-bold leading-tight tracking-tight sm:text-3xl">{show.title}</h2>
        {show.subtitle && <p className="mt-1.5 text-sm text-white/75">{show.subtitle}</p>}
        {children && <div className="mt-4">{children}</div>}
      </div>
      <Image src="/podcast-studio-mic.webp" alt="" width={419} height={480} unoptimized
        className="hero-illustration pointer-events-none col-start-2 row-span-2 row-start-1 max-h-36 w-full rotate-6 select-none object-contain @lg:col-start-3 @lg:row-span-1 @lg:max-h-44" />
    </header>
  );
}

export function PodcastView({ selected, onSelect, items, songs, view, error, loading, retry }: {
  selected: DiscoveryItem | null;
  onSelect: (show: DiscoveryItem | null) => void;
  items: DiscoveryItem[];
  songs: Song[];
  view: ViewMode;
  error?: string;
  loading: boolean;
  retry: () => void;
}) {
  const { startQueue, togglePlay, current, playing } = useMusicPlayer();
  const [query, setQuery] = useState("");
  const sectionRef = useRef<HTMLElement>(null);
  const filter = query.trim().toLowerCase();

  function openShow(show: DiscoveryItem) {
    onSelect(show);
    sectionRef.current?.scrollIntoView({ block: "start" });
  }

  const currentIndex = songs.findIndex(episode => episode.id === current?.id);
  function playEpisode(index: number) {
    if (!selected) return;
    if (index === currentIndex) togglePlay();
    else startQueue(songs, selected.title, index);
  }

  let content;
  if (loading) {
    content = <DiscoverySkeleton section="podcasts" detail={!!selected} view={view} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load episodes" : "Couldn’t load podcasts"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section aria-label="Episodes" className="mt-6">
      <h3 className="mb-3 flex items-baseline gap-2 text-xl font-bold">Episodes <span className="text-sm font-normal text-muted">{songs.length}</span></h3>
      <Card className="rounded-2xl border border-separator">
        <HomeTrackCards songs={songs} view={view} activeId={current?.id ?? null} onPlay={playEpisode} fallbackArtwork={selected.image} />
      </Card>
    </section>;
  } else if (selected || !items.length) {
    content = <EmptyState icon={<Mic />} title={selected ? "No episodes available" : "No podcasts available"} />;
  } else {
    const [featured, ...others] = items;
    const matches = filter ? items.filter(show => show.title.toLowerCase().includes(filter)) : others;
    content = <>
      <ShowHeader show={featured} featured>
        <Button size="sm" onClick={() => openShow(featured)}>View episodes <ArrowRight aria-hidden size={15} /></Button>
      </ShowHeader>
      {items.length > 1 && <section aria-label="Browse shows" className="mt-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-bold tracking-tight">Browse shows</h3>
          <label className="music-search-field flex min-h-11 w-full items-center gap-2 rounded-xl border border-separator bg-surface px-3 text-muted sm:w-64">
            <Search aria-hidden size={16} />
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Find a podcast"
              placeholder="Find a podcast" className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted" />
          </label>
        </div>
        {matches.length ? <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {matches.map(show => <li key={show.id} className="min-w-0">
            <button type="button" onClick={() => openShow(show)} aria-label={`View episodes of ${show.title}`}
              className="snow-card group flex h-full min-h-20 w-full items-center gap-3 rounded-2xl border border-separator bg-surface p-2.5 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-brand">
              <PodcastArtwork src={show.image} sizes="60px" className="size-14 sm:size-[60px]" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 wrap-anywhere text-sm font-bold leading-snug">{show.title}</span>
                {show.subtitle && <span className="mt-1 block text-xs text-muted">{show.subtitle}</span>}
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted group-hover:text-foreground" />
            </button>
          </li>)}
        </ul> : <EmptyState title="No matching podcasts" action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} />}
      </section>}
    </>;
  }

  return <section ref={sectionRef} aria-label="Podcasts" className="@container mt-5 min-w-0 scroll-mt-4">
    {selected && <>
      <Button variant="ghost" size="sm" className="mb-3" onClick={() => onSelect(null)}><ArrowLeft aria-hidden size={15} />Back to podcasts</Button>
      <ShowHeader show={selected} featured={false}>
        {songs.length > 0 && <Button size="sm" onClick={() => playEpisode(Math.max(0, currentIndex))}>
          {currentIndex >= 0 && playing ? <Pause aria-hidden className="size-4 fill-current" /> : <Play aria-hidden className="size-4 fill-current" />}
          {currentIndex < 0 ? "Play show" : playing ? "Pause" : "Resume"}
        </Button>}
      </ShowHeader>
    </>}
    {content}
  </section>;
}
