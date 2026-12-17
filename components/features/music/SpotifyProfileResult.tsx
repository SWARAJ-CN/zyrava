"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { Modal } from "@/components/ui/Modal";
import { catalogueSource } from "@/lib/library";
import {
  loadSpotifyCollection, SPOTIFY_SAVE_LIMIT, spotifySnapshot, spotifySource,
  type SpotifyCollection, type SpotifyProfile, type SpotifySelection,
} from "@/lib/spotify-playlist";
import { FeedCard } from "./FeedCard";
import { SavePlaylistControl } from "./PlaylistActions";
import { PlaylistCover } from "./PlaylistCover";
import { SpotifyPlaylistResult } from "./SpotifyPlaylistResult";

type Card = SpotifyProfile["playlists"][number];

export function SpotifyProfileResult({ profile, onClose }: { profile: SpotifyProfile; onClose: () => void }) {
  const { requireAuth } = useGuestLock();
  const { playlists, savingPlaylistIds, saveCataloguePlaylist } = useLibrary();
  const [playlist, setPlaylist] = useState<SpotifySelection | null>(null);
  const [pending, setPending] = useState<Record<string, "open" | "save">>({});
  const lookups = useRef(new Map<string, AbortController>());
  const cache = useRef(new Map<string, SpotifyCollection>());
  useEffect(() => {
    const active = lookups.current;
    return () => { for (const request of active.values()) request.abort(); };
  }, []);

  async function select(list: Card, action: "open" | "save") {
    const { id } = list;
    if (lookups.current.has(id) || (action === "save" && !requireAuth("playlist"))) return;
    const controller = new AbortController();
    lookups.current.set(id, controller);
    setPending(prev => ({ ...prev, [id]: action }));
    try {
      const detail = cache.current.get(id) ?? await loadSpotifyCollection(id, controller.signal).catch(() => null);
      if (controller.signal.aborted) return;
      if (detail) cache.current.set(id, detail);
      // Let the listener review a partial or oversized copy before saving.
      if (action === "save" && detail?.tracks.length && detail.tracks.length === detail.total && detail.total <= SPOTIFY_SAVE_LIMIT) {
        await saveCataloguePlaylist(spotifySnapshot(detail));
      } else {
        setPlaylist(detail ?? list);
      }
    } finally {
      lookups.current.delete(id);
      if (!controller.signal.aborted) setPending(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  if (playlist) return <SpotifyPlaylistResult playlist={playlist} onClose={onClose} onBack={() => setPlaylist(null)} />;

  const count = profile.playlists.length;
  const partial = profile.total !== null && count < profile.total;
  const saved = new Map<string, (typeof playlists)[number]>();
  for (const playlist of playlists) {
    const source = spotifySource(catalogueSource(playlist.id));
    if (source?.kind === "playlist" && !saved.has(source.id)) saved.set(source.id, playlist);
  }
  return <Modal open onClose={onClose} size="lg" title="Spotify profile">
    <div className="snow-card flex items-center gap-4 rounded-2xl bg-gradient-to-br from-brand-soft to-surface-secondary p-3 sm:p-5">
      {profile.image && <PlaylistCover images={[profile.image]} sizes="96px" className="size-16 rounded-full shadow-field sm:size-24" />}
      <div className="min-w-0">
        <h3 className="break-words text-lg font-bold leading-tight tracking-tight text-foreground sm:text-2xl">{profile.name}</h3>
        <p className="mt-1 text-xs text-muted">{partial ? `${count} of ${profile.total}` : count} public {profile.total === 1 ? "playlist" : "playlists"}</p>
      </div>
    </div>
    {!count ? <p role="status" className="py-3 text-sm text-muted">No public playlists to show.</p> :
      <FeedCard className="mt-3 shrink-0">
        <ul className="grid gap-1 p-2 sm:grid-cols-2 sm:p-3">
          {profile.playlists.map(list => {
            const action = pending[list.id];
            const saving = action === "save" || savingPlaylistIds.has("spotify-" + list.id);
            return <li key={list.id} className="home-song-row flex min-w-0 items-center gap-1 rounded-lg">
              <button type="button" onClick={() => void select(list, "open")} aria-label={`Open playlist ${list.title}`}
                aria-busy={action === "open"} disabled={!!action}
                className="flex min-h-[68px] min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-start text-foreground transition-colors hover:bg-surface-secondary focus-visible:outline-brand">
                <PlaylistCover images={list.image ? [list.image] : []} sizes="52px" className="size-12 rounded-xl sm:size-[52px]" />
                <span className="min-w-0 flex-1 wrap-anywhere text-sm font-semibold sm:text-[15px]">{list.title}</span>
                {action === "open" && <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-brand" />}
              </button>
              <span className="flex shrink-0">
                <SavePlaylistControl title={list.title} saved={saved.get(list.id)} saving={saving}
                  onSave={() => void select(list, "save")} />
              </span>
            </li>;
          })}
        </ul>
      </FeedCard>}
  </Modal>;
}
