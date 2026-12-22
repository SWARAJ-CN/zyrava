"use client";

import { apiFetch } from "@/lib/api";
import type { PlaylistDetail, PlaylistSummary, Song } from "@/lib/saavn";
import { UserFacingError } from "@/lib/user-error";

/**
 * The account server's library endpoints. Every call is scoped to the signed-in
 * account by its access token, so no user id is ever sent.
 */

/** One list as the account server stores it. */
export interface ServerPlaylist {
  key: string;
  name: string;
  songs: Song[];
  /** ISO timestamp from the database. */
  createdAt: string;
}

export interface ServerLibrary {
  liked: Song[];
  playlists: ServerPlaylist[];
}

/** Tracks per request: the ceiling the API accepts in one body. */
const CHUNK = 15;

export function fetchLibrary(): Promise<ServerLibrary> {
  return apiFetch<ServerLibrary>("/api/library");
}

function chunks(songs: Song[]): Song[][] {
  const out: Song[][] = [];
  for (let index = 0; index < songs.length; index += CHUNK) {
    out.push(songs.slice(index, index + CHUNK));
  }
  return out;
}

/**
 * Saves liked tracks, oldest first when more than one — the server orders the
 * list by the moment each row was written.
 */
export async function saveLikes(songs: Song[]): Promise<void> {
  for (const group of chunks(songs)) {
    await apiFetch("/api/library/likes", { method: "POST", body: { songs: group } });
  }
}

export function dropLike(songId: string): Promise<void> {
  return apiFetch<void>("/api/library/unlike", { method: "POST", body: { songId } });
}

export interface LikeMove {
  songId: string;
  targetId: string;
  position: "before" | "after";
}

// The table may show search matches only. Apply the move to the full library.
export function moveLikedSong(liked: Song[], { songId, targetId, position }: LikeMove): Song[] {
  const from = liked.findIndex(song => song.id === songId);
  const target = liked.findIndex(song => song.id === targetId);
  if (from < 0 || target < 0 || from === target) return liked;
  const to = target + Number(position === "after") - Number(from < target);
  if (from === to) return liked;
  const next = liked.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function saveLikeMove(move: LikeMove): Promise<void> {
  return apiFetch<void>("/api/library/likes/move", { method: "POST", body: move });
}

export function createServerPlaylist(key: string, name: string, signal?: AbortSignal): Promise<unknown> {
  return apiFetch("/api/library/playlist", { method: "POST", body: { key, name }, signal });
}

export function deleteServerPlaylist(key: string): Promise<void> {
  return apiFetch<void>("/api/library/playlist/delete", { method: "POST", body: { key } });
}

/** Appends tracks in the order given, skipping the ones already in the list. */
export async function savePlaylistSongs(key: string, songs: Song[], signal?: AbortSignal): Promise<void> {
  for (const group of chunks(songs)) {
    await apiFetch("/api/library/playlist/songs", { method: "POST", body: { key, songs: group }, signal });
  }
}

export async function loadPlaylistDetail(id: string, signal: AbortSignal): Promise<PlaylistDetail> {
  const response = await fetch("/api/music/playlists/" + encodeURIComponent(id), { cache: "no-store", signal });
  const detail = response.ok ? (await response.json()).playlist : null;
  if (!detail || detail.id !== id || !Array.isArray(detail.songs)) {
    throw new UserFacingError("Couldn’t load this playlist. Try again.");
  }
  return detail;
}

// The source ID survives account sync. Each import owns a fresh key, so a
// failed batch can only roll back the copy created by that particular save.
export function catalogueSource(key: string) {
  return /^saved-[\w-]{8}-([\w-]+)$/.exec(key)?.[1];
}

export function libraryPlaylist({ id, name, songs }: { id: string; name: string; songs: Song[] }) {
  const source = catalogueSource(id);
  const album = source?.startsWith("spotify-album-");
  return {
    libraryId: id,
    detail: {
      id: source ?? id, title: album ? songs[0]?.album || name : name,
      image: songs[0]?.imageLarge || songs[0]?.image || "", songCount: songs.length,
      language: "", pageUrl: "", songs,
    },
  };
}

export async function libraryShareId(key: string) {
  const source = catalogueSource(key);
  if (source) return source;
  const { id } = await apiFetch<{ id: string }>("/api/library/playlist/share", { method: "POST", body: { key } });
  if (!/^shared-[\w-]{32}$/.test(id)) throw new UserFacingError("Couldn’t create a playlist link.");
  return id;
}

export async function saveCatalogueCopy(
  source: PlaylistSummary | PlaylistDetail, names: string[], signal: AbortSignal,
) {
  if (!/^[\w-]{1,49}$/.test(source.id)) throw new UserFacingError("This playlist can’t be saved.");
  const detail = "songs" in source ? source : await loadPlaylistDetail(source.id, signal);
  const songs = [...new Map(detail.songs.map(song => [song.id, song])).values()];
  if (!songs.length) throw new UserFacingError("This playlist has no available tracks to save.");
  if (songs.length > 500) throw new UserFacingError("Your library supports up to 500 tracks per playlist.");

  // Keep the album name legible within the account's 40-character limit.
  const fullTitle = source.title.trim();
  const title = source.id.startsWith("spotify-album-") && fullTitle.length > 40
    ? fullTitle.replace(/\s*\(original (?:motion picture |film )?soundtrack\)$/i, "") || fullTitle : fullTitle;
  const taken = new Set(names.map(name => name.toLowerCase()));
  let name = title.slice(0, 40).trimEnd();
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    name = title.slice(0, 40 - suffix.length).trimEnd() + suffix;
  }
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(4)), n => n.toString(16).padStart(2, "0")).join("");
  const id = `saved-${nonce}-${source.id}`;
  await createServerPlaylist(id, name, signal);
  try {
    await savePlaylistSongs(id, songs, signal);
  } catch (error) {
    if (!signal.aborted) {
      try { await deleteServerPlaylist(id); }
      catch { throw new UserFacingError("Some tracks may be missing. Check the copy in Your playlists."); }
    }
    throw error;
  }
  return { playlist: { id, name, songs, createdAt: Date.now() }, total: detail.songCount };
}

export function dropPlaylistSong(key: string, songId: string): Promise<unknown> {
  return apiFetch("/api/library/playlist/song/remove", {
    method: "POST",
    body: { key, songId },
  });
}
