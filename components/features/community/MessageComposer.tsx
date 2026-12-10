"use client";
import { ProgressBar, TextArea } from "@heroui/react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Paperclip, X, Send, Loader2, Reply, Smile } from "lucide-react";
import { AttachmentPicker } from "./AttachmentPicker";
import { AudioMessagePlayer } from "./AudioMessagePlayer";
import { VoiceRecorder } from "./VoiceRecorder";
import { Button } from "@/components/ui/Button";
import { ChristmasIcon } from "@/components/ui/ChristmasIcon";
import { useAuth } from "@/components/providers/AuthProvider";
import { focusMedia } from "@/lib/media-focus";
import { discardMedia, uploadMedia, validateFile, type MediaAttachment } from "@/lib/media";
import { MAX_CHAT_MESSAGE, type MessageItem } from "@/lib/community";

import { CHAT_STICKERS, stickerText, type ChatSticker } from "@/lib/chat-stickers";

const ChatEmojiPicker = dynamic(() => import("./ChatEmojiPicker"), {
  loading: () => <p role="status" className="p-2 text-sm text-muted">Loading emoji…</p>,
});

export function MessageComposer({ conversationId, name, draft, setDraft, onSend, onTyping, onStopTyping, reply, onCancelReply }: {
  conversationId: string; name: string; draft: string; setDraft: (value: string) => void;
  onSend: (text: string, attachment?: MediaAttachment) => Promise<boolean>; onTyping: () => void; onStopTyping: () => void;
  reply?: MessageItem | null; onCancelReply?: () => void;
}) {
  const { showXmasUi } = useAuth();
  const [pickerAnchor, setPickerAnchor] = useState<HTMLElement | null>(null);
  const attachmentButton = useRef<HTMLButtonElement>(null);
  const [palette, setPalette] = useState<"Emoji" | "Stickers" | null>(null);
  const [recording, setRecording] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null);
  const readyRef = useRef<MediaAttachment | null>(null);
  const [selected, setSelected] = useState<{ file: File; preview: string; kind: string; duration: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  useEffect(() => () => { controller.current?.abort(); if (readyRef.current) void discardMedia(readyRef.current.id); }, []);
  useEffect(() => () => { if (selected) URL.revokeObjectURL(selected.preview); }, [selected]);
  const remove = () => {
    controller.current?.abort(); controller.current = null;
    if (readyRef.current) void discardMedia(readyRef.current.id);
    readyRef.current = null; setSelected(null); setUploading(false); setError("");
  };
  const choose = (file: File, duration = 0) => {
    remove(); setRecording(false);
    try { const kind = validateFile(file); setSelected({ file, preview: URL.createObjectURL(file), kind, duration }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Choose a supported file."); }
  };
  const insertEmoji = (emoji: string) => {
    const start = textarea.current?.selectionStart ?? draft.length;
    const end = textarea.current?.selectionEnd ?? start;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    if (next.length > MAX_CHAT_MESSAGE) return;
    setDraft(next); onTyping();
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };
  const sendSticker = async (sticker: ChatSticker) => {
    if (sendingRef.current || selected || recording) return;
    sendingRef.current = true; setSending(true); setPalette(null); setError(""); onStopTyping();
    try { await onSend(stickerText(sticker)); }
    catch { setError("Couldn't send this sticker. Try again."); }
    finally { sendingRef.current = false; setSending(false); }
  };
  const submit = async () => {
    if (sendingRef.current || recording || !draft.trim() && !selected) return;
    sendingRef.current = true; setSending(true); setPalette(null); setError("");
    const abort = new AbortController(); controller.current = abort;
    try {
      let media: MediaAttachment | undefined;
      if (selected) {
        setUploading(true); setProgress(0);
        media = await uploadMedia(selected.file, { purpose: "chat", conversation: conversationId, signal: abort.signal, onProgress: setProgress });
        if (abort.signal.aborted || controller.current !== abort) { void discardMedia(media.id); return; }
        readyRef.current = media;
      }
      if (abort.signal.aborted) return;
      // The optimistic message owns this upload, including failed-send retries.
      readyRef.current = null; setSelected(null); setUploading(false);
      const text = draft; setDraft(""); onStopTyping();
      await onSend(text, media);
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Couldn't upload. Please try again.");
    } finally { sendingRef.current = false; setSending(false); setUploading(false); textarea.current?.focus(); }
  };
  return <footer className="community-composer max-h-[60dvh] flex-none overflow-y-auto border-t border-dock-line bg-background px-3 py-3 sm:px-6">
    {reply ? <div className="mb-3 flex items-center gap-3 rounded-xl border-l-2 border-accent bg-surface-secondary p-3"><Reply className="size-4 shrink-0 text-accent" /><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-accent">Replying to {reply.mine ? "yourself" : name}</p><p className="truncate text-xs text-muted">{reply.text || (reply.attachment?.kind === "image" ? "Photo" : reply.attachment?.kind === "video" ? "Video" : "Voice message")}</p></div><Button variant="ghost" size="icon" onClick={onCancelReply} aria-label="Cancel reply" className="size-8"><X className="size-4" /></Button></div> : null}
    {selected ? <div className="mb-3 overflow-hidden rounded-2xl border border-dock-line bg-surface-secondary/40 p-3">
      <div className="mb-3 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{selected.file.name.startsWith("Voice note ") ? "Voice message" : selected.file.name}</p><p role="status" className="mt-1 text-[11px] text-muted">{uploading ? progress >= 95 ? "Finishing upload…" : `Uploading ${progress}%` : "Preview · not sent yet"}</p></div><Button variant="ghost" size="icon" onClick={remove} aria-label={uploading ? "Cancel upload" : "Remove attachment"} className="size-9 rounded-full"><X className="size-4" /></Button></div>
      {selected.kind === "image" ? <Image src={selected.preview} unoptimized loading="eager" width={640} height={480} alt="Attachment preview" className="max-h-52 w-full rounded-xl object-contain" />
        : selected.kind === "video" ? <video src={selected.preview} controls playsInline preload="metadata" aria-label="Video preview" className="max-h-52 w-full rounded-xl" onPlay={() => focusMedia("attachment-preview")} />
        : <AudioMessagePlayer key={selected.preview} src={selected.preview} name="Voice note preview" durationHint={selected.duration} />}
      {uploading ? <ProgressBar aria-label="Upload progress" value={progress} maxValue={100} className="mt-3 w-full"><ProgressBar.Track className="h-1"><ProgressBar.Fill /></ProgressBar.Track></ProgressBar> : null}
    </div> : null}
    {error ? <p role="alert" className="mb-2 text-xs text-danger-soft-foreground">{error}</p> : null}
    {pickerAnchor ? <AttachmentPicker anchor={pickerAnchor} onClose={() => setPickerAnchor(null)} onChoose={(file, duration) => { setPickerAnchor(null); choose(file, duration); }} /> : null}
    {palette && !recording ? <div className="mb-2 rounded-xl border border-dock-line bg-surface p-2">
      <div className="mb-2 flex items-center gap-1">
        {(["Emoji", "Stickers"] as const).map(tab => <button type="button" key={tab} aria-pressed={palette === tab}
          className="snow-tab min-h-10 rounded-full px-3 text-sm font-semibold aria-pressed:bg-accent-soft" onClick={() => setPalette(tab)}>{tab}</button>)}
        <button type="button" className="ms-auto grid size-10 place-items-center" aria-label="Close picker" onClick={() => setPalette(null)}><X className="size-4" /></button>
      </div>
      {palette === "Emoji" ? <ChatEmojiPicker disabled={sending} onPick={insertEmoji} /> : (
        <div className="scrollbar-none flex max-h-40 flex-wrap gap-1 overflow-y-auto" role="group" aria-label="Stickers">
          {CHAT_STICKERS.map(sticker => <button type="button" key={sticker.id} disabled={sending || !!selected}
            aria-label={`Send ${sticker.label} sticker`} title={`Send ${sticker.label} sticker`}
            className="rounded-lg p-1 hover:bg-surface-secondary disabled:opacity-40" onClick={() => void sendSticker(sticker)}>
            <Image src={sticker.image} alt="" width={64} height={64} unoptimized className="size-16 rounded-md object-contain" />
          </button>)}
        </div>
      )}
    </div> : null}
    <div className="flex items-end gap-1 sm:gap-2">
      {!recording && <Button variant="ghost" size="icon" disabled={sending} aria-label="Emoji and stickers" aria-expanded={!!palette}
        onClick={() => { setPickerAnchor(null); setPalette(palette ? null : "Emoji"); }} className="size-10 shrink-0 rounded-xl">
        {showXmasUi ? <ChristmasIcon motif="gift" className="size-6" /> : <Smile className="size-5" />}
      </Button>}
      <Button ref={attachmentButton} variant="ghost" size="icon" hidden={recording} disabled={sending} onClick={() => { setPalette(null); setPickerAnchor(current => current ? null : attachmentButton.current); }} aria-haspopup="dialog" aria-expanded={!!pickerAnchor} aria-label="Attach image, video or audio" title="Attach image, video or audio" className={`${recording ? "hidden" : ""} size-11 shrink-0 rounded-xl text-muted hover:bg-surface-secondary hover:text-foreground`}><Paperclip className="size-5" /></Button>
      <TextArea ref={textarea} value={draft} rows={1} hidden={recording} disabled={sending} maxLength={MAX_CHAT_MESSAGE} aria-label={`Message to ${name}`} placeholder={selected ? "Add a caption…" : "Write a message…"}
        onChange={event => { setDraft(event.target.value); onTyping(); }} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }}
        className={`${recording ? "hidden" : ""} max-h-32 min-h-11 min-w-0 flex-1 resize-y rounded-2xl border border-dock-line bg-surface-secondary/50 px-3 py-2.5 text-base text-foreground outline-none focus:border-brand`} />
      {!selected && !draft.trim() && !sending ? <VoiceRecorder onPreview={choose} onActiveChange={setRecording} /> : !selected ? <Button onClick={() => void submit()} disabled={sending} size="icon" aria-label="Send message" className="size-11 shrink-0 rounded-full">{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}</Button> : null}
    </div>
    {selected ? <Button onClick={() => void submit()} disabled={sending} className="mt-3 h-11 w-full gap-2 rounded-xl text-sm">{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{sending ? "Sending…" : "Confirm & send"}</Button> : null}
  </footer>;
}
