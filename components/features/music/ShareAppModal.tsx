"use client";

import Image from "next/image";
import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

const APP_URL = "https://zyrava.vercel.app";
const DEFAULT_ART = "/share-with-friends.png";
const invitation = { title: "Zyrava", text: "Listen with me on Zyrava.", url: APP_URL };

export function ShareAppModal({ artworkVersion, onClose }: {
  artworkVersion: string | null;
  onClose: () => void;
}) {
  const [failedArtwork, setFailedArtwork] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [showApps, setShowApps] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const src = artworkVersion && artworkVersion !== failedArtwork
    ? "/api/home-feed/share-artwork/" + encodeURIComponent(artworkVersion) : DEFAULT_ART;

  async function share() {
    setStatus("");
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(invitation))) {
        await navigator.share(invitation);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    setShowApps(true);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(APP_URL);
      setManualCopy(false);
      setStatus("Link copied.");
    } catch {
      setManualCopy(true);
      setStatus("Select the link below to copy it.");
    }
  }

  return <Modal open onClose={onClose} title="Share with your friends" size="sm">
    <div className="grid gap-3">
      <button type="button" onClick={share} aria-label="Share Zyrava with your friends"
        className="snow-card group flex min-w-0 items-stretch overflow-hidden rounded-2xl bg-[#702da5] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        <span className="flex flex-1 flex-col justify-end gap-2 p-4 text-white">
          <span className="text-xs font-bold tracking-widest text-[#e3eb83]">ZYRAVA</span>
          <span className="text-xl font-semibold leading-tight">Listen with me.</span>
        </span>
        <Image src={src} width={600} height={745} alt="" loading="eager" onError={() => setFailedArtwork(artworkVersion)}
          className="h-[clamp(7rem,26dvh,12rem)] w-1/2 object-contain motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]" />
      </button>
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={share}><Share2 aria-hidden className="size-4" />Share</Button>
        <Button variant="secondary" onClick={copy}><Copy aria-hidden className="size-4" />Copy link</Button>
      </div>
      {showApps && <div aria-label="Sharing options" className="flex flex-wrap gap-2">
        <a className={buttonClasses("outline", "sm")} href={"https://wa.me/?text=" + encodeURIComponent(invitation.text + " " + APP_URL)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        <a className={buttonClasses("outline", "sm")} href={"mailto:?subject=Zyrava&body=" + encodeURIComponent(invitation.text + " " + APP_URL)}>Email</a>
      </div>}
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
      {manualCopy && <input aria-label="Zyrava app link" className="w-full rounded-lg bg-surface-secondary p-2" readOnly value={APP_URL} onFocus={e => e.target.select()} />}
    </div>
  </Modal>;
}
