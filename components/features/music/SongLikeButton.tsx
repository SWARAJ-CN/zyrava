"use client";

import { useRef, useState, type CSSProperties } from "react";
import { LoaderCircle } from "lucide-react";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { Song } from "@/lib/saavn";
import styles from "./SongLikeButton.module.css";

const activeBreaks = new Map<string, () => void>();

// The Liked songs table removes its row immediately. Let the pieces finish
// independently of the button, at the exact spot where it was pressed.
function breakHeart(id: string, heart: HTMLSpanElement) {
  const icon = heart.querySelector("svg");
  if (!icon) return;
  const { top, left, width, height } = heart.getBoundingClientRect();
  const pieces = document.createElement("span");
  pieces.className = styles.broken;
  pieces.setAttribute("aria-hidden", "true");
  Object.assign(pieces.style, { top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });
  pieces.append(icon.cloneNode(true), icon.cloneNode(true));
  document.body.append(pieces);

  const reveal = heart.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], 460);
  const clear = () => {
    pieces.remove();
    reveal.cancel();
    activeBreaks.delete(id);
  };
  activeBreaks.set(id, clear);
  Promise.allSettled(pieces.getAnimations({ subtree: true }).map(animation => animation.finished)).then(() => {
    if (activeBreaks.get(id) === clear) clear();
  });
}

type Props = {
  song: Song;
  className: string;
  player?: boolean;
  large?: boolean;
  busy?: boolean;
  resolveSong?: () => Promise<Song | null>;
};

export function SongLikeButton({ song, className, player, large, busy, resolveSong }: Props) {
  const { isLiked, toggleLike } = useLibrary();
  const liked = isLiked(song);
  const heart = useRef<HTMLSpanElement>(null);
  const [burstId, setBurstId] = useState<string | null>(null);
  const sparkling = liked && burstId === song.id;
  const label = player ? "this song" : song.title;

  // A track change or an unlike in another view can cancel the animation before it ends.
  if (burstId !== null && !sparkling) setBurstId(null);

  async function toggle() {
    const track = resolveSong ? await resolveSong() : song;
    if (!track) return;
    const added = toggleLike(track);
    if (added === null) return;
    activeBreaks.get(track.id)?.();
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setBurstId(added && motion ? track.id : null);
    if (!added && motion && heart.current) breakHeart(track.id, heart.current);
  }

  return (
    <button
      type="button"
      className={className}
      aria-label={liked ? (player ? "Remove from Liked songs" : `Remove ${label} from Liked songs`) : `Like ${label}`}
      aria-pressed={liked}
      aria-busy={busy}
      title={liked ? "Liked" : "Like this song"}
      onClick={toggle}
    >
      {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : (
        <span ref={heart} aria-hidden className={cn(styles.heart, large ? "size-5" : "size-4", sparkling && styles.burst)}>
          <Icon name="heart" className="size-full" onAnimationEnd={() => setBurstId(null)} />
          {sparkling && Array.from({ length: 10 }, (_, i) => (
            <i key={i} style={{ "--angle": `${i * 36 + 13}deg` } as CSSProperties} />
          ))}
        </span>
      )}
    </button>
  );
}
