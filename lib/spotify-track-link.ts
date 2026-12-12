/** Strip share tokens and accept only individual Spotify recordings. */
export function spotifyTrackUrl(input: string): string | null {
  const text = input.trim();
  const uri = /^spotify:track:([a-zA-Z0-9]{22})$/.exec(text);
  if (uri) return `https://open.spotify.com/track/${uri[1]}`;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (!["https:", "http:"].includes(url.protocol) || url.hostname !== "open.spotify.com" ||
        url.username || url.password || url.port) return null;
    const track = /^\/(?:intl-[\w-]+\/)?(?:embed\/)?track\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname);
    return track ? `https://open.spotify.com/track/${track[1]}` : null;
  } catch { return null; }
}
