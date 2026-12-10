"use client";

import Image from "next/image";
import { ShareSongButton } from "@/components/features/music/ShareSongButton";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/Feedback";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useTaste } from "@/components/providers/TasteProvider";
import { repeatShelf, type Shelf, type ShelfKey } from "@/lib/taste";
import type { Song } from "@/lib/saavn";

type PersonalView = "for-you" | "on-repeat";

const ROW_TITLES: Record<ShelfKey, string> = {
  mix: "Your mix",
  radio: "Because you played",
  explore: "Discover more",
  repeat: "On repeat",
};

export function Recommendations({ view }: { view: PersonalView }) {
  const { shelves, building, loading, vector, ensureBuilt, refresh, reset } = useTaste();
  const { isGuest } = useGuestLock();
  const { startQueue } = useMusicPlayer();
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    if (view === "for-you") ensureBuilt();
  }, [view, ensureBuilt]);

  const repeat = useMemo(() => view === "on-repeat" && vector ? repeatShelf(vector) : null, [view, vector]);
  const candidates = view === "on-repeat" ? [repeat] : [shelves?.mix, shelves?.radio, shelves?.explore];
  const rows = candidates.filter((shelf): shelf is Shelf => !!shelf?.picks.length);
  if (!rows.length) {
    if (loading || (view === "for-you" && building)) return <div role="status" aria-label="Loading tracks"><Skeleton className="h-28 w-full rounded-xl" /></div>;
    const retry = view === "for-you" && vector && vector.stage !== "empty" && !isGuest;
    const message = isGuest ? "Sign in to see picks from your listening history."
      : view === "on-repeat" ? "Songs you play again will appear here."
      : retry ? "No picks available right now." : "Play a few songs to start your personal mix.";
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-secondary px-4 py-3 text-sm">
        <p>{message}</p>
        {isGuest ? <Link href="/login" className="font-semibold text-brand">Sign in</Link> :
          retry ? <button type="button" onClick={refresh} className="font-semibold text-brand">Refresh picks</button> :
          <a href="#library-list" className="font-semibold text-brand">Browse tracks</a>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {rows.map(shelf => <Row key={shelf.key} shelf={shelf} onPlay={startQueue} />)}
      {view === "for-you" && (
        <div className="flex items-center justify-between gap-2 border-t border-separator pt-2">
          <button type="button" onClick={refresh} disabled={building}
            className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-foreground disabled:opacity-50">
            <Icon name="refresh" className={building ? "size-4 motion-safe:animate-spin" : "size-4"} />Refresh picks
          </button>
          <button type="button" onClick={() => setConfirming(true)} className="min-h-10 text-xs font-medium text-muted">Start over</button>
        </div>
      )}
      <ConfirmDialog open={confirming} title="Clear what we have learned?"
        description="Your listening history and these picks will start from zero. Liked songs and playlists are untouched."
        confirmLabel="Clear history" destructive loading={clearing} onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setClearing(true);
          void reset().finally(() => { setClearing(false); setConfirming(false); });
        }}
      />
    </div>
  );
}

function pickSongs(shelf: Shelf): Song[] {
  return shelf.picks.map((pick) => pick.song);
}

function Row({ shelf, onPlay }: {
  shelf: Shelf;
  onPlay: (list: Song[], label: string, index: number) => void;
}) {
  const songs = pickSongs(shelf);
  const label = shelf.key === "radio" ? shelf.title : ROW_TITLES[shelf.key];
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold">{label}</h3>
        <span className="text-xs text-muted">{songs.length} {songs.length === 1 ? "track" : "tracks"}</span>
        <div className="ms-auto flex items-center gap-1">
          <button type="button" onClick={() => onPlay(songs, label, 0)} aria-label={`Play ${label}`}
            className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground">
            <Icon name="play" className="size-4 fill-current" />
          </button>
          {shelf.key === "mix" && <button type="button" aria-label="Shuffle your mix"
            onClick={() => onPlay(songs, label, Math.floor(Math.random() * songs.length))}
            className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-secondary">
            <Icon name="shuffle" className="size-4" />
          </button>}
        </div>
      </div>

      <div className="scrollbar-none flex gap-3 overflow-x-auto pb-1">
        {songs.map((song, index) => {
          const pick = shelf.picks[index];
          const reason = pick?.reason ?? "Sounds similar";
          return (
            <div key={`${shelf.key}-${song.id}`} className="relative w-28 flex-none">
            <button
              type="button"
              onClick={() => onPlay(songs, label, index)}
              title={`${song.title} — ${reason}`}
              aria-label={`Play ${song.title}, ${reason}`}
              className="group w-28 flex-none text-start"
            >
              <span className="snow-card relative block aspect-square overflow-hidden rounded-xl border border-separator bg-surface-secondary">
                {song.imageLarge || song.image ? (
                  <Image
                    src={song.imageLarge || song.image}
                    alt=""
                    fill
                    sizes="112px"
                    className="object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                ) : (
                  <Icon
                    name="music"
                    className="absolute start-1/2 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 text-faint-foreground"
                  />
                )}
                <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                <span className="absolute top-10 start-10 grid size-7 place-items-center rounded-full bg-brand/90 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Icon name="play" className="size-3" />
                </span>
              </span>
              <span className="mt-1.5 block truncate text-[11px] font-semibold text-foreground">{song.title}</span>
              <span className="block truncate text-[10px] text-muted">{shelf.key === "repeat" ? song.artist : reason}</span>
            </button>
            <ShareSongButton song={song} className="absolute end-0 top-20 bg-black/60 text-white hover:bg-black/80 hover:text-white" />
            </div>
          );
        })}
      </div>
    </section>
  );
}
