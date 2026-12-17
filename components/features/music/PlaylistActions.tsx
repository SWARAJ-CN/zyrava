"use client";

import { useState } from "react";
import { Bookmark, BookmarkMinus, LoaderCircle } from "lucide-react";
import { useLibrary, type Playlist } from "@/components/providers/LibraryProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { catalogueSource } from "@/lib/library";
import type { PlaylistDetail, PlaylistSummary } from "@/lib/saavn";
import { SharePlaylistButton } from "./SharePlaylistButton";

export { SharePlaylistButton };

const action = "inline-flex h-10 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-offset-[-2px]";
const interactive = "hover:bg-surface-tertiary hover:text-foreground";

type PlaylistKind = "playlist" | "album";

export function UnsavePlaylistButton({ playlist, compact = false, kind = "playlist" }: {
  playlist: Playlist; compact?: boolean; kind?: PlaylistKind;
}) {
  const { deletePlaylist } = useLibrary();
  const [confirm, setConfirm] = useState(false);
  return <>
    <button type="button" aria-label={`Unsave ${kind} ${playlist.name}`} title={`Unsave ${kind}`}
      onClick={() => setConfirm(true)}
      className={cn(action, "bg-accent-soft text-accent-soft-foreground hover:bg-surface-tertiary hover:text-danger",
        compact ? "w-10" : "gap-1.5 px-3 text-xs font-semibold")}>
      <BookmarkMinus aria-hidden className="size-4 shrink-0" />
      {!compact && <span>Unsave</span>}
    </button>
    {confirm && <Modal open onClose={() => setConfirm(false)} title={`Unsave ${kind}?`} size="sm">
      <p className="wrap-anywhere text-sm text-muted">This removes “{playlist.name}” and any edits you made to your saved copy from Your playlists.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
        <Button variant="danger" onClick={() => { setConfirm(false); deletePlaylist(playlist.id); }}>Unsave</Button>
      </div>
    </Modal>}
  </>;
}

export function SavePlaylistButton({ playlist, compact = false, saveLabel = "Save", kind = "playlist" }: {
  kind?: PlaylistKind;
  playlist: PlaylistSummary | PlaylistDetail;
  compact?: boolean;
  saveLabel?: string;
}) {
  const { playlists, savingPlaylistIds, saveCataloguePlaylist } = useLibrary();
  const saving = savingPlaylistIds.has(playlist.id);
  const saved = playlists.find(item => catalogueSource(item.id) === playlist.id);
  return <SavePlaylistControl title={playlist.title} kind={kind} saving={saving} saved={saved} compact={compact}
    saveLabel={saveLabel} onSave={() => void saveCataloguePlaylist(playlist)} />;
}

export function SavePlaylistControl({ title, saving, saved, onSave, compact = false, saveLabel = "Save", kind = "playlist" }: {
  kind?: PlaylistKind;
  title: string; saving: boolean; saved?: Playlist; onSave: () => void; compact?: boolean; saveLabel?: string;
}) {
  if (saved) return <UnsavePlaylistButton playlist={saved} kind={kind} compact={compact} />;
  const label = saving ? "Saving" : saveLabel;
  const accessible = !saving && saveLabel !== "Save" ? saveLabel : `${label} ${kind}`;
  const Glyph = saving ? LoaderCircle : Bookmark;
  const iconOnSmallScreens = !compact && saveLabel === "Save";
  return <button type="button" onClick={onSave} disabled={saving}
      aria-label={`${accessible} ${title}`} aria-busy={saving} title={`Save ${kind}`}
      className={cn(action, compact ? "w-10 text-muted" : "flex-auto gap-1.5 bg-surface-secondary px-2 text-xs font-semibold text-foreground",
        iconOnSmallScreens && "max-[370px]:w-10 max-[370px]:flex-none",
        saving ? "cursor-progress" : interactive)}>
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
