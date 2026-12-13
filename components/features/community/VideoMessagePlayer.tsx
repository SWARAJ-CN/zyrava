"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { LoaderCircle, Maximize, Minimize, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { focusMedia, MEDIA_FOCUS_EVENT } from "@/lib/media-focus";
import styles from "./VideoMessagePlayer.module.css";

type Props = {
  src: string;
  name: string;
  durationHint?: number;
  width?: number;
  height?: number;
  mode?: "message" | "preview" | "once";
  onLoad?: () => void;
  onEnded?: () => void;
};

type InlineVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

function clock(seconds: number) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function VideoMessagePlayer({ src, name, durationHint = 0, width, height, mode = "message", onLoad, onEnded }: Props) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<InlineVideo>(null);
  const [ratio, setRatio] = useState(width && height ? width / height : 16 / 9);
  const [duration, setDuration] = useState(Number.isFinite(durationHint) ? durationHint : 0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const once = mode === "once";

  useEffect(() => {
    const clip = video.current;
    if (!clip) return;
    // Only fetch metadata for clips near the visible part of a long thread.
    let observer: IntersectionObserver | undefined;
    if (mode === "message" && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        clip.preload = "metadata";
        observer?.disconnect();
      }, { rootMargin: "160px" });
      observer.observe(clip);
    } else clip.preload = "metadata";

    const pauseOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) clip.pause();
    };
    const fullscreenChanged = () => setFull(document.fullscreenElement === frame.current);
    window.addEventListener(MEDIA_FOCUS_EVENT, pauseOther);
    document.addEventListener("fullscreenchange", fullscreenChanged);
    return () => {
      observer?.disconnect();
      window.clearTimeout(timer.current);
      window.removeEventListener(MEDIA_FOCUS_EVENT, pauseOther);
      document.removeEventListener("fullscreenchange", fullscreenChanged);
      clip.pause();
    };
  }, [id, mode]);

  function reveal() {
    setIdle(false);
    window.clearTimeout(timer.current);
    if (!video.current?.paused) timer.current = window.setTimeout(() => setIdle(true), 2400);
  }

  async function toggle() {
    const clip = video.current;
    if (!clip) return;
    if (!clip.paused) { clip.pause(); return; }
    if (clip.error) clip.load();
    if (clip.ended) clip.currentTime = 0;
    setFailed(false);
    setLoading(true);
    try {
      await clip.play();
    } catch (error) {
      // A quick second tap or another chat clip can interrupt play().
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFailed(true);
      setLoading(false);
      setPlaying(false);
    }
  }

  async function toggleFull() {
    try {
      if (document.fullscreenElement === frame.current) await document.exitFullscreen();
      else if (document.fullscreenEnabled && frame.current?.requestFullscreen) await frame.current.requestFullscreen();
      else video.current?.webkitEnterFullscreen?.();
    } catch { /* Fullscreen may be denied. Inline playback stays available. */ }
    reveal();
  }

  function metadata(clip: HTMLVideoElement) {
    if (Number.isFinite(clip.duration) && clip.duration > 0) setDuration(clip.duration);
    if (clip.videoWidth && clip.videoHeight) setRatio(clip.videoWidth / clip.videoHeight);
  }

  const canExpand = typeof document !== "undefined" && (document.fullscreenEnabled ||
    (typeof HTMLVideoElement !== "undefined" && "webkitEnterFullscreen" in HTMLVideoElement.prototype));
  const action = failed ? "Retry video playback" : playing || loading ? "Pause video" : ended ? "Replay video" : "Play video";
  const Icon = failed || ended ? RotateCcw : loading ? LoaderCircle : playing ? Pause : Play;
  return (
    <div ref={frame} role="group" aria-label={name} className={styles.frame} data-mode={mode}
      style={{ "--ratio": ratio } as CSSProperties} data-idle={idle && playing && !loading}
      onPointerMove={reveal} onPointerDown={reveal} onKeyDown={reveal}>
      <video ref={video} src={src} preload="none" playsInline disablePictureInPicture={once}
        controlsList={once ? "nodownload" : undefined} aria-label={name}
        onLoadedMetadata={event => { metadata(event.currentTarget); onLoad?.(); }}
        onDurationChange={event => metadata(event.currentTarget)}
        onVolumeChange={event => setMuted(event.currentTarget.muted)}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        onPlay={() => { focusMedia(id); setPlaying(true); setEnded(false); }}
        onPlaying={() => { setLoading(false); reveal(); }}
        onWaiting={event => { if (!event.currentTarget.paused) setLoading(true); }}
        onPause={() => { setPlaying(false); setLoading(false); }}
        onEnded={() => { setEnded(true); setPlaying(false); setLoading(false); onEnded?.(); }}
        onError={() => { setFailed(true); setLoading(false); setPlaying(false); }} />

      <button type="button" className={styles.toggle} aria-label={action} onClick={() => void toggle()}>
        <span className={styles.disc}>
          <Icon aria-hidden="true" className={loading ? "motion-safe:animate-spin" : undefined}
            fill={Icon === Play || Icon === Pause ? "currentColor" : "none"} />
        </span>
      </button>

      {failed ? <p role="status" className={styles.error}>Couldn’t play video. Tap to retry.</p> :
        <div className={styles.controls} dir="ltr">
          <span className={styles.time}>{clock(time)}{duration > 0 && <span> / {clock(duration)}</span>}</span>
          <button type="button" aria-label={muted ? "Unmute video" : "Mute video"}
            onClick={() => { if (video.current) video.current.muted = !video.current.muted; }}>
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
          {canExpand && <button type="button" aria-label={full ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={() => void toggleFull()}>
            {full ? <Minimize /> : <Maximize />}
          </button>}
          {duration > 0 && <input type="range" aria-label="Video playback position"
            aria-valuetext={clock(time) + " of " + clock(duration)} min={0} max={duration} step={0.1}
            value={Math.min(time, duration)}
            style={{ "--played": Math.min(100, time / duration * 100) + "%" } as CSSProperties}
            onChange={event => {
              if (!video.current) return;
              video.current.currentTime = event.currentTarget.valueAsNumber;
              setTime(video.current.currentTime);
              reveal();
            }} />}
        </div>}
    </div>
  );
}
