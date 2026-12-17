/**
 * JioSaavn (unofficial) music catalogue.
 *
 * Configured mirrors come from `MUSIC_API`. Song search checks match quality
 * before accepting a response and can consult JioSaavn directly when a mirror
 * returns only alternate recordings. Playlist requests retain their ordered
 * network fallback. Direct responses include DES stream-URL decryption.
 *
 * Hosted mirrors differ slightly in their payloads (`link` vs `url` keys,
 * artist fields as strings or objects…) and the direct API uses its own
 * shape; everything is normalised here so the UI only ever sees one shape.
 */

import forge from "node-forge";
import { normalizeSearch, rankSearchResults, recordingVersion, searchIntent, searchRelevance } from "./search-relevance";

const rawBase = (process.env.MUSIC_API ?? "").trim().replace(/\/+$/, "");

/**
 * One base URL per entry; multiple can be supplied comma-separated. Community
 * mirrors can differ in availability and catalogue coverage. Song searches
 * probe at most two configured mirrors plus the direct catalogue.
 */
const API_BASES = rawBase
  ? rawBase.split(",").map((base) => base.trim().replace(/\/+$/, "")).filter(Boolean)
  : [];

/** Where a track's audio lives when it is already on this device. */
export type OfflineSource = "download" | "local";

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: string;
  releaseDate?: string;
  playCount?: number;
  language: string;
  /** Duration in seconds. */
  duration: number;
  /** Small artwork for grid tiles / the player bar. */
  image: string;
  /** Larger artwork kept for the (future) full-screen view. */
  imageLarge: string;
  /** Direct playable stream URL from the CDN. */
  streamUrl: string;
  streamAlternates?: string[];
  /** Canonical JioSaavn page, used for the "open externally" affordance. */
  pageUrl: string;
  /**
   * Set for device-local audio, which has no stream to point at. The player
   * resolves this to an object URL instead of reading `streamUrl`.
   */
  offline?: { kind: OfflineSource; id: string };
}

export class MusicApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&(?:apos|#0*39|#x0*27);/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clean(value: unknown): string {
  return typeof value === "string" ? decodeEntities(value) : "";
}

/** A quality entry is `{ quality, link }` (older forks) or `{ quality, url }` (newer). */
type QualityTier =
  | { quality?: unknown; link?: unknown; url?: unknown }
  | string
  | null
  | undefined;

function tierUrl(entry: QualityTier): string {
  if (!entry) return "";
  if (typeof entry === "string") return entry.trim();
  const raw = entry.link ?? entry.url;
  return typeof raw === "string" ? raw.trim() : "";
}

/**
 * Picks the preferred tier from a quality list, falling back to the last
 * usable entry (lists are ordered worst → best on the upstream API).
 */
function pickTier(tiers: QualityTier[], preferred: string[]): string {
  for (const quality of preferred) {
    for (const entry of tiers) {
      const candidate = tierUrl(entry);
      if (candidate && !candidate.startsWith("http")) continue;
      const entryQuality = typeof entry === "object" ? clean(entry?.quality) : "";
      if (candidate && entryQuality === quality) return candidate;
    }
  }
  for (let index = tiers.length - 1; index >= 0; index -= 1) {
    const candidate = tierUrl(tiers[index]);
    if (candidate.startsWith("http")) return candidate;
  }
  return "";
}

function asTierList(value: unknown): QualityTier[] {
  if (Array.isArray(value)) return value as QualityTier[];
  // Some payloads send one `{ quality, url }` object instead of an array, and
  // the direct API sends a plain URL string. Normalising all three shapes here
  // means every caller (songs, playlists, artwork) reads the same field.
  if (value && typeof value === "object") return [value as QualityTier];
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

/** The best usable artwork URL from a string, object or quality array. */
function imageUrl(value: unknown, preferred = ["500x500", "150x150", "50x50"]): string {
  return pickTier(asTierList(value), preferred) || clean(value);
}

/** Artist fields arrive as a plain string, an array of objects, or nested. */
function artistNames(value: unknown): string {
  if (typeof value === "string") return decodeEntities(value);
  const names: string[] = [];
  const collect = (entry: unknown) => {
    if (typeof entry === "string") {
      const name = decodeEntities(entry);
      if (name && !names.includes(name)) names.push(name);
    } else if (entry && typeof entry === "object") {
      const name = decodeEntities((entry as { name?: unknown }).name as string);
      if (name && !names.includes(name)) names.push(name);
    }
  };
  if (Array.isArray(value)) value.forEach(collect);
  else if (value && typeof value === "object") {
    const record = value as { primary?: unknown; all?: unknown; name?: unknown };
    if (record.primary || record.all) {
      (Array.isArray(record.primary) ? record.primary : record.all as unknown[])
        ?.forEach(collect);
    } else collect(record.name);
  }
  return names.slice(0, 3).join(", ");
}

function releaseInfo(raw: CatalogueRow, more: CatalogueRow = {}) {
  const date = clean(raw.releaseDate ?? raw.release_date ?? more.release_date).slice(0, 10);
  const plays = Number(raw.playCount ?? raw.play_count ?? more.play_count);
  return {
    year: String(raw.year ?? "").trim(),
    releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) ? date : undefined,
    playCount: Number.isSafeInteger(plays) && plays >= 0 ? plays : undefined,
  };
}

function toSong(raw: Record<string, unknown>): Song | null {
  const id = clean(raw.id) || clean(raw.song_id);
  if (!id) return null;

  const media = asTierList(raw.downloadUrl ?? raw.download_links)
    .map((tier) => {
      // The flat v1 API uses bare strings in download_links.
      if (typeof tier === "string") return { link: tier };
      return tier;
    });
  const streamUrl = pickTier(media, ["320kbps", "160kbps", "96kbps", "48kbps", "12kbps"]);
  if (!streamUrl) return null;
  const streamAlternates = [...new Set(media.map(tierUrl).reverse())]
    .filter(url => /^https?:\/\//i.test(url) && url !== streamUrl);

  const durationRaw = raw.duration ?? raw.song_duration;
  const duration =
    typeof durationRaw === "number"
      ? durationRaw
      : Number.parseInt(String(durationRaw ?? "0"), 10) || 0;

  const albumRaw =
    (raw.album && typeof raw.album === "object"
      ? clean((raw.album as { name?: unknown }).name)
      : clean(raw.album)) || clean(raw.album_name);

  const artist =
    artistNames(raw.primaryArtists) ||
    artistNames((raw.artists as { primary?: unknown } | undefined)?.primary) ||
    artistNames(raw.artists) ||
    artistNames(raw.singers) ||
    clean(raw.song_artist);

  return {
    id,
    title: clean(raw.name) || clean(raw.song_name) || "Untitled",
    artist: artist || "Various artists",
    album: albumRaw,
    ...releaseInfo(raw),
    language: clean(raw.language) || clean(raw.song_language),
    duration,
    image: imageUrl(raw.image ?? raw.song_image) || clean(raw.song_image),
    imageLarge:
      imageUrl(raw.image ?? raw.song_image, ["500x500", "150x150"]) ||
      clean(raw.song_image),
    streamUrl,
    streamAlternates,
    pageUrl: clean(raw.url) || clean(raw.link) || clean(raw.song_link),
  };
}

export interface SearchSuccess {
  songs: Song[];
  total: number;
}

/* ------------------------------------------------------------------ *
 * Playlists — catalogue search and one playlist's tracks.             *
 * ------------------------------------------------------------------ */
export interface PlaylistSummary {
  id: string;
  title: string;
  image: string;
  imageFallback?: string;
  songCount: number;
  language: string;
  pageUrl: string;
}

export interface PlaylistSearch {
  playlists: PlaylistSummary[];
  total?: number;
  hasMore: boolean;
}

export interface PlaylistDetail extends PlaylistSummary {
  songs: Song[];
}

/** Search often supplies only a thumbnail. Keep that same cover as a backup
 * when the CDN doesn't have the large rendition. */
function playlistArtwork(value: unknown) {
  const tiers = asTierList(value).map(entry => {
    const url = artwork(tierUrl(entry).replace(/^http:/, "https:"));
    const size = typeof entry === "object" ? clean(entry?.quality) : "";
    return { url, width: Number(/(\d+)x\d+/i.exec(size || url)?.[1]) || 0 };
  }).filter(tier => tier.url).sort((a, b) => b.width - a.width);
  const original = tiers[0]?.url ?? "";
  const image = /^https:\/\/(?:[\w-]+\.)*saavncdn\.com\//i.test(original)
    ? original.replace(/(50x50|150x150)(?=\.(?:jpe?g|png|webp)(?:\?|$))/i, "500x500")
    : original;
  const imageFallback = tiers.find(tier => tier.url !== image)?.url;
  return { image, imageFallback };
}

function toPlaylistSummary(raw: CatalogueRow): PlaylistSummary | null {
  const id = typeof raw.id === "number" ? String(raw.id) : clean(raw.id);
  const title = decodeEntities(clean(raw.name) || clean(raw.title));
  if (!id || !title) return null;

  const more = (raw.more_info ?? {}) as CatalogueRow;
  return {
    id,
    title,
    ...playlistArtwork(raw.image),
    songCount: Number(raw.songCount ?? raw.song_count ?? more.song_count ?? raw.numsongs) ||
      Number.parseInt(/^(\d+) songs?$/i.exec(clean(raw.subtitle))?.[1] ?? "", 10) || 0,
    language: clean(raw.language) || clean(more.language),
    pageUrl: clean(raw.url) || clean(raw.perma_url),
  };
}

function playlistPage(rows: CatalogueRow[], page: number, limit: number, total?: unknown, lastPage?: boolean): PlaylistSearch {
  const playlists = new Map<string, PlaylistSummary>();
  for (const row of catalogueRows(rows)) {
    const item = toPlaylistSummary(row);
    if (item && !playlists.has(item.id)) playlists.set(item.id, item);
  }
  const count = Number(total);
  const known = total != null && Number.isSafeInteger(count) && count >= rows.length ? count : undefined;
  const more = known !== undefined ? page * limit < known : (lastPage === undefined ? rows.length >= limit : !lastPage);
  return {
    playlists: [...playlists.values()],
    total: known,
    hasMore: rows.length > 0 && more,
  };
}

async function playlistFetch<T extends { success?: boolean }>(path: string): Promise<T | null> {
  for (const base of API_BASES) {
    try {
      const response = await fetch(`${base}${path}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) continue;
      const payload = (await response.json().catch(() => null)) as T | null;
      if (!payload || payload.success === false) continue;
      return payload;
    } catch {
      /* try the next mirror */
    }
  }
  return null;
}

export async function searchPlaylists(
  query: string,
  limit = 24,
  page = 1,
): Promise<PlaylistSearch | null> {
  if (!query) {
    const featured = await directApi<{ data?: CatalogueRow[]; last_page?: boolean }>({
      __call: "content.getFeaturedPlaylists", n: String(limit), p: String(page),
    }, { languages: MIX_LANGUAGES });
    return Array.isArray(featured?.data)
      ? playlistPage(featured.data, page, limit, undefined, featured.last_page)
      : null;
  }
  const payload = await playlistFetch<{
    success?: boolean;
    data?: { results?: Record<string, unknown>[]; total?: unknown };
  }>(`/search/playlists?query=${encodeURIComponent(query)}&limit=${limit}&page=${page}`);

  if (Array.isArray(payload?.data?.results)) {
    return playlistPage(payload.data.results, page, limit, payload.data.total);
  }

  const direct = await directApi<{ total?: unknown; results?: CatalogueRow[] }>({
    __call: "search.getPlaylistResults", q: query, n: String(limit), p: String(page),
  });
  return Array.isArray(direct?.results) ? playlistPage(direct.results, page, limit, direct.total) : null;
}

export async function getPlaylistDetail(id: string): Promise<PlaylistDetail | null> {
  const read = async (page: number) => {
    const payload = await playlistFetch<{ success?: boolean; data?: CatalogueRow }>(
      `/playlists?id=${encodeURIComponent(id)}&page=${page}&limit=50`
    );
    return payload?.data;
  };
  const data = await read(1);
  if (data) {
    const summary = toPlaylistSummary(data);
    if (summary && Array.isArray(data.songs)) {
      const songs = new Map<string, Song>();
      const seen = new Set<string>();
      let rows = data.songs;
      for (let page = 1; rows.length; page++) {
        const previous = seen.size;
        for (const row of catalogueRows(rows)) {
          const id = clean(row.id);
          if (id) seen.add(id);
          const song = toSong(row);
          if (song) songs.set(song.id, song);
        }
        // Some mirrors ignore the page parameter and repeat the first page.
        if (previous === seen.size || seen.size >= summary.songCount) break;
        const next = await read(page + 1);
        rows = Array.isArray(next?.songs) ? next.songs : [];
      }
      return { ...summary, songCount: summary.songCount || songs.size, songs: [...songs.values()] };
    }
  }

  return getPlaylistDetailDirect(id);
}

/** One `api.php` call, or null when the web API does not answer. */
async function directApi<T>(
  params: Record<string, string>,
  options: { languages?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<T | null> {
  const url = new URL("https://www.jiosaavn.com/api.php");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("_format", "json");
  url.searchParams.set("_marker", "0");
  url.searchParams.set("api_version", "4");
  url.searchParams.set("ctx", "web6dot0");

  const timeout = AbortSignal.timeout(options.timeoutMs ?? 20_000);
  const response = await fetch(url, {
    headers: {
      Accept: "application/json", "User-Agent": JIOSAAVN_USER_AGENT,
      ...(options.languages ? { Cookie: "L=" + options.languages } : {}),
    },
    cache: "no-store",
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  }).catch(() => null);

  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}

/** A song entry as JioSaavn's own API returns it (search results, playlist lists). */
function toDirectSong(raw: Record<string, unknown>): Song | null {
  // `more_info` holds the playable bits; bail quietly if it is missing.
  const more = (raw.more_info ?? {}) as Record<string, unknown>;
  const encrypted = decryptMediaUrl(more.encrypted_media_url);
  if (!encrypted) return null;

  const wants320 = more["320kbps"] === "true";
  const streamUrl = encrypted.replace(
    /_96(?:\.premium)?\.mp4$/,
    wants320 ? "_320.mp4" : "_160.mp4"
  );
  if (!/^https?:\/\//.test(streamUrl)) return null;

  // The web API sends one 150x150 URL; mirrors send a quality array. Keep the
  // 500x500 copy when the payload offers it, otherwise derive it from the CDN
  // path as before.
  const artworkSource = raw.image ?? raw.song_image;
  const image = imageUrl(artworkSource);
  // A quality array can hand us the 500x500 entry directly; a plain string only
  // carries the 150x150 URL, so derive the larger copy from its CDN path.
  const fromTiers =
    Array.isArray(artworkSource) || (artworkSource && typeof artworkSource === "object")
      ? imageUrl(artworkSource, ["500x500"])
      : "";
  const imageLarge = fromTiers || image.replace(/150x150/, "500x500");

  const artist =
    artistNames((more.artistMap as { primary_artists?: unknown } | undefined)?.primary_artists) ||
    clean(more.music) ||
    clean(raw.subtitle);

  const duration =
    typeof more.duration === "number"
      ? more.duration
      : Number.parseInt(String(more.duration ?? "0"), 10) || 0;

  const song: Song = {
    id: clean(raw.id),
    title: clean(raw.title) || "Untitled",
    artist: artist || "Various artists",
    album: clean(more.album),
    ...releaseInfo(raw, more),
    language: clean(raw.language),
    duration,
    image,
    imageLarge,
    streamUrl,
    streamAlternates: encrypted !== streamUrl ? [encrypted] : [],
    pageUrl: clean(raw.perma_url),
  };
  return song.id ? song : null;
}

export type AlbumMatch = {
  id: string; title: string; year: string; language: string; image: string; music: string; count: number;
};

export async function searchAlbums(query: string, signal: AbortSignal): Promise<AlbumMatch[]> {
  const data = await directApi<{ results?: CatalogueRow[] }>({
    __call: "search.getAlbumResults", q: query, p: "1", n: "16",
  }, { timeoutMs: 5000, signal });
  return catalogueRows(data?.results).flatMap(row => {
    const more = (row.more_info ?? {}) as CatalogueRow;
    const id = clean(row.id);
    const title = clean(row.title);
    if (row.type !== "album" || !/^\d+$/.test(id) || !title) return [];
    return [{
      id, title, language: clean(row.language).toLowerCase(), year: releaseInfo(row).year,
      image: imageUrl(row.image), music: clean(more.music) || clean(row.subtitle), count: Number(more.song_count) || 0,
    }];
  });
}

export async function searchArtistNames(query: string, signal: AbortSignal) {
  const data = await directApi<{ results?: CatalogueRow[] }>({
    __call: "search.getArtistResults", q: query, p: "1", n: "40",
  }, { timeoutMs: 4000, signal });
  return catalogueRows(data?.results).map(row => clean(row.name)).filter(Boolean);
}

/** Keep the soundtrack's order and exclude recommendations and unrelated tracks. */
export async function getSoundtrack(album: AlbumMatch, signal: AbortSignal) {
  const data = await directApi<CatalogueRow>({
    __call: "content.getAlbumDetails", albumid: album.id,
  }, { timeoutMs: 5500, signal });
  if (data?.type !== "album" || String(data.id) !== album.id || !Array.isArray(data.list)) return null;
  const tracks = catalogueRows(data.list).filter(row =>
    row.type === "song" && String((row.more_info as CatalogueRow)?.album_id) === album.id);
  // Plain album names are shared with singles, unrelated studio albums and
  // fan compilations. Look for film evidence in the actual release.
  const rights = clean((data.more_info as CatalogueRow)?.copyright_text);
  const hasCast = tracks.some(row => {
    const map = (row.more_info as CatalogueRow).artistMap as CatalogueRow;
    return catalogueRows(map?.artists).some(artist => artist.role === "starring" && clean(artist.name));
  });
  if (!hasCast && !/\b(?:soundtrack|motion picture|film score|original score)\b/i.test(album.title + " " + rights)) return [];
  return tracks.map(toDirectSong).filter((song): song is Song => song !== null);
}

const MIX_LANGUAGES = "hindi,english,tamil,telugu,punjabi,marathi,gujarati,bengali,kannada,bhojpuri,malayalam,sanskrit,haryanvi,rajasthani,odia,assamese";

/** Scope the editorial feed to a regional language, or request all of
 * them for Mix. Only singles have playable song metadata. */
export async function getMixHighlights(language?: string) {
  const data = await directApi<{ new_trending?: CatalogueRow[]; new_albums?: CatalogueRow[] }>(
    { __call: "webapi.getLaunchData" },
    {
      languages: language?.toLowerCase() ?? MIX_LANGUAGES,
      timeoutMs: 4000,
    },
  );
  const singles = (rows?: CatalogueRow[]) => Array.isArray(rows)
    ? rows.filter(row => row?.type === "song").map(toDirectSong).filter((song): song is Song => !!song)
    : [];
  return { trending: singles(data?.new_trending), releases: singles(data?.new_albums) };
}

/** Editorial artwork is occasionally an error page instead of a URL. */
function artwork(value: string): string {
  return /^https:\/\/\S+\.(?:jpg|jpeg|png|webp)(?:\?\S*)?$/i.test(value) ? value : "";
}

/** `playlist.getDetails` — the tracks of one playlist, decrypted like a search hit. */
async function getPlaylistDetailDirect(id: string): Promise<PlaylistDetail | null> {
  const payload = await directApi<{
    title?: unknown;
    image?: unknown;
    language?: unknown;
    perma_url?: unknown;
    list_count?: unknown;
    more_info?: { contents?: unknown };
    list?: Record<string, unknown>[];
  }>({
    __call: "playlist.getDetails",
    listid: id,
  });

  const rawSongs = Array.isArray(payload?.list) ? payload.list : [];
  if (!payload || (!clean(payload.title) && !rawSongs.length)) return null;

  // Details can contain only 50 records even when the playlist is longer.
  // The contents field carries the complete ordered list of recording IDs.
  const ids = new Set(clean(payload.more_info?.contents).split(",").map(value => value.trim()).filter(value => /^[\w-]{1,80}$/.test(value)));
  const tracks = new Map<string, Song>();
  for (const row of rawSongs) {
    const song = toDirectSong(row);
    if (song) {
      ids.add(song.id);
      tracks.set(song.id, song);
    }
  }
  const missing = [...ids].filter(key => !tracks.has(key));
  for (let start = 0; start < missing.length; start += 50) {
    const extra = await directApi<{ songs?: CatalogueRow[] }>({
      __call: "song.getDetails", pids: missing.slice(start, start + 50).join(","),
    });
    if (!Array.isArray(extra?.songs)) break;
    for (const row of extra.songs) {
      const song = toDirectSong(row);
      if (song) tracks.set(song.id, song);
    }
  }
  const songs = [...ids].map(key => tracks.get(key)).filter((song): song is Song => !!song);

  return {
    id,
    title: decodeEntities(clean(payload.title)) || "Playlist",
    ...playlistArtwork(payload.image),
    songCount: Math.max(Number(payload.list_count) || 0, ids.size),
    language: clean(payload.language),
    pageUrl: clean(payload.perma_url),
    songs,
  };
}



/** DES key the JioSaavn web frontend encrypts media URLs with. */
const JIOSAAVN_KEY = "38346591";

/** JioSaavn's own web API rejects requests that do not look like a browser. */
const JIOSAAVN_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

function decryptMediaUrl(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  try {
    // Pure-JS crypto (node-forge): DES lives inside OpenSSL's legacy provider,
    // which Node's crypto module cannot reach in most confined hosts.
    const decipher = forge.cipher.createDecipher(
      "DES-ECB",
      forge.util.createBuffer(JIOSAAVN_KEY)
    );
    decipher.start({ iv: forge.util.createBuffer("00000000") });
    decipher.update(forge.util.createBuffer(forge.util.decode64(value)));
    decipher.finish();
    return decipher.output.getBytes();
  } catch {
    return "";
  }
}

/**
 * The built-in fallback: JioSaavn's own web API, reachable when no mirror is.
 * Response shape: `{ total, results: [{ id, title, perma_url, image, …,
 * more_info: { album, duration, encrypted_media_url, artistMap, … } }] }`.
 */
async function searchSongsDirect(
  query: string,
  limit: number,
  page: number
): Promise<SearchSuccess> {
  const searchUrl = new URL("https://www.jiosaavn.com/api.php");
  searchUrl.searchParams.set("__call", "search.getResults");
  searchUrl.searchParams.set("q", query);
  searchUrl.searchParams.set("_format", "json");
  searchUrl.searchParams.set("_marker", "0");
  searchUrl.searchParams.set("api_version", "4");
  searchUrl.searchParams.set("ctx", "web6dot0");
  searchUrl.searchParams.set("n", String(limit));
  searchUrl.searchParams.set("p", String(page));

  const response = await fetch(searchUrl, {
    headers: {
      Accept: "application/json",
      "User-Agent": JIOSAAVN_USER_AGENT,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {
    throw new MusicApiError("Could not reach the music service.", 503);
  });

  if (response.status === 429) {
    throw new MusicApiError("The music service is rate limiting this host for now.", 429);
  }

  const payload = (await response.json().catch(() => null)) as
    | { results?: Record<string, unknown>[]; total?: unknown }
    | null;

  if (!response.ok || !payload) {
    throw new MusicApiError(
      "The music service search returned an error.",
      response.status
    );
  }

  const songs = ((payload.results ?? []) as Record<string, unknown>[]).map(toDirectSong);

  const usable = songs.filter((song): song is Song => song !== null);
  const total =
    typeof payload.total === "number"
      ? payload.total
      : Number.parseInt(String(payload.total ?? usable.length), 10) || usable.length;

  return { songs: usable, total };
}

/**
 * Stable identity for one recording across the catalogue's re-listings. The
 * same track often comes back under several ids, album spellings and
 * "(From …)" suffixes; base title + artist ignores those without merging a
 * remix (which carries a different runtime).
 */
function songIdentity(song: Song): string {
  const title = song.title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const artist = song.artist.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  return `${title}|${artist}|${recordingVersion(song)}`;
}

/** Exact identity, including the runtime — used for quick lookups. */
export function songFingerprint(song: Song): string {
  return `${songIdentity(song)}|${Math.round(song.duration || 0)}`;
}

/** Keeps the first copy of every recording. Runtimes within a few seconds are
 *  treated as the same master (different album encodes vary by a second). */
export function dedupeSongs(songs: Song[]): Song[] {
  const kept = new Map<string, number[]>();
  return songs.filter((song) => {
    const identity = songIdentity(song);
    const duration = Math.round(song.duration || 0);
    const lengths = kept.get(identity) ?? [];
    if (lengths.some((value) => Math.abs(value - duration) <= 3)) return false;
    lengths.push(duration);
    kept.set(identity, lengths);
    return true;
  });
}

const SEARCH_WINDOW = 30;
const SEARCH_CACHE_MS = 120_000;
type SearchSource = string | null;
type SearchPlan = { source: SearchSource; query: string; first: SearchSuccess };
// Coalesce suggestion/list requests. Keep the chosen source/query stable across
// page sizes and pagination; never cache failures as successful empty searches.
const searchPlans = new Map<string, { expires: number; promise: Promise<SearchPlan> }>();

function fetchSearch(source: SearchSource, query: string, page: number) {
  return source === null
    ? searchSongsDirect(query, SEARCH_WINDOW, page)
    : searchSongsOn(source, query, SEARCH_WINDOW, page);
}

async function chooseSearchPlan(query: string, quality: boolean): Promise<SearchPlan> {
  const mirrors = [...new Set(API_BASES.slice(0, 2))];
  // A mirror can have a different regional catalogue and still return an exact
  // title recorded by someone else. Prefer the direct catalogue for typed
  // searches, from the same deployment region as local users (vercel.json).
  // Mirrors remain fallbacks; browse requests retain their existing order.
  const sources: SearchSource[] = quality ? [null, ...mirrors] : [...mirrors, null];
  const intent = searchIntent(query);
  const catalogueQuery = quality ? intent.catalogueQuery : query;
  let primary: SearchPlan | undefined;
  let firstError: unknown;
  try {
    primary = { source: sources[0], query: catalogueQuery, first: await fetchSearch(sources[0], catalogueQuery, 1) };
    if (!quality || primary.first.songs.some((song) => searchRelevance(song, query).confident)) return primary;
  } catch (error) { firstError = error; }

  // A 200 response containing covers is not a satisfactory exact-song match.
  // Try another source and, for "title by artist", title-only retrieval so an
  // artist typo does not exclude the original before our ranker can inspect it.
  const probes = sources.slice(1).map((source) => ({ source, query: catalogueQuery }));
  if (quality && intent.artist) {
    for (const source of sources) probes.push({ source, query: intent.titleQuery });
  }
  const outcomes = await Promise.allSettled(probes.map(async (probe) => ({
    ...probe, first: await fetchSearch(probe.source, probe.query, 1),
  })));
  const plans = primary ? [primary] : [];
  for (const outcome of outcomes) {
    if (outcome.status === "fulfilled") plans.push(outcome.value);
    else firstError ??= outcome.reason;
  }
  if (!plans.length) throw firstError ?? new MusicApiError("Could not reach the music service.", 503);
  const bestScore = (plan: SearchPlan) => Math.max(-Infinity,
    ...plan.first.songs.map((song) => searchRelevance(song, query).score));
  plans.sort((a, b) => bestScore(b) - bestScore(a));
  return plans[0];
}

function getSearchPlan(query: string, quality: boolean): Promise<SearchPlan> {
  const key = `${quality}|${normalizeSearch(query)}`;
  const existing = searchPlans.get(key);
  if (existing && existing.expires > Date.now()) return existing.promise;
  const promise = chooseSearchPlan(query, quality);
  searchPlans.delete(key);
  searchPlans.set(key, { expires: Date.now() + SEARCH_CACHE_MS, promise });
  while (searchPlans.size > 128) searchPlans.delete(searchPlans.keys().next().value!);
  void promise.catch(() => {
    if (searchPlans.get(key)?.promise === promise) searchPlans.delete(key);
  });
  return promise;
}

/** Stable 30-result windows: a 6-song suggestion tray and 10-song pages share
 * the same ranked prefix. Slice by absolute offset, never discard overfetch. */
export async function searchSongs(
  query: string,
  limit = 20,
  page = 1,
  options: { quality?: boolean } = {}
): Promise<SearchSuccess> {
  const quality = options.quality !== false;
  const plan = await getSearchPlan(query, quality);
  const start = (page - 1) * limit;
  const firstWindow = Math.floor(start / SEARCH_WINDOW) + 1;
  const lastWindow = Math.floor((start + limit - 1) / SEARCH_WINDOW) + 1;
  const windows = await Promise.all(Array.from({ length: lastWindow - firstWindow + 1 }, (_, index) => {
    const window = firstWindow + index;
    return window === 1 ? plan.first : fetchSearch(plan.source, plan.query, window);
  }));
  const ranked = windows.flatMap((result) => quality ? rankSearchResults(result.songs, query) : result.songs);
  const offset = start % SEARCH_WINDOW;
  return { songs: dedupeSongs(ranked.slice(offset, offset + limit)), total: plan.first.total };
}

async function searchSongsOn(
  base: string,
  query: string,
  limit: number,
  page: number
): Promise<SearchSuccess> {
  const searchUrl = new URL(`${base}/search/songs`);
  searchUrl.searchParams.set("query", query);
  searchUrl.searchParams.set("limit", String(limit));
  searchUrl.searchParams.set("page", String(page));

  const response = await fetch(searchUrl, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {
    throw new MusicApiError(
      "Could not reach the music service. Try again shortly.",
      503
    );
  });

  if (response.status === 429) {
    throw new MusicApiError("This music mirror has hit its request limit.", 429);
  }

  const payload = (await response.json().catch(() => null)) as
    | {
        status?: string;
        success?: boolean;
        message?: string;
        data?: { results?: unknown[]; total?: unknown } | unknown[];
        results?: unknown[];
      }
    | null;

  if (!response.ok || !payload) {
    throw new MusicApiError(
      "Couldn’t load tracks. Please try again.",
      response.status === 429 ? 429 : 502
    );
  }

  const failed = payload.status?.toUpperCase?.() === "FAILED" || payload.success === false;
  if (failed) {
    throw new MusicApiError("Couldn’t load tracks. Please try again.", 502);
  }

  if (Array.isArray(payload.data)) {
    // Some forks put the result array straight into `data`.
    const songs = (payload.data as Record<string, unknown>[]).map(toSong);
    return { songs: songs.filter((song): song is Song => song !== null), total: songs.length };
  }

  const results = (payload.data?.results ?? payload.results ?? []) as Record<string, unknown>[];
  const songs = results.map(toSong).filter((song): song is Song => song !== null);
  const totalRaw = (payload.data as { total?: unknown } | undefined)?.total;
  const total =
    typeof totalRaw === "number"
      ? totalRaw
      : Number.parseInt(String(totalRaw ?? songs.length), 10) || songs.length;

  return { songs, total };
}


/** Resolve the exact recording in a shared link; never replace it with a search hit. */
export async function getSongDetail(id: string): Promise<Song | null> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null;
  const direct = async (): Promise<Song> => {
    const payload = await directApi<{ songs?: Record<string, unknown>[] }>({
      __call: "song.getDetails", pids: id,
    });
    const match = payload?.songs?.find((entry) => entry.id === id);
    const song = match ? toDirectSong(match) : null;
    if (!song) throw new Error("Song unavailable");
    return song;
  };
  const mirror = async (base: string): Promise<Song> => {
    const response = await fetch(`${base}/songs/${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" }, cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Song unavailable");
    const payload = await response.json() as { data?: Record<string, unknown>[]; success?: boolean };
    if (payload.success === false || !Array.isArray(payload.data)) throw new Error("Song unavailable");
    const match = payload.data.find((entry) => entry.id === id);
    const song = match ? toSong(match) : null;
    if (!song) throw new Error("Song unavailable");
    return song;
  };
  // A healthy source can answer immediately, even if another mirror is down.
  return Promise.any([direct(), ...API_BASES.slice(0, 2).map(mirror)]).catch(() => null);
}

export type DiscoverySection = "podcasts" | "artists" | "radio";
export interface DiscoveryItem {
  id: string;
  title: string;
  image: string;
  subtitle: string;
  season?: string;
  language?: string;
}

type CatalogueRow = Record<string, unknown>;

function catalogueRows(value: unknown): CatalogueRow[] {
  if (!Array.isArray(value)) throw new MusicApiError("The catalogue is unavailable right now.", 502);
  return value.filter((row): row is CatalogueRow => !!row && typeof row === "object");
}

export async function discoverItems(section: DiscoverySection): Promise<DiscoveryItem[]> {
  let rows: CatalogueRow[];
  if (section === "artists") {
    const result = await directApi<{ top_artists?: unknown }>({ __call: "social.getTopArtists", n: "24", p: "0" });
    rows = catalogueRows(result?.top_artists);
  } else if (section === "podcasts") {
    const result = await directApi<{ data?: unknown }>({ __call: "content.getTopShows", n: "24", p: "1" });
    rows = catalogueRows(result?.data);
  } else {
    rows = catalogueRows(await directApi({ __call: "webradio.getFeaturedStations" }));
  }

  const items = new Map<string, DiscoveryItem>();
  for (const row of rows) {
    const more = (row.more_info ?? {}) as CatalogueRow;
    const title = clean(row.name ?? row.title);
    let id = String(row.artistid ?? row.id ?? "");
    let subtitle = clean(row.subtitle);
    let season: string | undefined;
    let language: string | undefined;
    if (section === "podcasts") {
      id = clean(row.perma_url).split("/").filter(Boolean).pop() ?? "";
      season = String(more.season_number || "1");
      subtitle = `Season ${season}`;
    } else if (section === "radio") {
      language = clean(more.language);
    }
    if (id && title && !items.has(id)) {
      items.set(id, { id, title, image: artwork(clean(row.image).replace(/^http:/, "https:")), subtitle, season, language });
    }
  }
  return [...items.values()].slice(0, 30);
}

export async function discoverTracks(section: DiscoverySection, id: string, season: string, language: string): Promise<Song[]> {
  let rows: CatalogueRow[];
  if (section === "artists") {
    const artist = await directApi<{ topSongs?: { songs?: unknown } }>({
      __call: "artist.getArtistMoreSong", artistId: id, page: "0", category: "popular", sort_order: "desc", n: "20",
    });
    rows = catalogueRows(artist?.topSongs?.songs);
  } else if (section === "podcasts") {
    const show = await directApi<{ episodes?: unknown }>({
      __call: "webapi.get", type: "show", token: id, season_number: season, n: "30", p: "1",
    });
    rows = catalogueRows(show?.episodes);
  } else {
    const station = await directApi<{ stationid?: string }>({ __call: "webradio.createFeaturedStation", name: id, language });
    if (!station?.stationid) throw new MusicApiError("This station is unavailable right now.", 502);
    const batch = await directApi<Record<string, { song?: CatalogueRow }>>({
      __call: "webradio.getSong", stationid: station.stationid, k: "20", next: "1",
    });
    if (!batch || batch.error) throw new MusicApiError("Could not load the station’s tracks.", 502);
    rows = Object.values(batch).flatMap(entry => entry?.song ? [entry.song] : []);
  }
  return dedupeSongs(rows.map(toDirectSong).filter((song): song is Song => song !== null));
}
