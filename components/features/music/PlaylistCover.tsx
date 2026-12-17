"use client";

import Image from "next/image";
import { useState } from "react";
import { ListMusic } from "lucide-react";
import type { PlaylistSummary, Song } from "@/lib/saavn";
import { cn } from "@/lib/cn";

export function playlistImages(songs: Song[]) {
  const covers = new Set<string>();
  for (const song of songs) {
    const cover = song.imageLarge || song.image;
    if (cover) covers.add(cover);
    if (covers.size === 4) break;
  }
  return [...covers];
}

function Artwork({ src, backup, sizes }: { src: string; backup?: string; sizes: string }) {
  const [image, setImage] = useState(src);
  return image ? (
    <Image src={image} alt="" fill sizes={sizes} className="object-cover"
      onError={() => setImage(image === src && backup !== src ? backup || "" : "")} />
  ) : <ListMusic className="size-1/3 text-muted" />;
}

export function PlaylistCover({ images, sizes, className, fallbackImage }: {
  images: string[];
  sizes: string;
  className?: string;
  fallbackImage?: string;
}) {
  const collage = images.length >= 4;
  return <span aria-hidden="true" className={cn("relative isolate grid shrink-0 overflow-hidden bg-surface-secondary", collage && "grid-cols-2 grid-rows-2", className)}>
    {(images.length ? images.slice(0, collage ? 4 : 1) : [""]).map(src => (
      <span key={src} className="relative grid min-h-0 min-w-0 place-items-center overflow-hidden">
        <Artwork src={src} backup={fallbackImage} sizes={sizes} />
      </span>
    ))}
  </span>;
}

export function PlaylistMeta({ playlist }: { playlist: PlaylistSummary }) {
  const { songCount, language } = playlist;
  return <>
    {songCount ? `${songCount} ${songCount === 1 ? "track" : "tracks"}` : "Playlist"}
    {language && <> · <span className="capitalize">{language}</span></>}
  </>;
}
