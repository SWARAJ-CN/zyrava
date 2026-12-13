import type { Song } from "./saavn";
import { allowedShareArtwork } from "./song-share";

export const appIcon = "/icons/zyrava-mark.png";

export function mediaArtwork(song: Song): MediaImage[] {
  const covers: MediaImage[] = [];
  for (const src of new Set([song.imageLarge, song.image])) {
    if (!src || !/^(https?:\/\/|\/(?!\/)|blob:)/i.test(src)) continue;
    // Let the browser determine the dimensions and format of catalogue covers.
    covers.push({ src });
  }
  return covers.length ? covers : [
    { src: appIcon, sizes: "512x512", type: "image/png" },
  ];
}

export function syncPosition(audio: HTMLAudioElement | null) {
  const session = navigator.mediaSession;
  if (!session?.setPositionState) return;
  try {
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0 || !Number.isFinite(audio.currentTime)) {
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

async function loadImage(src: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  return image;
}

async function loadCover(artwork: MediaImage[]) {
  for (const { src } of artwork) {
    try {
      return await loadImage(src);
    } catch {
      // Some catalogue hosts allow display but deny canvas access. Reuse the
      // restricted artwork endpoint before trying the smaller cover.
      if (allowedShareArtwork(src)) {
        try { return await loadImage("/api/music/share-artwork?url=" + encodeURIComponent(src)); }
        catch { /* Try the next available resolution. */ }
      }
    }
  }
  throw new Error("Cover unavailable");
}

// Chrome owns the small browser badge. Supply one square album cover with the
// app icon inset so Chrome can use the same image at different display sizes.
export async function brandedCover(artwork: MediaImage[]): Promise<MediaImage> {
  const [cover, mark] = await Promise.all([loadCover(artwork), loadImage(appIcon)]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  const side = Math.min(cover.naturalWidth, cover.naturalHeight);
  ctx.drawImage(cover, (cover.naturalWidth - side) / 2, (cover.naturalHeight - side) / 2, side, side, 0, 0, 512, 512);
  ctx.drawImage(mark, 360, 360, 100, 100);
  return { src: canvas.toDataURL("image/jpeg", 0.9), sizes: "512x512", type: "image/jpeg" };
}
