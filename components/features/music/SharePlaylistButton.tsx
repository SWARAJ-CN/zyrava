"use client";

import Image from "next/image";
import { useEffect, useState, type MouseEvent } from "react";
import { Copy, Download, LoaderCircle, Share2 } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { catalogueSource, libraryShareId } from "@/lib/library";
import { createPlaylistCard } from "@/lib/playlist-card";
import { playlistShareData, type ShareablePlaylist } from "@/lib/playlist-share";
import { playlistImages } from "./PlaylistCover";

type Preview = { url: string; image?: string; data: ShareData };

export function SharePlaylistButton({ playlist, compact = false }: { playlist: ShareablePlaylist; compact?: boolean }) {
  const { success, error } = useToast();
  const [sharing, setSharing] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const title = "name" in playlist ? playlist.name : playlist.title;

  useEffect(() => () => {
    if (preview?.image) URL.revokeObjectURL(preview.image);
  }, [preview]);

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      success("Playlist link copied", title);
    } catch {
      window.prompt("Copy this playlist link", url);
    }
  }

  async function openShareSheet(data: ShareData) {
    try {
      await navigator.share(data);
      return true;
    } catch (cause) {
      return cause instanceof Error && cause.name === "AbortError";
    }
  }

  async function share(event: MouseEvent<HTMLButtonElement>) {
    if (sharing) return;
    const button = event.currentTarget;
    setSharing(true);
    try {
      const inLibrary = "name" in playlist;
      // Device-only tracks cannot be opened by the recipient.
      const songs = inLibrary && !catalogueSource(playlist.id)
        ? playlist.songs.filter(song => song.streamUrl && !song.id.startsWith("local:"))
        : playlist.songs;
      const count = inLibrary ? songs?.length ?? 0 : playlist.songCount;
      const covers = inLibrary || playlist.id.startsWith("shared-")
        ? playlistImages(songs ?? []) : [playlist.image];
      const [id, file] = await Promise.all([
        inLibrary ? libraryShareId(playlist.id) : playlist.id,
        createPlaylistCard(title, count, covers, inLibrary ? undefined : playlist.imageFallback).catch(() => undefined),
      ]);
      if (!button.isConnected) return;
      const data = playlistShareData(id, title, file);
      const withImage = file && navigator.canShare?.(data);
      if (withImage && await openShareSheet(data)) return;
      if (!button.isConnected) return;

      // Some browsers require a fresh tap after loading artwork. Keep the
      // prepared file available for that tap and for desktop downloads.
      setPreview({
        url: data.url, image: file && URL.createObjectURL(file),
        data: withImage ? data : playlistShareData(id, title),
      });
    } catch {
      error("Couldn’t share this playlist", "Check that it has online tracks and try again.");
    } finally {
      setSharing(false);
    }
  }

  return <>
    <button type="button" onClick={share} disabled={sharing} aria-busy={sharing}
      aria-label={`Share playlist ${title}`} title="Share playlist"
      className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-surface-tertiary hover:text-foreground focus-visible:outline-offset-[-2px]",
        compact ? "text-muted" : "bg-surface-secondary text-foreground")}>
      {sharing ? <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> : <Share2 aria-hidden className="size-4" />}
    </button>
    {preview && <Modal open onClose={() => setPreview(null)} title="Share playlist" size="sm">
      <div className="grid min-w-0 gap-3">
        {preview.image && <Image unoptimized src={preview.image} width={1080} height={1350} alt={title}
          className="mx-auto max-h-[45dvh] w-auto max-w-full rounded-2xl" />}
        <p className="select-all wrap-anywhere text-sm text-muted">{preview.url}</p>
        {typeof navigator.share === "function" && <Button onClick={async () => {
          if (await openShareSheet(preview.data)) setPreview(null);
          else error("Couldn’t open sharing", "Copy the link below to share it.");
        }}><Share2 aria-hidden size={16} />{preview.data.files ? "Share image and link" : "Share link"}</Button>}
        <div className="flex flex-wrap gap-2">
          <Button className="grow" variant="secondary" onClick={() => void copyLink(preview.url)}>
            <Copy aria-hidden size={16} />Copy link
          </Button>
          {preview.image && <a className={buttonClasses("secondary", "md", "grow")} href={preview.image} download="zyrava-playlist.png">
            <Download aria-hidden size={16} />Save image
          </a>}
        </div>
      </div>
    </Modal>}
  </>;
}
