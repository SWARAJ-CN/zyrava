import type { PlaylistSummary, Song } from "./saavn";
import { SHARE_SITE_URL } from "./song-share";
import { spotifySource } from "./spotify-playlist";

export type ShareablePlaylist = (PlaylistSummary & { songs?: Song[] }) | { id: string; name: string; songs: Song[] };

export function playlistShareUrl(id: string) {
  // Saved partial Spotify copies carry a private count suffix. The public
  // page always resolves the original collection.
  const source = spotifySource(id);
  const publicId = source ? (source.kind === "album" ? "spotify-album-" : "spotify-") + source.id : id;
  return `${SHARE_SITE_URL}/playlist/${encodeURIComponent(publicId)}`;
}

export function playlistShareData(id: string, title: string, file?: File): ShareData & { url: string } {
  return { title, url: playlistShareUrl(id), ...(file && { files: [file] }) };
}
