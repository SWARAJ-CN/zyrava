"use client";

import { createContext, memo, useContext, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { Button, Table } from "@heroui/react";
import { GripVertical } from "lucide-react";
import { TableLayout, Virtualizer, useDragAndDrop, type DragAndDropOptions } from "react-aria-components";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { Icon } from "@/components/ui/icons";
import { moveLikedSong, type LikeMove } from "@/lib/library";
import type { Song } from "@/lib/saavn";
import { TrackActions } from "./HomeTrackCards";
import { formatSeconds, useSongCells } from "./SongRows";

type TableProps = { songs: Song[]; listRef: RefObject<HTMLTableElement | null> };
type Move = (change: LikeMove) => void;
const HEADER_HEIGHT = 36;
const TABLE_LAYOUT = { rowHeight: 57, headingHeight: HEADER_HEIGHT };
const SCROLL_EDGE = 36;

// Keep pointer movement off the React render path. HeroUI handles keyboard
// and screen reader drag and drop, including its accessible drop targets.
function usePointerReorder(listRef: TableProps["listRef"], songs: Song[], indices: Map<string, number>, move: Move) {
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || songs.length < 2) return;
    let cancel: (() => void) | undefined;

    const start = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || cancel || !(event.target instanceof Element)) return;
      if (event.target.closest("[data-song-actions]")) return;
      // Swiping outside the grip must still scroll the list on touch screens.
      if (event.pointerType !== "mouse" && !event.target.closest("[data-grip]")) return;
      const row = event.target.closest<HTMLElement>("[data-song-id]");
      const songId = row?.dataset.songId;
      if (!row || !songId) return;
      const from = indices.get(songId);
      if (from === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      const rowBox = row.getBoundingClientRect();
      const height = rowBox.height;
      const box = list.getBoundingClientRect();
      const top = Math.max(0, box.top + HEADER_HEIGHT);
      const bottom = Math.min(box.bottom, window.innerHeight);
      const maxScroll = list.scrollHeight - list.clientHeight;
      const { pointerId, clientY: startY } = event;
      const startScroll = list.scrollTop;
      const controller = new AbortController();
      const options = { signal: controller.signal, capture: true };
      let y = startY;
      let frame = 0;
      let to = from;
      let lastTime = 0;

      // The virtualizer may recycle rows during auto-scroll. Only translate
      // mounted neighbours, and always resolve the drop by collection index.
      const makeRoom = (next: number) => {
        if (next === to) return;
        for (const neighbour of list.querySelectorAll<HTMLElement>("[data-song-id]")) {
          const i = indices.get(neighbour.dataset.songId ?? "");
          if (i === undefined || i === from) continue;
          const shift = i < from && i >= next ? height : i > from && i <= next ? -height : 0;
          neighbour.style.transform = shift ? `translate3d(0,${shift}px,0)` : "";
        }
        to = next;
      };

      const positionRow = (scroll: number) => {
        const distance = Math.max(top - rowBox.top, Math.min(y - startY, bottom - rowBox.bottom));
        const delta = distance + scroll - startScroll;
        const offset = Math.max(-from * height, Math.min(delta, (songs.length - 1 - from) * height));
        row.style.transform = `translate3d(0,${offset}px,0)`;
        makeRoom(from + Math.round(offset / height));
      };

      // React Aria pins the focused row while recycling offscreen rows.
      const pinRow = () => {
        if (document.activeElement !== row) row.focus({ preventScroll: true });
      };
      const draw = (time: number) => {
        frame = 0;
        const edge = y < top + SCROLL_EDGE ? Math.max(-1, (y - top) / SCROLL_EDGE - 1)
          : y > bottom - SCROLL_EDGE ? Math.min(1, (y - bottom) / SCROLL_EDGE + 1) : 0;
        let scroll = list.scrollTop;
        if (edge && (edge < 0 ? scroll > 0 : scroll < maxScroll)) {
          pinRow();
          const elapsed = lastTime ? Math.min(32, time - lastTime) : 16;
          const step = Math.sign(edge) * Math.ceil(Math.abs(edge) * elapsed * 0.8);
          scroll = Math.max(0, Math.min(maxScroll, scroll + step));
          list.scrollTop = scroll;
          frame = requestAnimationFrame(draw);
        }
        lastTime = time;
        positionRow(scroll);
      };
      cancel = () => {
        controller.abort();
        cancelAnimationFrame(frame);
        makeRoom(from);
        delete list.dataset.reordering;
        delete row.dataset.moving;
        row.style.removeProperty("transform");
        if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId);
        cancel = undefined;
      };
      list.addEventListener("dragstart", e => e.preventDefault(), options);
      list.addEventListener("scroll", () => {
        if (!row.dataset.moving || frame) return;
        pinRow();
        frame = requestAnimationFrame(draw);
      }, options);
      window.addEventListener("pointermove", e => {
        if (e.pointerId !== pointerId) return;
        y = e.clientY;
        if (!row.dataset.moving) {
          if (Math.abs(y - startY) < 3) return;
          // Wait for real movement so a click can still play or unlike a song.
          list.setPointerCapture(pointerId);
          list.dataset.reordering = "true";
          row.dataset.moving = "true";
        }
        if (!frame) frame = requestAnimationFrame(draw);
      }, options);
      window.addEventListener("pointerup", e => {
        if (e.pointerId !== pointerId) return;
        if (row.dataset.moving) {
          y = e.clientY;
          positionRow(list.scrollTop);
        }
        const targetId = songs[to]?.id;
        const position = to < from ? "before" : "after";
        cancel?.();
        if (targetId && targetId !== songId) move({ songId, targetId, position });
      }, options);
      list.addEventListener("lostpointercapture", e => {
        if (e.pointerId === pointerId && e.target === list) cancel?.();
      }, options);
      window.addEventListener("pointercancel", e => {
        if (e.pointerId === pointerId) cancel?.();
      }, options);
      window.addEventListener("blur", cancel, { signal: controller.signal });
      window.addEventListener("resize", cancel, options);
      window.addEventListener("keydown", e => {
        if (e.key === "Escape") cancel?.();
      }, options);
    };
    list.addEventListener("pointerdown", start, true);
    return () => {
      cancel?.();
      list.removeEventListener("pointerdown", start, true);
    };
  }, [listRef, songs, indices, move]);
}

// Keep the collection keyed by the original song objects. Only mounted cells
// need the latest playback state and position after the order changes.
type SongCells = ReturnType<typeof useSongCells>;
const SongCellsContext = createContext<((song: Song) => ReturnType<SongCells>) | null>(null);

function LikedSongCell({ song, column }: { song: Song; column: "position" | "title" }) {
  const render = useContext(SongCellsContext);
  if (!render) return null;
  const { active, position, title } = render(song);
  if (column === "position") return <div className="grid place-items-center">{position}</div>;
  return <div data-active-song={active || undefined} className="flex min-w-0 [&>button]:gap-2">{title}</div>;
}

export function LikedSongsTable({ songs, listRef }: TableProps) {
  const { moveLike } = useLibrary();
  const cells = useSongCells(songs, "Liked songs");
  const indices = useMemo(() => new Map(songs.map((song, index) => [song.id, index])), [songs]);
  usePointerReorder(listRef, songs, indices, moveLike);
  const render = useMemo(() => (song: Song) => cells(song, indices.get(song.id) ?? 0), [cells, indices]);

  return (
    <SongCellsContext.Provider value={render}>
      <LikedTable songs={songs} listRef={listRef} moveLike={moveLike} />
    </SongCellsContext.Provider>
  );
}

const LikedTable = memo(function LikedTable({ songs, listRef, moveLike }: TableProps & { moveLike: Move }) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => setWidth(list.clientWidth));
    observer.observe(list);
    return () => observer.disconnect();
  }, [listRef]);
  const showPosition = width >= 520;
  const showAlbum = width >= 680;
  const showDuration = width >= 304;
  const canMove = songs.length > 1;
  const options = useMemo<DragAndDropOptions>(() => ({
    isDisabled: songs.length < 2,
    getItems: keys => Array.from(keys, key => ({ "application/x-zyrava-like": String(key) })),
    getAllowedDropOperations: () => ["move"],
    onReorder({ keys, target }) {
      const [songId] = keys;
      if (songId == null || target.dropPosition === "on") return;
      const move: LikeMove = { songId: String(songId), targetId: String(target.key), position: target.dropPosition };
      // A drop back into the same visible slot should also leave hidden tracks alone.
      if (moveLikedSong(songs, move) !== songs) moveLike(move);
    },
  }), [songs, moveLike]);
  const { dragAndDropHooks } = useDragAndDrop(options);

  return (
    <Table variant="secondary">
      <Table.ResizableContainer className="overflow-hidden">
        <Virtualizer layout={TableLayout} layoutOptions={TABLE_LAYOUT} shouldObserveItemSize={false}>
          <Table.Content ref={listRef} aria-label="Liked songs list" dragAndDropHooks={dragAndDropHooks}
            className="scrollbar-none max-h-[min(60dvh,36rem)] overflow-y-auto overscroll-y-contain rounded-lg">
            <Table.Header className="[&_[role=columnheader]]:h-full [&_[role=columnheader]]:px-1 [&_[role=columnheader]]:text-[10px] [&_[role=columnheader]]:font-semibold [&_[role=columnheader]]:uppercase [&_[role=columnheader]]:tracking-wider [&_[role=columnheader]]:after:hidden">
              <Table.Column id="move" width={36} minWidth={36}><span className="sr-only">Reorder</span></Table.Column>
              {showPosition && <Table.Column id="position" width={40} minWidth={40} className="text-center">#</Table.Column>}
              <Table.Column id="title" isRowHeader>Title</Table.Column>
              {showAlbum && <Table.Column id="album" width="27%">Album</Table.Column>}
              {showDuration && <Table.Column id="duration" width={48} minWidth={48} className="text-center">
                <Icon name="clock" className="inline-block size-3.5" /><span className="sr-only">Duration</span>
              </Table.Column>}
              <Table.Column id="actions" width={width < 384 ? 80 : 96} minWidth={80} className="text-center">Actions</Table.Column>
            </Table.Header>
            <Table.Body items={songs} dependencies={[canMove, showPosition, showAlbum, showDuration]}>
              {song => (
                <Table.Row id={song.id} data-song-id={song.id} textValue={song.title + " by " + song.artist}
                  className="home-song-row group select-none [&_[data-slot=table-cell]]:grid [&_[data-slot=table-cell]]:items-center [&_[data-slot=table-cell]]:px-1 [&_[data-slot=table-cell]]:py-0">
                  <Table.Cell data-grip={canMove || undefined}
                    className="text-muted data-grip:cursor-grab data-grip:touch-none data-grip:hover:text-brand data-grip:active:cursor-grabbing">
                    <Button slot="drag" isIconOnly variant="ghost" size="sm" isDisabled={!canMove}
                      aria-label={`Reorder ${song.title}`} className="size-8 min-w-0 text-inherit">
                      <GripVertical size={17} aria-hidden />
                    </Button>
                  </Table.Cell>
                  {showPosition && <Table.Cell><LikedSongCell song={song} column="position" /></Table.Cell>}
                  <Table.Cell><LikedSongCell song={song} column="title" /></Table.Cell>
                  {showAlbum && <Table.Cell className="text-xs text-muted"><span className="truncate">{song.album || "—"}</span></Table.Cell>}
                  {showDuration && <Table.Cell className="text-center text-xs tabular-nums text-muted">{formatSeconds(song.duration)}</Table.Cell>}
                  <Table.Cell data-song-actions>
                    <TrackActions song={song} compact className="grid-cols-2" />
                  </Table.Cell>
                </Table.Row>
              )}
            </Table.Body>
          </Table.Content>
        </Virtualizer>
      </Table.ResizableContainer>
    </Table>
  );
});
