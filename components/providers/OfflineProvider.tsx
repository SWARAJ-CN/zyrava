"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useToast } from "@/components/providers/ToastProvider";
import { useTaste } from "@/components/providers/TasteProvider";
import { useDeferAppUpdate } from "@/components/providers/PwaProvider";
import {
  IMPORT_LIMITS,
  deleteTrack,
  deriveName,
  getBlob,
  hasTrack,
  isAudioFileName,
  listTracks,
  localIdFor,
  pickerWindow,
  putTrack,
  readDuration,
  roomFor,
  type OfflineTrack,
  type MusicDirectory,
} from "@/lib/offline";
import { audioExtension, downloadName, downloadedTrack, mergeDownloads, writeSong } from "@/lib/music-folder";
import { DownloadDialog, type DownloadOptions } from "@/components/features/music/DownloadDialog";
import { useMusicFolder } from "./useMusicFolder";
import type { Song } from "@/lib/saavn";

interface SaveProgress {
  loaded: number;
  total: number;
}

interface ImportProgress {
  done: number;
  total: number;
}

interface OfflineValue {
  downloads: OfflineTrack[];
  folderName: string;
  scanning: boolean;
  needsAccess: boolean;
  refreshFolder: (interactive?: boolean) => Promise<void>;
  forgetFolder: () => Promise<void>;
  ready: boolean;
  /** Whether this browser can hand back a whole folder. */
  canPickFolder: boolean;
  savedIds: Set<string>;
  playableIds: Set<string>;
  progress: Record<string, SaveProgress>;
  /** How far through a bulk save we are, beyond the one song in `progress`. */
  saving: ImportProgress | null;
  importing: ImportProgress | null;
  save: (song: Song) => void;
  saveAll: (songs: Song[]) => void;
  removeSaved: (id: string) => Promise<void>;
  /** Writes a copy the user can keep outside the app. */
  exportCopy: (id: string) => Promise<void>;
  importFolder: () => Promise<void>;
  importFiles: (files: FileList) => Promise<void>;
  /** Object URL for device-local audio, or null when the copy is gone. */
  openPlaybackUrl: (id: string) => Promise<string | null>;
}

const OfflineContext = createContext<OfflineValue | null>(null);

const NOT_SAVABLE = "This song can't be saved on this device.";
const NO_ROOM = "There isn't enough room left on this device.";

/** A link click is the export path every browser has. */
function saveViaAnchor(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoking on the same tick can cancel the hand-off, so give it a moment.
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Saved copies and imported files, held on this device. */
export function OfflineProvider({ children }: { children: ReactNode }) {
  const { toast, success, error } = useToast();

  const folder = useMusicFolder();
  const [saved, setSaved] = useState<OfflineTrack[]>([]);
  const [request, setRequest] = useState<Song[] | null>(null);
  const [locals, setLocals] = useState<OfflineTrack[]>([]);
  const [loaded, setLoaded] = useState(false);
  const ready = loaded && folder.ready;
  const downloads = useMemo(() => mergeDownloads(folder.tracks, [...saved, ...locals]), [folder.tracks, saved, locals]);
  const [progress, setProgress] = useState<Record<string, SaveProgress>>({});
  const [saving, setSaving] = useState<ImportProgress | null>(null);
  const [importing, setImporting] = useState<ImportProgress | null>(null);
  useDeferAppUpdate(!!saving || !!importing || Object.keys(progress).length > 0);

  const writing = useRef(false);
  /** One `<audio>` means one live object URL is all there is to track. */
  const playback = useRef({ request: 0, url: "" });

  useEffect(() => {
    const slot = playback.current;
    let alive = true;
    void (async () => {
      try {
        const [saved, own] = await Promise.all([listTracks("download"), listTracks("local")]);
        if (!alive) return;
        setSaved(saved);
        setLocals(own);
      } catch { /* A chosen folder can still be used for this session. */ }
      if (alive) setLoaded(true);
      // An app that plays back saved audio should not be the first thing evicted.
      if (navigator.storage?.persist) void navigator.storage.persist().catch(() => undefined);
    })();
    return () => {
      alive = false;
      slot.request++;
      if (slot.url) URL.revokeObjectURL(slot.url);
      slot.url = "";
    };
  }, []);

  // Earlier in-browser saves can still be downloaded as real files.
  const savedIds = useMemo(() => new Set(folder.tracks.map(track => track.id)), [folder.tracks]);
  const playableIds = useMemo(() => new Set(downloads.map(track => track.id)), [downloads]);

  const markProgress = useCallback((id: string, value: SaveProgress | null) => {
    setProgress((previous) => {
      if (!value) {
        if (!(id in previous)) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      }
      return { ...previous, [id]: value };
    });
  }, []);

  /** Reads the whole body through a reader so a row can show how far it got. */
  const readBody = useCallback(
    async (response: Response, id: string): Promise<Blob> => {
      const total = Number(response.headers.get("content-length")) || 0;
      if (!response.body) return response.blob();

      // Aborting the request errors the body stream, so the read below rejects.
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0;
      let painted = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        const now = Date.now();
        if (now - painted > 150) {
          painted = now;
          markProgress(id, { loaded, total });
        }
      }
      const mime = response.headers.get("content-type")?.split(";")[0] || "";
      return new Blob(chunks, { type: mime });
    },
    [markProgress]
  );

  const { record } = useTaste();

  const save = useCallback((song: Song) => {
    if (writing.current) return;
    if (!song.streamUrl || song.offline) {
      toast({ title: "This song is already on your device." });
      return;
    }
    setRequest([song]);
  }, [toast]);

  const saveAll = useCallback((songs: Song[]) => {
    if (writing.current) return;
    const pending = songs.filter(song => song.streamUrl && !song.offline && !savedIds.has(song.id));
    if (!pending.length) {
      toast({ title: "Already on this device", description: "Every song here is saved." });
      return;
    }
    setRequest(pending);
  }, [savedIds, toast]);

  async function saveOne(song: Song, directory: MusicDirectory | null, options: DownloadOptions) {
    const source = options.url ?? song.streamUrl;
    markProgress(song.id, { loaded: 0, total: 0 });
    try {
      const response = await fetch(source, { cache: "no-store", signal: AbortSignal.timeout(120000) });
      const mime = response.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
      if (!response.ok || (mime && !mime.startsWith("audio/") && mime !== "application/octet-stream" && mime !== "video/mp4")) {
        throw new Error(NOT_SAVABLE);
      }
      const blob = await readBody(response, song.id);
      if (!blob.size) throw new Error(NOT_SAVABLE);
      const ext = audioExtension(source, mime);
      const stem = downloadName(song, options.name);
      let name = stem + "." + ext;
      if (directory) {
        const { handle, file } = await writeSong(directory, stem, ext, blob);
        name = file.name;
        await folder.addDownload(downloadedTrack(song, file), handle);
      } else {
        saveViaAnchor(blob, name);
      }
      record("save", song, { pct: 1 });
      return name;
    } finally {
      markProgress(song.id, null);
    }
  }

  async function download(options: DownloadOptions) {
    if (!request || writing.current || folder.scanning) return;
    writing.current = true;
    const total = request.length;
    setSaving({ done: 0, total });
    try {
      // The directory picker must run on the confirmation click, before fetching.
      const directory = options.folder ? await folder.connect(true, options.change) : null;
      if (options.folder && !directory) return;
      setRequest(null);
      let completed = 0;
      let lastFile = "";
      for (const [index, song] of request.entries()) {
        try {
          lastFile = await saveOne(song, directory, options);
          completed++;
        } catch (e) {
          if (e instanceof DOMException && ["NotAllowedError", "QuotaExceededError", "NotFoundError"].includes(e.name)) break;
        }
        setSaving({ done: index + 1, total });
      }
      if (directory) await folder.refresh();
      if (!completed) {
        error("Download failed", "Check the audio source, folder access and free space, then try again.");
      } else {
        const summary = total === 1 ? lastFile : `${completed} of ${total} songs`;
        if (directory) success(`Saved to ${directory.name}`, summary);
        else toast({ title: "Browser download started", description: "Use Add songs in Downloads to play the files here." });
      }
    } finally {
      setSaving(null);
      writing.current = false;
    }
  }

  // Only manually imported and legacy browser copies are removable here.
  // A linked folder is always managed by the device's file manager.
  const removeSaved = useCallback(async (id: string) => {
    await deleteTrack(id);
    setSaved(items => items.filter(track => track.id !== id));
    setLocals(items => items.filter(track => track.id !== id));
  }, []);

  const { getFile } = folder;
  const audioFor = useCallback(async (id: string) => {
    try { return await (getFile(id) ?? getBlob(id)); }
    catch { return undefined; }
  }, [getFile]);

  const exportCopy = useCallback(async (id: string) => {
    const track = downloads.find(entry => entry.id === id);
    if (!track) return;
    const name = track.fileName;
    const picker = pickerWindow();
    try {
      const destination = await picker.showSaveFilePicker?.({ suggestedName: name });
      const blob = await audioFor(id);
      if (!blob) return error("This audio file is unavailable. Reconnect your music folder.");
      if (!destination) return saveViaAnchor(blob, name);
      const writable = await destination.createWritable();
      await writable.write(blob);
      await writable.close();
      success("Copy saved", name);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) error("Couldn’t save the copy", name);
    }
  }, [audioFor, downloads, error, success]);

  const addFiles = useCallback(
    async (files: File[]) => {
      const capped = files
        .filter((file) => isAudioFileName(file.name) && file.size <= IMPORT_LIMITS.maxBytes)
        .slice(0, IMPORT_LIMITS.maxFiles);
      if (!capped.length) {
        toast({
          title: "No songs found there",
          description: "Pick a folder that holds audio files.",
        });
        return;
      }

      setImporting({ done: 0, total: capped.length });
      let added = 0;
      let already = 0;
      let failed = 0;
      for (let i = 0; i < capped.length; i += 1) {
        const file = capped[i];
        setImporting({ done: i, total: capped.length });
        try {
          const id = await localIdFor(file);
          if (await hasTrack(id)) {
            already += 1;
            continue;
          }
          if (!(await roomFor(file.size))) {
            error(NO_ROOM, `${added} of ${capped.length} were added`);
            break;
          }
          const { title, artist } = deriveName(file);
          const track: OfflineTrack = {
            id,
            kind: "local",
            title,
            artist,
            album: "",
            image: "",
            imageLarge: "",
            duration: await readDuration(file),
            bytes: file.size,
            mime: file.type || "audio/mp4",
            fileName: file.name,
            addedAt: Date.now(),
          };
          // Explicit, one-time file imports are available without folder permissions.
          await putTrack(track, file);
          added += 1;
        } catch {
          failed += 1;
        }
      }
      setImporting(null);
      setLocals(await listTracks("local"));

      const notes = [already ? `${already} already added` : "", failed ? `${failed} unreadable` : ""]
        .filter(Boolean)
        .join(" · ");
      if (added) {
        success("Added your songs", `${added} ${added === 1 ? "song" : "songs"}${notes ? ` · ${notes}` : ""}`);
      } else if (already) {
        toast({ title: "Nothing new to add", description: `${already} already imported.` });
      } else {
        error("Those files couldn't be read", notes || undefined);
      }
    },
    [error, success, toast]
  );

  const importFiles = useCallback(
    async (list: FileList) => {
      await addFiles(Array.from(list));
    },
    [addFiles]
  );

  const openPlaybackUrl = useCallback(async (id: string) => {
    const slot = playback.current;
    const requestId = ++slot.request;
    const blob = await audioFor(id);
    // A delayed file read must never revoke the URL of a newer song.
    if (!blob || requestId !== slot.request) return null;
    const url = URL.createObjectURL(blob);
    if (slot.url) URL.revokeObjectURL(slot.url);
    slot.url = url;
    return url;
  }, [audioFor]);

  const { name: folderName, canPick: canPickFolder, scanning, needsAccess,
    refresh: refreshFolder, forget: forgetFolder, pickFolder: importFolder } = folder;
  const value = useMemo<OfflineValue>(
    () => ({
      downloads, ready, canPickFolder, folderName, scanning, needsAccess, refreshFolder, forgetFolder,
      savedIds, playableIds, progress, saving, importing, save, saveAll, removeSaved, exportCopy,
      importFolder, importFiles, openPlaybackUrl,
    }),
    [
      downloads, ready, canPickFolder, folderName, scanning, needsAccess, refreshFolder, forgetFolder,
      savedIds, playableIds, progress, saving, importing, save, saveAll, removeSaved, exportCopy,
      importFolder, importFiles, openPlaybackUrl,
    ]
  );

  return (
    <OfflineContext.Provider value={value}>
      {children}
      {request && <DownloadDialog songs={request} folderName={folderName} canPick={canPickFolder}
        busy={!!saving || scanning} onClose={() => setRequest(null)} onConfirm={download} />}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineValue {
  const context = useContext(OfflineContext);
  if (!context) throw new Error("useOffline must be used within OfflineProvider");
  return context;
}
