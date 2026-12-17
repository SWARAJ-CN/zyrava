import type { PlaylistSummary, Song } from "./saavn";
import { SHARE_SITE_URL, songShareUrl } from "./song-share";

export type ShareablePlaylist = Pick<PlaylistSummary, "id" | "title"> | { name: string; songs: Song[] };

export function playlistShareUrl(id: string) {
  return `${SHARE_SITE_URL}/playlist/${encodeURIComponent(id)}`;
}

export function playlistShareData(playlist: ShareablePlaylist): ShareData {
  if ("title" in playlist) {
    return { title: playlist.title, text: `${playlist.title} on ZYRAVA`, url: playlistShareUrl(playlist.id) };
  }
  // Personal lists are private. Share the current order without account keys,
  // local file paths, or expiring audio URLs.
  const rows = playlist.songs.map((song, index) => {
    const title = `${index + 1}. ${song.title}${song.artist ? " — " + song.artist : ""}`;
    if (song.id.startsWith("spotify-")) return title;
    return song.offline?.kind === "local" ? title : `${title}\n${songShareUrl(song)}`;
  });
  return { title: playlist.name, text: [playlist.name, ...rows].join("\n\n") };
}
