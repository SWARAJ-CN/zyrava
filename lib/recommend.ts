import { languageKey, matchesVibe, type Vibe } from "@/components/features/music/filters";
import type { Song } from "@/lib/saavn";
import { rankSearchResults } from "./search-relevance";

export interface RankingContext {
  /** Typed search phrase, or "" when browsing a region. */
  query?: string;
  vibes?: Vibe[];
  regionLabels?: string[];
  /** Max tracks from one artist in the result; keeps a page from going stale. */
  artistCap?: number;
}

/** Match any selected language and any selected vibe before ranking or deduplication. */
export function rankSongs(songs: Song[], context: RankingContext = {}): Song[] {
  const labels = context.regionLabels ?? [];
  const vibes = context.vibes ?? [];
  const filterLanguage = labels.length > 0 && !labels.includes("Mix");
  if (context.query?.trim() && !filterLanguage && !vibes.length) {
    return rankSearchResults(songs, context.query);
  }
  const languages = new Set(filterLanguage ? labels.map(languageKey) : []);
  const artistCap = context.artistCap ?? 2;
  const scored = [];
  for (const song of songs) {
    if (languages.size && !languages.has(languageKey(song.language ?? ""))) continue;
    let score = 0;
    for (const vibe of vibes) {
      if (matchesVibe(song, vibe)) score++;
    }
    if (vibes.length && !score) continue;
    scored.push({ song, score, artist: song.artist.toLowerCase() });
  }
  if (context.query?.trim()) return rankSearchResults(scored.map(entry => entry.song), context.query);

  // Stable: equal scores keep the order the catalogue returned them in.
  if (vibes.length > 1) scored.sort((a, b) => b.score - a.score);

  const preferred: Song[] = [];
  const deferred: Song[] = [];
  const perArtist = new Map<string, number>();

  for (const entry of scored) {
    const used = perArtist.get(entry.artist) ?? 0;
    if (used < artistCap) {
      perArtist.set(entry.artist, used + 1);
      preferred.push(entry.song);
    } else {
      deferred.push(entry.song);
    }
  }

  return [...preferred, ...deferred];
}
