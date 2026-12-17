"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, AudioLines, Camera, Ellipsis, Video } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { Song } from "@/lib/saavn";
import { spotifyLink, spotifyTrackUrl } from "@/lib/spotify-track-link";
import type { SpotifyProfile, SpotifySelection } from "@/lib/spotify-playlist";
import { SpotifyPlaylistResult } from "./SpotifyPlaylistResult";
import { SpotifyProfileResult } from "./SpotifyProfileResult";

const platforms = [
  { id: "youtube", label: "YouTube", icon: Video },
  { id: "instagram", label: "Instagram", icon: Camera },
  { id: "spotify", label: "Spotify", icon: AudioLines },
] as const;

type Platform = typeof platforms[number];
type SearchRecord = { url: string; outcome: "identified" | "no_match" | "unavailable"; query?: string };

export type MatchedLink = { label: string; url: string; query: string; displayTitle?: string; song?: Song };

export function LinkSearch({ onSearch, onMore }: { onSearch: (query: string, link?: MatchedLink) => void; onMore: () => void }) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [value, setValue] = useState("");
  const [byTitle, setByTitle] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ playlist: SpotifySelection } | { profile: SpotifyProfile } | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const identifiedTitle = useRef("");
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

  async function editTitle() {
    cancelLookup();
    setValue(identifiedTitle.current);
    setByTitle(true);
    input.current?.focus();
    if (platform?.id !== "youtube" || identifiedTitle.current) return;
    // Only use upload metadata as an editable suggestion. Typing or closing
    // immediately cancels the suggestion so it can't overwrite a manual edit.
    const controller = new AbortController();
    lookup.current = controller;
    try {
      const response = await fetch("/api/music/link-search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "youtube", url: value.trim(), mode: "title" }),
        signal: controller.signal,
      });
      const data = response.ok && await response.json();
      if (!controller.signal.aborted && typeof data?.query === "string") setValue(data.query);
    } catch { /* Manual entry is still available. */ }
    finally { if (lookup.current === controller) lookup.current = null; }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = value.trim();
    if (!platform || !text || busy || lookup.current) return;
    if (byTitle) { onSearch(text); return; }
    const controller = new AbortController();
    lookup.current = controller;
    setBusy(true);
    setError("");
    identifiedTitle.current = "";
    let record: SearchRecord | undefined;
    try {
      const response = await fetch("/api/music/link-search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: platform.id, url: text }), signal: controller.signal,
      }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (platform.id === "spotify") {
        const link = spotifyLink(text) ?? (typeof data?.sourceUrl === "string" ? spotifyLink(data.sourceUrl) : null);
        if (link?.kind === "playlist" || link?.kind === "album") {
          const { kind, id } = link;
          const collection = response?.ok && data?.kind === kind ? data[kind] : null;
          setResult({ playlist: collection?.id === id && Array.isArray(collection.tracks)
            ? { ...collection, kind } : { id, kind } });
          return;
        }
        if (data?.kind === "profile") {
          if (response?.ok && data.profile) setResult({ profile: data.profile });
          else setError(data.error || "Couldn’t open this Spotify profile. Try a public playlist.");
          return;
        }
      }
      if (response?.ok && data?.query && (platform.id !== "youtube" || data.song?.streamUrl)) {
        record = { url: data.sourceUrl, outcome: "identified", query: data.query };
        onSearch(data.query, { label: platform.label, url: data.sourceUrl, query: data.query,
          displayTitle: data.displayTitle, song: platform.id === "youtube" ? data.song : undefined });
        return;
      }
      if (data?.sourceUrl) {
        record = { url: data.sourceUrl, outcome: response?.status === 422 ? "no_match" : "unavailable" };
      }
      if (platform.id === "youtube" && response?.status !== 400) {
        if (typeof data?.query === "string") identifiedTitle.current = data.query;
        setError(data?.error || "We couldn’t verify the audio. Try again or search by title.");
        return;
      }
      // The listener's device can reach Spotify even when the app server cannot.
      const sourceUrl = platform.id === "spotify" && spotifyTrackUrl(text);
      if (sourceUrl && response?.status !== 400) {
        record ??= { url: sourceUrl, outcome: "unavailable" };
        const preview = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(sourceUrl)}`, {
          credentials: "omit", referrerPolicy: "no-referrer",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
        }).catch(() => null);
        const metadata = preview?.ok ? await preview.json().catch(() => null) : null;
        if (controller.signal.aborted) return;
        if (metadata?.provider_name === "Spotify" && typeof metadata.title === "string" && metadata.title.trim()) {
          const query = metadata.title.trim().slice(0, 200);
          record = { url: sourceUrl, outcome: "identified", query };
          onSearch(query, { label: platform.label, url: sourceUrl, query });
          return;
        }
      }
      setError(response?.status === 400
        ? platform.id === "spotify" ? "Paste a Spotify track, album, playlist or profile link." : "Paste a valid link from the selected platform."
        : response?.status === 422
          ? "We couldn’t identify a song. Try a public link or search by title."
          : "Link search is temporarily unavailable. Try again or search by title.");
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t reach link search. Try again.");
    } finally {
      // One entry per finished lookup, including cache hits and Spotify's
      // device fallback. Never send the raw input or delay listener results.
      if (record && !controller.signal.aborted) {
        void apiFetch("/api/home-feed/link-searches", {
          method: "POST", body: { source: platform.id, ...record },
        }).catch(() => { /* History is optional when the account API is offline. */ });
      }
      if (lookup.current === controller) { lookup.current = null; setBusy(false); }
    }
  }

  const slide = { initial: { x: reduced ? 0 : 16, opacity: 0 }, animate: { x: 0, opacity: 1 },
    exit: { x: reduced ? 0 : -16, opacity: 0 }, transition: { duration: reduced ? 0 : 0.16 } };
  return (
    <section aria-labelledby="link-search-heading" className="mt-4 min-w-0">
      <h2 id="link-search-heading" className="mb-2.5 text-sm font-semibold tracking-tight md:text-lg">Find music by link</h2>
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
              <div className="grid min-w-0 flex-1">
                <input ref={focusInput}
                  aria-label={byTitle ? "Song title or artist" : `${platform.label} link`}
                  aria-describedby={byTitle ? undefined : "link-search-hint"}
                  placeholder={byTitle ? "Song title or artist" : " "}
                  value={value} onChange={event => { cancelLookup(); setValue(event.target.value); }}
                  type="text" inputMode={byTitle ? "text" : "url"} maxLength={byTitle ? 200 : 2048}
                  autoComplete="off" autoCapitalize="none" spellCheck={false}
                  className="link-search-input peer col-start-1 row-start-1 min-h-11 w-full min-w-0 rounded-lg bg-transparent px-2.5 text-base text-foreground" />
                {!byTitle && (
                  <span className="pointer-events-none col-start-1 row-start-1 hidden flex-wrap content-center items-baseline gap-x-2 px-2.5 py-1 text-muted peer-placeholder-shown:flex">
                    <span id="link-search-hint" className="text-xs font-medium sm:text-sm">
                      {platform.id === "spotify" ? "Spotify track, album, playlist or profile link" : `Paste ${platform.label} link`}
                    </span>
                    {platform.id !== "spotify" && <span className="text-xs leading-4">
                      {platform.id === "youtube" ? "Identify the song by its audio." : "Some links may not produce a song match."}
                    </span>}
                  </span>
                )}
              </div>
              <button type="submit" disabled={!value.trim() || busy}
                className="h-11 shrink-0 rounded-xl bg-brand px-3 text-sm font-semibold text-brand-foreground disabled:opacity-60">
                {busy ? platform.id === "youtube" ? "Listening…" : "Searching…" : "Search"}
              </button>
            </motion.form>
          ) : (
            <motion.div key="options" {...slide} className="grid grid-cols-4">
              {platforms.map(item => (
                <button key={item.id} type="button" aria-label={`Search by ${item.label} link`}
                  ref={node => {
                    if (node && restoreFocus.current === item.id) {
                      restoreFocus.current = null;
                      node.focus({ preventScroll: true });
                    }
                  }}
                  onClick={() => setPlatform(item)}
                  className="flex min-h-12 flex-col items-center justify-center gap-1 border-separator py-2 text-[11px] font-semibold hover:bg-surface-secondary sm:flex-row sm:gap-2 sm:text-sm [&+button]:border-s">
                  <item.icon aria-hidden className="size-4 shrink-0 text-muted" />{item.label}
                </button>
              ))}
              <button type="button" onClick={onMore} aria-label="More search options" aria-controls="home-music-search"
                className="flex min-h-12 flex-col items-center justify-center gap-1 border-s border-separator py-2 text-[11px] font-semibold hover:bg-surface-secondary sm:flex-row sm:gap-2 sm:text-sm">
                <Ellipsis aria-hidden className="size-4 text-muted" />More
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {error && <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span role="status" className="text-muted">{error}</span>
        <button type="button" className="font-semibold text-brand underline" onClick={editTitle}>Search by title</button>
      </div>}
      {result && ("profile" in result
        ? <SpotifyProfileResult profile={result.profile} onClose={() => setResult(null)} />
        : <SpotifyPlaylistResult playlist={result.playlist} onClose={() => setResult(null)} />)}
    </section>
  );
}
