import type { Song } from "./saavn";
import { normalizeSearch, recordingVersion } from "./search-relevance";

export function canMatchSpotifySong(song: Song) {
  return Boolean(song.streamUrl || song.offline || /^spotify-\d+-track-[a-zA-Z0-9]{22}$/.test(song.id));
}

// The same soundtrack credit is commonly written as either "(From …)" or
// "- From …". Leave version labels like live, acoustic and remix intact.
function recordingTitle(value: string) {
  return value.replace(/\s*[(\[]\s*(?:feat\.?|ft\.?|featuring|from)\s+[^)\]]+[)\]]/gi, "")
    .replace(/\s+[-–—]\s+(?:from|feat\.?|ft\.?|featuring)\s+.+$/i, "")
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, "").trim();
}

function key(value: string) {
  return normalizeSearch(value.replace(/&/g, " and ")).replace(/ /g, "");
}

function credits(value: string) {
  return value.split(/\s*(?:,|;|\s+(?:feat\.?|ft\.?|featuring)\s+)\s*/i).map(key).filter(Boolean);
}

function albumKey(value: string) {
  return key(value.replace(/\s*\(original (?:motion picture |film )?soundtrack\)$/i, ""));
}

export function spotifyMatch(source: Song, candidates: Song[]) {
  const artists = credits(source.artist);
  const title = recordingTitle(source.title);
  const version = recordingVersion({ title, album: source.album });
  const wanted = key(title);
  const album = albumKey(source.album);
  if (!artists.length || !wanted) return null;
  let best: Song | null = null;
  let bestScore = -Infinity;
  for (const song of candidates) {
    if (!song.streamUrl && !song.offline) continue;
    const candidate = recordingTitle(song.title);
    if (key(candidate) !== wanted || recordingVersion({ title: candidate, album: song.album }) !== version) continue;
    const performers = credits(song.artist);
    // Catalogue order can put the composer or producer before the singer.
    const primary = performers.includes(artists[0]);
    if (!primary && !artists.includes(performers[0])) continue;
    const difference = Math.abs(source.duration - song.duration);
    // Soundtrack releases sometimes trim a few seconds of silence. Widen
    // the tolerance only for the same album, lead credit, title and version.
    const sameAlbum = Boolean(album && album === albumKey(song.album));
    const tolerance = primary && source.duration >= 150 ? (sameAlbum ? 10 : 5) : 3;
    if (source.duration && (!song.duration || difference > tolerance)) continue;
    if (!source.duration && !primary) continue;
    const overlap = artists.filter(artist => performers.includes(artist)).length;
    const score = overlap * 10 + Number(primary) * 4 + Number(sameAlbum) * 12 - (source.duration ? difference : 0);
    if (score > bestScore) { bestScore = score; best = song; }
  }
  return best;
}

// Index the library once instead of comparing each visible row to every like.
// Titles narrow the candidates, while version, artist and runtime still decide.
export function spotifyLibraryMatches(songs: Song[], library: Song[]) {
  const matches = new Map<string, Song>();
  if (!library.length) return matches;
  const byTitle = new Map<string, Song[]>();
  for (const song of library) {
    const title = key(recordingTitle(song.title));
    const group = byTitle.get(title);
    if (group) group.push(song);
    else byTitle.set(title, [song]);
  }
  for (const song of songs) {
    if (!canMatchSpotifySong(song)) continue;
    const candidates = byTitle.get(key(recordingTitle(song.title)));
    const match = candidates && spotifyMatch(song, candidates);
    if (match) matches.set(song.id, match);
  }
  return matches;
}

export async function findRecordings(query: string, signal: AbortSignal) {
  const q = query.trim().slice(0, 200);
  const response = await fetch("/api/music/search?" + new URLSearchParams({ q, limit: "30" }), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!response.ok) return [];
  const { songs } = await response.json();
  return Array.isArray(songs) ? songs as Song[] : [];
}

async function resolve(song: Song, signal: AbortSignal, library: Song[]) {
  if (song.streamUrl || song.offline) return song;
  if (!canMatchSpotifySong(song) || !song.artist) return null;
  const local = spotifyMatch(song, library);
  if (local) return local;
  const title = recordingTitle(song.title) || song.title;
  const [lead, second] = song.artist.split(",").map(name => name.trim());
  const queries = new Set([`${title} by ${lead}`, title]);
  if (second) queries.add(`${title} by ${second}`);
  for (const query of queries) {
    signal.throwIfAborted();
    const results = await findRecordings(query, signal);
    const match = spotifyMatch(song, results);
    if (match) return match;
  }
  return null;
}

/** Search once per recording, then restore order, including repeats. */
export async function matchSpotifySongs(
  songs: Song[], signal: AbortSignal, update: (source: Song, match: Song | null) => void,
  library: Song[] = [], choices: ReadonlyMap<string, Song> = new Map(),
  onBatch?: (songs: Song[], rows: number[]) => void,
) {
  const requests = new Map<string, Promise<Song | null>>();
  const matches: (Song | null)[] = [];
  let cursor = 0;
  let next = 0;
  async function worker() {
    while (cursor < songs.length && !signal.aborted) {
      const index = cursor++;
      const source = songs[index];
      const key = source.id.replace(/^spotify-\d+-track-/, "spotify-track-");
      // A failed request for one song must not discard the rest of the queue.
      let match = choices.get(source.id) ?? null;
      if (!match) {
        const request = requests.get(key) ?? resolve(source, signal, library).catch(() => null);
        requests.set(key, request);
        match = await request;
      }
      signal.throwIfAborted();
      matches[index] = match;
      update(source, match);
      // A fast search for track 3 must not put it ahead of tracks 1 and 2.
      if (onBatch && index === next) {
        const ready: Song[] = [];
        const rows: number[] = [];
        while (next in matches) {
          const resolved = matches[next];
          if (resolved) {
            ready.push(resolved);
            rows.push(next);
          }
          next++;
        }
        if (ready.length) onBatch(ready, rows);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, songs.length) }, worker));
  return matches.filter((song): song is Song => Boolean(song));
}
