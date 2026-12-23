"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pickerWindow, readFolder, rememberFolder, type FolderTrack, type MusicFolder } from "@/lib/offline";
import { scanMusicFolder } from "@/lib/music-folder";
import { useToast } from "./ToastProvider";

export function useMusicFolder() {
  const { error, toast } = useToast();
  const selected = useRef<MusicFolder | null>(null);
  const files = useRef(new Map<string, FileSystemFileHandle>());
  const scan = useRef<AbortController | null>(null);
  const [tracks, setTracks] = useState<FolderTrack[]>([]);
  const [name, setName] = useState("");
  const [scanning, setScanning] = useState(false);
  const [needsAccess, setNeedsAccess] = useState(false);
  const [canPick, setCanPick] = useState(false);
  const [ready, setReady] = useState(false);

  const persist = useCallback(async (folder: MusicFolder | null) => {
    try { await rememberFolder(folder); }
    catch { toast({ title: "Folder settings couldn’t be saved", description: "Choose the folder again next time." }); }
  }, [toast]);

  const select = useCallback((folder: MusicFolder | null) => {
    scan.current?.abort();
    scan.current = null;
    selected.current = folder;
    files.current = new Map();
    setTracks([]);
    setScanning(false);
    setNeedsAccess(false);
    setName(folder?.handle.name ?? "");
  }, []);

  const refresh = useCallback(async (interactive = false) => {
    const folder = selected.current;
    if (!folder || scan.current) return;
    const controller = new AbortController();
    scan.current = controller;
    setScanning(true);
    try {
      const access = interactive
        ? await folder.handle.requestPermission({ mode: "read" })
        : await folder.handle.queryPermission({ mode: "read" });
      if (controller.signal.aborted) return;
      if (access !== "granted") {
        files.current.clear();
        setTracks([]);
        setNeedsAccess(true);
        if (interactive) error("Allow folder access to play these songs.");
        return;
      }
      setNeedsAccess(false);
      const index = await scanMusicFolder(folder, controller.signal);
      if (controller.signal.aborted) return;
      files.current = index.files;
      const changed = index.tracks.length !== folder.tracks.length || index.tracks.some((t, i) => t !== folder.tracks[i]);
      if (changed) {
        folder.tracks = index.tracks;
        await persist(folder);
      }
      if (controller.signal.aborted) return;
      setTracks(folder.tracks);
      if (interactive && index.skipped) toast({ title: "Some files couldn’t be read", description: `${index.skipped} skipped` });
    } catch {
      if (controller.signal.aborted) return;
      files.current.clear();
      setTracks([]);
      setNeedsAccess(true);
      if (interactive) error("Can’t read this folder", "Try reconnecting it or choose a different folder.");
    } finally {
      if (scan.current === controller) { scan.current = null; setScanning(false); }
    }
  }, [error, persist, toast]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const supported = typeof pickerWindow().showDirectoryPicker === "function";
      setCanPick(supported);
      if (!supported) return;
      const remembered = await readFolder().catch(() => undefined);
      if (!mounted || !remembered || selected.current) return;
      select(remembered);
      await refresh();
    })().finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; scan.current?.abort(); scan.current = null; };
  }, [refresh, select]);

  // Ask for permission on the button press, before a network request uses up
  // the browser's transient user activation. Background scans never prompt.
  const connect = useCallback(async (write: boolean, change = false) => {
    const picker = pickerWindow();
    if (!picker.showDirectoryPicker) return null;
    const current = selected.current;
    const mode = write ? "readwrite" : "read";
    try {
      if (current && !change) {
        if (await current.handle.requestPermission({ mode }) !== "granted") {
          error("Folder access wasn’t granted", "Allow access or choose a different folder.");
          return null;
        }
        setNeedsAccess(false);
        return current.handle;
      }
      const handle = await picker.showDirectoryPicker({ id: "zyrava-songs", mode, startIn: current?.handle ?? "music" });
      const same = current && await current.handle.isSameEntry(handle).catch(() => false);
      const folder = { handle, tracks: same ? current.tracks : [] };
      select(folder);
      await persist(folder);
      return handle;
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        error("Couldn’t open that folder", "Choose a music folder you have permission to use.");
      }
      return null;
    }
  }, [error, persist, select]);

  const pickFolder = useCallback(async () => {
    if (await connect(false, true)) await refresh();
  }, [connect, refresh]);

  const forget = useCallback(async () => {
    select(null);
    await persist(null);
  }, [select, persist]);

  const addDownload = useCallback(async (track: FolderTrack, file: FileSystemFileHandle) => {
    const folder = selected.current;
    if (!folder) return;
    // A replacement download can have another name. Let the scan rediscover
    // the older file as an ordinary local song, with its own playback id.
    folder.tracks = [track, ...folder.tracks.filter(t => t.id !== track.id && t.path !== track.path)];
    files.current.set(track.id, file);
    setTracks(folder.tracks);
    await persist(folder);
  }, [persist]);

  const getFile = useCallback((id: string) => files.current.get(id)?.getFile(), []);

  return { ready, name, canPick, scanning, tracks, needsAccess, connect, refresh, forget, pickFolder, addDownload, getFile };
}
