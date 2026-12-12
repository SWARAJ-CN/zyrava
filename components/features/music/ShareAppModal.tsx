"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SHARE_SITE_URL } from "@/lib/song-share";
import styles from "./ShareAppModal.module.css";

const DEFAULT_ART = "/share-with-friends.png";
const invitation = `Listen with me on Zyrava.\n${SHARE_SITE_URL}`;

type Artwork = { url: string; file: File };

export function ShareAppModal({ artworkVersion, onClose }: {
  artworkVersion: string | null;
  onClose: () => void;
}) {
  const [art, setArt] = useState<Artwork | null>(null);
  const [artError, setArtError] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [status, setStatus] = useState("");

  // Prepare the attachment before the tap that opens the native share sheet.
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function prepare() {
      const sources = artworkVersion
        ? ["/api/home-feed/share-artwork/" + encodeURIComponent(artworkVersion), DEFAULT_ART]
        : [DEFAULT_ART];
      for (const src of sources) {
        try {
          const response = await fetch(src, { signal: controller.signal });
          if (!response.ok) throw new Error("Artwork unavailable");
          const blob = await response.blob();
          if (controller.signal.aborted) return;
          const jpeg = src !== DEFAULT_ART;
          const file = new File([blob], jpeg ? "zyrava-invitation.jpg" : "zyrava-invitation.png",
            { type: jpeg ? "image/jpeg" : "image/png" });
          objectUrl = URL.createObjectURL(file);
          const preview = new window.Image();
          preview.src = objectUrl;
          await preview.decode();
          if (!controller.signal.aborted) setArt({ file, url: objectUrl });
          return;
        } catch {
          if (controller.signal.aborted) return;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = undefined;
        }
      }
      setArtError(true);
    }
    void prepare();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [artworkVersion]);

  async function share() {
    if (sharing) return;
    setStatus("");
    setSharing(true);
    try {
      const attachment = art && { title: "Zyrava", text: invitation, files: [art.file] };
      if (navigator.share) {
        await navigator.share(attachment && navigator.canShare?.(attachment)
          ? attachment
          : { title: "Zyrava", text: "Listen with me on Zyrava.", url: SHARE_SITE_URL });
      } else {
        await navigator.clipboard.writeText(invitation);
        setStatus("Invitation link copied.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setStatus("Select the link on the card to share it.");
      }
    } finally {
      setSharing(false);
    }
  }

  return <Modal open onClose={onClose} title="Share with your friends" size="sm">
    <div className="grid min-w-0 gap-4">
      <div className="overflow-hidden rounded-2xl border border-separator bg-surface">
        {art ? <div className="bg-surface-secondary">
          <Image src={art.url} unoptimized alt="Zyrava invitation artwork" width={600} height={745}
            className={`${styles.artworkFrame} block w-full object-contain`} />
        </div> : <div role="status" data-preparing={artError ? undefined : true}
          className={`${styles.artworkFrame} grid place-content-center gap-2 bg-surface-secondary px-3 text-center text-sm text-muted`}>
          {artError ? "Invitation image unavailable." : "Preparing artwork…"}
        </div>}
        <div className="grid gap-0.5 px-4 py-3">
          <p className="text-lg font-semibold tracking-tight">Listen with me on Zyrava.</p>
          <p className="select-all text-xs text-muted">{SHARE_SITE_URL}</p>
        </div>
      </div>
      <Button type="button" className="w-full" disabled={(!art && !artError) || sharing} onClick={share}>
        <Share2 aria-hidden className="size-4" />Share
      </Button>
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </div>
  </Modal>;
}
