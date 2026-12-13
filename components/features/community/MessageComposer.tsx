"use client";

import { reviewDraft } from "@/lib/chat-drafts";
import { userMessage } from "@/lib/user-error";
import { TextArea } from "@heroui/react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { UNSAFE_PortalProvider } from "react-aria";
import { PhotoCropper } from "@/components/ui/PhotoCropper";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Paperclip, X, Send, Reply, Smile, Crop, CircleDot } from "lucide-react";
import { AttachmentPicker } from "./AttachmentPicker";
import { AudioMessagePlayer } from "./AudioMessagePlayer";
import { VoiceRecorder } from "./VoiceRecorder";
import { Button } from "@/components/ui/Button";
import { ChristmasIcon } from "@/components/ui/ChristmasIcon";
import { useAuth } from "@/components/providers/AuthProvider";
import { VideoMessagePlayer } from "./VideoMessagePlayer";
import { validateFile, type ChatFile } from "@/lib/media";
import { MAX_CHAT_MESSAGE, type MessageItem } from "@/lib/community";

import { CHAT_STICKERS, stickerText, type ChatSticker } from "@/lib/chat-stickers";

const ChatEmojiPicker = dynamic(() => import("./ChatEmojiPicker"), {
  loading: () => <p role="status" className="p-2 text-sm text-muted">Loading emoji…</p>,
});

export function MessageComposer({ name, safetyNotice, draft, rejection, setDraft, onSend, onTyping, onStopTyping, reply, onCancelReply }: {
  name: string; safetyNotice?: string | null; draft: string; rejection?: string; setDraft: (value: string) => void;
  onSend: (text: string, attachment?: ChatFile) => boolean; onTyping: () => void; onStopTyping: () => void;
  reply?: MessageItem | null; onCancelReply?: () => void;
}) {
  const { showXmasUi } = useAuth();
  const [pickerAnchor, setPickerAnchor] = useState<HTMLElement | null>(null);
  const attachmentButton = useRef<HTMLButtonElement>(null);
  const [palette, setPalette] = useState<"Emoji" | "Stickers" | null>(null);
  const [recording, setRecording] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [selected, setSelected] = useState<{ file: File; preview: string; kind: string; duration: number } | null>(null);
  const [viewOnce, setViewOnce] = useState(false);
  const [cropping, setCropping] = useState(false);
  const cropContainer = useCallback(() => attachmentButton.current?.closest("dialog") ?? document.body, []);
  const [error, setError] = useState("");
  const issue = useMemo(() => reviewDraft(draft), [draft]);
  const warning = issue?.message ?? rejection;
  useEffect(() => () => { if (selected) URL.revokeObjectURL(selected.preview); }, [selected]);

  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field || recording) return;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
    };
    fit();
    let previousWidth = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === previousWidth) return;
      previousWidth = field.clientWidth;
      fit();
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [draft, recording]);

  const remove = () => { setCropping(false); setViewOnce(false); setSelected(null); setError(""); };
  const choose = (file: File, duration = 0) => {
    remove(); setRecording(false);
    try { const kind = validateFile(file); setSelected({ file, preview: URL.createObjectURL(file), kind, duration }); }
    catch (cause) { setError(userMessage(cause, "Choose a supported file.")); }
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
  const sendSticker = (sticker: ChatSticker) => {
    if (selected || recording) return;
    if (!onSend(stickerText(sticker))) return;
    setPalette(null);
    setError("");
    onStopTyping();
  };
  const submit = () => {
    if (cropping || recording || (!draft.trim() && !selected)) return;
    // Both Enter and the send button use the check for this exact render.
    if (warning) {
      textarea.current?.focus();
      if (issue?.end) textarea.current?.setSelectionRange(issue.start, issue.end);
      return;
    }
    if (!onSend(draft, selected ? { file: selected.file, duration: selected.duration, viewOnce: viewOnce || undefined } : undefined)) return;
    remove();
    setDraft("");
    setPalette(null);
    setError("");
    onStopTyping();
    textarea.current?.focus();
  };
  return <footer className="community-composer max-h-[60dvh] flex-none overflow-y-auto border-t border-dock-line bg-background px-2 pt-1.5 sm:px-4">
    {reply ? <div className="mb-3 flex items-center gap-3 rounded-xl border-l-2 border-accent bg-surface-secondary p-3"><Reply className="size-4 shrink-0 text-accent" /><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-accent">Replying to {reply.mine ? "yourself" : name}</p><p className="truncate text-xs text-muted">{reply.text || (reply.attachment?.kind === "image" ? "Photo" : reply.attachment?.kind === "video" ? "Video" : "Voice message")}</p></div><Button variant="ghost" size="icon" onClick={onCancelReply} aria-label="Cancel reply" className="size-8"><X className="size-4" /></Button></div> : null}
    {selected ? <div className={`mb-3 overflow-hidden rounded-2xl p-3 ${selected.kind === "image" ? "border border-dock-line bg-surface-secondary/40" : ""}`}>
      <div className="mb-3 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{selected.file.name.startsWith("Voice note ") ? "Voice message" : selected.file.name}</p></div><Button variant="ghost" size="icon" onClick={remove} aria-label="Remove attachment" className="size-9 rounded-full"><X className="size-4" /></Button></div>
      {selected.kind === "image" ? <Image src={selected.preview} unoptimized loading="eager" width={640} height={480} alt="Attachment preview" className="max-h-52 w-full rounded-xl object-contain" />
        : selected.kind === "video" ? <VideoMessagePlayer key={selected.preview} src={selected.preview} name="Video preview" mode="preview" durationHint={selected.duration} />
        : <AudioMessagePlayer key={selected.preview} src={selected.preview} name="Voice note preview" durationHint={selected.duration} />}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {selected.kind === "image" && <Button variant="secondary" size="sm" onClick={() => setCropping(true)} className="gap-2 rounded-full"><Crop className="size-4" />Crop</Button>}
        <Button variant={viewOnce ? "primary" : "secondary"} size="sm" aria-pressed={viewOnce} onClick={() => setViewOnce(value => !value)} className="gap-2 rounded-full"><CircleDot className="size-4" />View once</Button>
      </div>
      {cropping && <UNSAFE_PortalProvider getContainer={cropContainer}>
        <PhotoCropper chat file={selected.file} onCancel={() => setCropping(false)} onChoose={file => {
          setCropping(false);
          if (file !== selected.file) setSelected({ ...selected, file, preview: URL.createObjectURL(file) });
        }} />
      </UNSAFE_PortalProvider>}
    </div> : null}
    {safetyNotice && !draft && !selected && <p id="chat-safety-note" className="mb-2 px-2 text-xs text-warning">{safetyNotice}</p>}
    {error ? <p role="alert" className="mb-2 text-xs text-danger-soft-foreground">{error}</p> : null}
    {pickerAnchor ? <AttachmentPicker anchor={pickerAnchor} onClose={() => setPickerAnchor(null)} onChoose={(file, duration) => { setPickerAnchor(null); choose(file, duration); }} /> : null}
    {palette && !recording ? <div className="mb-2 rounded-xl border border-dock-line bg-surface p-2">
      <div className="mb-2 flex items-center gap-1">
        {(["Emoji", "Stickers"] as const).map(tab => <button type="button" key={tab} aria-pressed={palette === tab}
          className="snow-tab min-h-10 rounded-full px-3 text-sm font-semibold aria-pressed:bg-accent-soft" onClick={() => setPalette(tab)}>{tab}</button>)}
        <button type="button" className="ms-auto grid size-10 place-items-center" aria-label="Close picker" onClick={() => setPalette(null)}><X className="size-4" /></button>
      </div>
      {palette === "Emoji" ? <ChatEmojiPicker disabled={false} onPick={insertEmoji} /> : (
        <div className="scrollbar-none flex max-h-40 flex-wrap gap-1 overflow-y-auto" role="group" aria-label="Stickers">
          {CHAT_STICKERS.map(sticker => <button type="button" key={sticker.id} disabled={!!selected}
            aria-label={`Send ${sticker.label} sticker`} title={`Send ${sticker.label} sticker`}
            className="rounded-lg p-1 hover:bg-surface-secondary disabled:opacity-40" onClick={() => void sendSticker(sticker)}>
            <Image src={sticker.image} alt="" width={64} height={64} unoptimized className="size-16 rounded-md object-contain" />
          </button>)}
        </div>
      )}
    </div> : null}
    <div className="flex items-end gap-1 sm:gap-2">
      {!recording && <Button variant="ghost" size="icon" aria-label="Emoji and stickers" aria-expanded={!!palette}
        onClick={() => { setPickerAnchor(null); setPalette(palette ? null : "Emoji"); }} className="size-10 shrink-0 rounded-xl">
        {showXmasUi ? <ChristmasIcon motif="gift" className="size-6" /> : <Smile className="size-5" />}
      </Button>}
      <Button ref={attachmentButton} variant="ghost" size="icon" hidden={recording} onClick={() => { setPalette(null); setPickerAnchor(current => current ? null : attachmentButton.current); }} aria-haspopup="dialog" aria-expanded={!!pickerAnchor} aria-label="Attach image, video or audio" title="Attach image, video or audio" className={`${recording ? "hidden" : ""} size-11 shrink-0 rounded-xl text-muted hover:bg-surface-secondary hover:text-foreground`}><Paperclip className="size-5" /></Button>
      <TextArea aria-invalid={!!warning} aria-describedby={warning ? "chat-language-warning" : safetyNotice && !draft && !selected ? "chat-safety-note" : undefined} ref={textarea} value={draft} rows={1} hidden={recording} maxLength={MAX_CHAT_MESSAGE} aria-label={`Message to ${name}`} placeholder={selected ? "Add a caption…" : "Write a message…"}
        onChange={event => { setDraft(event.target.value); onTyping(); }} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }}
        className={`${recording ? "hidden" : ""} my-0.5 max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl bg-surface-secondary/50 px-3 py-2 text-base leading-5 text-foreground`} />
      {!selected && !draft.trim() ? <VoiceRecorder onPreview={choose} onActiveChange={setRecording} /> :
        <Button onClick={submit} size="icon" aria-label={selected ? "Send attachment" : "Send message"} className="size-11 shrink-0 rounded-full"><Send className="size-4" /></Button>}

    </div>
    <div role="status" aria-live="polite">
      {warning && <p id="chat-language-warning" className="mt-1 rounded-xl bg-warning/10 px-3 py-2 text-xs leading-5 text-warning">
        {warning}
        {!!issue?.end && <button type="button" className="ms-2 font-semibold underline" onClick={() => {
          textarea.current?.focus();
          textarea.current?.setSelectionRange(issue.start, issue.end);
        }}>Select text</button>}
      </p>}
    </div>
  </footer>;
}
