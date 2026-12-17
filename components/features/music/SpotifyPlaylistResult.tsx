"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Play, Search, Trash2, X } from "lucide-react";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { useOffline } from "@/components/providers/OfflineProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { catalogueSource } from "@/lib/library";
import { cn } from "@/lib/cn";
import { toSong } from "@/lib/offline";
import { canMatchSpotifySong, findRecordings, matchSpotifySongs, spotifyLibraryMatches, spotifyMatch } from "@/lib/spotify-playback";
import { loadSpotifyCollection, SPOTIFY_SAVE_LIMIT, spotifySnapshot, spotifySource, type SpotifySelection } from "@/lib/spotify-playlist";
import type { PlaylistDetail, Song } from "@/lib/saavn";
import { FeedCard } from "./FeedCard";
import { FeedTrackButton } from "./FeedTrackButton";
import { TrackActions } from "./HomeTrackCards";
import { SavePlaylistButton, SharePlaylistButton } from "./PlaylistActions";
import { PlaylistCover } from "./PlaylistCover";
import { PlaylistResultCard } from "./PlaylistResultCard";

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

  return <Modal open onClose={onClose} size="lg" className="max-sm:px-3" title={`Spotify ${kind}`}>
    {onBack && <button type="button" onClick={onBack}
      className="mb-2 inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
      <ArrowLeft aria-hidden className="size-4" />Back to profile
    </button>}
    {selection.tracks ? <SpotifyPlaylistContent detail={spotifySnapshot(selection)} owner={selection.owner} unknownTotal={selection.total === null} />
      : saved ? <SpotifyPlaylistContent detail={{
        id: catalogueSource(saved.id)!, title: kind === "album" ? saved.songs[0]?.album || saved.name : saved.name,
        image: saved.songs[0]?.imageLarge || saved.songs[0]?.image || "", language: "",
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
  const { startQueue, appendQueue, current, playing, togglePlay, index: queueIndex, queueLabel } = useMusicPlayer();
  const { liked } = useLibrary();
  const lookup = useRef<AbortController | null>(null);
  const started = useRef(false);
  const [checking, setChecking] = useState<{ id?: string; done: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [matches, setMatches] = useState(new Map<string, Song | null>());
  const [limit, setLimit] = useState(100);
  const partial = unknownTotal || songs.length < songCount;
  const source = spotifySource(detail.id);
  const kind = source?.kind ?? "playlist";
  const year = kind === "album" && songs[0]?.year;
  const savedPartial = onRemove && source?.partial;
  const toSave = songs.length > SPOTIFY_SAVE_LIMIT ? { ...detail, songs: songs.slice(0, SPOTIFY_SAVE_LIMIT) } : detail;
  const saveLabel = songs.length > SPOTIFY_SAVE_LIMIT ? `Save first ${SPOTIFY_SAVE_LIMIT} tracks` : partial ? "Save " + trackCount(songs.length) : `Save ${kind}`;
  const visible = useMemo(() => songs.slice(0, limit), [songs, limit]);
  const likedMatches = useMemo(() => spotifyLibraryMatches(visible, liked), [liked, visible]);
  const activeId = useMemo(() => {
    if (!current) return;
    const resolved = visible.filter(song => choices.has(song.id) || matches.get(song.id));
    const inQueue = queueLabel === title && resolved[queueIndex];
    const isCurrent = (song: Song) => {
      const recording = choices.get(song.id) ?? matches.get(song.id);
      if (recording) return recording.id === current.id;
      return song.id === current.id || (canMatchSpotifySong(song) && !!spotifyMatch(song, [current]));
    };
    return inQueue && isCurrent(inQueue) ? inQueue.id : visible.find(isCurrent)?.id;
  }, [current, visible, choices, matches, queueLabel, queueIndex, title]);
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

  function remember(source: Song, match: Song | null) {
    setMatches(previous => previous.get(source.id) === match ? previous : new Map(previous).set(source.id, match));
  }

  // A playlist entry is a reference. Resolve only the requested song so
  // library, offline and share actions receive a playable catalogue ID.
  async function resolveAction(song: Song, signal: AbortSignal) {
    if (!requireAuth("tab")) return null;
    const recordings = await matchSpotifySongs([song], signal, remember).catch(() => []);
    if (!signal.aborted && !recordings.length) setFinding(song.id);
    return recordings[0] ?? null;
  }

  async function play(single?: Song) {
    if (!requireAuth("tab")) return;
    cancel();
    const cached = single && (choices.get(single.id) ?? matches.get(single.id));
    if (cached) {
      setFinding("");
      setNotice("");
      startQueue([cached], title, 0);
      return;
    }
    const controller = new AbortController();
    lookup.current = controller;
    const requested = single ? [single] : songs;
    setFinding("");
    setChecking({ id: single?.id, done: 0 });
    setNotice("");
    try {
      const queue = await matchSpotifySongs(requested, controller.signal, (source, match) => {
        setChecking(progress => progress && { ...progress, done: progress.done + 1 });
        remember(source, match);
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
    <PlaylistResultCard images={image ? [image] : []} title={title} metadata={<>
      {owner && <>{owner} · </>}{year && <>{year} · </>}{unknownTotal ? trackCount(songs.length) + " shown" :
        partial ? `${songs.length} of ${songCount} tracks` : trackCount(songs.length)}
    </>}>
      {!!songs.length && <>
        {checking ? <Button variant="secondary" size="sm" onClick={cancel}><X aria-hidden size={16} />Cancel</Button>
          : <Button size="sm" onClick={() => void play()} disabled={!songs.some(canMatchSpotifySong)}>
            <Play aria-hidden className="size-4 fill-current" />Play {kind}
          </Button>}
        {onRemove ? <SharePlaylistButton playlist={{ name: title, songs }} /> :
          <SavePlaylistButton playlist={toSave} saveLabel={saveLabel} kind={kind} />}
      </>}
    </PlaylistResultCard>
    <div className="mt-3 space-y-1 text-xs leading-5 text-muted">
      {savedPartial && <p className="font-medium text-foreground">{savedPartial.total === null
        ? `Saved ${trackCount(savedPartial.saved)} from Spotify.`
        : `Saved ${savedPartial.saved} of ${savedPartial.total} tracks from Spotify.`}</p>}
      {!onRemove && songs.length > SPOTIFY_SAVE_LIMIT && <p>Your library holds up to {SPOTIFY_SAVE_LIMIT} tracks per playlist.</p>}
      <p aria-live="polite">{checking ? checking.id ? "Checking this recording…" : `Checking recordings… ${checking.done} of ${songs.length}` :
        notice || (songs.length ? "" : `This ${kind} is empty.`)}</p>
    </div>
    {!!songs.length && <FeedCard className="mt-2 shrink-0">
      <ol aria-label={`${title} tracks`} className="flex min-w-0 flex-col gap-1 p-1.5 sm:p-3">
        {visible.map((song, index) => {
          const playable = canMatchSpotifySong(song);
          const choice = choices.get(song.id);
          const match = choice ?? matches.get(song.id);
          const active = activeId === song.id;
          const recording = match?.streamUrl ? match : song.streamUrl ? song : likedMatches.get(song.id);
          const status = !playable ? (song.id.includes("-episode-") ? "Podcast episode" : "Unavailable") :
            choice ? `Plays ${choice.title} · ${choice.artist}` : "";
          const artwork = song.image && song.image !== image ? song.image : match?.image || song.image || image;
          return <li key={song.id} className="@container">
            <div className={cn("home-song-row grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-lg", active && "bg-accent-soft")}>
              <FeedTrackButton song={song} position={index + 1} artwork={artwork} active={active} playing={playing}
                loading={checking?.id === song.id} disabled={!playable} status={status}
                onPlay={() => active ? togglePlay() : void play(song)} />
              <div className={cn("flex items-center", onRemove && "@max-[19rem]:col-span-2 @max-[19rem]:justify-end")}>
                {playable && <TrackActions song={recording ?? song} compact
                  resolveSong={recording ? undefined : signal => resolveAction(song, signal)}
                  className="grid-cols-[repeat(2,2.25rem)] @min-[22rem]:grid-cols-[repeat(2,2.75rem)]" />}
                {onRemove && <button type="button" onClick={() => { cancel(); onRemove(song); }} aria-label={`Remove ${song.title} from playlist`}
                  className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-secondary hover:text-danger">
                  <Trash2 aria-hidden className="size-4" />
                </button>}
              </div>
              {playable && (matches.get(song.id) === null || choice) && <button type="button"
                aria-expanded={finding === song.id} onClick={() => setFinding(finding === song.id ? "" : song.id)}
                className="col-span-2 min-h-9 justify-self-end rounded-lg px-3 text-xs font-semibold text-brand hover:underline">
                {choice ? "Change" : "Find song"}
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
    </FeedCard>}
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
    <label className="music-search-field my-2 flex items-center gap-2 rounded-lg border border-separator bg-surface px-3">
      <Search aria-hidden className="size-4 shrink-0" />
      <input type="search" aria-label="Find song in Zyrava" maxLength={200} value={query} onChange={event => setQuery(event.target.value)}
        placeholder="Song or artist" className="min-h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none" />
    </label>
    {term && (results?.query !== term ? <p role="status" className="py-2 text-xs">Searching…</p> :
      !results.songs.length ? <p role="status" className="py-2 text-xs">Try the artist’s name or a shorter title.</p> :
      results.songs.slice(0, 8).map(track => <FeedTrackButton key={track.id}
        song={track} artwork={track.image || track.imageLarge} showDuration onPlay={() => onPlay(track)} />))}
  </div>;
}
