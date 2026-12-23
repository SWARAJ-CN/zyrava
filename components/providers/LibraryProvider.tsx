"use client";

import { userMessage } from "@/lib/user-error";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PlaylistCover, playlistImages } from "@/components/features/music/PlaylistCover";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/components/providers/AuthProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useTaste } from "@/components/providers/TasteProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { cn } from "@/lib/cn";
import { onCommunityEvent } from "@/lib/socket";
import {
  catalogueSource,
  libraryPlaylist,
  createServerPlaylist,
  deleteServerPlaylist,
  dropLike,
  dropPlaylistSong,
  fetchLibrary,
  moveLikedSong,
  saveCatalogueCopy,
  saveLikeMove,
  saveLikes,
  savePlaylistSongs,
  type LikeMove,
  type ServerLibrary,
} from "@/lib/library";
import type { PlaylistDetail, PlaylistSummary, Song } from "@/lib/saavn";

export interface Playlist {
  id: string;
  name: string;
  songs: Song[];
  createdAt: number;
}

interface LibraryState {
  liked: Song[];
  playlists: Playlist[];
}

interface LikeChange {
  apply: (liked: Song[]) => Song[];
  save: () => Promise<void>;
}

interface LibraryContextValue {
  liked: Song[];
  playlists: Playlist[];
  isLiked: (song: Song) => boolean;
  /** The new local like state, or null if the press was blocked. */
  toggleLike: (song: Song) => boolean | null;
  moveLike: (move: LikeMove) => void;
  createPlaylist: (name: string) => string | null;
  saveCataloguePlaylist: (playlist: PlaylistSummary | PlaylistDetail) => Promise<void>;
  savingPlaylistIds: ReadonlySet<string>;
  addToPlaylist: (playlistId: string, song: Song) => void;
  removeFromPlaylist: (playlistId: string, songId: string) => void;
  deletePlaylist: (id: string) => void;
  playLiked: () => void;
  playPlaylist: (id: string) => void;
  openPicker: (song: Song) => void;
  closePicker: () => void;
}

const EMPTY: LibraryState = { liked: [], playlists: [] };
const MAX_PLAYLISTS = 30;
const MAX_NAME = 40;

const LibraryContext = createContext<LibraryContextValue | null>(null);

function storageKey(userId: string) {
  return `zyrava-library:${userId}`;
}

function readLibrary(userId: string): LibraryState {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed = raw ? (JSON.parse(raw) as Partial<LibraryState>) : null;
    if (!parsed || typeof parsed !== "object") return EMPTY;
    return {
      liked: Array.isArray(parsed.liked) ? parsed.liked : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
    };
  } catch {
    return EMPTY;
  }
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `pl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The account's library, in the shape the app already works with. */
function fromServer(server: ServerLibrary): LibraryState {
  return {
    liked: server.liked ?? [],
    playlists: (server.playlists ?? []).map((playlist) => ({
      id: playlist.key,
      name: playlist.name,
      songs: playlist.songs ?? [],
      createdAt: Date.parse(playlist.createdAt) || 0,
    })),
  };
}

function hasNothing(library: LibraryState) {
  return !library.liked.length && !library.playlists.length;
}

/**
 * Lifts a library that only existed on this device onto the account. Oldest
 * rows go first so the server's own write order reads back the same way.
 */
async function uploadLibrary(local: LibraryState): Promise<void> {
  await saveLikes([...local.liked].reverse());
  for (const playlist of [...local.playlists].reverse()) {
    await createServerPlaylist(playlist.id, playlist.name);
    await savePlaylistSongs(playlist.id, playlist.songs);
  }
}

/**
 * The signed-in account's likes and playlists. They live in the database and
 * this device keeps a working copy of them for when the API cannot be reached.
 */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { requireAuth } = useGuestLock();
  const { startQueue } = useMusicPlayer();
  const { success, toast } = useToast();
  const { record } = useTaste();

  const [state, setState] = useState<LibraryState>(EMPTY);
  const [pickerSong, setPickerSong] = useState<Song | null>(null);
  const [newName, setNewName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const loadedFor = useRef<string | null>(null);
  const latest = useRef(state);
  const likeWrites = useRef<LikeChange[]>([]);
  const likeVersion = useRef(0);
  const imports = useRef(new Map<string, AbortController>());
  const [savingPlaylistIds, setSavingPlaylistIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    latest.current = state;
  }, [state]);

  // Load (and reset) per account: the account's library is the copy of record,
  // this device's storage is the cache it falls back to when the API is down.
  useEffect(() => {
    const userId = user?.id ?? null;
    const pending = imports.current;
    if (!userId) {
      loadedFor.current = null;
      const reset = requestAnimationFrame(() => {
        setState(EMPTY);
        setPickerSong(null);
      });
      return () => cancelAnimationFrame(reset);
    }

    let alive = true;
    void (async () => {
      const local = readLibrary(userId);
      let server: ServerLibrary | null = null;
      try {
        server = await fetchLibrary();
      } catch {
        server = null;
      }
      if (!alive) return;

      if (!server) {
        loadedFor.current = userId;
        setState(local);
        return;
      }

      const remote = fromServer(server);
      loadedFor.current = userId;
      if (hasNothing(remote) && !hasNothing(local)) {
        // A library from before this account existed here — carry it over.
        await uploadLibrary(local).catch(() => undefined);
        if (!alive) return;
        const lifted = await fetchLibrary().catch(() => null);
        if (!alive) return;
        setState(lifted ? fromServer(lifted) : local);
        return;
      }

      setState(remote);
    })();

    return () => {
      alive = false;
      loadedFor.current = null;
      likeWrites.current = [];
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    };
  }, [user?.id]);

  // Persist once the correct account's library is in memory.
  useEffect(() => {
    if (!user || loadedFor.current !== user.id) return;
    try {
      window.localStorage.setItem(storageKey(user.id), JSON.stringify(state));
    } catch {
      /* storage can be unavailable in private mode */
    }
  }, [state, user]);

  /*
   * Real-time sync across this account's live tabs. The server pushes
   * `library:changed` after every write (see the library controller), so a
   * second window — or a phone that shares the account — refreshes itself
   * instead of waiting for a reload. Debounced because one bulk upload fires
   * the event once per chunk.
   */
  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) return;
    let timer = 0;
    let alive = true;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // A playlist import sends several writes. Wait for the complete copy.
        if (imports.current.size || likeWrites.current.length) return schedule();
        const version = likeVersion.current;
        void fetchLibrary()
          .then((server) => {
            if (alive && version !== likeVersion.current) return schedule();
            if (alive && server && !imports.current.size && loadedFor.current === userId) {
              setState(fromServer(server));
            }
          })
          .catch(() => undefined);
      }, 400);
    };
    const off = onCommunityEvent("library:changed", schedule);
    return () => {
      alive = false;
      off();
      window.clearTimeout(timer);
    };
  }, [user?.id]);

  /** A failed playlist edit must leave any intervening like moves intact. */
  const commit = useCallback(
    (updater: (previous: LibraryState) => LibraryState, save: () => Promise<unknown>) => {
      /* Nobody's library to change: a trial visitor is stopped here rather than
         at the API, so no write is staged and no 401 ever reaches the toast. */
      if (!user) return;
      const before = latest.current;
      setState((previous) => updater(previous));
      void save().catch((error: unknown) => {
        if (loadedFor.current !== user.id) return;
        setState(previous => ({ ...previous, playlists: before.playlists }));
        toast({
          title: userMessage(error, "Could not reach your account."),
          description: "The change was not saved.",
          variant: "error",
        });
      });
    },
    [toast, user]
  );

  const likedIds = useMemo(() => new Set(state.liked.map(song => song.id)), [state.liked]);
  const isLiked = useCallback((song: Song) => likedIds.has(song.id), [likedIds]);

  // Serialize likes and moves so a quick second drag cannot overtake the first.
  // On failure, replay only the remaining changes over the last saved order.
  const changeLikes = useCallback(async (change: LikeChange) => {
    if (!user || loadedFor.current !== user.id) return;
    const queue = likeWrites.current;
    likeVersion.current++;
    queue.push(change);
    setState(previous => ({ ...previous, liked: change.apply(previous.liked) }));
    if (queue.length > 1) return;
    let confirmed = latest.current.liked;
    while (queue.length && queue === likeWrites.current) {
      const current = queue[0];
      try {
        await current.save();
        confirmed = current.apply(confirmed);
        queue.shift();
      } catch (error) {
        if (queue !== likeWrites.current) return;
        queue.shift();
        const liked = queue.reduce((songs, next) => next.apply(songs), confirmed);
        setState(previous => ({ ...previous, liked }));
        toast({ title: userMessage(error, "Couldn’t save your liked songs."), description: "The change was not saved.", variant: "error" });
      }
    }
  }, [toast, user]);

  const moveLike = useCallback((move: LikeMove) => {
    const liked = latest.current.liked;
    if (moveLikedSong(liked, move) === liked) return;
    void changeLikes({
      apply: liked => moveLikedSong(liked, move),
      save: () => saveLikeMove(move),
    });
  }, [changeLikes]);

  const toggleLike = useCallback(
    (song: Song) => {
      if (!requireAuth("like")) return null;
      if (!user || loadedFor.current !== user.id) {
        toast({ title: "Your library is still loading. Try again in a moment." });
        return null;
      }
      const nowLiked = !isLiked(song);
      record(nowLiked ? "like" : "unlike", song);
      void changeLikes({
        apply: liked => {
          const rest = liked.filter(entry => entry.id !== song.id);
          return nowLiked ? [song, ...rest] : rest;
        },
        save: () => (nowLiked ? saveLikes([song]) : dropLike(song.id)),
      });
      if (nowLiked) success("Added to Liked songs", song.title);
      else toast({ title: "Removed from Liked songs", description: song.title });
      return nowLiked;
    },
    [changeLikes, isLiked, record, requireAuth, success, toast, user]
  );

  const createPlaylist = useCallback(
    (rawName: string): string | null => {
      if (!requireAuth("playlist")) return null;
      const name = rawName.trim().slice(0, MAX_NAME);
      if (!name) {
        setNameError("Give the playlist a name.");
        return null;
      }
      if (state.playlists.length >= MAX_PLAYLISTS) {
        setNameError("That is enough playlists for now.");
        return null;
      }
      if (state.playlists.some((playlist) => playlist.name.toLowerCase() === name.toLowerCase())) {
        setNameError("You already have a playlist with that name.");
        return null;
      }
      const playlist: Playlist = { id: newId(), name, songs: [], createdAt: Date.now() };
      commit(
        (previous) => ({ ...previous, playlists: [playlist, ...previous.playlists] }),
        () => createServerPlaylist(playlist.id, name)
      );
      setNameError(null);
      setNewName("");
      success("Playlist created", name);
      return playlist.id;
    },
    [commit, requireAuth, state.playlists, success]
  );

  const saveCataloguePlaylist = useCallback(async (source: PlaylistSummary | PlaylistDetail) => {
    if (!requireAuth("playlist") || !user || imports.current.has(source.id)) return;
    if (loadedFor.current !== user.id) {
      toast({ title: "Your library is still loading. Try again in a moment." });
      return;
    }
    const existing = latest.current.playlists;
    if (existing.some(item => catalogueSource(item.id) === source.id)) return;
    if (existing.length >= MAX_PLAYLISTS) {
      toast({ title: "Your library is full", description: "Remove a playlist before saving another.", variant: "error" });
      return;
    }
    const controller = new AbortController();
    imports.current.set(source.id, controller);
    setSavingPlaylistIds(new Set(imports.current.keys()));
    try {
      const { playlist, total } = await saveCatalogueCopy(source, existing.map(item => item.name), controller.signal);
      if (controller.signal.aborted) return;
      setState(previous => ({ ...previous, playlists: [playlist, ...previous.playlists.filter(p => p.id !== playlist.id)] }));
      const count = playlist.songs.length;
      success("Saved to Your playlists", count < total ? `${playlist.name} · ${count} of ${total} tracks available` : playlist.name);
    } catch (error) {
      if (!controller.signal.aborted) {
        toast({ title: "Couldn’t save playlist", description: userMessage(error, "Please try again."), variant: "error" });
      }
    } finally {
      if (imports.current.get(source.id) === controller) imports.current.delete(source.id);
      setSavingPlaylistIds(new Set(imports.current.keys()));
    }
  }, [requireAuth, user, success, toast]);

  const addToPlaylist = useCallback(
    (playlistId: string, song: Song) => {
      if (!requireAuth("playlist")) return;
      const target = state.playlists.find((playlist) => playlist.id === playlistId);
      if (!target) return;
      const already = target.songs.some((entry) => entry.id === song.id);
      if (already) {
        toast({ title: "Already in that playlist", description: song.title });
        return;
      }
      record("playlist_add", song);
      commit(
        (previous) => ({
          ...previous,
          playlists: previous.playlists.map((playlist) =>
            playlist.id === playlistId && !playlist.songs.some((entry) => entry.id === song.id)
              ? { ...playlist, songs: [...playlist.songs, song] }
              : playlist
          ),
        }),
        () => savePlaylistSongs(playlistId, [song])
      );
      success("Added to playlist", song.title);
    },
    [commit, record, requireAuth, state.playlists, success, toast]
  );

  const removeFromPlaylist = useCallback(
    (playlistId: string, songId: string) => {
      commit(
        (previous) => ({
          ...previous,
          playlists: previous.playlists.map((playlist) =>
            playlist.id === playlistId
              ? { ...playlist, songs: playlist.songs.filter((song) => song.id !== songId) }
              : playlist
          ),
        }),
        () => dropPlaylistSong(playlistId, songId)
      );
    },
    [commit]
  );

  const deletePlaylist = useCallback(
    (id: string) => {
      commit(
        (previous) => ({
          ...previous,
          playlists: previous.playlists.filter((playlist) => playlist.id !== id),
        }),
        () => deleteServerPlaylist(id)
      );
      toast({ title: catalogueSource(id) ? "Removed from Your playlists" : "Playlist deleted" });
    },
    [commit, toast]
  );

  const playLiked = useCallback(() => {
    if (!requireAuth("tab")) return;
    if (!state.liked.length) {
      toast({ title: "Nothing liked yet", description: "Tap the heart on any song." });
      return;
    }
    startQueue(state.liked, "Liked songs", 0);
  }, [requireAuth, state.liked, startQueue, toast]);

  const playPlaylist = useCallback(
    (id: string) => {
      if (!requireAuth("tab")) return;
      const playlist = state.playlists.find((entry) => entry.id === id);
      if (!playlist?.songs.length) {
        toast({ title: "This playlist is empty", description: "Add a song with the + button." });
        return;
      }
      startQueue(playlist.songs, playlist.name, 0, { playlist: libraryPlaylist(playlist) });
    },
    [requireAuth, state.playlists, startQueue, toast]
  );

  const openPicker = useCallback(
    (song: Song) => {
      if (!requireAuth("playlist")) return;
      setPickerSong(song);
      setNameError(null);
      setNewName("");
    },
    [requireAuth]
  );

  const closePicker = useCallback(() => setPickerSong(null), []);

  const submitPlaylist = (event: FormEvent) => {
    event.preventDefault();
    if (!pickerSong) return;
    const name = newName.trim().slice(0, MAX_NAME);
    if (!name) {
      setNameError("Give the playlist a name.");
      return;
    }
    if (state.playlists.some((playlist) => playlist.name.toLowerCase() === name.toLowerCase())) {
      setNameError("You already have a playlist with that name.");
      return;
    }
    if (state.playlists.length >= MAX_PLAYLISTS) {
      setNameError("That is enough playlists for now.");
      return;
    }

    // Create the playlist and drop the song in with one state change.
    const playlist: Playlist = {
      id: newId(),
      name,
      songs: [pickerSong],
      createdAt: Date.now(),
    };
    commit(
      (previous) => ({ ...previous, playlists: [playlist, ...previous.playlists] }),
      async () => {
        await createServerPlaylist(playlist.id, name);
        await savePlaylistSongs(playlist.id, [pickerSong]);
      }
    );
    success("Playlist created", `${name} · ${pickerSong.title}`);
    setNewName("");
    setNameError(null);
    setPickerSong(null);
  };

  return (
    <LibraryContext.Provider
      value={{
        liked: state.liked,
        playlists: state.playlists,
        isLiked,
        toggleLike,
        moveLike,
        createPlaylist,
        saveCataloguePlaylist,
        savingPlaylistIds,
        addToPlaylist,
        removeFromPlaylist,
        deletePlaylist,
        playLiked,
        playPlaylist,
        openPicker,
        closePicker,
      }}
    >
      {children}

      {pickerSong && <Modal open onClose={closePicker} title="Add to playlist" size="sm">
        <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-secondary p-3">
          <PlaylistCover images={pickerSong.image ? [pickerSong.image] : []} sizes="48px" className="size-12 rounded-lg" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{pickerSong.title}</p>
            <p className="truncate text-xs text-muted">{pickerSong.artist}</p>
          </div>
        </div>
        <div className="my-3 grid max-h-[32dvh] gap-1 overflow-y-auto">
          {state.playlists.map(playlist => {
            const has = playlist.songs.some(song => song.id === pickerSong.id);
            return <button key={playlist.id} type="button" disabled={has}
              onClick={() => { addToPlaylist(playlist.id, pickerSong); setPickerSong(null); }}
              className={cn("flex w-full items-center gap-3 rounded-xl p-2 text-start focus-visible:outline-2 focus-visible:outline-brand", has ? "text-muted" : "hover:bg-surface-secondary")}>
              <PlaylistCover images={playlistImages(playlist.songs)} sizes="40px" className="size-10 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{playlist.name}</span>
                <span className="block text-xs text-muted">{playlist.songs.length} {playlist.songs.length === 1 ? "track" : "tracks"}</span>
              </span>
              {has ? <span className="text-xs text-brand">Added</span> : <Icon name="plus" className="size-4 text-muted" />}
            </button>;
          })}
          {!state.playlists.length && <p className="py-2 text-sm text-muted">Create your first playlist with this song.</p>}
        </div>
        <form onSubmit={submitPlaylist} className="border-t border-separator pt-3">
          <label htmlFor="picker-playlist-name" className="text-sm font-semibold">New playlist name</label>
          <div className="mt-2 flex gap-2">
            <input id="picker-playlist-name" value={newName} maxLength={MAX_NAME} placeholder="Late-night drive"
              onChange={event => { setNewName(event.target.value); setNameError(null); }}
              className="min-w-0 flex-1 rounded-xl border border-separator bg-surface-secondary px-3 text-base focus-visible:outline-2 focus-visible:outline-brand" />
            <Button type="submit" disabled={!newName.trim()}>Create</Button>
          </div>
          {nameError && <p role="alert" className="mt-1 text-xs text-danger">{nameError}</p>}
        </form>
      </Modal>}
    </LibraryContext.Provider>
  );
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error("useLibrary must be used inside LibraryProvider");
  return context;
}
