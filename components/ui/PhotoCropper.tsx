"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

import { Check, Move, RectangleHorizontal, RectangleVertical, Square, ZoomIn } from "lucide-react";
import styles from "./PhotoCropper.module.css";

const frames = [
  { label: "Square", ratio: 1, Icon: Square },
  { label: "Portrait", ratio: 3 / 4, Icon: RectangleVertical },
  { label: "Landscape", ratio: 4 / 3, Icon: RectangleHorizontal },
];

type Point = { x: number; y: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function PhotoCropper({ file, chat = false, onChoose, onCancel }: {
  file: File;
  chat?: boolean;
  onChoose: (file: File) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ id: number; position: Point } | null>(null);
  const [animationHint, setAnimationHint] = useState(file.type === "image/gif");
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [center, setCenter] = useState<Point>({ x: 0.5, y: 0.5 });
  const [aspect, setAspect] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => setSource(image);
    image.onerror = () => setError("This browser can’t preview this file. Use the original or choose another photo.");
    image.src = url;
    let mounted = true;
    if (chat && ["image/png", "image/webp", "image/avif"].includes(file.type)) {
      void file.slice(0, 65536).text().then(header => {
        if (mounted) setAnimationHint(/acTL|ANIM|avis/.test(header));
      }).catch(() => {});
    }
    return () => {
      mounted = false;
      image.onload = null;
      image.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file, chat]);

  const width = source?.naturalWidth ?? 1;
  const height = source?.naturalHeight ?? 1;
  const cropWidth = Math.min(width, height * aspect) / zoom;
  const cropHeight = cropWidth / aspect;
  const left = clamp(center.x * width - cropWidth / 2, 0, width - cropWidth);
  const top = clamp(center.y * height - cropHeight / 2, 0, height - cropHeight);
  const scale = Math.min(1, (chat ? 1600 : 640) / Math.max(cropWidth, cropHeight));
  const outputWidth = Math.max(1, Math.round(cropWidth * scale));
  const outputHeight = Math.max(1, Math.round(cropHeight * scale));

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!source || !context) return;
    context.clearRect(0, 0, outputWidth, outputHeight);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, left, top, cropWidth, cropHeight, 0, 0, outputWidth, outputHeight);
  }, [source, left, top, cropWidth, cropHeight, outputWidth, outputHeight]);

  // Distances are fractions of the preview, independent of screen size.
  function move(dx: number, dy: number) {
    setCenter(previous => {
      const pan = (fraction: number, dimension: number, distance: number, span: number) => {
        const margin = span / (2 * dimension);
        const start = clamp(fraction, margin, 1 - margin);
        return clamp(start - distance * span / dimension, margin, 1 - margin);
      };
      return { x: pan(previous.x, width, dx, cropWidth), y: pan(previous.y, height, dy, cropHeight) };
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
      onChoose(new File([blob], chat ? file.name.replace(/(\.[^.]*)?$/, "-crop.png") : "profile-photo.png", { type: blob.type }));
    }, "image/png");
  }

  return <Modal open className={styles.editor} title={chat ? "Crop image" : "Adjust profile photo"} size="md" onClose={onCancel}
    description={<span className="block truncate" title={file.name}>{file.name}</span>}
    footer={<>
      <Button variant="secondary" className="h-11 flex-1 rounded-xl" disabled={exporting} onClick={() => onChoose(file)}>Use original</Button>
      <Button className="h-11 flex-1 gap-2 rounded-xl" disabled={!source} loading={exporting} onClick={useCrop}><Check aria-hidden className="size-4" />Use crop</Button>
    </>}>
    <div>
      {source && <>
        <div className={styles.stage}>
          <div className={styles.frame} style={{ "--crop-ratio": aspect } as CSSProperties}>
            <div aria-hidden className={styles.surround} style={{
              backgroundImage: `url("${source.src}")`, width: `${100 * width / cropWidth}%`, height: `${100 * height / cropHeight}%`,
              left: `${-100 * left / cropWidth}%`, top: `${-100 * top / cropHeight}%`,
            }} />
            <canvas ref={canvas} width={outputWidth} height={outputHeight} tabIndex={0}
              aria-label={chat ? "Image crop preview" : "Profile photo crop preview"} aria-describedby="crop-instructions"
              className={`${styles.canvas} ${chat ? "" : "rounded-full"}`}
              onPointerDown={event => {
                if (!event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                pointer.current = { id: event.pointerId, position: { x: event.clientX, y: event.clientY } };
              }}
              onPointerMove={event => {
                if (pointer.current?.id !== event.pointerId) return;
                const previous = pointer.current.position;
                const size = event.currentTarget.getBoundingClientRect();
                move((event.clientX - previous.x) / size.width, (event.clientY - previous.y) / size.height);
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
            <span aria-hidden className={chat ? styles.guides : styles.circle} />
          </div>
        </div>
        <p id="crop-instructions" className={styles.hint}><Move aria-hidden size={13} />Drag to reframe<span className="sr-only"> or use the arrow keys</span></p>
        {chat && <div role="group" aria-label="Crop aspect ratio" className={styles.ratios}>
          {frames.map(({ label, ratio, Icon }) => <button type="button" key={label} aria-pressed={aspect === ratio} onClick={() => setAspect(ratio)}>
            <Icon size={15} aria-hidden />{label}
          </button>)}
        </div>}
        <label className={styles.zoom}>
          <span className="flex items-center gap-2"><ZoomIn aria-hidden size={16} />Zoom</span>
          <input type="range" min={1} max={3} step={0.05} value={zoom} aria-label="Zoom" aria-valuetext={Math.round(zoom * 100) + "%"}
            onChange={event => setZoom(Number(event.target.value))} />
          <span className={styles.value}>{Math.round(zoom * 100)}%</span>
        </label>
        {animationHint && <p className="text-xs text-muted">Cropping saves a still frame. Use the original to keep the animation.</p>}
      </>}
      {!source && !error && <p role="status" className="py-8 text-center text-sm text-muted">Loading photo…</p>}
      {error && <p role="alert" className="text-sm text-danger-soft-foreground">{error}</p>}
    </div>
  </Modal>;
}
