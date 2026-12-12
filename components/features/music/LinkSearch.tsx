"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, AudioLines, Camera, Video } from "lucide-react";
import { spotifyTrackUrl } from "@/lib/spotify-track-link";

const platforms = [
  { id: "youtube", label: "YouTube", icon: Video },
  { id: "instagram", label: "Instagram", icon: Camera },
  { id: "spotify", label: "Spotify", icon: AudioLines },
] as const;

type Platform = typeof platforms[number];

export type MatchedLink = { label: string; url: string; query: string; displayTitle?: string };

export function LinkSearch({ onSearch }: { onSearch: (query: string, link?: MatchedLink) => void }) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [value, setValue] = useState("");
  const [byTitle, setByTitle] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lookup = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusInput = useCallback((node: HTMLInputElement | null) => {
    input.current = node;
    node?.focus({ preventScroll: true });
  }, []);
  const reduced = useReducedMotion();
  const restoreFocus = useRef<Platform["id"] | null>(null);
  useEffect(() => () => lookup.current?.abort(), []);

  function cancelLookup() {
    lookup.current?.abort();
    lookup.current = null;
    setBusy(false);
    setError("");
  }

  function close() {
    cancelLookup();
    restoreFocus.current = platform?.id ?? null;
    setPlatform(null);
    setValue("");
    setByTitle(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = value.trim();
    if (!platform || !text || busy) return;
    if (byTitle) { onSearch(text); return; }
    const controller = new AbortController();
    lookup.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/music/link-search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: platform.id, url: text }), signal: controller.signal,
      }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response?.ok && data?.query) {
        onSearch(data.query, { label: platform.label, url: data.sourceUrl, query: data.query, displayTitle: data.displayTitle });
        return;
      }
      // The listener's device can reach Spotify even when the app server cannot.
      const sourceUrl = platform.id === "spotify" && spotifyTrackUrl(text);
      if (sourceUrl && response?.status !== 400) {
        const preview = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(sourceUrl)}`, {
          credentials: "omit", referrerPolicy: "no-referrer",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
        }).catch(() => null);
        const metadata = preview?.ok ? await preview.json().catch(() => null) : null;
        if (controller.signal.aborted) return;
        if (metadata?.provider_name === "Spotify" && typeof metadata.title === "string" && metadata.title.trim()) {
          const query = metadata.title.trim().slice(0, 200);
          onSearch(query, { label: platform.label, url: sourceUrl, query });
          return;
        }
      }
      setError(data?.error || "Couldn’t reach link search. Try again.");
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t reach link search. Try again.");
    } finally {
      if (lookup.current === controller) { lookup.current = null; setBusy(false); }
    }
  }

  const slide = { initial: { x: reduced ? 0 : 16, opacity: 0 }, animate: { x: 0, opacity: 1 },
    exit: { x: reduced ? 0 : -16, opacity: 0 }, transition: { duration: reduced ? 0 : 0.16 } };
  return (
    <section aria-labelledby="link-search-heading" className="mt-4 min-w-0">
      <h2 id="link-search-heading" className="mb-2.5 text-sm font-semibold tracking-tight md:text-lg">Find a song by link</h2>
      <div className={`overflow-hidden rounded-2xl border bg-surface ${platform ? "border-transparent" : "border-separator"}`}>
        <AnimatePresence initial={false} mode="wait">
          {platform ? (
            <motion.form key="input" {...slide} role="search" aria-label={`Search from ${platform.label}`}
              onSubmit={submit} onKeyDown={event => { if (event.key === "Escape") close(); }}
              className="flex min-w-0 items-center gap-1 p-1">
              <button type="button" onClick={close} aria-label="Choose another platform"
                className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-secondary">
                <ArrowLeft aria-hidden className="size-4" />
              </button>
              <input ref={focusInput}
                aria-label={byTitle ? "Song title or artist" : `${platform.label} link`}
                aria-describedby={byTitle ? undefined : "link-search-hint"}
                placeholder={byTitle ? "Song title or artist" : `Paste ${platform.label} link`}
                value={value} onChange={event => { cancelLookup(); setValue(event.target.value); }}
                type="text" inputMode={byTitle ? "text" : "url"} maxLength={byTitle ? 200 : 2048}
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                className="link-search-input h-11 w-0 min-w-0 flex-1 rounded-lg bg-transparent px-2.5 text-base text-foreground" />
              <button type="submit" disabled={!value.trim() || busy}
                className="h-11 shrink-0 rounded-xl bg-brand px-3 text-sm font-semibold text-brand-foreground disabled:opacity-60">
                {busy ? "Searching…" : "Search"}
              </button>
            </motion.form>
          ) : (
            <motion.div key="options" {...slide} className="scrollbar-none flex overflow-x-auto overscroll-x-contain">
              {platforms.map(item => (
                <button key={item.id} type="button" aria-label={`Search by ${item.label} link`}
                  ref={node => {
                    if (node && restoreFocus.current === item.id) {
                      restoreFocus.current = null;
                      node.focus({ preventScroll: true });
                    }
                  }}
                  onClick={() => setPlatform(item)}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 border-separator px-3 text-sm font-semibold hover:bg-surface-secondary [&+button]:border-s">
                  <item.icon aria-hidden className="size-4 shrink-0 text-muted" />{item.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {!byTitle && <p id="link-search-hint" className="mt-2 text-xs text-muted">Some links may not produce a song match.</p>}
      {error && <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span role="status" className="text-muted">{error}</span>
        <button type="button" className="font-semibold text-brand underline" onClick={() => {
          cancelLookup(); setValue(""); setByTitle(true); input.current?.focus();
        }}>Search by title</button>
      </div>}
    </section>
  );
}
