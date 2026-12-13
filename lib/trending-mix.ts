import { dedupeSongs, getMixHighlights, getPlaylistDetail, type Song } from "@/lib/saavn";
import { languageKey } from "@/components/features/music/filters";
import { mixScore, pickFreshTrending, releaseAgeDays } from "./feed-mix";

// JioSaavn's continuously updated editorial charts (not title-search results).
const charts: Record<string, string> = { English: "1134595537", Hindi: "1134543272", Tamil: "1134651042", Malayalam: "1134705865" };
const regionalCharts: Record<string, string> = {
  ...charts, Telugu: "1134643225", Punjabi: "1134543511", Marathi: "1134710071",
  Kannada: "1134591169", Bengali: "1134638573",
};
const CACHE_MS = 10 * 60 * 1000;
let cached: { at: number; songs: Song[] } | null = null;
let pending: Promise<Song[]> | null = null;

/** Preserve each chart's ranking while giving every language a turn. */
export function interleaveCharts(pools: readonly (readonly Song[])[]): Song[] {
  const ordered: Song[] = [];
  const longest = Math.max(0, ...pools.map((pool) => pool.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const pool of pools) if (pool[rank]) ordered.push(pool[rank]);
  }
  return dedupeSongs(ordered);
}

/** Rank across charts before the API trims the response. A top position
 * matters more than lifetime plays, and a second editorial signal adds weight. */
export function rankTrendingMix(
  pools: Song[][],
  { trending, releases }: { trending: Song[]; releases: Song[] },
  now = Date.now(),
): Song[] {
  const chartScores = new Map<string, number>();
  for (const pool of pools) {
    pool.forEach((song, index) => {
      const score = 50 / (1 + index / 8);
      chartScores.set(song.id, Math.max(score, chartScores.get(song.id) ?? 0));
    });
  }
  const trendingIds = new Set(trending.map(song => song.id));
  const newSongs = releases.filter(song => releaseAgeDays(song, now) <= 45);
  const releaseIds = new Set(newSongs.map(song => song.id));
  const ranked = [...interleaveCharts(pools), ...trending, ...newSongs].map(song => {
    const chart = chartScores.get(song.id) ?? 0;
    const trend = trendingIds.has(song.id) ? 46 : 0;
    const launch = releaseIds.has(song.id) ? 30 : 0;
    const editorial = Math.max(chart, trend, launch) + (chart && trend ? 8 : 0);
    return { song, score: editorial + mixScore(song, now) };
  });
  ranked.sort((a, b) => b.score - a.score);
  return dedupeSongs(ranked.map(entry => entry.song));
}

const chartCache = new Map<string, { until: number; songs: Promise<Song[]> }>();
function cachedChart(id: string, load: () => Promise<Song[]>): Promise<Song[]> {
  const last = chartCache.get(id);
  if (last && Date.now() < last.until) return last.songs;
  const songs = load();
  chartCache.set(id, { until: Date.now() + CACHE_MS, songs });
  const invalidate = () => {
    if (chartCache.get(id)?.songs === songs) chartCache.delete(id);
  };
  void songs.then(rows => { if (!rows.length) invalidate(); }, invalidate);
  return songs;
}

function getLanguageChart(language: string): Promise<Song[]> {
  const id = regionalCharts[language];
  return id ? cachedChart(id, () => chartSongs(id)) : Promise.resolve([]);
}

/** Rank once per language so all numbered pages use the same ordering.
 * Some editorial responses fall back to the catalogue's default language. */
export function getRegionalTrending(language: string): Promise<Song[]> {
  const key = languageKey(language);
  return cachedChart("regional:" + key, async () => {
    const [chart, highlights] = await Promise.all([
      getLanguageChart(language),
      getMixHighlights(key).catch(() => ({ trending: [], releases: [] })),
    ]);
    const local = (song: Song) => languageKey(song.language) === key;
    const now = Date.now();
    const ranked = rankTrendingMix([chart.filter(local)], {
      trending: highlights.trending.filter(local),
      releases: highlights.releases.filter(local),
    }, now);
    return pickFreshTrending(ranked, [], ranked.length, now);
  });
}

/** Charts have a bounded load time; ordinary Mix remains the fallback. */
function chartSongs(id: string): Promise<Song[]> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), 4500);
    getPlaylistDetail(id).then(
      (playlist) => { clearTimeout(timer); resolve(playlist?.songs ?? []); },
      () => { clearTimeout(timer); resolve([]); },
    );
  });
}

export function getTrendingMix(): Promise<Song[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.songs);
  if (pending) return pending;
  pending = Promise.all([
    Promise.all(Object.keys(charts).map(getLanguageChart)),
    getMixHighlights().catch(() => ({ trending: [], releases: [] })),
  ]).then(([pools, highlights]) => {
    const songs = rankTrendingMix(pools, highlights);
    if (songs.length) cached = { at: Date.now(), songs };
    return songs.length ? songs : cached?.songs ?? [];
  }).finally(() => { pending = null; });
  return pending;
}
