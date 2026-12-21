import { after } from "next/server";
import { selectDiscoveryTracks } from "@/lib/discovery-feed";
import { getRegionalTrending, rankTrendingMix } from "@/lib/trending-mix";
import { rankMixDiscovery } from "@/lib/feed-mix";
import { languageKey } from "@/components/features/music/filters";
import { searchSongs, type Song } from "@/lib/saavn";
import { searchRelevance } from "@/lib/search-relevance";
import { stateLanguages } from "@/lib/regional-catalogues";

const pageSize = 10;
interface ChartEntry { "im:name"?: { label?: string }; "im:artist"?: { label?: string } }

async function countryPage(country: string, page: number) {
  const code = country.toLowerCase();
  const response = await fetch(`https://itunes.apple.com/${code}/rss/topsongs/limit=100/json`, {
    next: { revalidate: 3600 }, signal: AbortSignal.timeout(7000),
  });
  if (response.status === 404) return { songs: [], total: 0 };
  if (!response.ok) throw new Error("Chart unavailable");
  const { feed } = await response.json();
  // Some storefronts redirect to a default chart. Never mix that into the local feed.
  if (!feed?.id?.label || new URL(feed.id.label).pathname.split("/")[1]?.toLowerCase() !== code) {
    return { songs: [], total: 0 };
  }
  const chart: ChartEntry[] = Array.isArray(feed.entry) ? feed.entry : feed.entry ? [feed.entry] : [];
  const entries = chart.slice((page - 1) * pageSize, page * pageSize);
  const matches: Song[] = [];
  let failed = 0;
  for (let start = 0; start < entries.length; start += 4) {
    const group = await Promise.allSettled(entries.slice(start, start + 4).map(async entry => {
      const title = entry["im:name"]?.label, artist = entry["im:artist"]?.label;
      if (!title || !artist) return;
      const query = title + " by " + artist;
      const result = await searchSongs(title + " " + artist, 5, 1, { quality: false });
      return result.songs.find(song => searchRelevance(song, query).confident);
    }));
    for (const result of group) {
      if (result.status === "rejected") failed++;
      else if (result.value) matches.push(result.value);
    }
  }
  if (entries.length && failed === entries.length) throw new Error("Catalogue unavailable");
  const ranked = rankTrendingMix([matches], { trending: [], releases: [] });
  return { songs: selectDiscoveryTracks(ranked, pageSize), total: chart.length };
}

async function statePage(languages: string[], page: number) {
  const windowPages = 3;
  const window = Math.floor((page - 1) / windowPages);
  const pools = await Promise.all(languages.map(async (language, index) => {
    const quota = Math.floor(pageSize / languages.length) + Number(index < pageSize % languages.length);
    const size = quota * windowPages;
    const [search, chart] = await Promise.allSettled([
      searchSongs(language + " songs", size, window + 1, { quality: false }),
      getRegionalTrending(language),
    ]);
    const leaders = chart.status === "fulfilled" ? chart.value : [];
    if (search.status === "rejected" && !leaders.length) throw search.reason;
    const key = languageKey(language);
    const hits = search.status === "fulfilled" ? search.value : { songs: [], total: 0 };
    const chartIds = new Set(leaders.map(song => song.id));
    const discovery = hits.songs.filter(song => languageKey(song.language) === key && !chartIds.has(song.id));
    const candidates = [
      ...leaders.slice(window * size, (window + 1) * size),
      ...rankMixDiscovery(discovery, Date.now()),
    ];
    return { songs: selectDiscoveryTracks(candidates, size), total: Math.max(hits.total, leaders.length), quota };
  }));
  const merged: Song[] = [];
  for (let i = 0; i < pageSize * windowPages; i++) for (const pool of pools) if (pool.songs[i]) merged.push(pool.songs[i]);
  const start = ((page - 1) % windowPages) * pageSize;
  const total = pools.length === 1 ? pools[0].total : Math.max(...pools.map(pool => Math.ceil(pool.total / pool.quota))) * pageSize;
  return { songs: merged.slice(start, start + pageSize), total: Math.min(999 * pageSize, total) };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const country = params.get("country") || "";
  const state = params.get("state");
  const page = Number(params.get("page") ?? 1);
  if (!/^[A-Z]{2}$/.test(country) || (state !== null && (country !== "IN" || !Object.hasOwn(stateLanguages, state))) ||
      !Number.isInteger(page) || page < 1 || page > 999) {
    return Response.json({ error: "Invalid music region or page." }, { status: 400 });
  }
  try {
    const data = state ? await statePage(stateLanguages[state], page) : await countryPage(country, page);
    if (page === 1) {
      // Only the catalogue code goes into the daily total. Never forward request headers or cookies.
      after(async () => {
        const api = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");
        await fetch(api + "/api/visits/regional-mix", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: state ?? country }), signal: AbortSignal.timeout(3000),
        }).catch(() => { /* Analytics must not interrupt playback. */ });
      });
    }
    return Response.json(data, { headers: { "Cache-Control": "public, s-maxage=300" } });
  } catch {
    return Response.json({ error: "Regional tracks are temporarily unavailable. Try again." }, { status: 502 });
  }
}
