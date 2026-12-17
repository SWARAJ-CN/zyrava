import type { PlaylistDetail, Song } from "./saavn";

export type SpotifyEntry = {
  uri: string;
  title: string;
  artist: string;
  duration: number;
  image?: string;
};

export type SpotifyCollectionKind = "playlist" | "album";

export type SpotifyCollection = {
  kind?: SpotifyCollectionKind;
  year?: string;
  id: string;
  title: string;
  owner: string;
  image: string;
  total: number | null;
  tracks: SpotifyEntry[];
};

export type SpotifySelection = SpotifyCollection | { id: string; kind?: SpotifyCollectionKind; title?: string; image?: string; tracks?: never };

export type SpotifyProfile = {
  id: string;
  name: string;
  image: string;
  total: number | null;
  playlists: Pick<SpotifyCollection, "id" | "title" | "image">[];
};

export const SPOTIFY_SAVE_LIMIT = 500;

export async function loadSpotifyCollection(id: string, signal: AbortSignal, kind: SpotifyCollectionKind = "playlist"): Promise<SpotifyCollection | null> {
  const response = await fetch("/api/music/link-search", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "spotify", url: `spotify:${kind}:${id}` }), signal,
  });
  const data = response.ok ? await response.json() : null;
  const list = data?.kind === kind ? data[kind] : null;
  return list?.id === id && Array.isArray(list.tracks) ? { ...list, kind } : null;
}

// A partial copy keeps its original counts across account sync. A later full
// import can still be saved without overwriting the listener's edited copy.
export function spotifySource(source: string | undefined) {
  const match = /^spotify-(album-)?([a-zA-Z0-9]{22})(?:-p(\d+)-(\d+|u))?$/.exec(source ?? "");
  if (!match) return null;
  const [, album, id, saved, total] = match;
  const kind: SpotifyCollectionKind = album ? "album" : "playlist";
  return { id, kind,
    partial: saved ? { saved: Number(saved), total: total === "u" ? null : Number(total) } : null };
}

// Persist an ordered snapshot using the library's existing song fields. Each
// occurrence has a distinct key, even for repeats and removed recordings.
// These are references. Only verified catalogue matches enter the player.
export function spotifySnapshot(list: SpotifyCollection): PlaylistDetail {
  const saved = Math.min(list.tracks.length, SPOTIFY_SAVE_LIMIT);
  const suffix = saved === list.total ? "" : `-p${saved}-${list.total ?? "u"}`;
  const album = list.kind === "album";
  const id = (album ? "spotify-album-" : "spotify-") + list.id + suffix;
  const songs = list.tracks.map((track, index): Song => {
    const item = /^spotify:(track|episode):([a-zA-Z0-9]{22})$/.exec(track.uri);
    return {
      id: `spotify-${index}-${item ? item[1] + "-" + item[2] : "unavailable"}`,
      title: track.title, artist: track.artist, duration: track.duration,
      // Retain the collection cover separately for the saved playlist card.
      image: track.image || list.image, imageLarge: track.image ? list.image : "",
      album: album ? list.title : "", language: "", year: list.year ?? "", streamUrl: "",
      pageUrl: "",
    };
  });
  return { id, title: list.title, image: list.image, language: "", pageUrl: "",
    songCount: list.total ?? songs.length, songs };
}
