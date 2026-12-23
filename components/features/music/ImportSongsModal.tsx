"use client";

import { useRef } from "react";
import { FolderOpen, Music2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useOffline } from "@/components/providers/OfflineProvider";
import { IMPORT_LIMITS } from "@/lib/offline";
import { formatBytes } from "@/lib/format";

export function ImportSongsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { canPickFolder, folderName, forgetFolder, importFolder, importFiles, importing, scanning, saving } = useOffline();
  const files = useRef<HTMLInputElement>(null);
  const directory = useRef<HTMLInputElement>(null);
  const busy = !!importing || scanning || !!saving;

  function add(input: HTMLInputElement) {
    if (input.files?.length) void importFiles(input.files);
    input.value = "";
  }

  return (
    <Modal open={open} onClose={onClose} title="Add songs to Downloads" size="sm"
      description="Choose music from this device for offline playback."
      footer={<Button variant="ghost" onClick={onClose}>Done</Button>}>
      <div className="grid gap-4 text-xs text-muted">
        {folderName && (
          <div className="flex items-center gap-2 rounded-xl bg-surface-secondary p-3">
            <FolderOpen aria-hidden size={18} className="shrink-0 text-brand" />
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{folderName}</span>
            <button type="button" className="font-semibold hover:text-foreground" disabled={busy}
              onClick={() => void forgetFolder()}>Disconnect</button>
          </div>
        )}
        <div className="grid gap-2">
          <Button disabled={busy} onClick={() => canPickFolder ? void importFolder() : directory.current?.click()}>
            <FolderOpen size={17} aria-hidden />{folderName ? "Change folder" : "Choose a folder"}
          </Button>
          <p className="leading-relaxed">{canPickFolder
            ? "Downloads checks this folder for new music. Changing or disconnecting it leaves your files intact."
            : "This browser can import a folder once. Select it again to add new songs."}</p>
        </div>
        <div className="grid gap-2">
          <Button variant="outline" disabled={busy} onClick={() => files.current?.click()}>
            <Music2 size={17} aria-hidden />Choose files
          </Button>
          <p className="leading-relaxed">Manual imports stay in this browser. Select up to {IMPORT_LIMITS.maxFiles} files,
            each up to {formatBytes(IMPORT_LIMITS.maxBytes)}.</p>
        </div>
        <input ref={files} type="file" multiple accept="audio/*,.mp4,.m4a,.opus,.flac,.webm" className="hidden"
          onChange={event => add(event.currentTarget)} />
        <input ref={directory} type="file" multiple className="hidden" {...{ webkitdirectory: "" }}
          onChange={event => add(event.currentTarget)} />
        {(scanning || importing) && <p role="status">{importing
          ? `Adding ${importing.done} of ${importing.total}…` : "Finding songs in your folder…"}</p>}
      </div>
    </Modal>
  );
}
