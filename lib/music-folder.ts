import {
  deriveName, extensionFor, isAudioFileName, localIdFor, readDuration,
  type FolderTrack, type MusicDirectory, type MusicFolder, type OfflineTrack,
} from "./offline";
import type { Song } from "./saavn";

export function downloadName(song: Song, requested?: string): string {
  const name = requested ?? [song.artist, song.title].filter(Boolean).join(" - ");
  const clean = Array.from(name).filter(char => char.charCodeAt(0) >= 32).join("")
    .replace(/[\\/:*?"<>|]/g, "").trim().replace(/[. ]+$/, "");
  const stem = isAudioFileName(clean) ? clean.replace(/\.[^.]+$/, "") : clean;
  // Keep the filename within common filesystem limits, including multi-byte names.
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const char of stem) {
    bytes += encoder.encode(char).length;
    if (bytes > 220) break;
    result += char;
  }
  return result.trim() || "Song";
}

export function audioExtension(url: string, mime = "") {
  const path = url.split(/[?#]/)[0];
  if (mime.startsWith("audio/") || mime === "video/mp4") return extensionFor(mime, "");
  if (!isAudioFileName(path)) return "m4a";
  return extensionFor("", path).toLowerCase().replace(/^mp4$/, "m4a");
}

export function audioChoices(song: Song) {
  const urls = [...new Set([song.streamUrl, ...(song.streamAlternates ?? [])])];
  return urls.filter(url => /^https?:\/\//i.test(url)).map((url, index) => {
    const rate = url.split(/[?#]/)[0].match(/[_/-](12|48|64|96|128|160|192|256|320)(?:kbps)?\./i)?.[1];
    const label = rate ? `${rate} kbps` : index ? `Version ${index + 1}` : "Original";
    return { url, label: `${label} · ${audioExtension(url).toUpperCase()}` };
  });
}

// Preserve existing files, including a different recording with the same title.
export async function writeSong(directory: MusicDirectory, stem: string, ext: string, audio: Blob) {
  for (let n = 1; n <= 1000; n++) {
    const name = `${stem}${n === 1 ? "" : " (" + n + ")"}.${ext}`;
    try {
      await directory.getFileHandle(name);
      continue;
    } catch (e) {
      if (e instanceof DOMException && e.name === "TypeMismatchError") continue;
      if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e;
    }
    const handle = await directory.getFileHandle(name, { create: true });
    if ((await handle.getFile()).size) continue;
    const writer = await handle.createWritable();
    try {
      await writer.write(audio);
      await writer.close();
    } catch (e) {
      await writer.abort().catch(() => undefined);
      throw e;
    }
    return { handle, file: await handle.getFile() };
  }
  throw new Error("Choose a different file name.");
}

export function downloadedTrack(song: Song, file: File): FolderTrack {
  const { id, title, artist, album, image, imageLarge, duration } = song;
  return { id, title, artist, album, image, imageLarge, duration, kind: "download",
    path: file.name, fileName: file.name, bytes: file.size, mime: file.type,
    addedAt: Date.now(), modified: file.lastModified };
}

export async function fileTrack(file: File, path = file.name): Promise<FolderTrack> {
  return {
    id: await localIdFor(file, path), kind: "local", ...deriveName(file), album: "",
    image: "", imageLarge: "", duration: await readDuration(file), bytes: file.size,
    mime: file.type, fileName: file.name, path, addedAt: file.lastModified, modified: file.lastModified,
  };
}

export interface FolderIndex {
  tracks: FolderTrack[];
  files: Map<string, FileSystemFileHandle>;
  skipped: number;
}

// Keep only handles in memory. Reopen a File on each play so edits are visible.
export async function scanMusicFolder(folder: MusicFolder, signal: AbortSignal): Promise<FolderIndex> {
  const old = new Map(folder.tracks.map(track => [track.path, track]));
  const files = new Map<string, FileSystemFileHandle>();
  const tracks: FolderTrack[] = [];
  let skipped = 0;
  const pending: Promise<void>[] = [];
  async function index(handle: FileSystemFileHandle, path: string) {
    try {
      const file = await handle.getFile();
      if (!file.size) return;
      const cached = old.get(path);
      const track = cached && cached.bytes === file.size && cached.modified === file.lastModified
        ? cached : await fileTrack(file, path);
      if (!track.duration && track.kind === "local") { skipped++; return; }
      files.set(track.id, handle);
      tracks.push(track);
    } catch { skipped++; }
  }
  async function walk(dir: MusicDirectory, prefix: string, depth: number) {
    for await (const entry of dir.values()) {
      signal.throwIfAborted();
      const path = prefix + entry.name;
      if (entry.kind === "directory") {
        if (depth < 4) {
          try { await walk(entry, path + "/", depth + 1); }
          catch { signal.throwIfAborted(); skipped++; }
        }
      } else if (isAudioFileName(entry.name)) {
        pending.push(index(entry, path));
        if (pending.length === 6) await Promise.all(pending.splice(0));
      }
    }
  }
  await walk(folder.handle, "", 0);
  await Promise.all(pending);
  signal.throwIfAborted();
  tracks.sort((a,b) => b.addedAt - a.addedAt || a.path.localeCompare(b.path));
  return { tracks, files, skipped };
}

export function mergeDownloads(folder: FolderTrack[], saved: OfflineTrack[]) {
  const ids = new Set(folder.map(track => track.id));
  const names = new Set(folder.map(track => track.fileName + ":" + track.bytes));
  return [...folder, ...saved.filter(track => !ids.has(track.id) && !names.has(track.fileName + ":" + track.bytes))]
    .sort((a,b) => b.addedAt - a.addedAt);
}
