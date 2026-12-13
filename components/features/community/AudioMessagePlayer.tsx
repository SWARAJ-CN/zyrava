"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Slider } from "@heroui/react";
import { Pause, Play, RotateCcw, AudioLines, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MEDIA_FOCUS_EVENT, focusMedia } from "@/lib/media-focus";

function clock(seconds: number) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export function AudioMessagePlayer({ src, name = "Voice message", durationHint = 0 }: { src: string; name?: string; durationHint?: number }) {
  const id = useId();
  const audio = useRef<HTMLAudioElement>(null);
  const scrubbing = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [time, setTime] = useState(0);
  const [measuredDuration, setDuration] = useState(0);
  // Some browsers initially report just the first fragment of a voice note.
  // Keep the recorder/server duration for both the slider and the clock.
  const duration = Math.max(measuredDuration, Number.isFinite(durationHint) ? durationHint : 0);
  const voiceNote = name.startsWith("Voice note");
  // Recheck old notes saved as zero or one second without preloading the whole thread.
  const preload = voiceNote && durationHint < 2 ? "metadata" : "none";
  const playRequest = useRef({ version: 0 });
  const [rate, setRate] = useState(1);
  const [error, setError] = useState(false);
  useEffect(() => {
    const element = audio.current;
    const requestState = playRequest.current;
    const pause = (event: Event) => { if ((event as CustomEvent<string>).detail !== id) { playRequest.current.version++; element?.pause(); setLoading(false); } };
    window.addEventListener(MEDIA_FOCUS_EVENT, pause);
    return () => { requestState.version++; window.removeEventListener(MEDIA_FOCUS_EVENT, pause); element?.pause(); };
  }, [id]);
  const metadata = () => {
    const element = audio.current;
    if (!element) return;
    const { duration: reported, buffered, currentTime } = element;
    // Older notes can also have short or missing server metadata. A later
    // buffered range or playback position proves more audio is available.
    const end = buffered.length ? buffered.end(buffered.length - 1) : 0;
    const value = Math.max(Number.isFinite(reported) ? reported : 0, Number.isFinite(end) ? end : 0, currentTime);
    if (Number.isFinite(value) && value > duration) setDuration(previous => Math.max(previous, value));
  };
  const updateTime = () => {
    if (scrubbing.current) return;
    const position = audio.current?.currentTime || 0;
    if (position > duration) metadata();
    setTime(position);
  };
  const toggle = async () => {
    const element = audio.current;
    if (!element) return;
    if (!element.paused || loading) { playRequest.current.version++; element.pause(); setLoading(false); return; }
    const request = ++playRequest.current.version;
    setError(false); setLoading(true); focusMedia(id);
    try {
      if (element.error) element.load();
      if (element.ended) element.currentTime = 0;
      await element.play();
    } catch { if (request === playRequest.current.version) setError(true); } finally { if (request === playRequest.current.version) setLoading(false); }
  };
  const seek = (value: number | number[]) => {
    const next = Array.isArray(value) ? value[0] : value;
    setTime(next);
    if (audio.current) { try { audio.current.currentTime = next; } catch { /* metadata not ready */ } }
  };
  return <div role="group" aria-label={`Audio player: ${name}`} className="w-full min-w-0 rounded-2xl bg-background/90 p-3 text-foreground">
    <audio ref={audio} src={src} preload={preload} onLoadedMetadata={metadata} onDurationChange={metadata}
      onProgress={metadata} onTimeUpdate={updateTime}
      onPlay={() => { setPlaying(true); focusMedia(id); }} onPlaying={() => setLoading(false)}
      onPause={() => { setPlaying(false); setLoading(false); }} onEnded={() => { setPlaying(false); setTime(0); }}
      onWaiting={() => setLoading(true)} onError={() => { setError(true); setLoading(false); setPlaying(false); }} />
    <div className="flex items-center gap-2 sm:gap-3">
      <Button variant="primary" size="icon" aria-label={error ? "Retry audio playback" : playing || loading ? "Pause audio" : "Play audio"} onClick={() => void toggle()} className="size-11 shrink-0 rounded-full">
        {loading ? <Loader2 className="size-4 animate-spin" /> : error ? <RotateCcw className="size-4" /> : playing ? <Pause className="size-4 fill-current" /> : <Play className="ms-0.5 size-4 fill-current" />}
      </Button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold"><AudioLines aria-hidden className="size-3.5 shrink-0 text-accent" /><span className="truncate">{voiceNote ? "Voice message" : name}</span></div>
        <Slider aria-label="Audio playback position" minValue={0} maxValue={duration || 1} step={0.1} value={Math.min(time, duration || 1)} isDisabled={!duration || error}
          onChange={value => { scrubbing.current = true; seek(value); }} onChangeEnd={value => { seek(value); scrubbing.current = false; }} className="w-full py-2">
          <Slider.Track className="h-1.5 rounded-full"><Slider.Fill /><Slider.Thumb className="size-3" /></Slider.Track>
        </Slider>
        <div className="text-[11px] leading-none tabular-nums text-muted">
          {clock(time)} <span aria-hidden="true">/</span> {duration ? clock(Math.max(1, Math.round(duration))) : "–:––"}
        </div>
      </div>
      <Button variant="ghost" size="sm" aria-label={`Playback speed ${rate} times. Change speed`} onClick={() => { const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(next); if (audio.current) audio.current.playbackRate = next; }} className="h-10 min-w-10 shrink-0 rounded-full bg-surface-secondary px-2 text-xs font-semibold tabular-nums">{rate}×</Button>
    </div>
    {(error || loading) && <p role="status" className="mt-2 text-xs text-muted">{error ? "Couldn’t play audio. Tap retry." : "Loading audio…"}</p>}
  </div>;
}
