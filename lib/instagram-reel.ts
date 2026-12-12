type InstagramMedia = {
  code: string;
  has_audio?: boolean;
  video_dash_manifest?: string;
  clips_metadata?: {
    music_info?: { music_asset_info?: { title?: string; display_artist?: string } };
    original_sound_info?: { should_mute_audio?: boolean };
  };
};

function findMedia(value: unknown, code: string): InstagramMedia | undefined {
  if (!value || typeof value !== "object") return;
  if ("code" in value && value.code === code && ("clips_metadata" in value || "video_dash_manifest" in value))
    return value as InstagramMedia;
  for (const child of Object.values(value)) {
    const media = findMedia(child, code);
    if (media) return media;
  }
}

export function instagramMedia(html: string, code: string) {
  for (const [, json] of html.matchAll(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!json.includes(code)) continue;
    try {
      const media = findMedia(JSON.parse(json), code);
      if (media) return media;
    } catch { /* Other scripts may still contain the requested Reel. */ }
  }
}

export function reelAudioUrl(media: InstagramMedia) {
  if (media.has_audio === false || media.clips_metadata?.original_sound_info?.should_mute_audio) return;
  for (const [set] of (media.video_dash_manifest ?? "").matchAll(/<AdaptationSet\b[^>]*>[\s\S]*?<\/AdaptationSet>/g)) {
    if (!/\b(?:contentType="audio"|mimeType="audio\/mp4")/.test(set)) continue;
    const raw = /<BaseURL>([^<]+)<\/BaseURL>/.exec(set)?.[1];
    if (!raw) continue;
    const url = URL.parse(raw.replaceAll("&amp;", "&"));
    if (url?.protocol === "https:" && !url.username && !url.password && !url.port &&
        /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return url.href;
  }
}
