import type { ReactNode } from "react";
import { FeedCard } from "./FeedCard";
import { PlaylistCover } from "./PlaylistCover";

export function PlaylistResultCard({ images, fallbackImage, title, metadata, children }: {
  images: string[];
  fallbackImage?: string;
  title: string;
  metadata: ReactNode;
  children?: ReactNode;
}) {
  return <FeedCard className="shrink-0">
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-3 max-[370px]:gap-x-2 sm:gap-x-4 sm:p-4">
      <PlaylistCover images={images} fallbackImage={fallbackImage} sizes="128px"
        className="snow-card size-20 rounded-lg shadow-field max-[370px]:size-16 sm:row-span-2 sm:size-32" />
      <div className="min-w-0">
        <h3 className="wrap-anywhere text-base font-semibold leading-tight text-foreground sm:text-xl">{title}</h3>
        <p className="mt-1 wrap-anywhere text-xs text-muted sm:text-sm">{metadata}</p>
      </div>
      {children && <div className="col-span-2 flex flex-wrap items-center gap-2 border-t border-separator pt-2 sm:col-span-1 sm:self-end sm:[&>button]:flex-none max-sm:[&>button:first-child]:grow max-[370px]:[&>button]:gap-1 max-[370px]:[&>button]:px-1.5 max-[370px]:[&>button]:text-xs">
        {children}
      </div>}
    </div>
  </FeedCard>;
}
