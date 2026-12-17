"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, LoaderCircle, Play, Search, Trash2, X } from "lucide-react";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { useOffline } from "@/components/providers/OfflineProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { catalogueSource } from "@/lib/library";
import { toSong } from "@/lib/offline";
import { canMatchSpotifySong, findRecordings, matchSpotifySongs } from "@/lib/spotify-playback";
import { loadSpotifyCollection, SPOTIFY_SAVE_LIMIT, spotifySnapshot, spotifySource, type SpotifySelection } from "@/lib/spotify-playlist";
import type { PlaylistDetail, Song } from "@/lib/saavn";
import { SavePlaylistButton, SharePlaylistButton } from "./PlaylistActions";
import { PlaylistCover } from "./PlaylistCover";

const trackCount = (n: number) => n + (n === 1 ? " track" : " tracks");

export function SpotifyPlaylistResult({ playlist, onClose, onBack }: {
  playlist: SpotifySelection; onClose: () => void; onBack?: () => void;
}) {
  const { playlists } = useLibrary();
  const [selection, setSelection] = useState(playlist);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const kind = selection.kind ?? "playlist";
  const saved = !selection.tracks && playlists.find(p => {
    const source = spotifySource(catalogueSource(p.id));
    return source?.kind === kind && source.id === selection.id;
  });
  async function retry() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    const data = await loadSpotifyCollection(selection.id, controller.signal, kind).catch(() => null);
    if (controller.signal.aborted) return;
    if (data) setSelection(data);
    request.current = null;
    setLoading(false);
  }

  return <Modal open onClose={onClose} size="lg" title={`Spotify ${kind}`}>
    {onBack && <button type="button" onClick={onBack}
      className="mb-2 inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
      <ArrowLeft aria-hidden className="size-4" />Back to profile
    </button>}
    {selection.tracks ? <SpotifyPlaylistContent detail={spotifySnapshot(selection)} owner={selection.owner} unknownTotal={selection.total === null} />
      : saved ? <SpotifyPlaylistContent detail={{
        id: catalogueSource(saved.id)!, title: kind === "album" ? saved.songs[0]?.album || saved.name : saved.name,
        image: saved.songs[0]?.image || "", language: "",
        pageUrl: "", songs: saved.songs, songCount: saved.songs.length,
      }} owner="Saved copy" />
      : <div className="flex flex-col items-center gap-3 py-6 text-center">
        <PlaylistCover images={selection.image ? [selection.image] : []} sizes="96px" className="size-24 rounded-xl" />
        <h3 className="text-base font-semibold text-foreground">{selection.title || `Spotify ${kind}`}</h3>
        <p className="text-sm text-muted">Only public {kind}s can be imported.</p>
        <Button size="sm" loading={loading} onClick={() => void retry()}>Reload {kind}</Button>
      </div>}
  </Modal>;
}

export function SpotifyPlaylistContent({ detail, owner, unknownTotal, onRemove }: {
  detail: PlaylistDetail;
  owner?: string;
  unknownTotal?: boolean;
  onRemove?: (song: Song) => void;
}) {
  const { title, songs, image, songCount } = detail;
  const { downloads, locals } = useOffline();
  const library = useMemo(() => [...downloads, ...locals].map(toSong), [downloads, locals]);
  const [finding, setFinding] = useState("");
  const [choices, setChoices] = useState(new Map<string, Song>());
  const { requireAuth } = useGuestLock();
  const { startQueue, appendQueue } = useMusicPlayer();
  const lookup = useRef<AbortController | null>(null);
  const started = useRef(false);
  const [checking, setChecking] = useState<{ id?: string; done: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [unmatched, setUnmatched] = useState(new Set<string>());
  const [limit, setLimit] = useState(100);
  const partial = unknownTotal || songs.length < songCount;
  const source = spotifySource(detail.id);
  const kind = source?.kind ?? "playlist";
  const year = kind === "album" && songs[0]?.year;
  const savedPartial = onRemove && source?.partial;
  const toSave = songs.length > SPOTIFY_SAVE_LIMIT ? { ...detail, songs: songs.slice(0, SPOTIFY_SAVE_LIMIT) } : detail;
  const saveLabel = songs.length > SPOTIFY_SAVE_LIMIT ? `Save first ${SPOTIFY_SAVE_LIMIT} tracks` : partial ? "Save " + trackCount(songs.length) : `Save ${kind}`;
  useEffect(() => () => {
    // Once playback starts the player owns the remaining lookups, so closing
    // the modal doesn't cut off the rest of the playlist.
    if (!started.current) lookup.current?.abort();
  }, []);

  function cancel() {
    lookup.current?.abort();
    lookup.current = null;
    started.current = false;
    setChecking(null);
  }

  async function play(single?: Song) {
    if (!requireAuth("tab")) return;
    cancel();
    const controller = new AbortController();
    lookup.current = controller;
    const requested = single ? [single] : songs;
    setFinding("");
    setChecking({ id: single?.id, done: 0 });
    setNotice("");
    try {
      const queue = await matchSpotifySongs(requested, controller.signal, (source, match) => {
        setChecking(progress => progress && { ...progress, done: progress.done + 1 });
        setUnmatched(previous => {
          if (previous.has(source.id) === !match) return previous;
          const next = new Set(previous);
          if (match) next.delete(source.id);
          else next.add(source.id);
          return next;
        });
      }, library, choices, single ? undefined : batch => {
        if (started.current) appendQueue(batch, controller);
        else {
          started.current = true;
          startQueue(batch, title, 0, undefined, controller);
        }
      });
      if (controller.signal.aborted) return;
      if (single && queue.length) startQueue(queue, title, 0);
      if (!queue.length && single) setFinding(single.id);
      else if (!queue.length) setNotice("Choose Find song beside a track to search the catalogue.");
      else if (queue.length < requested.length) setNotice(`Playing ${queue.length} of ${requested.length} tracks.`);
    } catch {
      if (!controller.signal.aborted) {
        controller.abort();
        setNotice("Couldn’t check the music catalogue. Please try again.");
      }
    } finally {
      if (lookup.current === controller) cancel();
    }
  }

  return <>
    <div className="snow-card grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 rounded-2xl bg-gradient-to-br from-brand-soft to-surface-secondary p-3 max-[370px]:gap-x-2 sm:p-5">
      <PlaylistCover images={image ? [image] : []} sizes="128px" className="size-20 rounded-xl shadow-field max-[370px]:size-16 sm:row-span-2 sm:size-32" />
      <div className="min-w-0">
        <h3 className="break-words text-lg font-bold tracking-tight text-foreground max-[370px]:text-base/5 sm:text-2xl">{title}</h3>
        <p className="mt-1 break-words text-xs text-muted sm:text-sm">
          {owner && <>{owner} · </>}{year && <>{year} · </>}{unknownTotal ? trackCount(songs.length) + " shown" :
            partial ? `${songs.length} of ${songCount} tracks` : trackCount(songs.length)}
        </p>
      </div>
      {!!songs.length && <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:w-fit [&>button]:grow max-[370px]:[&>button]:px-1.5">
        {checking ? <Button variant="secondary" size="sm" onClick={cancel}><X aria-hidden size={16} />Cancel</Button>
          : <Button size="sm" onClick={() => void play()} disabled={!songs.some(canMatchSpotifySong)}>
            <Play aria-hidden className="size-4 fill-current" />Play {kind}
          </Button>}
        {onRemove ? <SharePlaylistButton playlist={{ name: title, songs }} /> :
          <SavePlaylistButton playlist={toSave} saveLabel={saveLabel} kind={kind} />}
      </div>}
    </div>
    <div className="mt-3 space-y-1 text-xs leading-5 text-muted">
      {savedPartial && <p className="font-medium text-foreground">{savedPartial.total === null
        ? `Saved ${trackCount(savedPartial.saved)} from Spotify.`
        : `Saved ${savedPartial.saved} of ${savedPartial.total} tracks from Spotify.`}</p>}
      {!onRemove && songs.length > SPOTIFY_SAVE_LIMIT && <p>Your library holds up to {SPOTIFY_SAVE_LIMIT} tracks per playlist.</p>}
      <p aria-live="polite">{checking ? checking.id ? "Checking this recording…" : `Checking recordings… ${checking.done} of ${songs.length}` :
        notice || (songs.length ? "" : `This ${kind} is empty.`)}</p>
    </div>
    <ol className="mt-2 divide-y divide-separator">
      {songs.slice(0, limit).map((song, index) => {
        const playable = canMatchSpotifySong(song);
        const loading = checking?.id === song.id;
        const choice = choices.get(song.id);
        const status = !playable ? (song.id.includes("-episode-") ? "Podcast episode" : "Unavailable") :
          choice ? `Plays ${choice.title} · ${choice.artist}` : "";
        return <li key={song.id}>
          <div className="flex min-w-0 items-center gap-1">
          <button type="button" disabled={!playable} onClick={() => void play(song)} aria-label={[`Play ${song.title}`, song.artist, status].filter(Boolean).join(", ")}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2.5 pe-1 text-start enabled:hover:bg-surface-secondary">
            <span className="grid w-7 shrink-0 place-items-center text-xs tabular-nums text-muted">
              {loading ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> :
                <><span className={playable ? "group-hover:hidden" : ""}>{index + 1}</span>
                  {playable && <Play aria-hidden className="hidden size-3.5 fill-current text-brand group-hover:block" />}</>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words text-sm font-medium text-foreground">{song.title}</span>
              <span className="block truncate text-xs text-muted">{song.artist}</span>
              {status && <span className="block text-xs font-medium text-muted">{status}</span>}
            </span>
            {song.duration > 0 && <span className="text-xs tabular-nums text-muted">{Math.floor(song.duration / 60)}:{String(song.duration % 60).padStart(2, "0")}</span>}
          </button>
          {playable && (unmatched.has(song.id) || choice) && <button type="button"
            aria-expanded={finding === song.id} onClick={() => setFinding(finding === song.id ? "" : song.id)}
            className="min-h-10 shrink-0 px-1 text-xs font-semibold text-brand hover:underline">
            {choice ? "Change" : "Find song"}
          </button>}
          {onRemove && <button type="button" onClick={() => { cancel(); onRemove(song); }} aria-label={`Remove ${song.title} from playlist`}
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-secondary hover:text-foreground">
            <Trash2 aria-hidden className="size-4" />
          </button>}
          </div>
          {finding === song.id && <RecordingSearch source={song} onClose={() => setFinding("")} onPlay={track => {
            if (!requireAuth("tab")) return;
            cancel();
            setChoices(prev => new Map(prev).set(song.id, track));
            setFinding("");
            setNotice("");
            startQueue([track], title, 0);
          }} />}
        </li>;
      })}
    </ol>
    {songs.length > limit && <Button variant="secondary" className="mt-3 w-full" onClick={() => setLimit(n => n + 100)}>Show more tracks</Button>}
  </>;
}

// Let the listener choose a different edition explicitly. Keep the original
// playlist intact, and use this choice only while the playlist stays open.
function RecordingSearch({ source, onClose, onPlay }: {
  source: Song; onClose: () => void; onPlay: (track: Song) => void;
}) {
  const [query, setQuery] = useState(source.title);
  const [results, setResults] = useState<{ query: string; songs: Song[] } | null>(null);
  const term = query.trim();
  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const songs = await findRecordings(term, controller.signal).catch(() => []);
      if (!controller.signal.aborted) setResults({ query: term, songs });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term]);

  return <div className="mb-3 rounded-xl bg-surface-secondary p-3">
    <div className="flex items-center justify-between">
      <p className="text-sm font-semibold text-foreground">Choose a recording</p>
      <button type="button" aria-label="Close song search" onClick={onClose} className="grid size-8 place-items-center">
        <X aria-hidden className="size-4" />
      </button>
    </div>
    <label className="my-2 flex items-center gap-2 rounded-lg bg-surface px-3 focus-within:ring-1 focus-within:ring-brand">
      <Search aria-hidden className="size-4 shrink-0" />
      <input type="search" aria-label="Find song in Zyrava" maxLength={200} value={query} onChange={event => setQuery(event.target.value)}
        placeholder="Song or artist" className="min-h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none" />
    </label>
    {term && (results?.query !== term ? <p role="status" className="py-2 text-xs">Searching…</p> :
      !results.songs.length ? <p role="status" className="py-2 text-xs">Try the artist’s name or a shorter title.</p> :
      results.songs.slice(0, 8).map(track => <button key={track.id} type="button" onClick={() => onPlay(track)}
        className="flex w-full items-center gap-2 rounded-lg px-1 py-2 text-start hover:bg-surface-tertiary">
        <Play aria-hidden className="size-4 shrink-0 fill-current text-brand" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{track.title}</span>
          <span className="block truncate text-xs text-muted">{track.artist}</span>
        </span>
        <span className="text-xs tabular-nums">{Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, "0")}</span>
      </button>))}
  </div>;
}
