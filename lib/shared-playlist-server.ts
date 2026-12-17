import { getPlaylistDetail, type PlaylistDetail } from "./saavn";
import { spotifySnapshot, spotifySource } from "./spotify-playlist";
import { getSpotifyCollection } from "./spotify-playlist-server";

export async function getSharedPlaylist(id: string): Promise<PlaylistDetail | null> {
  if (!/^[\w-]{1,80}$/.test(id) || id.startsWith("saved-")) return null;
  if (id.startsWith("shared-")) {
    const token = id.slice("shared-".length);
    if (!/^[\w-]{32}$/.test(token)) return null;
    const base = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/+$/, "");
    const response = await fetch(`${base}/api/music/shared-playlists/${token}`, {
      cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    const playlist = response.ok ? (await response.json()).playlist : null;
    return playlist?.id === id && Array.isArray(playlist.songs) ? playlist : null;
  }
  if (id.startsWith("spotify-")) {
    const source = spotifySource(id);
    if (!source) return null;
    const list = await getSpotifyCollection(source.kind, source.id, AbortSignal.timeout(50000));
    return list ? spotifySnapshot({ ...list, kind: source.kind }) : null;
  }
  return getPlaylistDetail(id);
}
