import type { PlaylistDetail, Song } from "./saavn";

/** Keep the playlist as it was when playback began, even after leaving its tab. */
export interface PlaylistPlayback {
  detail: PlaylistDetail;
  libraryId?: string;
  /** Spotify can skip unavailable tracks, repeat recordings, or play a single row. */
  rows?: number[];
}

export function playlistKey({ libraryId, detail }: PlaylistPlayback) {
  if (libraryId) return "library:" + libraryId;
  // The saved-count suffix describes a snapshot, not a separate Spotify list.
  return detail.id.startsWith("spotify-") ? detail.id.replace(/-p\d+-(?:\d+|u)$/, "") : detail.id;
}

export function playlistRow(source: PlaylistPlayback, index: number, songs: Song[] = source.detail.songs) {
  const row = source.rows ? source.rows[index] : index;
  const track = source.detail.songs[row];
  if (!track) return -1; // Recommendations appended after the playlist.
  if (songs[row]?.id === track.id) return row;
  // An earlier row may have been removed from the listener's copy.
  return songs.findIndex(song => song.id === track.id);
}

export function samePlaylistRow(
  current: PlaylistPlayback | null, index: number, next: PlaylistPlayback, position: number,
) {
  return !!current && playlistKey(current) === playlistKey(next)
    && playlistRow(current, index, next.detail.songs) === playlistRow(next, position);
}
