"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowUpRight, Library, Plus } from "lucide-react";
import { Icon } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SongRows, SongTableHead } from "./SongRows";
import { cataloguePlaylistCover, PlaylistCover, PlaylistCoverCaption, playlistImages } from "./PlaylistCover";
import { formatRuntime } from "@/lib/format";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLibrary, type Playlist } from "@/components/providers/LibraryProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useToast } from "@/components/providers/ToastProvider";
import type { PlaylistSummary as ApiPlaylist, Song } from "@/lib/saavn";

type Selection = { mine: string } | { catalogue: ApiPlaylist };
const grid = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 xl:grid-cols-4";
const trackCount = (n: number) => n + (n === 1 ? " track" : " tracks");

function Catalogue({ query, onOpen }: { query: string; onOpen: (p: ApiPlaylist) => void }) {
  const [lists, setLists] = useState<ApiPlaylist[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/music/playlists?q=" + encodeURIComponent(query) + "&limit=8", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Could not load catalogue playlists.");
        const data = await response.json();
        if (!controller.signal.aborted) setLists(Array.isArray(data.playlists) ? data.playlists : []);
      } catch {
        if (!controller.signal.aborted) setError("Could not load catalogue playlists.");
      }
    }
    void load();
    return () => controller.abort();
  }, [query, attempt]);

  return <section aria-labelledby="catalogue-playlists">
    <h3 id="catalogue-playlists" className="text-xl font-bold tracking-tight sm:text-2xl">Explore playlists</h3>
    <p className="mb-4 mt-1 break-words text-sm text-muted">Catalogue results for “{query}”</p>
    {error ? <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-separator p-4">
      <p role="status" className="text-sm text-muted">{error}</p>
      <Button variant="secondary" size="sm" onClick={() => { setError(""); setAttempt(n => n + 1); }}>Retry</Button>
    </div> : !lists ? <div className={grid} aria-busy="true" aria-label="Loading catalogue playlists">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="motion-safe:animate-pulse">
        <div className="aspect-square rounded-2xl bg-surface-secondary" />
        <div className="mt-3 h-3 w-2/3 rounded bg-surface-secondary" />
      </div>)}
    </div> : lists.length ? <div className={grid}>{lists.map(p => (
      <button key={p.id} type="button" onClick={() => onOpen(p)} aria-label={`Open playlist ${p.title}`}
        className="snow-card group flex min-w-0 flex-col items-stretch rounded-2xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
        <span className="relative overflow-hidden rounded-2xl">
          <PlaylistCover images={[p.image || cataloguePlaylistCover]} fallbackImage={cataloguePlaylistCover} sizes="(min-width: 1024px) 20vw, 45vw"
            className="aspect-square w-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.035]" />
          <span className="absolute top-2 end-2 grid size-8 place-items-center rounded-full bg-black/65 text-white"><ArrowUpRight aria-hidden size={16} /></span>
          <PlaylistCoverCaption title={p.title} />
        </span>
        <span className="mt-1 text-xs text-muted">{trackCount(p.songCount)}{p.language && <> · <span className="capitalize">{p.language}</span></>}</span>
      </button>
    ))}</div> : <p className="rounded-2xl bg-surface-secondary p-5 text-sm text-muted">No playlists found for “{query}”. Try another search.</p>}
  </section>;
}

function PlaylistDetails({ mine, catalogue, onClose }: { mine?: Playlist; catalogue?: ApiPlaylist; onClose: () => void }) {
  const { removeFromPlaylist, deletePlaylist } = useLibrary();
  const { startQueue } = useMusicPlayer();
  const { toast } = useToast();
  const [remote, setRemote] = useState<(Partial<ApiPlaylist> & { songs: Song[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = catalogue?.id;

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const path = "/api/music/playlists/" + encodeURIComponent(id);
    async function load() {
      try {
        const res = await fetch(path, { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!data.playlist) throw new Error();
        if (!controller.signal.aborted) setRemote({ ...data.playlist, songs: data.playlist.songs ?? [] });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [id, attempt]);

  const title = mine?.name ?? remote?.title ?? catalogue?.title ?? "";
  const songs = mine?.songs ?? remote?.songs;
  const covers = catalogue ? [remote?.image || catalogue.image || cataloguePlaylistCover] : playlistImages(mine?.songs ?? []);
  const runtime = songs?.length ? formatRuntime(songs.reduce((sum, s) => sum + (s.duration || 0), 0)) : "";
  const count = mine?.songs.length ?? remote?.songCount ?? catalogue?.songCount ?? 0;
  return <Modal open onClose={onClose} size="lg" title={<span className="break-words">{title}</span>}>
    <div className="snow-card flex items-center gap-4 rounded-2xl bg-gradient-to-br from-brand-soft to-surface-secondary p-3 sm:p-5">
      <PlaylistCover images={covers} fallbackImage={catalogue ? cataloguePlaylistCover : undefined} sizes="112px" className="size-20 rounded-xl shadow-field sm:size-28" />
      <div className="min-w-0">
        <p className="text-sm font-semibold">{mine ? "Your playlist" : "Catalogue playlist"}</p>
        <p className="mt-1 text-xs text-muted">{trackCount(count)}{runtime && " · " + runtime}</p>
        {!!songs?.length && <Button className="mt-3" size="sm" onClick={() => startQueue(songs, title, 0)}><Icon name="play" className="size-4 fill-current" />Play playlist</Button>}
      </div>
    </div>
    {failed ? <div className="flex items-center gap-3 py-4"><p role="status" className="text-sm text-muted">Could not load tracks.</p><Button variant="secondary" size="sm" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</Button></div>
      : !songs ? <p role="status" className="py-6 text-sm text-muted">Loading tracks…</p>
      : songs.length ? <div className="playlist-tracks mt-4"><SongTableHead /><SongRows table songs={songs} label={title}
        onRemove={mine ? song => { removeFromPlaylist(mine.id, song.id); toast({ title: "Removed from playlist", description: song.title }); } : undefined} /></div>
      : <p className="py-6 text-sm text-muted">{mine ? "Use the + on any track to add it to this playlist." : "This playlist has no playable tracks."}</p>}
    {mine && <div className="mt-2 border-t border-separator pt-3">
      {confirmDelete ? <div className="flex flex-wrap items-center gap-2"><p className="w-full text-sm font-medium">Delete “{mine.name}”?</p>
        <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
        <Button variant="danger" size="sm" onClick={() => { deletePlaylist(mine.id); onClose(); }}>Delete playlist</Button>
      </div> : <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}><Icon name="trash" className="size-4" />Delete playlist</Button>}
    </div>}
  </Modal>;
}

export function PlaylistsView({ query }: { query: string }) {
  const { showXmasUi } = useAuth();
  const { playlists, playPlaylist, createPlaylist } = useLibrary();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const mine = selection && "mine" in selection ? playlists.find(p => p.id === selection.mine) : undefined;
  const catalogue = selection && "catalogue" in selection ? selection.catalogue : undefined;
  return <section className="mt-6 min-w-0 space-y-8 sm:mt-8">
    <section className="snow-card overflow-hidden rounded-3xl border border-separator bg-surface">
      <div className="winter-playlist-header relative isolate flex min-h-52 flex-col items-start justify-end overflow-hidden bg-[#060622] px-5 py-6 text-white sm:min-h-60 sm:px-7 sm:py-8">
        <picture className="pointer-events-none absolute inset-y-0 end-0 -z-20 w-[90%] sm:w-4/5">
          <source media="(prefers-reduced-motion: reduce)" srcSet={showXmasUi ? "/christmas/playlist-santa.webp" : "/playlist-hero.webp"} />
          <Image src={showXmasUi ? "/christmas/playlist-santa-loop.webp" : "/playlist-hero-loop.webp"} unoptimized alt="" fill
            className="object-cover object-[48%_48%]" />
        </picture>
        {!showXmasUi && <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-[#060622] from-10% via-[#060622]/80 via-38% to-transparent to-80% rtl:bg-gradient-to-l" />}
        <h2 className="max-w-[62%] text-3xl font-bold tracking-tight sm:text-4xl">Your playlists</h2>
        <p className="mt-2 max-w-[56%] text-sm opacity-90">{playlists.length ? playlists.length + (playlists.length === 1 ? " playlist" : " playlists") : "Save songs together in your first playlist."}</p>
        <Button className="mt-4" onClick={() => { setName(""); setError(""); setCreating(true); }}><Plus aria-hidden size={17} />New playlist</Button>
      </div>
      {!!playlists.length && <div className="grid gap-2 border-t border-separator p-3 sm:grid-cols-2 sm:p-4">
        {playlists.map(p => <div key={p.id} className="snow-card flex min-w-0 items-center gap-2 rounded-2xl bg-surface-secondary pe-2">
          <button type="button" onClick={() => setSelection({ mine: p.id })} aria-label={`Open playlist ${p.name}`}
            className="group flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-2 text-start focus-visible:outline-2 focus-visible:outline-brand">
            <PlaylistCover images={playlistImages(p.songs)} sizes="56px" className="size-14 rounded-lg" />
            <span className="min-w-0"><span className="block truncate text-sm font-bold group-hover:text-brand">{p.name}</span>
              <span className="mt-1 block text-xs text-muted">{trackCount(p.songs.length)}</span></span>
          </button>
          {!!p.songs.length && <Button size="icon" variant="secondary" aria-label={`Play playlist ${p.name}`} title={`Play ${p.name}`} onClick={() => playPlaylist(p.id)}><Icon name="play" className="size-4 fill-current" /></Button>}
        </div>)}
      </div>}
    </section>
    <Catalogue key={query} query={query} onOpen={p => setSelection({ catalogue: p })} />
    {(mine || catalogue) && <PlaylistDetails key={mine?.id ?? catalogue?.id} mine={mine} catalogue={catalogue} onClose={() => setSelection(null)} />}
    {creating && <Modal open onClose={() => setCreating(false)} size="sm" title="New playlist">
      <form className="grid gap-4" onSubmit={event => {
        event.preventDefault();
        if (createPlaylist(name)) { setCreating(false); return; }
        setError(playlists.some(p => p.name.toLowerCase() === name.trim().toLowerCase()) ? "That playlist name is already in use." : "Could not create this playlist.");
      }}>
        <label className="grid gap-2 text-sm font-semibold">Playlist name
          <input autoFocus required maxLength={40} value={name} onChange={event => { setName(event.target.value); setError(""); }}
            placeholder="Late-night drive" className="w-full rounded-xl border border-separator bg-surface-secondary px-3 py-2.5 text-base text-foreground focus-visible:outline-2 focus-visible:outline-brand" />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={!name.trim()}><Library aria-hidden size={16} />Create playlist</Button>
      </form>
    </Modal>}
  </section>;
}
