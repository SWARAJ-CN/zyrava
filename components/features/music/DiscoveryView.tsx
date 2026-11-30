"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ChevronLeft, Mic, Music2, Pause, Play, Radio, Users } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { CenteredSpinner, EmptyState } from "@/components/ui/Feedback";
import { formatRuntime } from "@/lib/format";
import type { DiscoveryItem, DiscoverySection, Song } from "@/lib/saavn";

const sections = {
  podcasts: { title: "Podcasts", tracks: "Episodes", icon: Mic },
  artists: { title: "Top Artists", tracks: "Popular tracks", icon: Users },
  radio: { title: "Radio", tracks: "Station tracks", icon: Radio },
};

type CatalogueResult = { items?: DiscoveryItem[]; songs?: Song[]; error?: string };

export function DiscoveryView({ section }: { section: DiscoverySection }) {
  const [selected, setSelected] = useState<DiscoveryItem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: CatalogueResult } | null>(null);
  const { startQueue, current, playing } = useMusicPlayer();
  const { title, tracks, icon: SectionIcon } = sections[section];
  const params = new URLSearchParams({ section });
  if (selected) {
    params.set("id", selected.id);
    if (selected.season) params.set("season", selected.season);
    if (selected.language) params.set("language", selected.language);
  }
  const url = `/api/music/discover?${params}`;
  const key = `${url}#${attempt}`;
  const data = result?.key === key ? result.data : null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        const payload: CatalogueResult = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load the catalogue.");
        if (!controller.signal.aborted) setResult({ key, data: payload });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, data: { error: error instanceof Error ? error.message : "Could not load the catalogue." } });
      }
    }
    void load();
    return () => controller.abort();
  }, [url, key]);

  const songs = data?.songs ?? [];
  let content;
  if (!data) {
    content = <CenteredSpinner label={`Loading ${selected ? tracks.toLowerCase() : title.toLowerCase()}…`} />;
  } else if (data.error) {
    content = <EmptyState title="Couldn’t load this selection" description={data.error}
      action={<Button variant="secondary" onClick={() => setAttempt(n => n + 1)}>Retry</Button>} />;
  } else if (selected && songs.length) {
    content = (
      <ol className="divide-y divide-separator rounded-2xl border border-separator bg-surface px-2">
        {songs.map((song, index) => {
          const active = current?.id === song.id;
          const Action = active && playing ? Pause : Play;
          return <li key={song.id}>
            <button type="button" aria-label={`${active && playing ? "Pause" : "Play"} ${song.title}`}
              onClick={() => startQueue(songs, selected.title, index)}
              className="flex min-h-16 w-full items-center gap-3 rounded-xl p-2 text-start hover:bg-surface-secondary">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground">
                <Action aria-hidden className="size-4 fill-current" />
              </span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{song.title}</span>
                <span className="block truncate text-xs text-muted">{song.artist}</span></span>
              {song.duration > 0 && <span className="shrink-0 text-xs tabular-nums text-muted">{formatRuntime(song.duration)}</span>}
            </button>
          </li>;
        })}
      </ol>
    );
  } else if (selected) {
    content = <EmptyState title={`No ${tracks.toLowerCase()} available`} />;
  } else if (data.items?.length) {
    content = (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {data.items.map(item => <li key={item.id}>
          <button type="button" onClick={() => setSelected(item)}
            className="group flex h-full w-full flex-col gap-3 rounded-2xl border border-separator bg-surface p-3 text-start transition-colors hover:bg-surface-secondary">
            <Cover item={item} round={section === "artists"} />
            <span className="min-w-0"><span className="block text-sm font-semibold">{item.title}</span>
              {item.subtitle && <span className="mt-1 block text-xs text-muted">{item.subtitle}</span>}</span>
          </button>
        </li>)}
      </ul>
    );
  } else {
    content = <EmptyState title={`No ${title.toLowerCase()} available`} icon={<SectionIcon className="size-5" />} />;
  }

  return <section aria-label={title} className="mt-5">
    {selected && <header className="mb-5">
      <button type="button" onClick={() => setSelected(null)} className="mb-3 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-muted hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden />Back to {title}
      </button>
      <div className="flex items-center gap-4">
        <Cover item={selected} round={section === "artists"} small />
        <div className="min-w-0">
          <h2 className="break-words text-2xl font-bold tracking-tight">{selected.title}</h2>
          <p className="mt-1 text-sm text-muted">{tracks}</p>
        </div>
      </div>
    </header>}
    {content}
  </section>;
}

function Cover({ item, round, small }: { item: DiscoveryItem; round: boolean; small?: boolean }) {
  return <span aria-hidden className={`relative grid aspect-square shrink-0 place-items-center overflow-hidden bg-accent-soft text-accent-soft-foreground ${small ? "w-16" : "w-full"} ${round ? "rounded-full" : "rounded-xl"}`}>
    {item.image ? <Image src={item.image} alt="" fill sizes={small ? "64px" : "(max-width:640px) 45vw, 200px"} className="object-cover" /> : <Music2 className="size-6" />}
  </span>;
}
