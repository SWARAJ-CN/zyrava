import { Agent, fetch as providerFetch } from "undici";
import { searchSongs } from "@/lib/saavn";
import { normalizeSearch, searchRelevance } from "@/lib/search-relevance";
import { instagramMedia, reelAudioUrl } from "@/lib/instagram-reel";
import { spotifyLink } from "@/lib/spotify-track-link";
import { getSpotifyCollection, getSpotifyProfile } from "@/lib/spotify-playlist-server";

type Source = "youtube" | "instagram" | "spotify";
type Recording = { title: string; artist?: string };
type Link = { url: string; short?: boolean; clip?: boolean; collection?: { kind: "playlist" | "album"; id: string }; profileId?: string };
const identified = new Map<string, { query: string; sourceUrl: string; displayTitle?: string; expires: number }>();

function parseLink(source: Source, input: string): Link | null {
  if (!input || input.length > 2048) return null;
  if (source === "spotify") {
    const link = spotifyLink(input);
    if (link?.kind === "user") return { url: link.url, profileId: link.id };
    if (link?.kind === "album" || link?.kind === "playlist") {
      return { url: link.url, collection: { kind: link.kind, id: link.id } };
    }
    if (link) return { url: link.url };
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname;
  if (source === "youtube") {
    let id: string | null | undefined;
    if (host === "youtu.be") id = path.slice(1).replace(/\/$/, "");
    if (["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      id = path === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|embed|live)\/([\w-]+)\/?$/.exec(path)?.[1];
    }
    if (id && /^[\w-]{11}$/.test(id)) return { url: `https://www.youtube.com/watch?v=${id}`, clip: path.startsWith("/shorts/") };
  }
  if (source === "spotify") {
    if (["spotify.link", "spotify.app.link", "spoti.fi"].includes(host) && /^\/[\w-]+\/?$/.test(path))
      return { url: `https://${host}${path}`, short: true };
  }
  if (source === "instagram" && ["instagram.com", "m.instagram.com"].includes(host)) {
    if (/^\/share\/(?:reel\/)?[\w-]+\/?$/.test(path)) return { url: `https://www.instagram.com${path}`, short: true };
    const post = /^\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]+)\/?$/.exec(path);
    const audio = /^\/reels\/audio\/(\d+)\/?$/.exec(path);
    if (audio) return { url: `https://www.instagram.com/reels/audio/${audio[1]}/` };
    if (post) return { url: `https://www.instagram.com/${post[1].replace("reels", "reel")}/${post[2]}/` };
  }
  return null;
}

// Some mobile networks advertise IPv6 while their working IPv4 route takes
// longer than Node's default address-family race to establish a connection.
const linkAgent = new Agent({ autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 2500 });

async function read(url: string, signal: AbortSignal, retry = true, accept = "*/*") {
  const attempt = () => providerFetch(url, { dispatcher: linkAgent, redirect: "manual",
    headers: { Accept: accept, "User-Agent": "Zyrava/1.0 (+https://zyrava.vercel.app)" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]) });
  if (!retry) return attempt();
  const first = await attempt().catch(() => null);
  if (first && first.status < 500) return first;
  signal.throwIfAborted();
  await first?.body?.cancel();
  return attempt();
}

async function expand(source: Source, link: Link, signal: AbortSignal) {
  for (let i = 0; link.short && i < 3; i++) {
    const response = await read(link.url, signal);
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) return null;
    const next = parseLink(source, new URL(location, link.url).href);
    if (!next || next.url === link.url) return null;
    link = next;
  }
  return link.short ? null : link;
}

async function oembed(endpoint: string, url: string, signal: AbortSignal) {
  const response = await read(`${endpoint}?url=${encodeURIComponent(url)}&format=json`, signal);
  if (!response.ok) return null;
  const data = await response.json() as { title?: unknown; author_name?: unknown; error?: unknown } | null;
  return data && !data.error && typeof data.title === "string" && data.title.trim() ? { title: data.title, author: String(data.author_name || "") } : null;
}

const resolution = String.raw`(?:[248]K|(?:720|1080|2160)p|HD|UHD)`;
const uploadLabel = String.raw`(?:(?:official|full|${resolution})\s+)*(?:music\s+videos?|video\s+songs?|audio\s+songs?|lyric(?:al|s)?\s+(?:videos?|songs?)|official\s+(?:video|audio))(?:\s+${resolution})*`;
const annotation = new RegExp(String.raw`\s*[(\[]\s*(?:${uploadLabel}|lyrics?|(?:full\s+)?${resolution}(?:\s+remaster)?)\s*[)\]]`, "gi");
const prefix = new RegExp(String.raw`^(?:${uploadLabel})(?:\s*[:–—-]\s*|\s+|$)`, "i");
const suffix = new RegExp(String.raw`(?:^|\s*[:–—-]\s*|\s+)(?:${uploadLabel})$`, "i");
const separatedQuality = new RegExp(String.raw`\s*[-–—:]\s*(?:lyrics?|(?:full\s+)?${resolution})$|^(?:lyrics?|(?:full\s+)?${resolution})$`, "i");

function stripUploadLabel(part: string) {
  return part.replace(annotation, "").trim().replace(separatedQuality, "").trim()
    .replace(prefix, "").replace(suffix, "").trim();
}

async function videoRecording(title: string, author: string): Promise<Recording | null> {
  const sections = title.split(/[|｜]/).map(section => section.trim()).filter(Boolean);
  // Film uploads can lead with the film name and explicitly label the song in
  // a later section. Ignore sections made up entirely of upload labels.
  const section = sections.find(value => suffix.test(value) && stripUploadLabel(value))
    ?? sections.find(value => stripUploadLabel(value));
  if (!section) return null;
  const parts = /^(.+?)\s+[-–—]\s+(.+)$/.exec(section);
  if (parts) {
    const left = stripUploadLabel(parts[1]);
    const right = stripUploadLabel(parts[2]);
    if (!left || !right) return { title: left || right };
    const channel = normalizeSearch(author.replace(/(?:\s*-\s*Topic|VEVO)$/i, ""));
    const standard = { title: right, artist: left };
    const reversed = { title: left, artist: right };
    if (normalizeSearch(right) === channel) return reversed;
    if (normalizeSearch(left) === channel) return standard;
    if (left !== parts[1] && right === parts[2]) return { title: left };
    if (right !== parts[2] && left === parts[1]) return { title: right };
    // Label channels publish both "artist – title" and "title – artist".
    // Check actual recordings before assigning the two halves.
    const results = await searchSongs(`${left} ${right}`.slice(0, 200), 12).catch(() => null);
    if (results?.songs.some(song => searchRelevance(song, `${reversed.title} by ${reversed.artist}`).confident))
      return reversed;
    return standard;
  }
  const clean = stripUploadLabel(section);
  if (!clean) return null;
  return { title: clean, artist: /(?:\s*-\s*Topic|VEVO)$/i.test(author) ? author.replace(/(?:\s*-\s*Topic|VEVO)$/i, "") : undefined };
}

async function recognize(url: string, signal: AbortSignal): Promise<Recording | null> {
  const token = process.env.AUDD_API_TOKEN;
  if (!token) return null;
  const response = await fetch("https://api.audd.io/", { method: "POST", redirect: "error", cache: "no-store",
    body: new URLSearchParams({ api_token: token, url }), signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
  if (!response.ok) return null;
  const { result } = await response.json();
  return typeof result?.title === "string" ? { title: result.title, artist: result.artist } : null;
}

function metaContent(html: string, name: string) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = Object.fromEntries(Array.from(tag.matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g),
      match => [match[1].toLowerCase(), match[3]]));
    if ((attributes.property ?? attributes.name) !== name || !attributes.content) continue;
    return attributes.content.replace(/&(?:quot|apos|#39|amp|lt|gt);/g,
      entity => ({ "&quot;": '"', "&apos;": "'", "&#39;": "'", "&amp;": "&", "&lt;": "<", "&gt;": ">" })[entity] ?? entity);
  }
  return "";
}

async function spotifyRecording(url: string, signal: AbortSignal): Promise<Recording | null> {
  // Both the embed and public track page carry artist credits. oEmbed may
  // have only the title, so prefer it only after trying the credited sources.
  try {
    const response = await read(url.replace("/track/", "/embed/track/"), signal, false);
    if (response.ok) {
      const script = /<script\b[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(await response.text());
      const entity = script && JSON.parse(script[1]).props?.pageProps?.state?.data?.entity;
      if (entity?.type === "track" && typeof entity.title === "string" && entity.title.trim())
        return { title: entity.title, artist: entity.artists?.[0]?.name };
    }
  } catch { signal.throwIfAborted(); }

  try {
    const response = await read(url, signal, false);
    if (response.ok) {
      const html = await response.text();
      const title = metaContent(html, "og:title");
      const description = metaContent(html, "og:description").split(/\s+·\s+/);
      if (title && description.length > 1 && metaContent(html, "og:type") === "music.song")
        return { title, artist: description[0] };
    }
  } catch { signal.throwIfAborted(); }
  // Spotify's embed, track page and oEmbed share a hostname. A connection
  // failure can affect all three, even for a valid, publicly listed track.
  const id = url.slice(url.lastIndexOf("/") + 1);
  try {
    const response = await read(`https://song.link/s/${id}`, signal, false, "text/html");
    if (response.ok) {
      const script = /<script\b[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(await response.text());
      const page = script && JSON.parse(script[1]).props?.pageProps?.pageData;
      const entity = page?.entityData;
      if (page?.entityUniqueId === `spotify|song|${id}` && typeof entity?.title === "string" && entity.title.trim()
          && typeof entity.artistName === "string" && entity.artistName.trim())
        return { title: entity.title, artist: entity.artistName };
    }
  } catch { signal.throwIfAborted(); }
  return oembed("https://open.spotify.com/oembed", url, signal);
}

class LookupError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function matchReelAudio(url: string, signal: AbortSignal): Promise<Recording | null> {
  const limit = 2 * 1024 * 1024;
  const response = await read(url, signal, false, "audio/*");
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw new LookupError("The Reel’s audio sample is unavailable.", 422);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new LookupError("This Reel’s audio is too long to identify.", 422);
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const { Shazam, NoMatchesFoundError, ShazamNetworkError } = await import("shazamio-api");
  const recognizer = new Shazam({ timezone: "UTC" });
  for (const seconds of [12, 24]) {
    signal.throwIfAborted();
    try {
      const { track } = await recognizer.recognize(bytes, {
        seconds, signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
      });
      if (typeof track?.title === "string" && track.title.trim())
        return { title: track.title, artist: typeof track.subtitle === "string" ? track.subtitle : undefined };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof NoMatchesFoundError) continue;
      if (error instanceof ShazamNetworkError)
        throw new LookupError("Audio recognition is temporarily unavailable. Try again in a moment.", 503);
      throw new LookupError("This Reel’s audio format couldn’t be read.", 422);
    }
  }
  return null;
}

async function instagramRecording(url: string, signal: AbortSignal): Promise<Recording | null> {
  const code = /^\/(?:reel|p|tv)\/([\w-]+)\/$/.exec(new URL(url).pathname)?.[1];
  if (code) {
    const response = await read(`${url}embed/`, signal).catch(() => null);
    if (response?.ok) {
      const html = await response.text();
      const context = /"contextJSON"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(html);
      if (context) {
        try {
          const media = JSON.parse(JSON.parse(context[1])).gql_data?.shortcode_media;
          const credit = media?.clips_music_attribution_info;
          if (typeof credit?.song_name === "string" && credit.song_name.trim() && !/^original (?:audio|sound)$/i.test(credit.song_name.trim()))
            return { title: credit.song_name, artist: credit.artist_name };
        } catch { /* Try the public page if the embed has a different format. */ }
      }
    }
  }
  const response = await read(url, signal, true, "text/html");
  if (!response.ok) {
    await response.body?.cancel();
    throw new LookupError("Instagram couldn’t open this Reel. Check that the link is public.", response.status === 404 ? 422 : 503);
  }
  const html = await response.text();
  if (code) {
    const media = instagramMedia(html, code);
    const asset = media?.clips_metadata?.music_info?.music_asset_info;
    if (asset?.title?.trim()) return { title: asset.title, artist: asset.display_artist };
    const audio = media && reelAudioUrl(media);
    if (!audio) throw new LookupError("Instagram hasn’t shared a song credit or a playable audio sample for this Reel.", 422);
    const match = await matchReelAudio(audio, signal);
    if (!match) throw new LookupError("No song matched this Reel’s audio.", 422);
    return match;
  }
  // Use a credited music asset rather than the post caption or the uploader's name.
  for (const match of html.matchAll(/"(?:music_asset_info|music_asset)"\s*:\s*(\{[^{}]{1,16000}\})/g)) {
    try {
      const asset = JSON.parse(match[1]);
      if (typeof asset.title === "string" && typeof asset.display_artist === "string")
        return { title: asset.title, artist: asset.display_artist };
    } catch { /* A different asset may still contain a credit. */ }
  }
  return null;
}

// Bound streamed requests too, even when Content-Length is absent.
async function readLinkRequest(request: Request) {
  const limit = 16 * 1024;
  if (!request.body || Number(request.headers.get("content-length")) > limit) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > limit - offset) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const body = await readLinkRequest(request);
  const source = body?.source;
  if (!["youtube", "spotify", "instagram"].includes(source) || typeof body?.url !== "string")
    return Response.json({ error: "Select a platform and paste a link." }, { status: 400 });
  const input = parseLink(source, body.url.trim());
  if (!input) return Response.json({ error: source === "spotify" ? "Paste a Spotify track, album, playlist or profile link."
    : "Paste a video or Reel link from the selected platform." }, { status: 400 });
  const cacheKey = input.clip ? `short:${input.url}` : input.url;
  const cached = identified.get(cacheKey);
  if (cached && cached.expires > Date.now()) return Response.json({ query: cached.query, sourceUrl: cached.sourceUrl, displayTitle: cached.displayTitle });
  const signal = request.signal;
  try {
    const link = await expand(source, input, signal);
    if (link?.profileId) {
      const profile = await getSpotifyProfile(link.profileId, signal);
      const result = { kind: "profile", sourceUrl: link.url };
      return profile ? Response.json({ ...result, profile }) : Response.json({
        ...result, error: "Couldn’t load this Spotify profile. Try again or paste a public playlist link.",
      }, { status: 422 });
    }
    if (link?.collection) {
      const { kind, id } = link.collection;
      const collection = await getSpotifyCollection(kind, id, signal);
      // Keep the canonical ID for an in-app retry when public rows are unavailable.
      return Response.json({ kind, sourceUrl: link.url, [kind]: collection });
    }
    let track: Recording | null = null;
    if (link && source === "spotify") track = await spotifyRecording(link.url, signal);
    if (link && source === "instagram") {
      try {
        track = await instagramRecording(link.url, signal);
      } catch (error) {
        signal.throwIfAborted();
        track = await recognize(link.url, signal);
        if (!track) throw error;
      }
      if (!track) track = await recognize(link.url, signal);
    }
    if (link && source === "youtube") {
      if (link.clip) track = await recognize(link.url, signal).catch(() => null);
      if (!track) {
        const data = await oembed("https://www.youtube.com/oembed", link.url, signal).catch(() => null)
          ?? await oembed("https://noembed.com/embed", link.url, signal).catch(() => null);
        if (data) track = await videoRecording(data.title, data.author);
        if (!track && !link.clip) track = await recognize(link.url, signal);
      }
    }
    if (link && track?.title.trim()) {
      const query = (track.artist ? `${track.title.trim()} by ${track.artist}` : track.title.trim()).slice(0, 200);
      const result = { query, sourceUrl: link.url, displayTitle: source === "youtube" ? track.title.trim() : undefined };
      identified.delete(cacheKey);
      identified.set(cacheKey, { ...result, expires: Date.now() + 3_600_000 });
      if (identified.size > 512) identified.delete(identified.keys().next().value!);
      return Response.json(result);
    }
    return Response.json({ error: "Couldn’t identify a song from this link.", sourceUrl: link?.url ?? input.url }, { status: 422 });
  } catch (error) {
    if (error instanceof LookupError) return Response.json({ error: error.message, sourceUrl: input.url }, { status: error.status });
    return Response.json({ error: "The platform couldn’t be reached. Try again in a moment.", sourceUrl: input.url }, { status: 503 });
  }
}
