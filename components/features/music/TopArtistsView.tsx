"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, AudioLines, Pause, Play, Search, UserRound } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { CenteredSpinner, EmptyState } from "@/components/ui/Feedback";
import { cn } from "@/lib/cn";
import { formatSeconds } from "@/lib/lyrics";
import type { DiscoveryItem, Song } from "@/lib/saavn";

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

interface TopArtistsProps {
  selected: DiscoveryItem | null;
  onSelect: (artist: DiscoveryItem | null) => void;
  items: DiscoveryItem[];
  songs: Song[];
  loading: boolean;
  error?: string;
  retry: () => void;
}

export function TopArtistsView({ selected, onSelect, items, songs, loading, error, retry }: TopArtistsProps) {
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
    content = <CenteredSpinner label={selected ? "Loading popular tracks…" : "Loading artists…"} />;
  } else if (error) {
    content = <EmptyState title={selected ? "Couldn’t load popular tracks" : "Couldn’t load artists"} description={error}
      action={<Button variant="secondary" onClick={retry}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = <section className="mt-6" aria-label="Popular tracks">
      <h3 className="mb-3 text-xl font-bold tracking-tight">Popular tracks</h3>
      <ol className="snow-card divide-y divide-separator overflow-hidden rounded-2xl border border-separator bg-surface">
        {songs.map((song, index) => {
          const active = index === activeIndex;
          const action = active && playing ? "Pause" : active ? "Resume" : "Play";
          return <li key={song.id}>
            <button type="button" aria-label={action + " " + song.title} onClick={() => playTrack(index)}
              className={cn("flex min-h-16 w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-secondary focus-visible:-outline-offset-2 sm:px-5", active && "bg-brand-soft")}>
              <span aria-hidden className="grid w-5 shrink-0 place-items-center text-xs tabular-nums text-muted">
                {active ? <AudioLines className="size-4 text-brand" /> : index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block wrap-anywhere text-sm font-semibold", active && "text-brand")}>{song.title}</span>
                <span className="mt-0.5 block truncate text-xs text-muted">{song.artist || song.album}</span>
              </span>
              {song.duration > 0 && <span className="text-xs tabular-nums text-muted">{formatSeconds(song.duration)}</span>}
              <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-full", active ? "bg-accent text-accent-foreground" : "bg-surface-secondary")}>
                {active && playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              </span>
            </button>
          </li>;
        })}
      </ol>
    </section>;
  } else if (selected || !items.length) {
    content = <EmptyState icon={<UserRound />} title={selected ? "No popular tracks available" : "No artists available"} />;
  } else {
    const matches = items.map((artist, index) => ({ artist, rank: index + 1 }))
      .filter(({ artist }) => artist.title.toLowerCase().includes(filter));
    content = <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold tracking-tight">Artist chart</h2>
        <label className="music-search-field flex min-h-11 w-full items-center gap-2 rounded-xl border border-separator bg-surface px-3 text-muted sm:w-64">
          <Search aria-hidden size={16} />
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Find an artist"
            placeholder="Find an artist" className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted" />
        </label>
      </div>
      {matches.length ? <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {matches.map(({ artist, rank }) => {
          const featured = rank === 1 && !filter;
          return <li key={artist.id} value={rank} className={cn("min-w-0", featured && "col-span-2")}>
            <button type="button" data-artist-id={artist.id} aria-label={`View ${artist.title}, ranked ${rank}`}
              onClick={() => { returnTo.current = artist.id; onSelect(artist); }}
              className={cn("snow-card group relative isolate block w-full overflow-hidden rounded-2xl text-start text-white focus-visible:outline-offset-2",
                featured ? "aspect-[2.1]" : "aspect-square")}>
              <ArtistPortrait artist={artist} sizes={featured ? "(max-width:640px) 92vw, 42vw" : "(max-width:640px) 45vw, 22vw"}
                className="absolute inset-0 -z-20 text-4xl motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.035]" />
              <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/95 via-black/45 to-transparent" />
              <span className="absolute start-3 top-3 rounded-full bg-black/65 px-2 py-1 text-xs font-semibold tabular-nums">#{rank}</span>
              <span className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4">
                <span className={cn("line-clamp-2 wrap-anywhere font-bold leading-tight tracking-tight", featured ? "text-2xl sm:text-3xl" : "text-base sm:text-xl")}>{artist.title}</span>
                {artist.subtitle && <span className="mt-1 block truncate text-xs text-white/85">{artist.subtitle}</span>}
              </span>
            </button>
          </li>;
        })}
      </ol> : <EmptyState title="No matching artists" action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} />}
    </>;
  }

  return <section ref={section} aria-label="Top Artists" className="mt-5 min-w-0 scroll-mt-4">
    {selected && <>
      <Button variant="ghost" size="sm" className="mb-3" onClick={() => onSelect(null)}><ArrowLeft aria-hidden size={16} />Back to artists</Button>
      <header className="snow-card flex min-w-0 items-center gap-4 rounded-3xl border border-separator bg-linear-to-br from-brand-soft to-surface p-4 sm:gap-6 sm:p-7">
        <ArtistPortrait artist={selected} sizes="(max-width:640px) 80px, 128px" className="relative size-20 shrink-0 rounded-full text-2xl shadow-field sm:size-32 sm:text-4xl" />
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="wrap-anywhere text-2xl font-bold leading-tight tracking-tight sm:text-4xl">{selected.title}</h2>
          {selected.subtitle && <p className="mt-1 text-sm text-muted">{selected.subtitle}</p>}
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
