"use client";

import Image from "next/image";
import { useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import type { Region } from "./regions";

export function LanguagePicker({ regions, covers, nowPlaying, onPick, selected }: {
  regions: Region[];
  covers: Record<string, string>;
  nowPlaying?: string;
  onPick: (label: string) => void;
  selected?: string[];
}) {
  const languageOptions = useMemo(() => [regions[0], ...regions.slice(1).sort((a, b) => a.label.localeCompare(b.label, "en"))], [regions]);
  const [search, setSearch] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const query = search.trim().toLowerCase();
  const matches = languageOptions.filter(region =>
    region.label.toLowerCase().includes(query) || region.nativeName?.toLowerCase().includes(query)
  );

  return (
    <div>
      <label className="music-search-field flex items-center gap-2 rounded-lg border border-separator bg-surface-secondary px-3">
        <Icon name="search" className="size-4 shrink-0 text-muted" />
        <input type="search" aria-label="Search music languages" placeholder="Search languages" value={search}
          onChange={event => {
            setSearch(event.target.value);
            if (list.current) list.current.scrollTop = 0;
          }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" && matches.length) {
              event.preventDefault();
              list.current?.querySelector("button")?.focus();
            } else if (event.key === "Enter" && matches.length === 1) {
              event.preventDefault();
              onPick(matches[0].label);
            }
          }}
          className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm" />
      </label>
      <div ref={list} role="group" aria-label="Music languages"
        className="scrollbar-none mt-2 max-h-[min(16rem,45dvh)] overflow-y-auto overscroll-y-contain">
        {matches.length === 0 ? <p role="status" className="p-3 text-sm text-muted">No matching languages.</p> : (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
            {matches.map(region => (
              <button type="button" key={region.label} onClick={() => onPick(region.label)} aria-label={selected ? region.label : `Play ${region.label} songs`}
                aria-pressed={selected ? selected.includes(region.label) : undefined}
                className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1.5 text-start only:col-span-full hover:bg-surface-secondary aria-pressed:bg-accent-soft">
                <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-md text-black/70" style={{ backgroundColor: region.tone }}>
                  {covers[region.label] ? <Image src={covers[region.label]} alt="" fill sizes="36px" className="object-cover" /> : <Icon name="globe" className="size-4" />}
                </span>
                <span className="truncate text-sm font-medium">{region.label}</span>
                {selected?.includes(region.label) && <Icon name="check" className="ms-auto size-4 shrink-0 text-brand" />}
                {nowPlaying === region.label && <span aria-label="Now playing" className="eq text-brand"><span /><span /><span /></span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
