"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { CHAT_STICKERS, type ChatSticker } from "@/lib/chat-stickers";
import { stickerGrid, stickerHeight } from "./ChatPickerSkeleton";
import { StickerImage } from "./StickerImage";

const filters = ["All", "Silent", "Sound"] as const;
type Filter = typeof filters[number];
const PAGE_SIZE = 12;

export default function ChatStickerPicker({ disabled, onPick }: {
  disabled: boolean;
  onPick: (sticker: ChatSticker) => void;
}) {
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const moreButton = useRef<HTMLButtonElement>(null);
  const search = query.trim().toLowerCase();
  const matches = CHAT_STICKERS.filter(sticker =>
    (filter === "All" || Boolean(sticker.audio) === (filter === "Sound")) &&
    sticker.label.toLowerCase().includes(search)
  );
  const more = limit < matches.length;

  // Fill a wide grid as well as loading the next page when scrolling. The
  // button remains usable from the keyboard and without IntersectionObserver.
  useEffect(() => {
    const button = moreButton.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit(limit + PAGE_SIZE);
    }, { root: button.parentElement, rootMargin: "0px 0px 24px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [limit, filter, search]);

  return <>
    <div className="mb-2 flex items-center gap-2">
      <label className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-surface-secondary px-2 focus-within:ring-1 focus-within:ring-accent">
        <Search aria-hidden className="size-3.5 shrink-0 text-muted" />
        <input type="search" aria-label="Search stickers" placeholder="Search" value={query} maxLength={60}
          onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE); }}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted sm:text-sm" />
      </label>
      <div role="group" aria-label="Sticker sound" className="flex shrink-0 rounded-xl bg-surface-secondary p-0.5">
        {filters.map(option => <button key={option} type="button" aria-pressed={filter === option}
          onClick={() => { if (filter !== option) { setFilter(option); setLimit(PAGE_SIZE); } }}
          className="h-8 rounded-[10px] px-2 text-xs font-medium text-muted aria-pressed:bg-accent-soft aria-pressed:text-foreground">
          {option}
        </button>)}
      </div>
    </div>
    <div key={filter + search} role="group" aria-label="Stickers"
      className={`scrollbar-none ${stickerHeight} overflow-y-auto overscroll-contain`}>
      <div className={stickerGrid}>
        {matches.slice(0, limit).map(sticker =>
          <StickerImage key={sticker.id} sticker={sticker} disabled={disabled} onPick={onPick} />)}
      </div>
      {!matches.length && <p role="status" className="py-12 text-center text-sm text-muted">No matching stickers</p>}
      {more && <button ref={moreButton} type="button" onClick={() => setLimit(limit + PAGE_SIZE)}
        className="min-h-10 w-full text-xs font-semibold">More stickers</button>}
    </div>
    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] leading-4 text-muted">
      <span role="status">{matches.length} {matches.length === 1 ? "sticker" : "stickers"}</span>
      <a href="/stickers/credits.txt" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
        Sticker credits
      </a>
    </div>
  </>;
}
