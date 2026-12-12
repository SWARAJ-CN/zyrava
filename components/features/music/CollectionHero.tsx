"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

/**
 * Spotify's collection header — a gradient band with the cover sitting on the
 * text block: eyebrow, oversized title, quiet meta line, then whatever actions
 * the view wants parked underneath (play, shuffle, add…).
 */
export function CollectionHero({
  eyebrow,
  title,
  meta,
  image,
  banner,
  glyph = "list",
  tone = "brand",
  flush = false,
  children,
}: {
  eyebrow: string;
  title: string;
  meta: string;
  image?: string;
  banner?: { src: string; still: string };
  glyph?: "list" | "heart" | "music" | "download";
  tone?: "brand" | "plain";
  /** Bleeds to the container's edges — for headers inside a dialog. */
  flush?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mobile-art-hero collection-hero relative overflow-hidden px-4 pb-5 pt-6 sm:px-6",
        banner && "collection-hero-illustrated",
        flush
          ? "border-b border-separator"
          : "rounded-xl border border-separator",
        tone === "brand"
          ? "bg-gradient-to-b from-brand-soft via-surface to-surface"
          : "bg-[radial-gradient(120%_100%_at_30%_0%,var(--surface-secondary),var(--surface))]"
      )}
    >
      {banner && (
        <>
          <picture className="collection-hero-banner">
            <source media="(prefers-reduced-motion: reduce)" srcSet={banner.still} />
            <Image src={banner.src} alt="" width={600} height={338} unoptimized />
          </picture>
          <span className="winter-sky" aria-hidden="true" />
        </>
      )}
      <div className="flex items-end gap-4">
        {!banner && <span className="collection-hero-cover relative size-24 flex-none overflow-hidden rounded-lg border border-separator bg-surface-secondary shadow-field sm:size-28">
          {image ? (
            <Image src={image} alt="" fill sizes="112px" className="object-cover" />
          ) : (
            <Icon
              name={glyph}
              className={cn(
                "absolute start-1/2 top-1/2 size-9 -translate-x-1/2 -translate-y-1/2",
                tone === "brand" ? "text-brand" : "text-faint-foreground"
              )}
            />
          )}
        </span>}

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            {eyebrow}
          </p>
          <h2
            className="mt-1 truncate text-2xl font-black tracking-tight text-foreground sm:text-3xl lg:text-4xl"
            title={title}
          >
            {title}
          </h2>
          <p className="mt-1.5 line-clamp-2 text-xs text-muted">{meta}</p>
        </div>
      </div>

      {children ? <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div> : null}
    </div>
  );
}

/**
 * Spotify's round green action pair — a solid play circle beside an outline
 * icon button (shuffle, follow…). Both stay quiet until touched.
 */
export function RoundPlay({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground shadow-pop transition-transform duration-150 hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** The quiet companion beside <RoundPlay> — shuffle, save, import. */
export function OutlineAction({
  onClick,
  disabled,
  active,
  label,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  /** Holds the brand colour while the action is engaged. */
  active?: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-12 place-items-center rounded-full border border-separator text-muted transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        active && "text-brand"
      )}
    >
      {children}
    </button>
  );
}
