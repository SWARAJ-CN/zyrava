import type { Song } from "./saavn";

export const appIcon = "/icons/pwa-192x192.png";

export function mediaArtwork(song: Song): MediaImage[] {
  const covers: MediaImage[] = [];
  for (const src of new Set([song.imageLarge, song.image])) {
    if (!src || !/^(https?:\/\/|\/(?!\/)|blob:)/i.test(src)) continue;
    // Let the browser determine the dimensions and format of catalogue covers.
    covers.push({ src });
  }
  return covers.length ? covers : [
    { src: appIcon, sizes: "192x192", type: "image/png" },
    { src: "/icons/pwa-512x512.png", sizes: "512x512", type: "image/png" },
  ];
}

export function syncPosition(audio: HTMLAudioElement | null) {
  const session = navigator.mediaSession;
  if (!session?.setPositionState) return;
  try {
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      session.setPositionState();
      return;
    }
    session.setPositionState({
      duration: audio.duration,
      position: Math.max(0, Math.min(audio.currentTime, audio.duration)),
      playbackRate: audio.playbackRate || 1,
    });
  } catch { /* Some browsers only support the basic playback actions. */ }
}

// The system owns the small browser badge. Put ZYRAVA on the cover itself
// when the image host permits drawing it. Keep the original for other hosts.
export async function brandedCover(src: string): Promise<MediaImage> {
  const cover = new Image();
  cover.crossOrigin = "anonymous";
  cover.src = src;
  const mark = new Image();
  mark.src = appIcon;
  await Promise.all([cover.decode(), mark.decode()]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  const side = Math.min(cover.naturalWidth, cover.naturalHeight);
  ctx.drawImage(cover, (cover.naturalWidth - side) / 2, (cover.naturalHeight - side) / 2, side, side, 0, 0, 512, 512);
  ctx.beginPath();
  ctx.roundRect(394, 394, 94, 94, 25);
  ctx.clip();
  ctx.drawImage(mark, 394, 394, 94, 94);
  return { src: canvas.toDataURL("image/jpeg", 0.9), sizes: "512x512", type: "image/jpeg" };
}
