import type { Song } from "@/lib/saavn";

/** Shuffle each catalogue and interleave them so the opening page spans languages.
 * Copies the inputs: cached API results must keep their original search order.
 */
export function mixFeedPools<T>(pools: readonly (readonly T[])[], random = Math.random): T[] {
  const shuffle = <V>(values: readonly V[]): V[] => {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const shuffled = shuffle(pools.map((pool) => shuffle(pool)));
  const result: T[] = [];
  const longest = Math.max(0, ...shuffled.map((pool) => pool.length));
  for (let row = 0; row < longest; row++) {
    for (const pool of shuffled) {
      if (row < pool.length) result.push(pool[row]);
    }
  }
  return result;
}


export const MIX_HISTORY_KEY = "zyrava:mix-recent:v1";
export function readMixHistory(raw: string | null): string[] {
  try {
    const values: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(values) ? values.filter((id): id is string => typeof id === "string").slice(0, 30) : [];
  } catch { return []; }
}

export function releaseAgeDays(song: Song, now: number): number {
  const age = song.releaseDate ? (now - Date.parse(song.releaseDate)) / 86_400_000 : Infinity;
  return age >= 0 ? age : Infinity;
}

/** Lifetime plays grow with age. Compress that advantage and reward releases
 * attracting listeners quickly, with a one-week floor for launch-day spikes. */
export function mixScore(song: Song, now: number): number {
  const days = releaseAgeDays(song, now);
  const plays = song.playCount ?? 0;
  const popularity = Math.min(16, 2 * Math.log10(1 + plays));
  const pace = Math.min(12, 2.5 * Math.log10(1 + plays / Math.max(7, days)));
  const freshness = days === Infinity
    ? (!song.releaseDate && Number(song.year) === new Date(now).getUTCFullYear() ? 6 : 0)
    : 28 * Math.exp(-days / 75);
  return popularity + pace + freshness;
}

/** Compare the best song in each language before taking a second from one.
 * Keep the shuffled input order for ties and when metadata is missing. */
export function rankMixDiscovery(songs: Song[], now: number): Song[] {
  const ranked = songs.map(song => ({ song, score: mixScore(song, now) }))
    .sort((a, b) => b.score - a.score);
  const counts = new Map<string, number>();
  const rounds: Song[][] = [];
  for (const { song } of ranked) {
    const language = song.language.toLowerCase();
    const round = counts.get(language) ?? 0;
    (rounds[round] ??= []).push(song);
    counts.set(language, round + 1);
  }
  return rounds.flat();
}

/** Keep the highest ranked track, then feature a new release and a popular
 * recent hit where available. Rotate artists and languages on refresh. */
export function pickFreshTrending(songs: Song[], previous: string[], limit = 10, now = Date.now()): Song[] {
  const recent = new Set(previous);
  const seen = new Set<string>();
  const pool = songs.filter(song => {
    if (!song.id || seen.has(song.id)) return false;
    seen.add(song.id);
    return true;
  });
  const ordered: Song[] = [];
  const languages = new Map<string, number>();
  const artists = new Set<string>();
  for (const repeat of [false, true]) {
    const remaining = pool.filter(song => recent.has(song.id) === repeat);
    while (remaining.length && ordered.length < limit) {
      let candidates = remaining;
      if (ordered.length === 1) {
        const newReleases = remaining.filter(song => releaseAgeDays(song, now) <= 14);
        if (newReleases.length) candidates = newReleases;
      } else if (ordered.length === 2) {
        const hits = remaining.slice(0, 20)
          .filter(song => releaseAgeDays(song, now) <= 180 && song.playCount)
          .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
        if (hits.length) candidates = hits;
      }
      let best = candidates[0], lowest = Infinity;
      candidates.forEach((song, rank) => {
        const cost = rank + 8 * (languages.get(song.language) ?? 0) + (artists.has(song.artist) ? 12 : 0);
        if (cost < lowest) { lowest = cost; best = song; }
      });
      remaining.splice(remaining.indexOf(best), 1);
      ordered.push(best);
      languages.set(best.language, (languages.get(best.language) ?? 0) + 1);
      artists.add(best.artist);
    }
  }
  return ordered;
}

/** Let the wider catalogue contribute up to three strong picks on the
 * opening page. Keep the rest as backups for missing or unavailable charts. */
export function mixCandidates(
  songs: Song[], trending: Song[], recent: string[], limit: number, now = Date.now(),
): Song[] {
  const discovery = rankMixDiscovery(songs, now);
  if (!trending.length) return discovery;
  const slots = Math.floor(limit / 3);
  const leaders = limit - slots;
  const charts = pickFreshTrending(trending, recent, limit + slots, now);
  const picks = new Set(discovery.filter(song =>
    releaseAgeDays(song, now) <= 45 || mixScore(song, now) >= 10
  ).slice(0, slots));
  return [
    ...charts.slice(0, leaders), ...picks, ...charts.slice(leaders),
    ...discovery.filter(song => !picks.has(song)),
  ];
}
