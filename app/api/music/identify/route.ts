import { setTimeout as delay } from "node:timers/promises";
import {
  composerQuery, filmTitle, imageHints, identifyRecordings, phraseHint, posterQuery, singleArtworkCandidate,
  verifiedCoverCredit, verifiedRecording,
  type Poster, type RecordingHint,
} from "@/lib/media-recognition";
import { getSoundtrack, searchAlbums, searchArtistNames, searchSongs, type AlbumMatch, type Song } from "@/lib/saavn";
import { allowedShareArtwork } from "@/lib/song-share";

export const maxDuration = 60;

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readSample(request: Request | Response, limit: number) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get("content-length")) > limit) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

// Only the two image operations use the optional dedicated worker. Never
// forward account cookies, bearer tokens or arbitrary browser headers.
function recognitionClient(request: Request, image: boolean) {
  const dedicated = image ? process.env.IMAGE_SEARCH_API_URL?.trim() : undefined;
  const base = (dedicated || process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
  // proxy.ts replaces any incoming value. The worker verifies the signature.
  const address = request.headers.get("x-zyrava-session-ip");
  if (address && !dedicated) headers["x-zyrava-session-ip"] = address;
  return (path: string, body: string | Uint8Array<ArrayBuffer>, signal: AbortSignal) =>
    fetch(`${base}/api/music/recognize/${path}`, {
      method: "POST", headers, body, signal, cache: "no-store", redirect: "error",
    });
}

type RecognitionClient = ReturnType<typeof recognitionClient>;

async function readMedia(send: () => Promise<Response>, image: boolean, signal: AbortSignal) {
  if (!image) return send();
  // A gateway can briefly fail while the worker starts. Replay the buffered
  // image once, never a long OCR job, a rejected upload or a throttled request.
  const start = Date.now();
  try {
    const response = await send();
    if (![502, 503].includes(response.status) || response.headers.has("Retry-After") ||
        response.headers.has("cf-mitigated") || Date.now() - start > 4000) return response;
    await response.body?.cancel();
  } catch (error) {
    if (!(error instanceof TypeError) || signal.aborted || Date.now() - start > 4000) throw error;
  }
  await delay(750, undefined, { signal });
  return send();
}

type Cover = { titles: string[]; thumb?: string; poster?: Poster; credits?: string[] };

// Only public catalogue thumbnails can enter this small process cache.
const thumbnails = new Map<string, string>();

async function catalogueThumbnail(url: string, signal: AbortSignal) {
  if (!allowedShareArtwork(url)) return null;
  const cached = thumbnails.get(url);
  if (cached) return cached;
  try {
    const response = await fetch(url, {
      redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]), cache: "no-store",
    });
    if (!response.ok || !/^image\/(jpeg|png|webp)\b/.test(response.headers.get("content-type") || "")) return null;
    const thumbnail = (await readSample(response, 96 * 1024))?.toString("base64");
    if (!thumbnail) return null;
    if (thumbnails.size >= 48) thumbnails.delete(thumbnails.keys().next().value!);
    thumbnails.set(url, thumbnail);
    return thumbnail;
  } catch {
    return null;
  }
}

// The catalogue receives text queries and ordinary artwork requests, never
// the user's image. Alternative readings share one bounded comparison.
async function matchCovers(covers: Cover[], recognize: RecognitionClient, signal: AbortSignal) {
  const readable = covers.slice(0, 9).filter(c => (c.thumb || c.credits?.length) && c.titles.length);
  if (!readable.length) return new Map<Cover, Song>();
  const perCover = Math.min(8, Math.floor(18 / readable.length));
  const groups = await Promise.all(readable.map(async cover => {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(16000)]);
    const choices: { item: Song; image: string }[] = [];
    const eligible = new Map<string, Song>();
    const display = covers.length === 1 && Array.isArray(cover.credits);
    const hints: RecordingHint[] = [];
    for (const text of cover.titles.slice(0, display ? 3 : 2)) {
      const [hint] = imageHints([[0, 0, 20, text]]);
      if (!hint || deadline.aborted) continue;
      hints.push(hint);
      const candidates = await searchSongs(hint.title, 30, 1).catch(() => null);
      if (cover.credits?.length && candidates) {
        const recording = verifiedCoverCredit(hint, candidates.songs, cover.credits);
        if (recording) return { cover, recording, choices };
      }
      if (!cover.thumb) continue;
      for (const song of candidates?.songs ?? []) {
        if (allowedShareArtwork(song.image) &&
            (verifiedRecording(hint, [song]) || display && singleArtworkCandidate(hint, song))) {
          eligible.set(song.id, song);
        }
      }
      if (eligible.size && !display) break;
    }
    // A short printed artist credit can recover a single when a decorative
    // glyph survived all OCR passes. The credit alone cannot select a song.
    if (display && !eligible.size && cover.thumb && hints.length && !deadline.aborted) {
      const artist = cover.credits?.find(line => /^[\p{L}\p{M}][\p{L}\p{M} .'-]{4,39}$/u.test(line));
      if (artist) {
        const candidates = await searchSongs(artist, 30, 1).catch(() => null);
        for (const song of candidates?.songs ?? []) {
          if (allowedShareArtwork(song.image) && hints.some(hint => singleArtworkCandidate(hint, song)) &&
              verifiedCoverCredit({ title: song.title }, [song], [artist])) eligible.set(song.id, song);
        }
      }
    }
    const batch = [...eligible.values()].slice(0, perCover);
    const images = await Promise.all(batch.map(song => catalogueThumbnail(song.image, deadline)));
    batch.forEach((song, i) => {
      const image = images[i];
      if (image) choices.push({ item: song, image });
    });
    return { cover, recording: null, choices };
  }));
  const compared = await compareArtwork(groups.filter(group => group.choices.length), recognize, signal);
  if (compared instanceof Response) return compared;
  const matches = new Map<Cover, Song>();
  for (const { cover, recording } of groups) {
    const song = recording ?? compared.get(cover);
    if (song) matches.set(cover, song);
  }
  return matches;
}

async function compareArtwork<T>(
  groups: { cover: Cover; choices: { item: T; image: string }[] }[], recognize: RecognitionClient, signal: AbortSignal,
) {
  const matches = new Map<Cover, T>();
  if (!groups.length) return matches;
  const comparison = await recognize("artwork",
    JSON.stringify(groups.map(g => [g.cover.thumb, ...g.choices.map(c => c.image)])), signal);
  if (!comparison.ok) return reply({}, comparison.status === 429 ? 429 : 503);
  const scores: number[][] = await comparison.json();
  groups.forEach(({ cover, choices }, i) => {
    const ranked = choices.map(({ item }, j) => ({ item, score: scores[i]?.[j] ?? 0 }))
      .sort((a, b) => b.score - a.score);
    const first = ranked[0];
    // Shared logos and multiple recordings with the same album artwork
    // cannot distinguish the version. Require a clear winner.
    if (first.score >= 16 && first.score > 1.5 * (ranked[1]?.score ?? 0)) matches.set(cover, first.item);
  });
  return matches;
}

async function filmCandidates(poster: Poster, language: string, signal: AbortSignal) {
  for (const text of poster.titles.slice(0, 2)) {
    const title = posterQuery(text, language || poster.language || "");
    if (!title || signal.aborted) continue;
    const albums = (await searchAlbums(title.query, signal)).filter(title.matches);
    if (!albums.length) continue;
    const dated = albums.filter(album => album.year && album.year === poster.year);
    const choices = dated.length ? dated : albums;
    const preferred = choices.filter(album => album.language === title.preferred);
    const releases = preferred.length ? preferred : choices;
    const full = releases.filter(album => album.count > 1);
    return {
      albums: full.length ? full : releases,
      needsArt: Boolean(poster.small || (poster.year && !dated.length) || (!poster.explicit && title.query.length < 3)),
    };
  }
  if (!poster.music || signal.aborted) return null;
  const credit = poster.music.replace(/[^\p{L}\p{M}]/gu, "");
  if (credit.length < 7) return null;
  const artists = await searchArtistNames(credit.slice(0, 7), signal);
  const query = composerQuery(credit, artists) || (poster.music.includes(" ") ? poster.music : null);
  if (!query || signal.aborted) return null;
  const albums = (await searchAlbums(query, signal)).filter(album => album.count > 1);
  return albums.length ? { albums, needsArt: true } : null;
}

async function matchFilms(covers: Cover[], language: string, recognize: RecognitionClient, signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(16000)]);
  const posters = covers.filter((cover): cover is Cover & { poster: Poster } => !!cover.poster);
  if (!posters.length) return [];
  const perCover = Math.min(6, Math.floor(18 / posters.length));
  const candidates = await Promise.all(posters.map(async cover => {
    const match = await filmCandidates(cover.poster, language, deadline);
    if (!match) return null;
    const { albums, needsArt } = match;
    const choices = [];
    if (cover.thumb && (needsArt || albums.length > 1)) {
      const batch = albums.slice(0, perCover);
      const images = await Promise.all(batch.map(album => catalogueThumbnail(album.image, deadline)));
      for (const [i, image] of images.entries()) if (image) choices.push({ item: batch[i], image });
    }
    return { cover, albums, needsArt, choices };
  }));
  const groups = candidates.filter(group => group !== null);
  const art = await compareArtwork(groups.filter(group => group.choices.length), recognize, deadline).catch(() => null);
  return Promise.all(groups.map(async ({ cover, albums, needsArt }) => {
    const verified = art instanceof Map ? art.get(cover) : null;
    if (!verified && needsArt) return null;
    // Dubs share a year and composers. Keep the catalogue's first language
    // when neither the script, selected language nor artwork prefers a dub.
    const distinct: AlbumMatch[] = [];
    for (const album of verified ? [verified] : albums) {
      if (album.music && distinct.some(other => album.music === other.music &&
        (album.year === other.year || album.language === other.language && album.count === other.count))) continue;
      distinct.push(album);
    }
    if (distinct.length > Math.min(3, perCover) || deadline.aborted) return null;
    const results = await Promise.all(distinct.map(async album => ({
      album, tracks: await getSoundtrack(album, deadline),
    })));
    // A failed catalogue request cannot rule out a competing movie.
    if (results.some(result => result.tracks === null)) return null;
    const valid = results.filter(result => result.tracks?.length);
    return valid.length === 1 ? valid[0] : null;
  }));
}

async function identifyCovers(covers: Cover[], language: string, recognize: RecognitionClient, signal: AbortSignal) {
  const matched = await matchCovers(covers, recognize, signal);
  if (matched instanceof Response) return matched;
  const queue = new Map([...matched.values()].map(song => [song.id, song]));
  const films = await matchFilms(covers.filter(cover => !matched.has(cover)), language, recognize, signal);
  const soundtracks = [];
  let matchedCount = matched.size;
  for (const film of films) {
    if (!film?.tracks) continue;
    matchedCount++;
    const songIds = [];
    for (const song of film.tracks) {
      if (queue.has(song.id)) continue;
      songIds.push(song.id);
      queue.set(song.id, song);
    }
    if (songIds.length) soundtracks.push({
      title: filmTitle(film.album.title), language: film.album.language, songIds,
    });
  }
  // Do not turn an ambiguous movie into an unrelated song of the same name.
  if (!queue.size && !films.length && covers.length === 1 && !covers[0].poster?.explicit) return null;
  return reply({
    songs: [...queue.values()], coverCount: covers.length, partial: matchedCount < covers.length,
    ...(soundtracks.length && { soundtracks, matchedCount }),
  });
}

// The worker writes a canonical 16 kHz, mono, 16-bit PCM WAV. Slice the
// actual samples to get separate fingerprints for the start and end.
function excerpts(wav: Buffer) {
  const bytesPerSecond = 16000 * 2;
  const seconds = (wav.length - 44) / bytesPerSecond;
  if (seconds < 7 || wav.toString("ascii", 36, 40) !== "data" ||
      wav.readUInt32LE(28) !== bytesPerSecond || wav.readUInt32LE(40) !== wav.length - 44) return [];
  const length = Math.min(9, Math.ceil(seconds * .6)) * bytesPerSecond;
  return [44, wav.length - length].map(start => {
    const clip = Buffer.concat([wav.subarray(0, 44), wav.subarray(start, start + length)]);
    clip.writeUInt32LE(clip.length - 8, 4);
    clip.writeUInt32LE(length, 40);
    return clip;
  });
}

async function fingerprint(wav: Buffer, signal: AbortSignal): Promise<RecordingHint | null> {
  const { Shazam, NoMatchesFoundError, ShazamNetworkError } = await import("shazamio-api");
  const shazam = new Shazam({ timezone: "UTC" });
  async function recognize(clip: Buffer, retry = false): Promise<RecordingHint | null> {
    try {
      const { track, matches } = await shazam.recognize(clip, {
        seconds: 12, signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      });
      if (!matches?.length || typeof track?.title !== "string" || typeof track.subtitle !== "string" ||
          !track.title.trim() || !track.subtitle.trim()) return null;
      const metadata = track.sections?.[0]?.metadata;
      const album = Array.isArray(metadata) && metadata.find(row => row.title === "Album")?.text;
      return { title: track.title.trim(), artist: track.subtitle.trim(), ...(typeof album === "string" && { album }) };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof NoMatchesFoundError) return null;
      if (retry && ((error instanceof Error && error.name === "TimeoutError") ||
          (error instanceof ShazamNetworkError && (!error.status || error.status >= 500)))) return recognize(clip);
      throw error;
    }
  }
  const full = await recognize(wav, true);
  if (full || signal.aborted) return full;
  const parts = await Promise.allSettled(excerpts(wav).map(clip => recognize(clip)));
  signal.throwIfAborted();
  const hits = parts.flatMap(part => part.status === "fulfilled" && part.value ? [part.value] : []);
  const first = hits[0];
  if (!first || hits.some(hit => hit.title !== first.title || hit.artist !== first.artist)) return null;
  return first;
}

export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("mode");
  const language = params.get("lang") || "";
  if (!mode || !["image", "music", "speech"].includes(mode) ||
      (language && (mode !== "image" || !/^[a-z]{3}$/.test(language)))) return reply({}, 400);
  const image = mode === "image";
  const type = request.headers.get("content-type")?.split(";")[0] ?? "";
  if (!(image ? /^image\/(?:png|jpeg|webp)$/ : /^audio\/(?:mp4|webm|ogg|wav)$/).test(type)) return reply({}, 415);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(48000)]);
  try {
    const bytes = await readSample(request, (image ? 4 : 1) * 1024 * 1024);
    if (!bytes) return reply({}, 413);
    if (!bytes.length) return reply({}, 422);
    const recognize = recognitionClient(request, image);
    const response = await readMedia(() => recognize(`${mode}?lang=${language}`, bytes, signal), image, signal);
    if (!response.ok) return reply({}, [400, 413, 422, 429, 504].includes(response.status) ? response.status : 503);
    if (response.status === 204) return reply({ songs: [] });

    let hints: RecordingHint[];
    let fallback: Cover[] = [];
    if (mode === "music") {
      const wav = Buffer.from(await response.arrayBuffer());
      if (wav.toString("ascii", 0, 4) !== "RIFF" || wav.length > 600000) return reply({}, 502);
      const track = await fingerprint(wav, signal);
      hints = track ? [track] : [];
    } else {
      const data = await response.json();
      hints = image ? imageHints(data.lines ?? []) : data.phrase?.trim() ? [phraseHint(data.phrase)] : [];
      if (image && !hints[0]?.playlistRow && Array.isArray(data.covers) && data.covers.length) {
        const covers: Cover[] = data.covers.slice(0, 9);
        const songDetails = hints.some(hint => hint.duration || hint.artist && (hint.album || !covers[0].poster?.explicit));
        // A stacked title can look like "song" above "artist" to the list
        // reader. Try the complete display lettering and credit first.
        const display = covers.length === 1 && Array.isArray(covers[0].credits);
        if (covers.length === 1 && songDetails && !display) {
          fallback = covers;
        } else {
          const response = await identifyCovers(covers, language, recognize, signal);
          if (response) return response;
          if (display) {
            // Failed artwork checks must not turn a publisher logo or an
            // individual line of the title into a different song.
            const names = covers[0].titles.map(text => phraseHint(text).title.toLowerCase());
            hints = hints.filter(hint => hint.duration || hint.artist && names.includes(hint.title.toLowerCase()));
          }
        }
      }
    }
    const selected = hints.slice(0, 50);
    const result = await identifyRecordings(selected, async query =>
      (await searchSongs(query, 30, 1)).songs, signal);
    if (image && selected[0]?.playlistRow) {
      // A cropped row may contain only a title. It needs independent
      // artwork evidence before it can join the playback queue.
      const clipped = selected.flatMap((hint, index) => !hint.artist && hint.thumb
        ? [{ titles: [hint.title], thumb: hint.thumb, index }] : []);
      const verified = await matchCovers(clipped, recognize, signal).catch(() => null);
      if (verified instanceof Map) {
        for (const cover of clipped) result.results[cover.index] = verified.get(cover) ?? null;
      }
      const queue = new Map<string, Song>();
      const rows = selected.map(({ title, artist, thumb }, index) => {
        const song = result.results[index];
        if (song) queue.set(song.id, song);
        return { title, artist, songId: song?.id, thumb: song ? undefined : thumb };
      });
      return reply({ songs: [...queue.values()], rows, partial: rows.some(row => !row.songId) || hints.length > 50 });
    }
    if (fallback.length && !result.songs.length) {
      const response = await identifyCovers(fallback, language, recognize, signal);
      if (response) return response;
    }
    if (result.unavailable) return reply({}, 503);
    return reply({ songs: result.songs, partial: result.partial || hints.length > 50 });
  } catch {
    return reply({}, signal.aborted ? 504 : 503);
  }
}
