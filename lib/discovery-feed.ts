import type { Song } from "./saavn";

const edition = /\b(?:re-?mix|karaoke|cover version|instrumental version|sped up|slowed|reverb|ringtone|teaser|promo)\b/i;
const key = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

function leadArtist(song: Song) {
  return key(song.artist.split(/,|\s+(?:feat\.?|ft\.?)\s+/i)[0]);
}

function recordingGroup(song: Song) {
  const base = song.title.replace(/\s*[([](?:from\b[^)\]]*|[^)\]]*(?:remix|karaoke|sped up|slowed|version)[^)\]]*)[)\]]/gi, "")
    .replace(/\s+[-–—]\s+.*\b(?:remix|karaoke|sped up|slowed|version)\b.*$/i, "");
  return key(base || song.title) + "|" + leadArtist(song);
}

function qualityPenalty(song: Song) {
  return (edition.test(song.title + " " + song.album) ? 2 : 0) +
    (song.duration > 0 && song.duration < 45 ? 4 : 0);
}

/** Curate discovery only. Explicit searches keep every requested version. */
export function selectDiscoveryTracks(pool: Song[], limit: number, previous: string[] = []): Song[] {
  const groups = new Map<string, Song>();
  const seenIds = new Set<string>();
  for (const song of pool) {
    if (!song.id || seenIds.has(song.id) || !song.title?.trim() || song.title === "Untitled" ||
        !/^https?:\/\//i.test(song.streamUrl)) continue;
    seenIds.add(song.id);
    const group = recordingGroup(song);
    const existing = groups.get(group);
    if (!existing || qualityPenalty(song) < qualityPenalty(existing)) groups.set(group, song);
  }
  const recent = new Set(previous);
  const candidates = [...groups.values()].map(song => ({
    song, artist: leadArtist(song), album: key(song.album), penalty: qualityPenalty(song) + (recent.has(song.id) ? 3 : 0),
  }));
  const ordered: Song[] = [];
  const artists = new Map<string, number>();
  const albums = new Map<string, number>();
  while (ordered.length < limit && candidates.length) {
    // Reset diversity counts on each ten-song page. Ties retain source ranking.
    if (ordered.length % 10 === 0) { artists.clear(); albums.clear(); }
    let best = 0, least = Infinity;
    candidates.forEach(({ artist, album, penalty }, i) => {
      const score = penalty + (artists.get(artist) || 0) * 2 + (albums.get(album) || 0);
      if (score < least) { least = score; best = i; }
    });
    const [pick] = candidates.splice(best, 1);
    ordered.push(pick.song);
    artists.set(pick.artist, (artists.get(pick.artist) || 0) + 1);
    if (pick.album) albums.set(pick.album, (albums.get(pick.album) || 0) + 1);
  }
  return ordered;
}
