"use client";

import { useEffect, useState } from "react";
import { Check, Palette } from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { accentGroups } from "@/lib/listener-accents";
import { Switch } from "@/components/ui/Switch";
import { SettingsSection } from "./SettingsSection";

export function PersonalisationSettings() {
  const { resolved, toggle, accent, savedAccent, previewAccent, saveAccent } = useTheme();
  const [message, setMessage] = useState("");

  useEffect(() => () => previewAccent(null), [previewAccent]);

  function selectColour(colour: string) {
    previewAccent(colour === savedAccent ? null : colour);
    setMessage("");
  }

  return (
    <SettingsSection title="Personalisation" icon={Palette} onToggle={open => {
      if (!open) {
        previewAccent(null);
        setMessage("");
      }
    }}>
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-separator pb-3">
        <label htmlFor="dark-mode" className="cursor-pointer text-sm font-semibold">Dark mode</label>
        <Switch id="dark-mode" checked={resolved === "dark"} onChange={toggle} />
      </div>
      <fieldset className="mt-4 min-w-0" aria-labelledby="accent-colour-label">
        <div className="flex items-center gap-2">
          <span id="accent-colour-label" className="text-sm font-semibold">Accent colour</span>
          <button type="button" aria-label="Save accent colour" disabled={accent === savedAccent}
            onClick={() => setMessage(saveAccent(accent) ? "Saved" : "Couldn’t save on this device. Try again.")}
            className="min-h-8 rounded-full bg-accent px-3 text-xs font-semibold text-accent-foreground disabled:bg-surface-secondary disabled:text-muted">
            Save
          </button>
          <span role="status" className="text-xs text-muted">{message}</span>
        </div>
        <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
          <span className="text-sm text-muted" aria-live="polite">{accent}</span>
          <button type="button" disabled={accent === "Default"} onClick={() => selectColour("Default")}
            className="min-h-11 rounded-full px-3 text-sm font-semibold text-brand disabled:text-muted">Use default</button>
        </div>
        <div className="max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-separator px-3">
          {Array.from(accentGroups, ([family, colours]) => (
            <div key={family} className="flex flex-wrap items-center justify-between gap-x-2 border-b border-separator py-1.5 last:border-0">
              <span className="text-xs font-semibold text-muted">{family}</span>
              <div className="flex flex-wrap">
                {colours.map(colour => (
                  <label key={colour.name} title={colour.name} className="relative grid size-9 cursor-pointer place-items-center sm:size-10">
                    <input type="radio" name="listener-accent" value={colour.name} aria-label={colour.name}
                      checked={accent === colour.name} onChange={() => selectColour(colour.name)} className="peer sr-only" />
                    <span aria-hidden style={{ backgroundColor: colour[resolved] }}
                      className="grid size-6 place-items-center rounded-full text-accent-foreground peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-checked:ring-offset-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4">
                      {accent === colour.name && <Check size={15} strokeWidth={3} />}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>
    </SettingsSection>
  );
}
