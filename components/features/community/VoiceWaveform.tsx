"use client";

import { useEffect, useRef } from "react";
import { voiceLevel } from "@/lib/voice-recording";

/** Draw a short history of microphone power without re-rendering the composer. */
export function VoiceWaveform({ analyser }: { analyser: AnalyserNode }) {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    const line = path.current;
    if (!line?.ownerSVGElement) return;
    const samples = new Float32Array(analyser.fftSize);
    const levels = new Float32Array(320);
    let bars = 40;
    const resize = new ResizeObserver(([entry]) => {
      bars = Math.max(1, Math.min(levels.length, Math.floor(entry.contentRect.width / 5)));
    });
    resize.observe(line.ownerSVGElement);
    const interval = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 125 : 50;
    let frame: number;
    let previous = -Infinity;
    const draw = (time: number) => {
      if (time - previous >= interval) {
        previous = time;
        analyser.getFloatTimeDomainData(samples);
        levels.copyWithin(0, 1);
        levels[levels.length - 1] = voiceLevel(samples);
        let d = "";
        for (let i = 0; i < bars; i++) {
          const half = .5 + Math.round(levels[levels.length - bars + i] * 13);
          const x = ((i + .5) * 160 / bars).toFixed(2);
          d += `M${x} ${16 - half}v${2 * half}`;
        }
        line.setAttribute("d", d);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [analyser]);

  return <svg viewBox="0 0 160 32" preserveAspectRatio="none" aria-hidden="true" className="h-8 min-w-0 flex-1 text-accent">
    <path ref={path} stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg>;
}
