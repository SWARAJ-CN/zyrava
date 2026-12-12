"use client";

import { useEffect, useState } from "react";
import { TopArtistsView } from "./TopArtistsView";
import { PodcastView } from "./PodcastView";
import type { ViewMode } from "./HomeTrackCards";
import { RadioView } from "./RadioView";
import type { DiscoveryItem, DiscoverySection, Song } from "@/lib/saavn";

const sections = { podcasts: PodcastView, artists: TopArtistsView, radio: RadioView };

type CatalogueResult = { items?: DiscoveryItem[]; songs?: Song[]; error?: string };

export function DiscoveryView({ section, view }: { section: DiscoverySection; view: ViewMode }) {
  const [selected, setSelected] = useState<DiscoveryItem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: CatalogueResult } | null>(null);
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

  const View = sections[section];
  return <View view={view} selected={selected} onSelect={setSelected} items={data?.items ?? []} songs={data?.songs ?? []}
    loading={!data} error={data?.error} retry={() => setAttempt(n => n + 1)} />;
}
