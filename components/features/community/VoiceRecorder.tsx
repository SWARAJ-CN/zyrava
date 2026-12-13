"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { ChevronLeft, Loader2, LockKeyhole, Mic, Square, Trash2 } from "lucide-react";
import { focusMedia } from "@/lib/media-focus";
import { startVoiceRecording } from "@/lib/voice-recording";
import { Button, buttonClasses } from "@/components/ui/Button";
import { VoiceWaveform } from "./VoiceWaveform";

type Stage = "idle" | "requesting" | "recording" | "processing";
type Props = {
  picker?: boolean;
  onPreview: (file: File, duration: number) => void;
  onActiveChange: (active: boolean) => void;
  onError: (message: string) => void;
};

export function VoiceRecorder({ picker = false, onPreview, onActiveChange, onError }: Props) {
  const session = useRef<ReturnType<typeof startVoiceRecording> | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const startedOnPress = useRef(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [locked, setLocked] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const active = stage !== "idle";

  useEffect(() => { onActiveChange(active); }, [active, onActiveChange]);

  const reset = useCallback(() => {
    gesture.current = null;
    session.current = null;
    setAnalyser(null);
    setStage("idle");
  }, []);
  const cancel = useCallback(() => {
    session.current?.cancel();
    reset();
  }, [reset]);

  useEffect(() => {
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      session.current?.cancel();
    };
  }, [cancel]);

  const start = (handsFree: boolean) => {
    if (session.current) return;
    onError("");
    setStage("requesting");
    setLocked(handsFree);
    setSeconds(0);
    focusMedia("voice-recording");
    session.current = startVoiceRecording({
      onStart: meter => { setAnalyser(meter); setStage("recording"); },
      onTime: setSeconds,
      onProcessing: () => setStage("processing"),
      onPreview: (file, duration) => { reset(); onPreview(file, duration); },
      onError: message => { reset(); onError(message); },
    });
  };

  const press = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    startedOnPress.current = !session.current;
    if (session.current) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    } catch { /* Tap-to-record still works without pointer capture. */ }
    start(!gesture.current);
  };
  const release = (event: PointerEvent<HTMLButtonElement>) => {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    // Permission UI can interrupt capture or consume the entire hold. Count
    // actual recording time so a release cannot finalize an empty note.
    if (session.current && session.current.elapsed() >= 350) session.current.stop();
    else setLocked(true);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    if (event.clientX - g.x < -75) cancel();
    else if (event.clientY - g.y < -65) {
      gesture.current = null;
      setLocked(true);
    }
  };

  if (picker && !active) {
    return <Button onClick={() => start(true)} className="h-12 w-full justify-start gap-3 rounded-xl text-sm">
      <span className="grid size-7 place-items-center"><Mic className="size-5" /></span>Record voice
    </Button>;
  }

  const busy = stage === "requesting" || stage === "processing";
  const label = !active ? "Record voice message" : busy ? (stage === "requesting" ? "Opening microphone" : "Preparing preview")
    : picker ? "Stop recording" : "Stop and preview voice message";
  return <div className={active ? "flex min-w-0 flex-1 items-center gap-2" : "shrink-0"}>
    {active && <>
      <Button variant="ghost" size="icon" aria-label="Discard voice recording" onClick={cancel} className="size-11 shrink-0 rounded-full text-danger"><Trash2 className="size-5" /></Button>
      <div className="min-w-0 flex-1">
        {busy ? <p role="status" className="text-xs text-muted">{stage === "requesting" ? "Allow microphone access…" : "Preparing preview…"}</p> : <>
          <div className="flex h-8 items-center gap-2">
            <span className="size-2 shrink-0 rounded-full bg-red-400 motion-safe:animate-pulse" />
            <span className="sr-only" role="status">Recording voice message</span>
            <span className="text-sm font-semibold tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
            {locked && !picker && <LockKeyhole className="size-3.5 shrink-0 text-muted" />}
            {analyser && <VoiceWaveform analyser={analyser} />}
          </div>
          <p className="flex items-center gap-1 text-[11px] text-muted">{locked ? "Stop to review" : <><ChevronLeft className="size-3" />Slide left to cancel · up to lock</>}</p>
        </>}
      </div>
    </>}
    <button type="button" aria-label={label} aria-disabled={busy} title={active ? label : "Tap to record or hold and slide up to lock"}
      className={buttonClasses("primary", "icon", "voice-record-control size-11 shrink-0 rounded-full")}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onClick={event => {
        // A pointer press starts immediately. Ignore its trailing click, but
        // keep keyboard and assistive-technology activation available.
        if (event.detail && startedOnPress.current) return;
        if (!session.current) start(true);
        else if (stage === "recording") session.current.stop();
      }}>
      {busy ? <Loader2 className="size-5 animate-spin" /> : active ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
    </button>
  </div>;
}
