import Image from "next/image";
import { useState } from "react";
import type { Song } from "@/lib/saavn";
import { cn } from "@/lib/cn";

export const cataloguePlaylistCover = "/playlist-turntable.webp";

export function PlaylistCoverCaption({ title }: { title: string }) {
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/95 via-black/80 via-60% to-transparent px-2.5 pb-2.5 pt-7 text-start text-white">
      <span className="line-clamp-2 wrap-anywhere text-sm font-bold leading-tight">{title}</span>
    </span>
  );
}

export function playlistImages(songs: Song[]) {
  const covers = new Set<string>();
  for (const song of songs) {
    if (song.image) covers.add(song.image);
    if (covers.size === 4) break;
  }
  return [...covers];
}

export function PlaylistCover({ images, sizes, className, fallbackImage }: {
  images: string[];
  sizes: string;
  className?: string;
  fallbackImage?: string;
}) {
  const [failedImage, setFailedImage] = useState("");
  const collage = images.length >= 4;
  return <span aria-hidden="true" className={cn("relative isolate grid shrink-0 overflow-hidden bg-surface-secondary", collage && "grid-cols-2 grid-rows-2", className)}>
    {images.length ? images.slice(0, collage ? 4 : 1).map(src => (
      <span key={src} className="relative min-h-0 min-w-0 overflow-hidden">
        <Image src={fallbackImage && failedImage === src ? fallbackImage : src} alt="" fill sizes={sizes} className="object-cover"
          onError={fallbackImage && src !== fallbackImage && failedImage !== src ? () => setFailedImage(src) : undefined} />
      </span>
    )) : <span className="playlist-record grid size-full place-items-center">
      <span className="grid aspect-square w-1/4 place-items-center rounded-full bg-brand"><span className="size-1/5 rounded-full bg-black" /></span>
    </span>}
  </span>;
}
