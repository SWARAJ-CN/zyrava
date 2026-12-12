"use client";

import { ChristmasIcon } from "@/components/ui/ChristmasIcon";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/components/providers/AuthProvider";
import { Recommendations } from "./Recommendations";
import type { Region } from "./regions";
import { LanguagePicker } from "./LanguagePicker";
import styles from "./QuickAccess.module.css";

const shortcuts = [
  { id: "for-you", label: "Made for you", motif: "gift", icon: "sparkles" },
  { id: "on-repeat", label: "On repeat", motif: "wreath", icon: "repeat" },
  { id: "region-library", label: "Explore languages", motif: "globe", icon: "globe" },
] as const;

export type Shortcut = typeof shortcuts[number]["id"];

interface QuickAccessProps {
  regions: Region[];
  active: Shortcut | null;
  onChange: (id: Shortcut | null) => void;
  covers: Record<string, string>;
  nowPlaying: string;
  onPlay: (label: string) => void;
}

export function QuickAccess({ regions, active, onChange, covers, nowPlaying, onPlay }: QuickAccessProps) {
  const { showXmasUi } = useAuth();
  return (
    <section aria-labelledby="quick-access-heading" className={styles.section}>
      <h2 id="quick-access-heading" className="mb-2.5 text-sm font-semibold tracking-tight md:text-lg">Quick access</h2>
      <div className={styles.list}>
        <div className={styles.row}>
          {shortcuts.map(item => (
            <button key={item.id} type="button" id={item.id} aria-expanded={active === item.id}
              aria-controls={`${item.id}-panel`} className={styles.shortcut}
              onClick={() => onChange(active === item.id ? null : item.id)}>
              <span aria-hidden="true" className={styles.icon}>
                {showXmasUi ? <ChristmasIcon motif={item.motif} className="size-5" /> : <Icon name={item.icon} className="size-[18px]" />}
              </span>
              <span>{item.label}</span>
              <Icon name="chevron-right" aria-hidden className={styles.chevron} />
            </button>
          ))}
        </div>
        {shortcuts.map(item => (
          <div key={item.id} id={`${item.id}-panel`} hidden={active !== item.id} role="region"
            aria-labelledby={item.id} className={styles.panel}>
            {active === item.id && (item.id === "region-library"
              ? <LanguagePicker regions={regions} covers={covers} nowPlaying={nowPlaying} onPick={onPlay} />
              : <Recommendations view={item.id} />)}
          </div>
        ))}
      </div>
    </section>
  );
}
