import { allowedShareArtwork, loadShareArtwork } from "./song-share";

function drawWave(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number) {
  ctx.fillStyle = "#7ce4ad";
  [3, 6, 10, 5, 8, 4, 2].forEach((height, i) => {
    ctx.beginPath();
    ctx.roundRect(x + i * unit * 1.65, y - height * unit / 2, unit, height * unit, unit / 2);
    ctx.fill();
  });
}

export async function createPlaylistCard(title: string, count: number, covers: string[], fallback?: string) {
  const sources = covers.filter(allowedShareArtwork);
  const images = (await Promise.all(sources.slice(0, sources.length >= 4 ? 4 : 1)
    .map(src => loadShareArtwork(src).catch(() => null)))).filter(image => image !== null);
  if (!images.length && fallback && allowedShareArtwork(fallback)) {
    const backup = await loadShareArtwork(fallback).catch(() => null);
    if (backup) images.push(backup);
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image sharing is unavailable.");
  ctx.fillStyle = "#121619";
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(48, 48, 984, 984, 32);
  ctx.clip();

  // Match the library tiles: a single cover or a four-cover collage.
  const size = images.length === 4 ? 492 : 984;
  if (!images.length) {
    const gradient = ctx.createLinearGradient(48, 48, 1032, 1032);
    gradient.addColorStop(0, "#214e43");
    gradient.addColorStop(1, "#151827");
    ctx.fillStyle = gradient;
    ctx.fillRect(48, 48, 984, 984);
    drawWave(ctx, 268, 540, 50);
  }
  images.slice(0, size === 492 ? 4 : 1).forEach((image, i) => {
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side,
      48 + i % 2 * size, 48 + Math.floor(i / 2) * size, size, size);
  });
  ctx.restore();

  ctx.fillStyle = "#fff";
  for (let size = 64; size >= 38; size -= 2) {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    if (ctx.measureText(title).width <= 984) break;
  }
  ctx.fillText(title, 48, 1132, 984);
  ctx.fillStyle = "#bac7c2";
  ctx.font = "36px system-ui, sans-serif";
  ctx.fillText(count ? count + (count === 1 ? " track" : " tracks") : "Playlist", 48, 1202);
  drawWave(ctx, 48, 1278, 5);
  ctx.font = "800 34px system-ui, sans-serif";
  ctx.fillText("ZYRAVA", 124, 1291);

  const file = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error("Couldn't prepare the card.")), "image/png"
  ));
  return new File([file], "zyrava-playlist.png", { type: file.type });
}
