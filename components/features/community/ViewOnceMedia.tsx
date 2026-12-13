"use client";
import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleDot, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiError } from "@/lib/api";
import type { MessageItem } from "@/lib/community";
import type { MediaKind } from "@/lib/media";
import { VideoMessagePlayer } from "./VideoMessagePlayer";
import { focusMedia } from "@/lib/media-focus";

function endSession(url: string) {
  void fetch(url + "/end", { method: "POST", credentials: "same-origin", keepalive: true }).catch(() => {});
}

export function ViewOnceMedia({ message, kind }: { message: MessageItem; kind: MediaKind }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(true);
  const session = useRef("");
  const requesting = useRef(false);
  const [url, setUrl] = useState("");
  const [opened, setOpened] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const label = { image: "photo", video: "video", audio: "audio" }[kind];
  const finish = useCallback(() => {
    if (session.current) endSession(session.current);
    session.current = "";
    setUrl("");
  }, []);
  useEffect(() => {
    active.current = true;
    const leave = () => { active.current = false; finish(); };
    const resume = () => { active.current = true; };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    return () => {
      active.current = false;
      if (session.current) endSession(session.current);
      session.current = "";
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
    };
  }, [finish]);
  useLayoutEffect(() => {
    if (url && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [url]);
  const consumed = opened || !!message.openedAt;
  const open = async () => {
    if (requesting.current || consumed || message.mine) return;
    requesting.current = true;
    setLoading(true); setError("");
    try {
      const result = await apiFetch<{ url: string }>("/api/community/message/open", {
        method: "POST", body: { conversationId: message.conversationId, messageId: message.id },
      });
      if (!active.current) { endSession(result.url); return; }
      session.current = result.url;
      setOpened(true); setUrl(result.url);
    } catch (cause) {
      if (active.current) {
        if (cause instanceof ApiError && cause.status === 410) setOpened(true);
        else setError("Couldn’t open media. Try again.");
      }
    } finally { requesting.current = false; if (active.current) setLoading(false); }
  };
  const mediaProps = { src: url, controls: true, playsInline: true, controlsList: "nodownload", onEnded: finish,
    onPlay: () => focusMedia("view-once-" + message.id), onError: () => setError("Couldn’t load this media.") };
  return <>
    <Button variant="ghost" loading={loading} disabled={message.mine || consumed} onClick={() => void open()} className="gap-2 rounded-xl text-inherit">
      <CircleDot className="size-5" />{consumed ? "Opened" : message.mine ? "View-once " + label : "Open " + label + " once"}
    </Button>
    {error && !url && <p role="alert" className="text-xs">{error}</p>}
    {url && <dialog ref={dialog} aria-label={`View-once ${label}`} onCancel={event => { event.stopPropagation(); event.preventDefault(); finish(); }}
      onPointerDown={event => event.stopPropagation()} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
      className="fixed inset-0 m-auto w-[min(92vw,40rem)] rounded-2xl bg-surface p-4 text-foreground backdrop:bg-black/75">
      <header className="mb-3 flex items-center justify-between"><h2 className="font-semibold">View-once {label}</h2><Button size="icon" variant="ghost" onClick={finish} aria-label="Close media"><X className="size-5" /></Button></header>
      {kind === "image" ? <Image src={url} unoptimized alt="View-once photo" width={1200} height={900} className="max-h-[75dvh] w-full object-contain" onError={mediaProps.onError} /> :
        kind === "video" ? <VideoMessagePlayer key={url} src={url} name="View-once video" mode="once" onEnded={finish} /> : <audio {...mediaProps} className="w-full" />}
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    </dialog>}
  </>;
}
