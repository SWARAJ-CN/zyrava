"use client";

import { useEffect, useState } from "react";
import { Library, Plus } from "lucide-react";
import { Icon } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SongRows, SongTableHead } from "./SongRows";
import { PlaylistCover, playlistImages } from "./PlaylistCover";
import { PlaylistResultCard } from "./PlaylistResultCard";
import { PlaylistActions, SharePlaylistButton, UnsavePlaylistButton } from "./PlaylistActions";
import { PlaylistExplorer, type PlaylistContext } from "./PlaylistExplorer";
import { SpotifyPlaylistContent } from "./SpotifyPlaylistResult";
import { formatRuntime } from "@/lib/format";
import { catalogueSource, loadPlaylistDetail } from "@/lib/library";
import { spotifySource } from "@/lib/spotify-playlist";
import { useLibrary, type Playlist } from "@/components/providers/LibraryProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useToast } from "@/components/providers/ToastProvider";
import type { PlaylistSummary as ApiPlaylist, PlaylistDetail, Song } from "@/lib/saavn";

type Selection = { mine: string } | { catalogue: ApiPlaylist };
const trackCount = (n: number) => n + (n === 1 ? " track" : " tracks");

export function PlaylistDetails({ mine, catalogue, onClose }: { mine?: Playlist; catalogue?: ApiPlaylist; onClose: () => void }) {
  const { removeFromPlaylist, deletePlaylist } = useLibrary();
  const { startQueue } = useMusicPlayer();
  const { toast } = useToast();
  const [remote, setRemote] = useState<PlaylistDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = catalogue?.id;

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void loadPlaylistDetail(id, controller.signal)
      .then(detail => { if (!controller.signal.aborted) setRemote(detail); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, attempt]);

  const title = mine?.name ?? remote?.title ?? catalogue?.title ?? "";
  const songs = mine?.songs ?? remote?.songs;
  const cover = remote?.image || catalogue?.image;
  const covers = cover ? [cover] : playlistImages(songs ?? []);
  const fallback = remote?.image && remote.image !== catalogue?.image ? catalogue?.image : catalogue?.imageFallback;
  const runtime = songs?.length ? formatRuntime(songs.reduce((sum, s) => sum + (s.duration || 0), 0)) : "";
  const count = mine?.songs.length ?? remote?.songCount ?? catalogue?.songCount ?? 0;
  const source = mine && catalogueSource(mine.id);
  const spotify = spotifySource(source);
  const remove = mine ? (song: Song) => {
    removeFromPlaylist(mine.id, song.id);
    toast({ title: "Removed from playlist", description: song.title });
  } : undefined;
  return <Modal open onClose={onClose} size="lg" className={spotify ? "max-sm:px-3" : undefined}
    title={<span className="break-words">{spotify ? `Your Spotify ${spotify.kind}` : title}</span>}>
    {mine && source && spotify ? <SpotifyPlaylistContent onRemove={remove} detail={{
      id: source, title: spotify.kind === "album" ? mine.songs[0]?.album || title : title, pageUrl: "", songCount: count, songs: mine.songs, language: "", image: covers[0] ?? "",
    }} /> : <>
      <PlaylistResultCard images={covers} fallbackImage={fallback} title={mine ? "Your playlist" : "Catalogue playlist"}
        metadata={<>{songs && songs.length < count ? `${songs.length} of ${count} tracks available` : trackCount(count)}{runtime && " · " + runtime}</>}>
        {!!songs?.length && <>
          <Button size="sm" onClick={() => startQueue(songs, title, 0)}><Icon name="play" className="size-4 fill-current" />Play playlist</Button>
          {remote && <PlaylistActions playlist={remote} />}
          {mine && source && <UnsavePlaylistButton playlist={mine} />}
          {mine && <SharePlaylistButton playlist={mine} />}
        </>}
      </PlaylistResultCard>
      {failed ? <div className="flex items-center gap-3 py-4"><p role="status" className="text-sm text-muted">Could not load tracks.</p><Button variant="secondary" size="sm" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</Button></div>
        : !songs ? <p role="status" className="py-6 text-sm text-muted">Loading tracks…</p>
        : songs.length ? <div className="playlist-tracks mt-4"><SongTableHead /><SongRows table songs={songs} label={title}
          onRemove={remove} /></div>
        : <p className="py-6 text-sm text-muted">{mine ? "Use the + on any track to add it to this playlist." : "This playlist has no playable tracks."}</p>}
    </>}
    {mine && source && !mine.songs.length && <UnsavePlaylistButton playlist={mine} kind={spotify?.kind} />}
    {mine && !source && <div className="mt-2 border-t border-separator pt-3">
      {confirmDelete ? <div className="flex flex-wrap items-center gap-2"><p className="w-full text-sm font-medium">Delete “{mine.name}”?</p>
        <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
        <Button variant="danger" size="sm" onClick={() => { deletePlaylist(mine.id); onClose(); }}>Delete playlist</Button>
      </div> : <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}><Icon name="trash" className="size-4" />Delete playlist</Button>}
    </div>}
  </Modal>;
}

export function PlaylistsView(context: PlaylistContext) {
  const { playlists, playPlaylist, createPlaylist } = useLibrary();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const mine = selection && "mine" in selection ? playlists.find(p => p.id === selection.mine) : undefined;
  const catalogue = selection && "catalogue" in selection ? selection.catalogue : undefined;
  return <section className="mt-6 min-w-0 space-y-8 sm:mt-8">
    <section aria-labelledby="your-playlists" className="border-b border-separator pb-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="your-playlists" className="text-lg font-bold tracking-tight sm:text-xl">Your playlists</h2>
        <Button className="shrink-0" onClick={() => { setName(""); setError(""); setCreating(true); }}><Plus aria-hidden size={17} />New playlist</Button>
      </div>
      {!!playlists.length && <div className="@container mt-4">
        <div className="grid gap-2 @min-[38rem]:grid-cols-2 @min-[58rem]:grid-cols-3">
          {playlists.map(p => {
            const source = catalogueSource(p.id);
            const spotify = spotifySource(source);
            return <div key={p.id} className="snow-card @container flex min-w-0 items-center gap-0.5 rounded-2xl bg-surface-secondary pe-2">
              <button type="button" onClick={() => setSelection({ mine: p.id })} aria-label={`Open ${spotify?.kind ?? "playlist"} ${p.name}`}
                className="group flex min-h-[72px] min-w-0 flex-1 items-center gap-2 rounded-2xl p-2 text-start focus-visible:outline-2 focus-visible:outline-brand @min-[21rem]:gap-3">
                <PlaylistCover images={playlistImages(p.songs)} sizes="56px" className="size-11 rounded-lg @min-[21rem]:size-14" />
                <span className="min-w-0"><span className="line-clamp-2 wrap-anywhere text-sm font-bold leading-tight group-hover:text-brand">{p.name}</span>
                  <span className="mt-1 block text-xs text-muted">{spotify && (spotify.kind === "album" ? "Spotify album · " : "Spotify · ")}{trackCount(p.songs.length)}</span></span>
              </button>
              {source && <UnsavePlaylistButton playlist={p} kind={spotify?.kind} compact />}
              {!!p.songs.length && <>
                <SharePlaylistButton playlist={p} compact />
                {!spotify && <Button size="icon" variant="secondary" aria-label={`Play playlist ${p.name}`} title={`Play ${p.name}`} onClick={() => playPlaylist(p.id)}><Icon name="play" className="size-4 fill-current" /></Button>}
              </>}
            </div>;
          })}
        </div>
      </div>}
    </section>
    <PlaylistExplorer key={context.query} {...context} onOpen={p => setSelection({ catalogue: p })} />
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
