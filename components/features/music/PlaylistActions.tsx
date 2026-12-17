"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck, LoaderCircle, Share2 } from "lucide-react";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { cn } from "@/lib/cn";
import { catalogueSource } from "@/lib/library";
import { playlistShareData, type ShareablePlaylist } from "@/lib/playlist-share";
import type { PlaylistDetail, PlaylistSummary } from "@/lib/saavn";

const action = "inline-flex h-10 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-offset-[-2px]";
const interactive = "hover:bg-surface-tertiary hover:text-foreground";

export function SharePlaylistButton({ playlist, compact = false }: { playlist: ShareablePlaylist; compact?: boolean }) {
  const { success } = useToast();
  const [sharing, setSharing] = useState(false);
  const personal = "name" in playlist;
  const title = personal ? playlist.name : playlist.title;

  async function share() {
    if (sharing) return;
    const data = playlistShareData(playlist);
    setSharing(true);
    try {
      if (navigator.share) {
        try {
          await navigator.share(data);
          return;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") return;
        }
      }
      const value = data.url ?? data.text ?? "";
      try {
        await navigator.clipboard.writeText(value);
        success(personal ? "Track list copied" : "Playlist link copied", title);
      } catch {
        window.prompt(personal ? "Copy this track list" : "Copy this playlist link", value);
      }
    } finally {
      setSharing(false);
    }
  }

  return <button type="button" onClick={share} aria-busy={sharing}
    aria-label={`Share playlist ${title}`} title={personal ? "Share track list" : "Share playlist"}
    className={cn(action, interactive, "w-10", compact ? "text-muted" : "bg-surface-secondary text-foreground")}>
    <Share2 aria-hidden className="size-4" />
  </button>;
}

export function SavePlaylistButton({ playlist, compact = false, saveLabel = "Save", kind = "playlist" }: {
  kind?: "playlist" | "album";
  playlist: PlaylistSummary | PlaylistDetail;
  compact?: boolean;
  saveLabel?: string;
}) {
  const { playlists, savingPlaylistIds, saveCataloguePlaylist } = useLibrary();
  const saving = savingPlaylistIds.has(playlist.id);
  const saved = playlists.some(item => catalogueSource(item.id) === playlist.id);
  return <SavePlaylistControl title={playlist.title} kind={kind} saving={saving} saved={saved} compact={compact}
    saveLabel={saveLabel} onSave={() => void saveCataloguePlaylist(playlist)} />;
}

export function SavePlaylistControl({ title, saving, saved, onSave, compact = false, saveLabel = "Save", kind = "playlist" }: {
  kind?: "playlist" | "album";
  title: string; saving: boolean; saved: boolean; onSave: () => void; compact?: boolean; saveLabel?: string;
}) {
  const label = saving ? "Saving" : saved ? "Saved" : saveLabel;
  const accessible = !saving && !saved && saveLabel !== "Save" ? saveLabel : `${label} ${kind}`;
  const Glyph = saving ? LoaderCircle : saved ? BookmarkCheck : Bookmark;
  const iconOnSmallScreens = !compact && saveLabel === "Save";
  return <button type="button" onClick={() => { if (!saving && !saved) onSave(); }}
      aria-label={`${accessible} ${title}`} aria-busy={saving} aria-disabled={saving || saved}
      title={saved ? "Saved in Your playlists" : `Save ${kind}`}
      className={cn(action, compact ? "w-10" : "flex-auto gap-1.5 px-2 text-xs font-semibold",
        iconOnSmallScreens && "max-[370px]:w-10 max-[370px]:flex-none",
        saved ? "bg-accent-soft text-accent-soft-foreground" : compact ? "text-muted" : "bg-surface-secondary text-foreground",
        saving ? "cursor-progress" : saved ? "cursor-default" : interactive)}>
      <Glyph aria-hidden className={cn("size-4 shrink-0", saving && "motion-safe:animate-spin")} />
      {!compact && <span className={iconOnSmallScreens ? "max-[370px]:hidden" : undefined}>{label}</span>}
    </button>;
}

export function PlaylistActions({ playlist, compact = false }: {
  playlist: PlaylistSummary | PlaylistDetail;
  compact?: boolean;
}) {
  return <div className={cn("flex shrink-0 items-center", !compact && "gap-1.5")}>
    <SavePlaylistButton playlist={playlist} compact={compact} />
    <SharePlaylistButton playlist={playlist} compact={compact} />
  </div>;
}
