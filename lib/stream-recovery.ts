import type { Song } from "./saavn";

/** A candidate list belongs to one play of one recording, including old saved queue rows. */
export function createStreamRecovery(song: Song, resolve: (id: string) => Promise<string[]>) {
  const tried = new Set([song.streamUrl]);
  const remaining = [...(song.streamAlternates ?? [])];
  let refreshed = false;
  let pending: Promise<string | null> | undefined;
  async function advance(): Promise<string | null> {
    for (;;) {
      const url = remaining.shift();
      if (url !== undefined) {
        if (!/^https?:\/\//i.test(url) || tried.has(url)) continue;
        tried.add(url);
        return url;
      }
      if (refreshed) return null;
      refreshed = true;
      remaining.push(...await resolve(song.id));
    }
  }
  return () => {
    pending ??= advance().catch(() => null).finally(() => { pending = undefined; });
    return pending;
  };
}

export async function refreshRecordingUrls(id: string): Promise<string[]> {
  const response = await fetch("/api/music/streams/" + encodeURIComponent(id), {
    cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return [];
  const data = await response.json();
  return Array.isArray(data.urls) ? data.urls.filter((url: unknown) => typeof url === "string") : [];
}

// A failed recording can return when the CDN recovers. This only affects discovery in this tab.
const unavailableUntil = new Map<string, number>();
export function rememberStreamFailure(id: string) {
  const now = Date.now();
  for (const [key, until] of unavailableUntil) if (until <= now) unavailableUntil.delete(key);
  unavailableUntil.set(id, now + 10 * 60_000);
}
export function clearStreamFailure(id: string) {
  unavailableUntil.delete(id);
}
export function availableForDiscovery(song: Song) {
  return (unavailableUntil.get(song.id) ?? 0) <= Date.now();
}
