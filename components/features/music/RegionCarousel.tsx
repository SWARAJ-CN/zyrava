"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import { Icon } from "@/components/ui/icons";
import { REGIONS } from "./regions";

interface RegionCarouselProps {
  covers: Record<string, string>;
  nowPlaying: string;
  onPlay: (label: string) => void;
  onSelect: (label: string) => void;
}

export function RegionCarousel({ covers, nowPlaying, onPlay, onSelect }: RegionCarouselProps) {
  const [index, setIndex] = useState(0);
  const [rotating, setRotating] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduceMotion = useReducedMotion();
  const region = REGIONS[index];
  const mixed = region.label === "Mix";
  const cover = covers[region.label];

  useEffect(() => {
    if (!rotating || hovered || focused || reduceMotion) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex(current => (current + 1) % REGIONS.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [rotating, hovered, focused, reduceMotion]);

  function browse(direction: number) {
    setRotating(false);
    setIndex(current => (current + direction + REGIONS.length) % REGIONS.length);
  }

  return (
    <section aria-label="Featured mixes" aria-roledescription="carousel" className="featured-mix"
      style={{ "--mix-tone": mixed ? "var(--accent)" : region.tone } as CSSProperties}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        browse(event.key === "ArrowLeft" ? -1 : 1);
      }}>
      <div className="featured-mix-art" aria-hidden="true">
        <div className="featured-record">
          <span className="featured-record-label">
            {cover && <Image key={cover} src={cover} alt="" fill sizes="(min-width: 768px) 180px, 96px" className="object-cover" />}
          </span>
        </div>
      </div>
      <div className="featured-mix-content">
        <div className="flex items-center gap-2 text-xs font-semibold"><Icon name="music" className="size-4" />Featured mix</div>
        <h2 className="mt-3 text-[clamp(2.25rem,5vw,4.75rem)] font-bold leading-none tracking-[-0.055em]">
          {mixed ? "Language mix" : region.label}
        </h2>
        <p className="mt-2 text-sm font-medium opacity-85">{mixed ? "English, Hindi, Tamil & Malayalam" : region.hint}</p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onPlay(region.label)} aria-label={mixed ? "Play the language mix" : `Play ${region.label} mix`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-neutral-950 px-5 text-sm font-semibold text-white hover:bg-neutral-800">
            <Icon name="play" className="size-4 fill-current" />{nowPlaying === region.label ? "Play again" : "Play mix"}
          </button>
          <button type="button" onClick={() => onSelect(region.label)}
            className="min-h-11 rounded-full border border-black/35 px-4 text-sm font-semibold hover:bg-white/25">View tracks</button>
        </div>
      </div>
      <div className="featured-mix-controls">
        {!reduceMotion && <button type="button" aria-label={rotating ? "Pause mix rotation" : "Resume mix rotation"}
          onClick={() => setRotating(value => !value)}><Icon name={rotating ? "pause" : "play"} className="size-3.5 fill-current" /></button>}
        <button type="button" aria-label="Previous region" onClick={() => browse(-1)}><Icon name="chevron-left" className="size-4" /></button>
        <button type="button" aria-label="Next region" onClick={() => browse(1)}><Icon name="chevron-right" className="size-4" /></button>
      </div>
    </section>
  );
}
