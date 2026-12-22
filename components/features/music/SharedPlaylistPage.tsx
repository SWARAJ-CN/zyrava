"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { PlaylistDetail } from "@/lib/saavn";
import { spotifySource } from "@/lib/spotify-playlist";
import { PlaylistActions } from "./PlaylistActions";
import { PlaylistCover, PlaylistMeta, playlistImages } from "./PlaylistCover";
import { SongRows, SongTableHead } from "./SongRows";
import { SpotifyPlaylistContent } from "./SpotifyPlaylistResult";

export function SharedPlaylistPage({ playlist }: { playlist: PlaylistDetail | null }) {
  const { startQueue, sidebarWide, nowPlayingOpen, current } = useMusicPlayer();
  const { isGuest, requireAuth } = useGuestLock();
  const router = useRouter();

  return <main className={cn("dock-offset min-h-dvh px-4 pb-40 pt-6 sm:px-8",
    !sidebarWide && "dock-offset--rail", nowPlayingOpen && current && "dock-offset--now-playing")}>
    <div className="mx-auto max-w-4xl">
      <Link href={isGuest ? "/" : "/?tab=playlists"} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand">
        <Icon name="chevron-left" aria-hidden className="size-4" /> {isGuest ? "Explore Zyrava" : "Playlists"}
      </Link>
      {playlist && spotifySource(playlist.id) ? <>
        <h1 className="sr-only">{playlist.title}</h1>
        <SpotifyPlaylistContent detail={playlist} />
      </> : playlist ? <>
        <header className="my-5 flex flex-col items-center gap-5 rounded-3xl bg-gradient-to-br from-brand-soft to-surface-secondary p-5 text-center sm:flex-row sm:gap-7 sm:p-7 sm:text-start">
          <PlaylistCover images={playlist.id.startsWith("shared-") ? playlistImages(playlist.songs) : [playlist.image]}
            fallbackImage={playlist.imageFallback} sizes="192px" className="size-48 rounded-2xl shadow-field" />
          <div className="min-w-0">
            <p className="mb-2 text-xs font-semibold tracking-widest text-brand uppercase">Shared playlist</p>
            <h1 className="wrap-anywhere text-2xl font-bold tracking-tight sm:text-3xl">{playlist.title}</h1>
            <p className="mt-2 text-sm text-muted"><PlaylistMeta playlist={playlist} /></p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              {!!playlist.songs.length && <Button onClick={() => {
                if (requireAuth("tab")) startQueue(playlist.songs, playlist.title, 0, { playlist: { detail: playlist } });
              }}>
                <Icon name="play" aria-hidden className="size-4 fill-current" />{isGuest ? "Sign in to play" : "Play playlist"}
              </Button>}
              <PlaylistActions playlist={playlist} />
            </div>
          </div>
        </header>
        {!playlist.songs.length ? <p role="status">This playlist has no playable tracks.</p> : !isGuest && <>
          {playlist.songs.length < playlist.songCount && <p className="mb-3 text-sm text-muted">{playlist.songs.length} of {playlist.songCount} tracks available</p>}
          <div className="playlist-tracks"><SongTableHead /><SongRows table songs={playlist.songs} label={playlist.title} playlist={{ detail: playlist }} /></div>
        </>}
      </> : <section className="py-20 text-center">
        <h1 className="text-2xl font-bold">This playlist couldn’t be loaded</h1>
        <p className="my-4 text-sm text-muted">The playlist or the music service may be unavailable.</p>
        <Button onClick={() => router.refresh()}>Try again</Button>
      </section>}
    </div>
  </main>;
}
