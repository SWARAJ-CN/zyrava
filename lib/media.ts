"use client";

import { UserFacingError } from "./user-error";
import { apiFetch } from "./api";

export type MediaKind = "image" | "video" | "audio";
export interface ChatFile { file: File; duration: number; viewOnce?: boolean }
export interface MediaAttachment { id: string; kind: MediaKind; url: string; name: string; width: number; height: number; bytes: number; duration: number }
export const CHAT_MEDIA_MAX_BYTES = 1_500_000_000;
const CHUNK_BYTES = 16 * 1024 ** 2;
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif,video/mp4,video/quicktime,video/webm,video/x-matroska,audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/flac,audio/webm";
export const AUDIO_ACCEPT = MEDIA_ACCEPT.split(",").filter(type => type.startsWith("audio/")).join(",");
export const VIDEO_ACCEPT = MEDIA_ACCEPT.split(",").filter(type => type.startsWith("video/")).join(",");
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif";
export function fileKind(file: File): MediaKind {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  throw new UserFacingError("Choose an image, video, or audio file.");
}
export function validateFile(file: File, avatar = false) {
  const kind = fileKind(file);
  const allowed = (avatar ? PHOTO_ACCEPT : MEDIA_ACCEPT).split(",");
  if (!allowed.includes(file.type)) throw new UserFacingError(avatar ? "Choose a JPG, PNG, WebP, GIF, HEIC, or AVIF image." : "This file format is not supported. Try JPG, PNG, MP4, MP3, or M4A.");
  const maxBytes = avatar ? 5 * 1024 ** 2 : CHAT_MEDIA_MAX_BYTES;
  if (!file.size || file.size > maxBytes) throw new UserFacingError(`Choose a file between 1 byte and ${avatar ? "5 MiB" : "1.5 GB"}.`);
  return kind;
}
// Keep the existing optimization for typical large still photos. Stream larger
// files and animations directly so they don't have to be decoded in memory.
async function prepareChatFile(file: File, signal: AbortSignal): Promise<File> {
  if (file.size <= 10 * 1024 ** 2 || file.size > 100_000_000 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) || typeof createImageBitmap !== "function") return file;
  const header = new TextDecoder("latin1").decode(await file.slice(0, 256 * 1024).arrayBuffer());
  if (header.includes("ANIM") || header.includes("acTL")) return file;
  if (signal.aborted) throw new DOMException("Upload canceled", "AbortError");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  try {
    const ratio = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * ratio)); canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.88));
    if (signal.aborted) throw new DOMException("Upload canceled", "AbortError");
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + (blob.type === "image/webp" ? ".webp" : ".png"), { type: blob.type });
  } finally { bitmap.close(); }
}

interface UploadGrant {
  uploadId: string;
  url: string;
  fields: Record<string, string | number | boolean>;
}

async function sendFile(file: File, grant: UploadGrant, signal: AbortSignal, onProgress: (value: number) => void) {
  const chunked = file.size > CHUNK_BYTES;
  let signedAt = Date.now();
  for (let start = 0; start < file.size; start += CHUNK_BYTES) {
    signal.throwIfAborted();
    if (Date.now() - signedAt >= 45 * 60_000) {
      grant = await apiFetch<UploadGrant>("/api/media/renew", { method: "POST", body: { uploadId: grant.uploadId } });
      signedAt = Date.now();
      signal.throwIfAborted();
    }
    const end = Math.min(start + CHUNK_BYTES, file.size);
    const data = new FormData();
    Object.entries(grant.fields).forEach(([key, value]) => data.append(key, String(value)));
    data.append("file", chunked ? file.slice(start, end, file.type) : file, file.name);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", grant.url);
      xhr.timeout = 600_000;
      if (chunked) {
        xhr.setRequestHeader("X-Unique-Upload-Id", grant.uploadId);
        xhr.setRequestHeader("Content-Range", `bytes ${start}-${end - 1}/${file.size}`);
      }
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable || !event.total) return;
        const loaded = start + (end - start) * event.loaded / event.total;
        onProgress(Math.round(95 * loaded / file.size));
      };
      xhr.responseType = "json";
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new UserFacingError("We couldn’t upload this file. Check its format and try again."));
      };
      xhr.onerror = () => reject(new UserFacingError("Upload interrupted. Check your connection and try again."));
      xhr.ontimeout = () => reject(new UserFacingError("Upload timed out. Check your connection and try again."));
      xhr.onabort = () => reject(new DOMException("Upload canceled", "AbortError"));
      const abort = () => xhr.abort();
      signal.addEventListener("abort", abort, { once: true });
      xhr.onloadend = () => signal.removeEventListener("abort", abort);
      xhr.send(data);
    });
  }
}

export const discardMedia = (uploadId: string) => apiFetch("/api/media/discard", { method: "POST", body: { uploadId } }).catch(() => undefined);

export async function uploadMedia(file: File, options: { purpose: "chat" | "avatar"; conversation?: string; signal: AbortSignal; onProgress: (value: number) => void }): Promise<MediaAttachment> {
  const kind = validateFile(file, options.purpose === "avatar");
  let uploadId: string | undefined;
  try {
    if (options.signal.aborted) throw new DOMException("Upload canceled", "AbortError");
    if (options.purpose === "chat") file = await prepareChatFile(file, options.signal);
    const grant = await apiFetch<UploadGrant>("/api/media/sign", { method: "POST", body: {
      purpose: options.purpose, kind, conversation: options.conversation, name: file.name.slice(0, 120), size: file.size,
    } });
    uploadId = grant.uploadId;
    if (options.signal.aborted) throw new DOMException("Upload canceled", "AbortError");
    await sendFile(file, grant, options.signal, options.onProgress);
    if (options.signal.aborted) throw new DOMException("Upload canceled", "AbortError");
    options.onProgress(95);
    // The server holds completion requests during a scan and returns 202 for long jobs.
    while (true) {
      options.signal.throwIfAborted();
      const result = await apiFetch<{ attachment: MediaAttachment } | { scanning: true }>(
        "/api/media/complete", { method: "POST", body: { uploadId } },
      );
      options.signal.throwIfAborted();
      if ("attachment" in result) {
        options.onProgress(100);
        return result.attachment;
      }
      if (result.scanning !== true) throw new UserFacingError("Please try uploading again.");
      options.onProgress(98);
    }
  } catch(error) {
    if (uploadId) void discardMedia(uploadId);
    throw error;
  }
}
