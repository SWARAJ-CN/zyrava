import type { PlaylistSummary } from "./saavn";
import type { TasteVector } from "./taste";

type ListeningProfile = Pick<TasteVector, "topArtists" | "seeds" | "language" | "vibe">;

/** One personal lookup alongside the active catalogue, even for long histories. */
export function personalPlaylistQuery(profile: ListeningProfile | null, topic: string) {
  if (!profile) return null;
  const artist = profile.topArtists.find(row => row.score > 0)?.name || profile.seeds[0]?.song.artist;
  const queries = [artist?.split(",")[0], profile.language, profile.vibe?.label];
  for (const candidate of queries) {
    const query = candidate?.trim();
    if (query && query.toLowerCase() !== topic.toLowerCase() && !/^(unknown( artist)?|various artists)$/i.test(query)) {
      return query;
    }
  }
  return null;
}

/** Alternate personal matches with regional or featured picks, keeping each playlist once. */
export function mixPlaylistPicks(personal: PlaylistSummary[], catalogue: PlaylistSummary[]) {
  const picks = new Map<string, PlaylistSummary>();
  for (let index = 0; index < Math.max(personal.length, catalogue.length); index++) {
    for (const item of [personal[index], catalogue[index]]) {
      if (item && !picks.has(item.id)) picks.set(item.id, item);
      if (picks.size === 6) return [...picks.values()];
    }
  }
  return [...picks.values()];
}
