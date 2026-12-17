import Sanscript from "@indic-transliteration/sanscript";
import type { AlbumMatch, Song } from "./saavn";
import { recordingVersion } from "./search-relevance";

export type RecordingHint = { title: string; artist?: string; duration?: number; album?: string; playlistRow?: boolean; thumb?: string };
type Line = { x: number; y: number; height: number; text: string; duration?: number; thumb?: string };

// Keep vowel signs and accents in the comparison. Removing marks can turn
// different titles in Indic scripts into the same string.
const key = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
const titleKey = (value: string) => key(value.replace(/\b(\d{4}) remaster(?:ed)?\b/gi, "Remastered $1")
  .replace(/\s*[(\[]\s*(?:from|feat\.?|ft\.?)\s+[^)\]]+[)\]]/gi, "")
  .replace(/\s+[-–—]\s+(?:from|feat\.?)\s+.+$/i, ""));
const albumKey = (value: string) => key(value.replace(/\s*\(original (?:motion picture |film )?soundtrack\)$/i, ""));
const credits = (value: string) => value.split(/\s*(?:[,;&•·]|\s+(?:feat\.?|ft\.?|and)\s+)\s*/i).map(key).filter(Boolean);
const variants = (value: string) => value.replace(/th/g, "t").replace(/b/g, "p").replace(/y$/, "i");

// Many catalogue entries use Latin lettering even when the screenshot is
// in a local script. Restrict these comparisons to the song's language.
const scripts = [
  [/\p{Script=Devanagari}/u, "devanagari", ["hindi", "marathi"]],
  [/\p{Script=Malayalam}/u, "malayalam", ["malayalam"]],
  [/\p{Script=Tamil}/u, "tamil", ["tamil"]],
  [/\p{Script=Telugu}/u, "telugu", ["telugu"]],
  [/\p{Script=Kannada}/u, "kannada", ["kannada"]],
  [/\p{Script=Bengali}/u, "bengali", ["bengali"]],
  [/\p{Script=Gujarati}/u, "gujarati", ["gujarati"]],
  [/\p{Script=Gurmukhi}/u, "gurmukhi", ["punjabi"]],
] as const;

function romanize(text: string, from: string, film = false) {
  let value = Sanscript.t(text.replace(/[\u200c\u200d]/g, ""), from, "iast", {
    syncope: ["devanagari", "gujarati", "gurmukhi", "bengali"].includes(from),
  });
  if (film && from === "malayalam") {
    // Posters can use standalone chillu letters or consonants with a joiner.
    value = value.replace(/[ൺൻ]/g, "n").replace(/ർ/g, "r").replace(/[ൽൾ]/g, "l").replace(/ൿ/g, "k")
      .replace(/ṇṭ/g, "nd").replace(/t(?!h)/g, "th").replace(/ī/g, "ee").replace(/ṛ/g, "ri");
  }
  const latin = from === "malayalam" ? value.replace(/ū/g, "oo").replace(/nt(?!h)/g, "nth") : value;
  return latin.replace(/ṃh/g, "ngh").replace(/eṃ/g, "ein").replace(/īṃ/g, "in")
    .replace(/ṃ/g, "m").replace(/ā/g, "aa").replace(/ṣ/g, "sh")
    .normalize("NFD").replace(/\p{M}/gu, "");
}

function latinCredit(hint: RecordingHint) {
  const lead = hint.artist?.split(/[,;&•·]/)[0].trim();
  if (!lead) return null;
  const script = scripts.find(([pattern]) => pattern.test(hint.title));
  if (!script) return null;
  const [, from, languages] = script;
  function spelling(text: string) {
    const name = key(text).replace(/aa/g, "a");
    // Tamil uses the same consonants for several voiced/unvoiced pairs.
    return from === "tamil" ? name.replace(/b/g, "p").replace(/gh?/g, "k").replace(/sh/g, "s") : name;
  }
  const title = romanize(hint.title, from);
  const artist = romanize(lead, from);
  const expected = spelling(titleKey(title));
  const singer = spelling(artist);
  if (!/^[a-z0-9]{4,}$/.test(expected) || !/^[a-z]{4,}$/.test(singer)) return null;
  return {
    query: title + " by " + artist,
    matches(song: Song) {
      return languages.some(lang => lang === song.language) && spelling(titleKey(song.title)) === expected &&
        credits(song.artist).some(credit => spelling(credit) === singer);
    },
  };
}

export function verifiedRecording(hint: RecordingHint, candidates: Song[], requireAllArtists = false): Song | null {
  const title = titleKey(hint.title);
  if (!title) return null;
  const artists = credits(hint.artist || "");
  const version = recordingVersion({ title: hint.title, album: hint.album || "" });
  const matches: Song[] = [];
  const albumMatches: Song[] = [];
  const latin = latinCredit(hint);
  const romanized: Song[] = [];
  for (const song of candidates) {
    if (!song.streamUrl || recordingVersion(song) !== version || /\b(?:karaoke|tribute)\b/i.test(song.artist)) continue;
    const sameAlbum = Boolean(hint.album && albumKey(hint.album) === albumKey(song.album));
    const tolerance = sameAlbum && artists.length && song.duration >= 150 ? 10 : 4;
    if (hint.duration && (!song.duration || Math.abs(song.duration - hint.duration) > tolerance)) continue;
    const feature = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i.exec(song.title);
    const candidate = titleKey(feature ? song.title.slice(0, feature.index) : song.title);
    const performers = credits(song.artist + (feature ? ", " + feature[1].replace(/[)\]]$/, "") : ""));
    const overlap = new Set(artists.filter(artist => performers.includes(artist)));
    if (requireAllArtists && (!artists.length || artists.some(artist => !overlap.has(artist)))) continue;
    const exact = title === candidate;
    const spoken = !artists.length && performers.some(artist => title === candidate + artist);
    // A fingerprint can use another romanization of the same soundtrack.
    // Only consider it with independent agreement from the album and credits.
    const alternate = sameAlbum && title.length >= 9 && variants(title) === variants(candidate) && overlap.size >= 2;
    if (!exact && !spoken && !alternate) {
      if (latin?.matches(song)) romanized.push(song);
      continue;
    }
    // A soundtrack may list the same singer under a different transliteration.
    // Require exact agreement on both the song and its album for this case.
    const alternateCredit = sameAlbum && exact && artists[0]?.length >= 8 &&
      performers.some(name => name.replace(/sh/g, "s") === artists[0].replace(/sh/g, "s"));
    if (artists.length && !overlap.has(artists[0]) && !alternateCredit) continue;
    if (!artists.length && !spoken && !hint.duration && title.length < 5) continue;
    if (sameAlbum && artists.length) albumMatches.push(song);
    else matches.push(song);
  }
  if (albumMatches.length) return unambiguous(albumMatches, artists);
  if (!matches.length) matches.push(...romanized);
  return unambiguous(matches, artists);
}

function unambiguous(matches: Song[], artists: string[]) {
  if (!matches.length) return null;
  const first = matches[0];
  // Reissues of one recording are common. Conflicting performers or
  // substantially different runtimes are an ambiguous result.
  if (matches.some(song => (!artists.length && key(song.artist) !== key(first.artist)) ||
      Math.abs(song.duration - first.duration) > 4 || titleKey(song.title) !== titleKey(first.title))) return null;
  return first;
}

// Video thumbnails often lose spaces or the separator between two singers.
// Match whole catalogue names in the nearby small print. If different artists
// fit the same title, leave the choice to the artwork comparison.
export function verifiedCoverCredit(hint: RecordingHint, songs: Song[], lines: string[]) {
  const printed = lines.map(key);
  const supported = songs.flatMap(song => {
    const names = credits(song.artist).filter(name =>
      printed.some(line => line === name || name.length >= 7 && line.includes(name)));
    if (!names.length || !verifiedRecording({ ...hint, artist: names[0] }, [song])) return [];
    return [{ song, names }];
  });
  const shared = supported[0]?.names.find(name => supported.every(row => row.names.includes(name)));
  return shared ? unambiguous(supported.map(row => row.song), [shared]) : null;
}

// A damaged display letter can hide the single from a title search. These
// candidates still require an independent match against the printed artwork.
// Do not infer the track from a shared album cover or a different version.
export function singleArtworkCandidate(hint: RecordingHint, song: Song) {
  const title = titleKey(hint.title);
  const candidate = titleKey(song.title);
  if (!song.streamUrl || hint.artist || candidate !== titleKey(song.album) ||
      recordingVersion(song) !== recordingVersion({ title: hint.title, album: "" })) return false;
  if (title === candidate) return title.length >= 2;
  if (!/^[a-z0-9]{6,}$/.test(title) || !/^[a-z0-9]{6,}$/.test(candidate) ||
      Math.abs(title.length - candidate.length) > 1) return false;
  let start = 0;
  while (title[start] && title[start] === candidate[start]) start++;
  const suffix = Math.max(title.length, candidate.length) - start - 1;
  return !suffix || title.slice(-suffix) === candidate.slice(-suffix);
}

export function phraseHint(text: string): RecordingHint {
  const value = text.trim().replace(/[.!?。]+$/, "").trim();
  const split = /^(.+?)\s+(?:by|[-–—|•·])\s+(.+)$/i.exec(value);
  if (split && !/^(?:version|from|feat|ft)\b/i.test(split[2]) &&
      !recordingVersion({ title: split[2], album: "" })) return { title: split[1], artist: split[2] };
  return { title: value };
}

const chrome = /^(?:(?:your|my|saved|liked|new|shared|public|play|save|share|spotify|apple|catalogue)\s+)*(?:playlist|album|songs?|tracks?|playlists|search|shuffle|play|music|title|artist|duration|home|library|now playing|queue|downloads?|favourites|favorites|recently played|add to playlist|lyrics|more|back|cancel|close|explicit|save|unsave|share|see all|play all|zyrava|spotify|youtube|instagram|[0-9]+\s*(?:songs?|tracks?|min|hr|hours?))$/i;

const center = (line: Line) => line.y + line.height / 2;
const median = (numbers: number[]) => numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
const dateLabel = /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*\d{1,2},?\s*\d{4}|\d+\s*(?:minutes?|hours?|days?|weeks?|months?|years?)\s*ago|today|yesterday)$/i;

export type Poster = { titles: string[]; year?: string; language?: string; music?: string; explicit?: boolean; small?: boolean };
const filmLanguages: Record<string, string> = {
  mal: "malayalam", tam: "tamil", tel: "telugu", kan: "kannada", hin: "hindi", mar: "marathi",
  ben: "bengali", pan: "punjabi", guj: "gujarati", eng: "english", urd: "urdu",
};

export function filmTitle(text: string) {
  return text.trim().replace(/\s*[(\[](?:19|20)\d{2}[)\]]$/, "")
    .replace(/[\s\-–:(\[]+(?:(?:original\s*)?(?:motion\s*picture\s*|film\s*|movie\s*)?(?:soundtrack|score)|expanded edition|deluxe edition|ost)[)\]]?$/i, "")
    .replace(/\s*(?:[-–:(\[]\s*)(?:malayalam|tamil|telugu|kannada|hindi|marathi|bengali|punjabi|gujarati|english|urdu)[)\]]?$/i, "")
    .trim();
}

export function posterQuery(text: string, language: string) {
  const title = filmTitle(text);
  if (chrome.test(title) || key(title).length < 2 || /https?:|www\.|@|[|•]/i.test(title)) return null;
  const script = scripts.find(([pattern]) => pattern.test(title));
  const query = script ? romanize(title, script[1], true) : title;
  const spelling = (value: string) => script ? key(value).replace(/aa/g, "a") : key(value);
  const preferred = filmLanguages[language] || script?.[2][0];
  return {
    query, preferred,
    matches(album: AlbumMatch) {
      const name = filmTitle(album.title);
      return (spelling(name) === spelling(query) || key(name) === key(title)) &&
        (!script || script[2].some(lang => lang === album.language));
    },
  };
}

// A damaged music credit can still contain a composer's initials and a
// second surname. These only seed the artwork comparison, never a match.
export function composerQuery(credit: string, names: string[]) {
  const text = key(credit);
  const prefix = text.slice(0, 7);
  for (const name of names) {
    const people = name.split(/\s*(?:[,;&]|\band\b)\s*/i);
    const lead = people.find(person => key(person).startsWith(prefix));
    const other = people.find(person => person !== lead && person.split(/\s+/).some(word =>
      key(word).length >= 5 && text.slice(prefix.length).includes(key(word))));
    if (lead && other) return (lead + " " + other).replace(/\./g, "").trim();
  }
  return null;
}

function playlistRows(lines: Line[]): RecordingHint[] | null {
  if (lines.length < 8) return null;
  const unit = median(lines.map(l => l.height));
  const columns: Line[][] = [];
  for (const line of [...lines].sort((a, b) => a.x - b.x)) {
    const column = columns.at(-1);
    if (column && line.x - column[0].x <= unit) column.push(line);
    else columns.push([line]);
  }
  // Two stacked lines of title/artist align with one centered album or
  // date in another column. The date column is only a positioning cue.
  const main = columns.find(c => c.length >= 5);
  if (!main) return null;
  const right = columns.find(c => c[0].x > main[0].x + 5 * unit && c.length >= 3);
  if (!right) return null;
  right.sort((a, b) => a.y - b.y);
  const step = median(right.slice(1).map((l, i) => center(l) - center(right[i])));
  if (step < unit * 1.65 || step > unit * 7) return null;
  const rows = new Map<number, Line[]>();
  const origin = center(right[0]);
  for (const line of main.sort((a, b) => a.y - b.y)) {
    const index = Math.round((center(line) - origin) / step);
    const row = rows.get(index) ?? [];
    row.push(line);
    rows.set(index, row);
  }
  const result: RecordingHint[] = [];
  let pairs = 0;
  for (const [index, row] of rows) {
    const [title, credit] = row;
    const mid = origin + index * step;
    const album = right.find(l => Math.abs(center(l) - mid) < step * .3);
    if (row.length > 2) return null;
    if (credit && album && center(title) < center(album) && center(credit) > center(album)) pairs++;
    if (!credit && !title.thumb && (center(title) > mid + .12 * step || !album && index < 0)) continue;
    result.push({
      playlistRow: true, title: title.text, artist: credit?.text, thumb: title.thumb,
      album: album && !dateLabel.test(album.text) ? album.text : undefined,
      duration: title.duration ?? credit?.duration,
    });
  }
  return pairs >= 3 ? result : null;
}

export function imageHints(rows: unknown[]): RecordingHint[] {
  const lines: Line[] = [];
  const times: { center: number; duration: number }[] = [];
  const numbered = new Set<Line>();
  for (const row of rows.slice(0, 180)) {
    if (!Array.isArray(row)) continue;
    const [x, y, height, raw, thumb] = row;
    if (![x, y, height].every(Number.isFinite) || height <= 0 || typeof raw !== "string") continue;
    const clock = /(?:^|\s|…|\.{2,})(\d{1,2}):([0-5]\d)\s*$/.exec(raw);
    if (clock) times.push({ center: y + height / 2, duration: Number(clock[1]) * 60 + Number(clock[2]) });
    const text = raw.slice(0, clock?.index).trim().replace(/^(?:[<>#♡♥►▶•–—-]+\s*|\d{1,3}[.)]\s*|\d{1,2}\s+|(?:song|title|artist|track)\s*:\s*)/i, "")
      .replace(/\s*(?:…|\.{2,})$/, "").trim();
    if (text.length > 180 || !/\p{L}/u.test(text) || chrome.test(text) ||
        /https?:|www\.|@|\d+\s*(?:tracks?|songs?|followers?|likes?)\b/i.test(text)) continue;
    const line = { x, y, height, text, thumb: typeof thumb === "string" && thumb.length <= 20000 ? thumb : undefined };
    if (/^\s*\d{1,3}[.)]\s*/.test(raw)) numbered.add(line);
    lines.push(line);
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  for (const time of times) {
    const distance = (line: Line) => Math.abs(line.y + line.height / 2 - time.center);
    const near = lines.filter(line => distance(line) < line.height * 1.25).sort((a, b) => distance(a) - distance(b));
    if (near.length) near[0].duration = time.duration;
  }

  const table = playlistRows(lines);
  if (table) return table;

  // Keep the spatial relationship between a title and the smaller credit
  // beneath it. Flattening the OCR into a sentence mixes adjacent tracks.
  const groups: Line[][] = [];
  for (const line of lines) {
    const group = groups.at(-1);
    const prev = group?.at(-1);
    const gap = prev ? line.y - (prev.y + prev.height) : Infinity;
    if (prev && group && !numbered.has(line) && gap < Math.min(prev.height, line.height) &&
        Math.abs(line.x - prev.x) < Math.max(line.height, prev.height) * 1.8 &&
        !(prev.duration && group.length > 1 && gap > prev.height * .5) &&
        !(line.duration && group.some(l => l.duration)) && !phraseHint(prev.text).artist) {
      group.push(line);
    } else groups.push([line]);
  }
  let album: string | undefined;
  return groups.flatMap(group => {
    const label = group.map(line => line.text).join(" ");
    if (/\(original (?:motion picture |film )?soundtrack\)$/i.test(label)) {
      album = label;
      return [];
    }
    if (group.length > 3 || group.some(line => phraseHint(line.text).artist) && group.length > 1 ||
        group.length === 3 && group.every(line => line.height === group[0].height && !line.duration)) {
      return group.map(line => ({ ...phraseHint(line.text), duration: line.duration, album }));
    }
    const joined = group.length === 3 && group[0].text.length > 12 && /^[a-z]{1,3}$/.test(group[1].text);
    const title = group.length === 3 ? group[0].text + (joined ? "" : " ") + group[1].text : group[0].text;
    const hint = phraseHint(title);
    if (album) hint.album = album;
    if (!hint.artist && group.length > 1) hint.artist = group.at(-1)!.text.split(/[•·]/)[0].trim();
    hint.duration = group.find(line => line.duration)?.duration;
    return [hint];
  });
}

type Lookup = (query: string) => Promise<Song[]>;

export async function identifyRecordings(hints: RecordingHint[], lookup: Lookup, signal: AbortSignal) {
  const requests = new Map<string, Promise<Song[]>>();
  const results: (Song | null)[] = [];
  let cursor = 0;
  let failed = 0;
  async function find(query: string) {
    const q = query.trim().slice(0, 200);
    if (!requests.has(q)) requests.set(q, lookup(q).catch(() => { failed++; return []; }));
    return requests.get(q)!;
  }
  async function worker() {
    while (cursor < hints.length && !signal.aborted) {
      const index = cursor++;
      const hint = hints[index];
      if (hint.playlistRow && !hint.artist) {
        results[index] = null; // Only the artwork verifier can resolve a clipped row.
        continue;
      }
      const lead = hint.artist?.split(/[,;&•·]/)[0].trim();
      const query = lead ? hint.title + " by " + lead : hint.title;
      let candidates = await find(query);
      if (!candidates.length && !signal.aborted) {
        const latin = latinCredit(hint);
        if (latin) candidates = await find(latin.query);
      }
      let match = verifiedRecording(hint, candidates);
      if (!match && hint.album && lead && !signal.aborted) {
        const fallback = hint.playlistRow ? hint.title : albumKey(hint.album) + " " + lead;
        match = verifiedRecording(hint, await find(fallback));
      }
      results[index] = match;
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, hints.length) }, worker));
  const songs = [...new Map(results.filter(song => song != null).map(song => [song.id, song])).values()];
  return { songs, results, partial: signal.aborted || results.some(song => !song), unavailable: failed > 0 && failed === requests.size };
}
