"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Library, Plus } from "lucide-react";
import { Icon } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SongRows, SongTableHead } from "./SongRows";
import { PlaylistCover, playlistImages } from "./PlaylistCover";
import { PlaylistResultCard } from "./PlaylistResultCard";
import { PlaylistActions, SharePlaylistButton, UnsavePlaylistButton } from "./PlaylistActions";
import { PlaylistExplorer, type PlaylistContext } from "./PlaylistExplorer";
import { SpotifyPlaylistContent, SpotifyPlaylistResult } from "./SpotifyPlaylistResult";
import { selectHomeTab } from "./home-tab";
import { formatRuntime } from "@/lib/format";
import { catalogueSource, libraryPlaylist, loadPlaylistDetail } from "@/lib/library";
import { playlistKey, playlistRow, type PlaylistPlayback } from "@/lib/playlist-playback";
import { spotifySource, type SpotifySelection } from "@/lib/spotify-playlist";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useLibrary, type Playlist } from "@/components/providers/LibraryProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useToast } from "@/components/providers/ToastProvider";
import type { PlaylistSummary as ApiPlaylist, PlaylistDetail, Song } from "@/lib/saavn";

interface PlaylistViewProps {
  playlistId?: string;
  focusPlaying?: boolean;
  preview: ApiPlaylist | null;
  spotify?: SpotifySelection;
  onBackToProfile?: () => void;
}
const trackCount = (n: number) => n + (n === 1 ? " track" : " tracks");

function PlaylistDetails({ playlistId, focusPlaying, mine, preview: catalogue, spotify: selection, onBackToProfile }: PlaylistViewProps & {
  playlistId: string; mine?: Playlist;
}) {
  const { removeFromPlaylist, deletePlaylist } = useLibrary();
  const { startQueue, queuePlaylist, index } = useMusicPlayer();
  const { isGuest } = useGuestLock();
  const { toast } = useToast();
  const section = useRef<HTMLElement>(null);
  const libraryId = playlistId.startsWith("library:") ? playlistId.slice(8) : undefined;
  const playingList = queuePlaylist && playlistKey(queuePlaylist) === playlistId ? queuePlaylist : null;
  const [remote, setRemote] = useState<PlaylistDetail | null>(libraryId ? null : playingList?.detail ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const external = spotifySource(playlistId);
  const id = libraryId || external || remote ? undefined : playlistId;
  const onClose = () => {
    selectHomeTab(isGuest ? "songs" : "playlists");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void loadPlaylistDetail(id, controller.signal)
      .then(detail => { if (!controller.signal.aborted) setRemote(detail); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, attempt]);

  // A jump refers to the version that started playback. Keep it available if
  // the listener unsaved the list or removed this row while it was playing.
  const [copy, setCopy] = useState<PlaylistPlayback | null>(null);
  if (focusPlaying && libraryId && playingList && !copy && (!mine || playlistRow(playingList, index, mine.songs) < 0)) {
    setCopy(playingList);
  }
  const saved = copy ? undefined : mine;
  const origin = saved ? libraryPlaylist(saved) : remote ? { detail: remote } : copy;
  const title = origin?.detail.title ?? selection?.title ?? catalogue?.title ?? "Playlist";
  const songs = origin?.detail.songs;
  const cover = remote?.image || catalogue?.image;
  const covers = cover ? [cover] : playlistImages(songs ?? []);
  const fallback = remote?.imageFallback ?? (remote?.image && remote.image !== catalogue?.image ? catalogue?.image : catalogue?.imageFallback);
  const runtime = songs?.length ? formatRuntime(songs.reduce((sum, s) => sum + (s.duration || 0), 0)) : "";
  const count = origin?.detail.songCount ?? catalogue?.songCount ?? 0;
  const source = saved && catalogueSource(saved.id);
  const spotify = spotifySource(origin?.detail.id) ?? external;
  const remove = saved ? (song: Song) => {
    removeFromPlaylist(saved.id, song.id);
    toast({ title: "Removed from playlist", description: song.title });
  } : undefined;

  const hadSavedList = useRef(!!mine);
  useEffect(() => {
    if (mine) hadSavedList.current = true;
    else if (hadSavedList.current && !copy) selectHomeTab("playlists");
  }, [mine, copy]);

  useEffect(() => {
    if (!section.current) return;
    const header = document.querySelector(".home-tab-header");
    if (!header) return;
    const measure = () => section.current?.style.setProperty("--tabs-height", `${header.clientHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    measure();
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!focusPlaying) return;
    const button = section.current?.querySelector<HTMLButtonElement>('.home-song-row button[aria-current="true"]');
    if (!button) return;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "center", behavior: "instant" });
    // Consume the request once so advancing the queue won't steal focus.
    selectHomeTab("playlists", false, playlistId);
  }, [focusPlaying, playlistId, songs, index]);

  return <section ref={section} aria-label="Playlist tracks" className="min-w-0 pb-[var(--player-bar-height,0px)]">
    <div className="sticky top-[calc(var(--tabs-height,4rem)+var(--home-top-gap)+env(safe-area-inset-top))] z-10 my-2 flex min-w-0 items-center gap-3 bg-background/95 backdrop-blur">
      <button type="button" onClick={onClose} className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold text-brand hover:underline">
        <ArrowLeft aria-hidden size={16} />{isGuest ? "Back to songs" : "Back to playlists"}
      </button>
      {playingList && <span title={title} className="min-w-0 truncate border-s border-separator ps-3 text-sm font-semibold">{title}</span>}
      {selection && onBackToProfile && <button type="button" onClick={onBackToProfile}
        className="ms-auto min-h-11 shrink-0 text-sm font-semibold text-brand hover:underline">Back to profile</button>}
    </div>
    {spotify ? origin ? <SpotifyPlaylistContent detail={origin.detail} libraryId={libraryId} onRemove={remove}
      owner={selection?.tracks ? selection.owner : undefined} unknownTotal={selection?.tracks && selection.total === null} /> :
      <SpotifyPlaylistResult playlist={selection ?? spotify} /> : <>
      <PlaylistResultCard images={covers} fallbackImage={fallback} title={title}
        metadata={<>{saved ? "Your playlist" : copy ? "Playback queue" : "Playlist"}{count > 0 && <> · {songs && songs.length < count ? `${songs.length} of ${count} tracks available` : trackCount(count)}</>}{runtime && " · " + runtime}</>}>
        {origin && !!songs?.length && <>
          <Button size="sm" onClick={() => startQueue(songs, title, 0, { playlist: origin })}><Icon name="play" className="size-4 fill-current" />Play playlist</Button>
          {remote && <PlaylistActions playlist={remote} />}
          {saved && source && <UnsavePlaylistButton playlist={saved} />}
          {saved && <SharePlaylistButton playlist={saved} />}
        </>}
      </PlaylistResultCard>
      {failed ? <div className="flex items-center gap-3 py-4"><p role="status" className="text-sm text-muted">Could not load tracks.</p><Button variant="secondary" size="sm" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</Button></div>
        : !songs ? <p role="status" className="py-6 text-sm text-muted">Loading tracks…</p>
        : songs.length ? <div className="playlist-tracks mt-4"><SongTableHead /><SongRows table songs={songs} label={title} playlist={origin ?? undefined}
          onRemove={remove} /></div>
        : <p className="py-6 text-sm text-muted">{mine ? "Use the + on any track to add it to this playlist." : "This playlist has no playable tracks."}</p>}
    </>}
    {saved && source && !saved.songs.length && <UnsavePlaylistButton playlist={saved} kind={spotify?.kind} />}
    {saved && !source && <div className="mt-2 border-t border-separator pt-3">
      {confirmDelete ? <div className="flex flex-wrap items-center gap-2"><p className="w-full text-sm font-medium">Delete “{saved.name}”?</p>
        <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
        <Button variant="danger" size="sm" onClick={() => { deletePlaylist(saved.id); onClose(); }}>Delete playlist</Button>
      </div> : <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}><Icon name="trash" className="size-4" />Delete playlist</Button>}
    </div>}
  </section>;
}

export function PlaylistsView({ playlistId, focusPlaying, preview, spotify, onBackToProfile, onOpen, ...context }: PlaylistContext & PlaylistViewProps & {
  onOpen: (playlist: ApiPlaylist) => void;
}) {
  const { playlists, playPlaylist, createPlaylist } = useLibrary();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const mine = playlists.find(p => "library:" + p.id === playlistId);
  return <>
    {playlistId && <PlaylistDetails key={playlistId} playlistId={playlistId} mine={mine} preview={preview}
      focusPlaying={focusPlaying} spotify={spotify} onBackToProfile={onBackToProfile} />}
    <section hidden={!!playlistId} className="mt-6 min-w-0 space-y-8 sm:mt-8">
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
              <button type="button" onClick={() => selectHomeTab("playlists", true, "library:" + p.id)} aria-label={`Open ${spotify?.kind ?? "playlist"} ${p.name}`}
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
    <PlaylistExplorer key={context.query} {...context} onOpen={onOpen} />
    </section>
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
  </>;
}
