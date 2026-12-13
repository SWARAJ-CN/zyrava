"use client";

import Image from "next/image";
import { createPortal } from "react-dom";
import { useEffect, useState, type RefObject } from "react";
import { BellPlus, BellRing, Heart, Pause, PictureInPicture2, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from "lucide-react";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useLibrary } from "@/components/providers/LibraryProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { appIcon } from "@/lib/media-session";
import { usePlayerNotification } from "./usePlayerNotification";
import styles from "./MusicWidget.module.css";

declare global {
  interface Window {
    documentPictureInPicture?: {
      window: Window | null;
      requestWindow: (options: { width: number; height: number }) => Promise<Window>;
    };
  }
}

function time(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function MusicWidget({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const { current, playing, progress, duration, seek, togglePlay, stepTrack, repeat, cycleRepeat,
    shuffle, toggleShuffle, playerError } = useMusicPlayer();
  const { isLiked, toggleLike } = useLibrary();
  const { isGuest } = useGuestLock();
  const [floating, setFloating] = useState<Window | null>(null);
  const [popupError, setPopupError] = useState("");
  const [failedCover, setFailedCover] = useState("");
  const notification = usePlayerNotification();

  useEffect(() => {
    if (!floating) return;
    const onClose = () => setFloating(null);
    floating.addEventListener("pagehide", onClose);
    return () => {
      floating.removeEventListener("pagehide", onClose);
      floating.close();
    };
  }, [floating]);

  if (!current) return null;
  const liked = isLiked(current);
  const cover = current.imageLarge || current.image;
  const image = cover && failedCover !== cover ? cover : appIcon;
  const position = Math.min(progress, duration);
  const pip = window.documentPictureInPicture;
  const likeLabel = liked ? "Remove from Liked songs" : "Like this song";
  const bellLabel = notification.enabled ? "Turn off the music shortcut" : "Add a separate music notification for this session";
  const error = notification.error || popupError || playerError;

  const close = () => {
    dialog.current?.close();
    floating?.close();
  };

  async function popOut() {
    if (!pip) return;
    try {
      const popup = await pip.requestWindow({ width: 428, height: 276 });
      popup.document.title = "ZYRAVA";
      for (const sheet of document.querySelectorAll('link[rel="stylesheet"], style')) {
        popup.document.head.append(sheet.cloneNode(true));
      }
      popup.document.body.className = styles.window;
      setPopupError("");
      setFloating(popup);
      dialog.current?.close();
    } catch {
      setPopupError("Couldn’t open a floating window. You can still use the player here.");
    }
  }

  const card = (
    <section className={styles.card} aria-label="ZYRAVA music player">
      <Image unoptimized className={styles.backdrop} src={image} alt="" width={500} height={500} />
      <header className={styles.header}>
        <Image unoptimized src={appIcon} alt="" width={25} height={25} />
        <strong>ZYRAVA</strong>
        <span className={styles.status}>{playing ? "Playing" : "Paused"}</span>
        {notification.supported && (
          <button type="button" title={bellLabel} aria-label={bellLabel} aria-pressed={notification.enabled}
            onClick={() => void notification.toggle()}>
            {notification.enabled ? <BellRing /> : <BellPlus />}
          </button>
        )}
        {pip && !floating && <button type="button" aria-label="Float above other windows" title="Float above other windows" onClick={popOut}>
          <PictureInPicture2 />
        </button>}
        <button type="button" aria-label="Close mini player" title="Close mini player" onClick={close}><X /></button>
      </header>

      <div className={styles.track}>
        <Image unoptimized className={styles.cover} src={image} alt="" width={84} height={84}
          onError={() => setFailedCover(cover)} />
        <div className={styles.copy} aria-live="polite">
          <h2 title={current.title}>{current.title}</h2>
          <p title={current.artist}>{current.artist || current.album || "ZYRAVA"}</p>
        </div>
        <button type="button" className={styles.like} aria-label={likeLabel} title={likeLabel} aria-pressed={liked}
          onClick={() => { if (isGuest) close(); toggleLike(current); }}>
          <Heart fill={liked ? "currentColor" : "none"} />
        </button>
      </div>

      <div className={styles.timeline}>
        <span>{time(position)}</span>
        <input aria-label="Seek in track" aria-valuetext={time(position) + " of " + time(duration)}
          type="range" min={0} max={duration || 1} value={position} step="any" disabled={!duration}
          style={{ backgroundSize: (duration ? 100 * position / duration : 0) + "% 5px, 100% 5px" }}
          onChange={event => seek(event.currentTarget.valueAsNumber)} />
        <span>{time(duration)}</span>
      </div>
      <div className={styles.controls}>
        <button type="button" aria-label="Shuffle" aria-pressed={shuffle} onClick={toggleShuffle}><Shuffle /></button>
        <button type="button" aria-label="Previous track" onClick={() => stepTrack(-1)}><SkipBack fill="currentColor" /></button>
        <button type="button" className={styles.play} aria-label={playing ? "Pause" : "Play"} onClick={togglePlay}>
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <button type="button" aria-label="Next track" onClick={() => stepTrack(1)}><SkipForward fill="currentColor" /></button>
        <button type="button" aria-label={"Repeat mode, " + repeat} aria-pressed={repeat !== "off"} onClick={cycleRepeat}>
          {repeat === "one" ? <Repeat1 /> : <Repeat />}
        </button>
      </div>
      {error && <p role="status" className={styles.error}>{error}</p>}
    </section>
  );

  return <>
    <dialog className={styles.dialog} aria-label="Mini player" ref={dialog}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      {!floating && card}
    </dialog>
    {floating && createPortal(card, floating.document.body)}
  </>;
}
