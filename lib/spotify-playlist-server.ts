import type { SpotifyEntry, SpotifyCollection, SpotifyCollectionKind, SpotifyProfile } from "./spotify-playlist";

type Image = { url?: string; width?: number; maxWidth?: number };
type Artist = { name?: string; profile?: { name?: string } };
type Credits = Artist[] | { items?: Artist[] };
type Track = {
  uri?: string; id?: string; type?: string; name?: string; artists?: Credits; duration_ms?: number;
  album?: { images?: Image[] };
  albumOfTrack?: { coverArt?: { sources?: Image[] } };
  visualIdentityTrait?: { squareCoverImage?: { image?: { data?: { sources?: Image[] } } } };
  is_local?: boolean; title?: string; subtitle?: string; duration?: number | { totalMilliseconds?: number };
  identityTrait?: { name?: string; contributors?: { items?: Artist[] } };
  consumptionExperienceTrait?: { duration?: { seconds?: number } };
  durationMs?: number; trackDuration?: { totalMilliseconds?: number };
};
type Page = { items?: (Track & { item?: Track; track?: Track })[]; total?: number; offset?: number; next?: string | null };
type ApiCollection = {
  artists?: Artist[]; total_tracks?: number; release_date?: string;
  id?: string; name?: string; owner?: { display_name?: string }; images?: Image[]; items?: Page; tracks?: Page;
};

function clean(value: unknown, max = 300) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cover(images?: Image[], minimumWidth = Infinity) {
  const width = (image: Image) => image.width ?? image.maxWidth ?? 0;
  const options = images?.filter(image => /^https:\/\/(?:[\w-]+\.)*(?:scdn\.co|spotifycdn\.com)\//i.test(image?.url ?? "")
    && image.url!.length <= 500).sort((a, b) => width(b) - width(a));
  return (options?.findLast(image => width(image) >= minimumWidth) ?? options?.[0])?.url ?? "";
}

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function artistNames(credits?: Credits) {
  const artists = Array.isArray(credits) ? credits : credits?.items;
  return clean(artists?.map(artist => clean(artist?.name ?? artist?.profile?.name)).filter(Boolean).join(", "));
}

function entry(track?: Track, local = false): SpotifyEntry {
  const raw = track?.uri ?? `spotify:${track?.type ?? "track"}:${track?.id}`;
  const uri = !local && !track?.is_local && /^spotify:(track|episode):[a-zA-Z0-9]{22}$/.test(raw) ? raw : "";
  const identity = track?.identityTrait;
  const artists = track?.artists ?? identity?.contributors?.items;
  const durationValue = typeof track?.duration === "number" ? track.duration : track?.duration?.totalMilliseconds;
  const ms = track?.duration_ms ?? durationValue ?? track?.durationMs ?? track?.trackDuration?.totalMilliseconds;
  const duration = count(track?.consumptionExperienceTrait?.duration?.seconds) ?? Math.round((count(ms) ?? 0) / 1000);
  // A 52px row at 3x density doesn't need the full-size playlist artwork.
  const image = cover(track?.album?.images ?? track?.albumOfTrack?.coverArt?.sources ??
    track?.visualIdentityTrait?.squareCoverImage?.image?.data?.sources, 156);
  return {
    uri, title: clean(track?.name ?? track?.title ?? identity?.name) || "Unavailable track",
    ...(image && { image }),
    artist: artistNames(artists) || clean(track?.subtitle),
    duration: Math.min(duration, 86400),
  };
}

// Bound the decoded body too, including when a provider omits Content-Length.
async function read(url: string, signal: AbortSignal, options: RequestInit = {}, timeout = 6000) {
  const response = await fetch(url, { ...options, redirect: "error", cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > 4 * 1024 * 1024) { await reader.cancel(); return null; }
    chunks.push(value);
  }
}

let token: { value: string; expires: number } | undefined;
async function applicationToken(signal: AbortSignal) {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (token && token.expires > Date.now()) return token.value;
  const result = await read("https://accounts.spotify.com/api/token", signal, {
    method: "POST", body: "grant_type=client_credentials",
    headers: { "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") },
  });
  if (!result) return null;
  const data = JSON.parse(result);
  if (typeof data.access_token !== "string" || !data.access_token) return null;
  token = { value: data.access_token, expires: Date.now() + ((count(data.expires_in) ?? 0) - 60) * 1000 };
  return token.value;
}

async function fromApi(kind: SpotifyCollectionKind, id: string, signal: AbortSignal): Promise<SpotifyCollection | null> {
  const access = await applicationToken(signal);
  if (!access) return null;
  const api = async (path = "") => {
    const data = await read(`https://api.spotify.com/v1/${kind}s/${id}${path}`, signal,
      { headers: { Authorization: "Bearer " + access } });
    return data ? JSON.parse(data) : null;
  };
  const list: ApiCollection | null = await api();
  if (list?.id !== id || !clean(list.name)) return null;
  const field = kind === "playlist" && list.items ? "items" : "tracks";
  let page = list[field];
  const reportedTotal = count(page?.total) ?? count(list.total_tracks);
  if (!page?.items && reportedTotal !== null) page = await api(`/${field}?offset=0&limit=50`);
  if (!page?.items) return null;
  const total = count(page.total) ?? reportedTotal;
  const tracks: SpotifyEntry[] = [];
  while (page && Array.isArray(page.items) && (page.offset ?? 0) === tracks.length) {
    for (const row of page.items) tracks.push(entry(kind === "album" ? row : row?.item ?? row?.track, row?.is_local));
    if (!page.next || !page.items.length || tracks.length >= (total ?? 10000)) break;
    // Never send our bearer token to a URL supplied in the paging response.
    page = await api(`/${field}?offset=${tracks.length}&limit=50`).catch(() => null);
    if (total !== null && page?.total !== undefined && page.total !== total) break;
  }
  return { id, title: clean(list.name), image: cover(list.images), total, tracks,
    owner: kind === "album" ? artistNames(list.artists) : clean(list.owner?.display_name),
    year: kind === "album" ? clean(list.release_date, 4) : undefined };
}

function publicPage(path: string, signal: AbortSignal) {
  return read("https://open.spotify.com/" + path, signal,
    { headers: { Accept: "text/html", "User-Agent": "Zyrava/1.0 (+https://zyrava.vercel.app)" } });
}

function pageEntity(html: string, uri: string) {
  const data = /<script\b[^>]*\bid=["']initialState["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!data) return null;
  const state = JSON.parse(Buffer.from(data[1], "base64").toString("utf8"));
  const entity = state.entities?.items?.[uri];
  return entity?.uri === uri ? entity : null;
}

function parsePublicPage(html: string, id: string, kind: SpotifyCollectionKind): SpotifyCollection | null {
  const list = pageEntity(html, `spotify:${kind}:${id}`);
  if (kind === "album") {
    const tracks = list?.tracksV2 ?? list?.tracks;
    if (!clean(list?.name) || (list.id && list.id !== id) || !Array.isArray(tracks?.items)) return null;
    return { id, title: clean(list.name), owner: artistNames(list.artists), image: cover(list.coverArt?.sources),
      year: clean(String(list.date?.year ?? ""), 4), total: count(tracks.totalCount),
      tracks: tracks.items.map((row: { track?: Track }) => entry(row?.track)) };
  }
  const content = list?.content;
  if (!list || !clean(list.name) || !Array.isArray(content?.items)) return null;
  return { id, title: clean(list.name), owner: clean(list.ownerV2?.data?.name),
    image: cover(list.images?.items?.[0]?.sources), total: count(content.totalCount),
    tracks: content.items.map((row: { itemV3?: { data?: Track }; itemV2?: { data?: Track } }) =>
      entry(row?.itemV3?.data ?? row?.itemV2?.data)) };
}

function parseEmbed(html: string, id: string, kind: SpotifyCollectionKind): SpotifyCollection | null {
  const data = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!data) return null;
  const list = JSON.parse(data[1]).props?.pageProps?.state?.data?.entity;
  const title = clean(list?.name ?? list?.title);
  if (list?.type !== kind || !title || !Array.isArray(list.trackList) ||
      (list.id ?? id) !== id || (list.uri ?? `spotify:${kind}:${list.id}`) !== `spotify:${kind}:${id}`) return null;
  return { id, title, owner: clean(list.subtitle), image: cover(list.coverArt?.sources ?? list.visualIdentity?.image),
    total: count(list.totalCount), tracks: list.trackList.map((track: Track) => entry(track)) };
}

// The embed can stop at 100 tracks. The account server can render the full
// public list in a browser. Use a single complete snapshot, never splice rows
// from different revisions of a playlist.
async function renderedCollection(kind: SpotifyCollectionKind, id: string, signal: AbortSignal): Promise<SpotifyCollection | null> {
  const base = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");
  const body = await read(`${base}/api/music/spotify/${kind}/${id}`, signal,
    { headers: { Accept: "application/json" } }, 29000);
  if (!body) return null;
  const data: SpotifyCollection = JSON.parse(body);
  if (data?.id !== id || !clean(data.title) || !Array.isArray(data.tracks) || !data.tracks.length ||
      data.tracks.length !== data.total || data.tracks.length > 10000) return null;
  const tracks: SpotifyEntry[] = [];
  for (const row of data.tracks) {
    if (!clean(row?.title) || typeof row.uri !== "string" ||
        (row.uri && !/^spotify:(track|episode):[a-zA-Z0-9]{22}$/.test(row.uri))) return null;
    const image = cover([{ url: row.image }]);
    tracks.push({ uri: row.uri, title: clean(row.title), artist: clean(row.artist), ...(image && { image }),
      duration: Math.min(count(row.duration) ?? 0, 86400) });
  }
  return { id, title: clean(data.title), owner: clean(data.owner),
    image: cover([{ url: data.image }]), total: data.total, tracks };
}

export async function getSpotifyCollection(kind: SpotifyCollectionKind, id: string, signal: AbortSignal) {
  if (!/^[a-zA-Z0-9]{22}$/.test(id)) return null;
  const api = await fromApi(kind, id, AbortSignal.any([signal, AbortSignal.timeout(12000)])).catch(() => null);
  signal.throwIfAborted();
  if (api && api.total === api.tracks.length) return api;
  // The public page has the authoritative count. The embed often exposes a
  // longer list. Keep one ordered snapshot, never combine two sets of rows.
  const publicList = async (path: string, parse: typeof parseEmbed) => {
    const html = await publicPage(`${path}/${id}`, signal);
    return html ? parse(html, id, kind) : null;
  };
  const [page, embed] = await Promise.all([
    publicList(kind, parsePublicPage).catch(() => null),
    publicList("embed/" + kind, parseEmbed).catch(() => null),
  ]);
  signal.throwIfAborted();
  const sources = kind === "album" ? [api, page, embed] : [api, embed, page];
  const lists = sources.filter((list): list is SpotifyCollection => !!list);
  // The longer embed often omits track artwork. Match images by URI only,
  // keeping all positions, duplicates and unavailable rows in the chosen list.
  const artwork = new Map<string, string>();
  for (const list of lists) {
    for (const track of list.tracks) {
      if (track.uri && track.image) artwork.set(track.uri, track.image);
    }
  }
  function withArtwork(tracks: SpotifyEntry[]) {
    return tracks.map(track => {
      const image = artwork.get(track.uri);
      return image && image !== track.image ? { ...track, image } : track;
    });
  }
  const best = lists.sort((a, b) => b.tracks.length - a.tracks.length)[0];
  const total = best?.total ?? page?.total ?? api?.total ?? null;
  if (!best || total !== best.tracks.length) {
    const rendered = await renderedCollection(kind, id, signal).catch(() => null);
    signal.throwIfAborted();
    if (rendered && rendered.tracks.length >= Math.max(total ?? 0, best?.tracks.length ?? 0)) {
      return { ...rendered, tracks: withArtwork(rendered.tracks), year: best?.year ?? page?.year,
        image: rendered.image || best?.image || "", owner: rendered.owner || best?.owner || "" };
    }
  }
  if (!best) return null;
  if (!best.tracks.length && total !== 0) return null;
  return { ...best, tracks: withArtwork(best.tracks), year: best.year ?? page?.year ?? api?.year,
    image: best.image || page?.image || api?.image || embed?.image || "",
    owner: best.owner || page?.owner || api?.owner || embed?.owner || "", total: total !== null && total < best.tracks.length ? null : total };
}

async function publicProfile(id: string, signal: AbortSignal): Promise<SpotifyProfile | null> {
  const html = await publicPage("user/" + id, signal);
  const user = html && pageEntity(html, "spotify:user:" + id);
  const lists = user?.publicPlaylistsV2;
  if (!user || (user.id && user.id !== id) || !Array.isArray(lists?.items)) return null;
  const playlists = new Map<string, SpotifyProfile["playlists"][number]>();
  for (const item of lists.items) {
    const list = item?.data;
    const playlistId = /^spotify:playlist:([a-zA-Z0-9]{22})$/.exec(list?.uri)?.[1];
    const title = clean(list?.name);
    if (!playlistId || !title || playlists.has(playlistId)) continue;
    playlists.set(playlistId, { id: playlistId, title, image: cover(list.images?.items?.[0]?.sources) });
  }
  return { id, name: clean(user.name) || id, image: cover(user.avatar?.sources),
    total: count(lists.totalCount), playlists: [...playlists.values()] };
}

// Some public profile pages contain only a preview. When configured, ask
// Spotify for the remaining public lists, keeping the profile's order first.
export async function getSpotifyProfile(id: string, signal: AbortSignal): Promise<SpotifyProfile | null> {
  if (!/^[\w-][\w.-]{0,127}$/.test(id)) return null;
  const profile = await publicProfile(id, signal).catch(() => null);
  signal.throwIfAborted();
  if (profile && profile.total === profile.playlists.length) return profile;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const access = await applicationToken(timeout).catch(() => null);
  if (!access) return profile;
  const playlists = new Map(profile?.playlists.map(list => [list.id, list]));
  let total = profile?.total ?? null;
  let offset = 0;
  try {
    while (!timeout.aborted) {
      const data = await read(`https://api.spotify.com/v1/users/${id}/playlists?limit=50&offset=${offset}`,
        timeout, { headers: { Authorization: "Bearer " + access } });
      if (!data) break;
      const page = JSON.parse(data);
      if (!Array.isArray(page?.items) || (page.offset ?? 0) !== offset) break;
      total ??= count(page.total);
      const before = playlists.size;
      for (const list of page.items) {
        if (list?.public !== true || !/^[a-zA-Z0-9]{22}$/.test(list.id) || !clean(list.name)) continue;
        if (!playlists.has(list.id)) playlists.set(list.id, { id: list.id, title: clean(list.name), image: cover(list.images) });
      }
      offset += page.items.length;
      if (!page.next || !page.items.length || offset >= (count(page.total) ?? 10000) ||
          (before === playlists.size && !profile)) break;
    }
  } catch { signal.throwIfAborted(); }
  if (!playlists.size && total !== 0) return profile;
  return { id, name: profile?.name ?? id, image: profile?.image ?? "", total, playlists: [...playlists.values()] };
}
