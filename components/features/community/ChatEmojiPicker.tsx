"use client";

import { useState } from "react";
import catalogue from "@/lib/emoji/catalogue.json";
import { emojiHeight } from "./ChatPickerSkeleton";

// Unicode Emoji 18.0 (emoji-test.txt), plus the two WhatsApp-specific flag sequences.
const emoji = Object.values(catalogue).flatMap(entries => Object.entries(entries));
const PAGE_SIZE = 96;

export default function ChatEmojiPicker({ disabled, onPick }: {
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const hasMore = limit < emoji.length;

  return (
    <div role="group" aria-label="Emoji" className={`scrollbar-none flex ${emojiHeight} flex-wrap gap-1 overflow-y-auto overscroll-contain`}
      onScroll={event => {
        const el = event.currentTarget;
        if (hasMore && el.scrollHeight - el.scrollTop - el.clientHeight < 48) setLimit(limit + PAGE_SIZE);
      }}>
      {emoji.slice(0, limit).map(([glyph, name]) => <button type="button" key={glyph} disabled={disabled}
        title={name} aria-label={`Insert ${glyph} — ${name}`} onClick={() => onPick(glyph)}
        className="grid size-11 place-items-center rounded-lg text-2xl hover:bg-surface-secondary">{glyph}</button>)}
      {hasMore && <button type="button" onClick={() => setLimit(limit + PAGE_SIZE)}
        className="min-h-10 w-full text-xs font-semibold">More emoji</button>}
    </div>
  );
}
