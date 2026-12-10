"use client";

import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, AudioLines, ChevronRight, Clock3, Mic, Pause, Play, Search } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { CenteredSpinner, EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import type { DiscoveryItem, Song } from "@/lib/saavn";

function PodcastArtwork({ src, className, sizes }: { src?: string; className: string; sizes: string }) {
  const [failedSource, setFailedSource] = useState("");
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-[#203f40] text-[#91edc8]", className)}>
      {src && src !== failedSource
        ? <Image src={src} alt="" fill sizes={sizes} className="object-cover" onError={() => setFailedSource(src)} />
        : <Mic className="size-1/3" />}
    </span>
  );
}

function ShowHeader({ show, featured, children }: { show: DiscoveryItem; featured: boolean; children?: ReactNode }) {
  return (
    <header className="snow-card relative isolate flex min-w-0 flex-wrap items-center gap-x-4 gap-y-4 overflow-hidden rounded-3xl bg-[#10292d] p-5 text-white sm:gap-x-7 sm:p-8">
      <span aria-hidden className="winter-podcast-backdrop pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,#305c58,transparent_65%),linear-gradient(120deg,#173436,#091b23)]" />
      <PodcastArtwork src={show.image} sizes="(max-width: 640px) 80px, 144px" className="size-20 shadow-lg sm:size-36 sm:rounded-2xl" />
      <div className="min-w-0 flex-1">
        {featured && <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#a2edd1]"><Mic aria-hidden size={14} />Featured show</p>}
        <h2 className="wrap-anywhere text-xl font-bold leading-tight tracking-tight sm:text-3xl">{show.title}</h2>
        {show.subtitle && <p className="mt-1.5 text-sm text-white/75">{show.subtitle}</p>}
        {children && <div className="mt-4">{children}</div>}
      </div>
    </header>
  );
}

export function PodcastView({ selected, onSelect, items, songs, error, loading, retry }: {
  selected: DiscoveryItem | null;
  onSelect: (show: DiscoveryItem | null) => void;
  items: DiscoveryItem[];
  songs: Song[];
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
    content = <CenteredSpinner label={selected ? "Loading episodes…" : "Loading podcasts…"} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load episodes" : "Couldn’t load podcasts"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section aria-label="Episodes" className="mt-6">
      <h3 className="mb-3 flex items-baseline gap-2 text-xl font-bold">Episodes <span className="text-sm font-normal text-muted">{songs.length}</span></h3>
      <ol className="snow-card divide-y divide-separator overflow-hidden rounded-2xl border border-separator bg-surface">
        {songs.map((episode, index) => {
          const active = index === currentIndex;
          const Action = active && playing ? Pause : Play;
          return <li key={episode.id}>
            <button type="button" aria-label={`${active && playing ? "Pause" : "Play"} ${episode.title}`}
              onClick={() => playEpisode(index)}
              className={cn("flex min-h-20 w-full items-center gap-3 p-3 text-start hover:bg-surface-secondary focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand sm:gap-4 sm:px-5", active && "bg-brand-soft")}>
              <PodcastArtwork src={episode.image || selected.image} sizes="48px" className="size-12" />
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere text-sm font-semibold leading-snug sm:text-base">{episode.title}</span>
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  {active && <span className="inline-flex items-center gap-1 font-semibold text-brand"><AudioLines aria-hidden size={13} />{playing ? "Playing" : "Paused"}</span>}
                  {episode.artist && <span className="min-w-0 truncate">{episode.artist}</span>}
                  {episode.duration > 0 && <span className="inline-flex items-center gap-1 tabular-nums"><Clock3 aria-hidden size={12} />{Math.ceil(episode.duration / 60)} min</span>}
                </span>
              </span>
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", active ? "bg-accent text-accent-foreground" : "bg-surface-secondary text-foreground")}><Action aria-hidden className="size-4 fill-current" /></span>
            </button>
          </li>;
        })}
      </ol>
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

  return <section ref={sectionRef} aria-label="Podcasts" className="mt-5 min-w-0 scroll-mt-4">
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
