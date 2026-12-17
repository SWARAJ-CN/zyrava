/** Canonical public links only. Never forward credentials or share tokens. */
export function spotifyLink(input: string) {
  const text = input.trim();
  let match = /^spotify:(track|playlist|album):([a-zA-Z0-9]{22})$/.exec(text)
    ?? /^spotify:(user):([\w-][\w.-]{0,127})$/.exec(text);
  if (!match) {
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
      if (!["https:", "http:"].includes(url.protocol) || url.hostname !== "open.spotify.com" ||
          url.username || url.password || url.port) return null;
      match = /^\/(?:intl-[\w-]+\/)?(?:embed\/)?(?:user\/[^/]+\/(?=playlist\/))?(track|playlist|album)\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname)
        ?? /^\/(?:intl-[\w-]+\/)?(user)\/([\w-][\w.-]{0,127})(?:\/playlists)?\/?$/.exec(url.pathname);
    } catch { return null; }
  }
  if (!match) return null;
  const [, kind, id] = match;
  return { kind, id, url: `https://open.spotify.com/${kind}/${id}` };
}

export function spotifyTrackUrl(input: string): string | null {
  const link = spotifyLink(input);
  return link?.kind === "track" ? link.url : null;
}
