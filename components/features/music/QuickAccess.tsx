"use client";

import Image from "next/image";
import { Icon } from "@/components/ui/icons";
import { Recommendations } from "./Recommendations";
import { REGIONS } from "./regions";
import { cn } from "@/lib/cn";

const shortcuts = [
  { id: "for-you", label: "Made for you", icon: "sparkles", tone: "bg-violet-500/15 text-violet-700 dark:text-violet-300" },
  { id: "on-repeat", label: "On repeat", icon: "repeat", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  { id: "region-library", label: "Explore languages", icon: "globe", tone: "bg-teal-500/15 text-teal-800 dark:text-teal-300" },
] as const;

export type Shortcut = typeof shortcuts[number]["id"];

export function QuickAccess({ active, onChange, covers, nowPlaying, onPlay }: {
  active: Shortcut | null;
  onChange: (id: Shortcut | null) => void;
  covers: Record<string, string>;
  nowPlaying: string;
  onPlay: (label: string) => void;
}) {
  return (
    <section aria-labelledby="quick-access-heading" className="mt-5">
      <h2 id="quick-access-heading" className="mb-2 text-lg font-bold tracking-tight">Quick access</h2>
      <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
        {shortcuts.map(item => (
          <button key={item.id} id={item.id} type="button" aria-expanded={active === item.id} aria-controls="quick-access-panel"
            onClick={() => onChange(active === item.id ? null : item.id)}
            className={cn("group flex min-w-0 scroll-mt-4 flex-col items-start gap-2 rounded-xl border px-2.5 py-3 text-start transition-colors sm:flex-row sm:items-center sm:px-3.5",
              active === item.id ? "border-accent bg-accent-soft" : "border-separator bg-surface hover:bg-surface-secondary")}>
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg sm:size-10", item.tone)}>
              <Icon name={item.icon} className="size-[18px]" />
            </span>
            <span className="min-w-0 text-xs font-semibold sm:text-sm">{item.label}</span>
            <Icon name="chevron-right" className={cn("ms-auto hidden size-4 shrink-0 text-muted motion-safe:transition-transform sm:block", active === item.id && "rotate-90")} />
          </button>
        ))}
      </div>
      <div id="quick-access-panel" hidden={!active} role="region" aria-labelledby={active ?? undefined}
        className="mt-2 rounded-xl border border-separator bg-surface p-3 sm:p-4">
        {active === "region-library" ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
            {REGIONS.map(region => (
              <button type="button" key={region.label} onClick={() => onPlay(region.label)} aria-label={`Play ${region.label} songs`}
                className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1.5 text-start hover:bg-surface-secondary">
                <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-md text-black/70" style={{ backgroundColor: region.tone }}>
                  {covers[region.label] ? <Image src={covers[region.label]} alt="" fill sizes="36px" className="object-cover" /> : <Icon name="globe" className="size-4" />}
                </span>
                <span className="truncate text-sm font-medium">{region.label}</span>
                {nowPlaying === region.label && <span aria-label="Now playing" className="eq text-brand"><span /><span /><span /></span>}
              </button>
            ))}
          </div>
        ) : active && <Recommendations key={active} view={active} />}
      </div>
    </section>
  );
}
