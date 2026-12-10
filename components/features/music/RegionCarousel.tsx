"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "framer-motion";
import { Icon } from "@/components/ui/icons";
import type { Region } from "./regions";

interface RegionCarouselProps {
  covers: Record<string, string>;
  nowPlaying: string;
  onPlay: (label: string) => void;
  onSelect: (label: string) => void;
}

const mixTitle = "Worldwide mix";
const mixDescription = "Discover tracks from around the world.";

const slide = {
  enter: (direction: number) => ({ x: direction > 0 ? "100%" : "-100%" }),
  center: { x: "0%" },
  exit: (direction: number) => ({ x: direction > 0 ? "-100%" : "100%" }),
};

function MixSlide({ region, direction, covers, nowPlaying, onPlay, onSelect, reduceMotion }: RegionCarouselProps & {
  region: Region;
  direction: number;
  reduceMotion: boolean;
}) {
  const present = useIsPresent();
  const mixed = region.label === "Mix";
  const cover = covers[region.label];

  return (
    <motion.div className="featured-slide" inert={!present} aria-hidden={!present}
      style={{ "--mix-tone": mixed ? "var(--accent)" : region.tone } as CSSProperties}
      custom={direction} variants={slide} initial="enter" animate="center" exit="exit"
      transition={{ duration: reduceMotion ? 0 : 0.65, ease: [0.45, 0, 0.2, 1] }}>
      <div className="winter-sky" aria-hidden="true" />
      <div className="featured-mix-art" aria-hidden="true">
        <div className="featured-record">
          <div className="featured-record-face">
            <span className="featured-record-label">
              {cover && <Image src={cover} alt="" fill sizes="(min-width: 768px) 180px, 96px" className="object-cover" />}
            </span>
          </div>
        </div>
      </div>
      <div className="featured-mix-content">
        <div className="flex items-center gap-2 text-xs font-semibold"><Icon name="music" className="size-4" />Featured mix</div>
        <h2 data-sizer={mixTitle} className="featured-slide-line mt-3 text-[clamp(2.25rem,5vw,4.75rem)] font-bold leading-none tracking-[-0.055em]">
          <span>{mixed ? mixTitle : region.label}</span>
        </h2>
        <p data-sizer={mixDescription} className="featured-slide-line mt-2 text-sm font-medium opacity-85">
          <span>{mixed ? mixDescription : region.hint}</span>
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onPlay(region.label)} aria-label={mixed ? "Play the worldwide mix" : `Play ${region.label} mix`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-neutral-950 px-5 text-sm font-semibold text-white hover:bg-neutral-800">
            <Icon name="play" className="size-4 fill-current" />{nowPlaying === region.label ? "Play again" : "Play mix"}
          </button>
          <button type="button" onClick={() => onSelect(region.label)}
            className="min-h-11 rounded-full border border-black/35 px-4 text-sm font-semibold hover:bg-white/25">View tracks</button>
        </div>
      </div>
    </motion.div>
  );
}

export function RegionCarousel({ regions, ...props }: RegionCarouselProps & { regions: Region[] }) {
  const [[index, direction], setSlide] = useState([0, 1]);
  const [rotating, setRotating] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduceMotion = useReducedMotion();

  const browse = useCallback((step: number) => {
    setSlide(([current]) => [(current + step + regions.length) % regions.length, step]);
  }, [regions.length]);

  useEffect(() => {
    if (!rotating || hovered || focused || reduceMotion) return;
    const timer = window.setInterval(() => { if (!document.hidden) browse(1); }, 8000);
    return () => window.clearInterval(timer);
  }, [rotating, hovered, focused, reduceMotion, browse]);

  return (
    <section aria-label="Featured mixes" aria-roledescription="carousel" className="featured-mix" data-paused={!rotating}
      onPointerEnter={event => setHovered(event.pointerType === "mouse")} onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = event.key === "ArrowRight";
        event.currentTarget.querySelector<HTMLButtonElement>(`[aria-label="${next ? "Next" : "Previous"} region"]`)?.focus();
        browse(next ? 1 : -1);
      }}>
      <AnimatePresence initial={false} custom={direction}>
        <MixSlide key={index} {...props} region={regions[index]} direction={direction} reduceMotion={!!reduceMotion} />
      </AnimatePresence>
      <div className="featured-mix-controls">
        {!reduceMotion && <button type="button" aria-label={rotating ? "Pause mix rotation" : "Resume mix rotation"}
          onClick={() => {
            if (!rotating) {
              setFocused(false);
              setHovered(false);
            }
            setRotating(!rotating);
          }}><Icon name={rotating ? "pause" : "play"} className="size-3.5 fill-current" /></button>}
        <button type="button" aria-label="Previous region" onClick={() => browse(-1)}><Icon name="chevron-left" className="size-4" /></button>
        <button type="button" aria-label="Next region" onClick={() => browse(1)}><Icon name="chevron-right" className="size-4" /></button>
      </div>
    </section>
  );
}
