"use client";

import { useState } from "react";
import { Download, FolderOpen, Music2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { audioChoices, audioExtension, downloadName } from "@/lib/music-folder";
import type { Song } from "@/lib/saavn";

export interface DownloadOptions {
  folder: boolean;
  change?: boolean;
  name?: string;
  url?: string;
}

interface Props {
  songs: Song[];
  folderName: string;
  canPick: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (options: DownloadOptions) => void;
}

export function DownloadDialog({ songs, folderName, canPick, busy, onClose, onConfirm }: Props) {
  const single = songs.length === 1;
  const song = songs[0];
  const choices = single ? audioChoices(song) : [];
  const [name, setName] = useState(() => downloadName(song));
  const [url, setUrl] = useState(choices[0]?.url);
  const disabled = busy || (single && !name.trim());
  const confirm = (folder: boolean, change = false) => onConfirm({ folder, change, ...(single && { name, url }) });

  return (
    <Modal open onClose={onClose} size="sm" title={single ? "Download song" : `Download ${songs.length} songs`}
      description={single ? song.title + " · " + song.artist : "Each song will be saved as a separate audio file."}>
      <div className="grid gap-4">
        {single && (
          <label className="grid gap-1.5 text-xs font-semibold">
            File name
            <span className="flex items-center gap-2 rounded-xl bg-surface-secondary px-3 py-3 focus-within:ring-2 focus-within:ring-accent">
              <Music2 aria-hidden size={16} className="shrink-0 text-muted" />
              <input className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none!" maxLength={180}
                value={name} onChange={event => setName(event.target.value)} aria-label="File name" />
              <span className="text-muted">.{audioExtension(url ?? "")}</span>
            </span>
          </label>
        )}
        {choices.length > 1 && (
          <label className="grid gap-1.5 text-xs font-semibold">
            Audio quality
            <select aria-label="Audio quality" value={url} onChange={event => setUrl(event.target.value)}
              className="w-full rounded-xl bg-surface-secondary px-3 py-3 text-sm font-medium text-foreground">
              {choices.map(choice => <option key={choice.url} value={choice.url}>{choice.label}</option>)}
            </select>
          </label>
        )}
        {canPick ? (
          <>
            <div className="rounded-xl border border-separator p-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FolderOpen aria-hidden size={18} className="shrink-0 text-brand" />
                <span className="min-w-0 flex-1 truncate">{folderName || "Music folder"}</span>
                {folderName && <button type="button" disabled={disabled} onClick={() => confirm(true, true)}
                  className="text-xs font-semibold text-brand">Save elsewhere</button>}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                Downloads will play new and existing songs from this folder, even offline. Existing files stay intact.
              </p>
            </div>
            <Button disabled={disabled} onClick={() => confirm(true)} loading={busy}>
              <Download aria-hidden size={16} />{folderName ? "Download to folder" : "Choose folder & download"}
            </Button>
            <button type="button" className="text-xs font-medium text-muted hover:text-foreground" disabled={disabled}
              onClick={() => confirm(false)}>Use browser download only</button>
          </>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-muted">
              Your browser chooses where to save files. To play them offline here, open Downloads and choose Add songs.
            </p>
            <Button disabled={disabled} onClick={() => confirm(false)} loading={busy}>
              <Download aria-hidden size={16} />Download to device
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
