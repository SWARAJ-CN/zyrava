import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { MapPin, MapPinOff } from "lucide-react";

export type Coordinates = { lat: number; lon: number };

const zoom = 14;
const tileSize = 256;

function previewTiles({ lat, lon }: Coordinates, width: number, height: number) {
  const count = 2 ** zoom;
  const latitude = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
  const centerX = (lon + 180) / 360 * count * tileSize;
  const centerY = (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * count * tileSize;
  const tiles = [];
  for (let x = Math.floor((centerX - width / 2) / tileSize); x <= Math.floor((centerX + width / 2) / tileSize); x++) {
    for (let y = Math.max(0, Math.floor((centerY - height / 2) / tileSize)); y <= Math.min(count - 1, Math.floor((centerY + height / 2) / tileSize)); y++) {
      const column = (x + count) % count;
      tiles.push({ src: `https://tile.openstreetmap.org/${zoom}/${column}/${y}.png`,
        left: x * tileSize - centerX, top: y * tileSize - centerY });
    }
  }
  return tiles;
}

export function DeviceLocation({ location, coordinates, deviceName }: {
  location: string | null; coordinates?: Coordinates | null; deviceName: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  if (!coordinates || !Number.isFinite(coordinates.lat) || Math.abs(coordinates.lat) > 90 ||
      !Number.isFinite(coordinates.lon) || Math.abs(coordinates.lon) > 180) {
    return <div ref={frame} className="flex min-h-36 flex-1 flex-col items-center justify-center gap-1 border-t border-separator text-xs text-muted lg:min-h-48">
      <MapPinOff size={16} aria-hidden />Map pending
    </div>;
  }
  const { lat, lon } = coordinates;
  const query = new URLSearchParams({ api: "1", query: `${lat},${lon}` });
  const href = `https://www.google.com/maps/search/?${query}`;
  return <div ref={frame} className="relative min-h-36 flex-1 overflow-hidden border-t border-separator lg:min-h-48">
    <a href={href} target="_blank" rel="noopener noreferrer"
      aria-label={`Open map in Google Maps for ${deviceName}${location ? " in " + location : ""}`}
      className="absolute inset-0 block bg-surface focus-visible:outline-offset-[-3px]">
      {size.width > 0 && previewTiles(coordinates, size.width, size.height).map(tile => <Image key={tile.src} src={tile.src} unoptimized alt="" width={256} height={256}
        referrerPolicy="strict-origin-when-cross-origin" className="pointer-events-none absolute max-w-none"
        style={{ width: tileSize, height: tileSize, left: `calc(50% + ${tile.left}px)`, top: `calc(50% + ${tile.top}px)` }} />)}
      <MapPin aria-hidden size={22} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full fill-emerald-700 stroke-white drop-shadow-md" />
      <span className="absolute right-2 bottom-2 rounded-full bg-black/80 px-3 py-1.5 text-xs font-medium text-white">Open map</span>
    </a>
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
      className="absolute bottom-1 left-1 rounded bg-white/95 px-1 text-[11px] leading-4 text-black hover:underline">© OpenStreetMap</a>
  </div>;
}
