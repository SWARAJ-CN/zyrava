"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

type Point = { x: number; y: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ProfilePhotoCropper({ file, onChoose, onCancel }: {
  file: File;
  onChoose: (file: File) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ id: number; position: Point } | null>(null);
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [center, setCenter] = useState<Point>({ x: 0.5, y: 0.5 });
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => setSource(image);
    image.onerror = () => setError("This browser can’t preview this file. Use the original or choose another photo.");
    image.src = url;
    return () => {
      image.onload = null;
      image.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const width = source?.naturalWidth ?? 1;
  const height = source?.naturalHeight ?? 1;
  const side = Math.min(width, height) / zoom;
  const left = clamp(center.x * width - side / 2, 0, width - side);
  const top = clamp(center.y * height - side / 2, 0, height - side);
  const resolution = Math.min(640, Math.max(1, Math.round(side)));

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!source || !context) return;
    context.clearRect(0, 0, resolution, resolution);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, left, top, side, side, 0, 0, resolution, resolution);
  }, [source, left, top, side, resolution]);

  // Distances are fractions of the preview, independent of screen size.
  function move(dx: number, dy: number) {
    setCenter(previous => {
      const pan = (fraction: number, dimension: number, distance: number) => {
        const margin = side / (2 * dimension);
        const start = clamp(fraction, margin, 1 - margin);
        return clamp(start - distance * side / dimension, margin, 1 - margin);
      };
      return { x: pan(previous.x, width, dx), y: pan(previous.y, height, dy) };
    });
  }

  function useCrop() {
    const preview = canvas.current;
    if (!preview || !source || exporting) return;
    setExporting(true);
    preview.toBlob(blob => {
      if (!preview.isConnected) return;
      if (!blob) {
        setExporting(false);
        setError("Couldn’t prepare the crop. Try again or use the original.");
        return;
      }
      onChoose(new File([blob], "profile-photo.png", { type: blob.type }));
    }, "image/png");
  }

  return <Modal open title="Adjust profile photo" size="sm" onClose={onCancel}
    footer={<>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button variant="secondary" disabled={exporting} onClick={() => onChoose(file)}>Use original</Button>
      <Button disabled={!source} loading={exporting} onClick={useCrop}>Use crop</Button>
    </>}>
    <div className="space-y-4">
      {source && <>
        <p id="crop-instructions" className="text-sm text-muted">Drag the photo or use the arrow keys to position it inside the circle.</p>
        <canvas ref={canvas} width={resolution} height={resolution} tabIndex={0}
          aria-label="Profile photo crop preview" aria-describedby="crop-instructions"
          className="mx-auto block aspect-square w-full max-w-72 cursor-grab touch-none rounded-full bg-default ring-1 ring-separator focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            pointer.current = { id: event.pointerId, position: { x: event.clientX, y: event.clientY } };
          }}
          onPointerMove={event => {
            if (pointer.current?.id !== event.pointerId) return;
            const previous = pointer.current.position;
            const size = event.currentTarget.getBoundingClientRect().width;
            move((event.clientX - previous.x) / size, (event.clientY - previous.y) / size);
            pointer.current.position = { x: event.clientX, y: event.clientY };
          }}
          onLostPointerCapture={() => { pointer.current = null; }}
          onKeyDown={event => {
            const step = event.shiftKey ? 0.1 : 0.025;
            const directions: Record<string, Point> = {
              ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
              ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
            };
            const direction = directions[event.key];
            if (!direction) return;
            event.preventDefault();
            move(direction.x, direction.y);
          }} />
        <label className="block text-sm font-medium">
          <span className="flex justify-between">Zoom <span aria-hidden className="tabular-nums text-muted">{Math.round(zoom * 100)}%</span></span>
          <input type="range" min={1} max={3} step={0.05} value={zoom} aria-label="Zoom" aria-valuetext={Math.round(zoom * 100) + "%"}
            onChange={event => setZoom(Number(event.target.value))} className="h-10 w-full accent-accent" />
        </label>
        {file.type === "image/gif" && <p className="text-xs text-muted">Cropping saves a still image. Use the original to keep animation.</p>}
      </>}
      {!source && !error && <p role="status" className="py-8 text-center text-sm text-muted">Loading photo…</p>}
      {error && <p role="alert" className="text-sm text-danger-soft-foreground">{error}</p>}
    </div>
  </Modal>;
}
