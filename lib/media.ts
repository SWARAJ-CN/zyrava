"use client";

import { UserFacingError } from "./user-error";
import { apiFetch, ApiError, ChatSafetyError, RateLimitError } from "./api";

export type MediaKind = "image" | "video" | "audio";
export interface ChatFile { file: File; duration: number; viewOnce?: boolean }
export interface MediaAttachment { id: string; kind: MediaKind; url: string; name: string; width: number; height: number; bytes: number; duration: number }
export const CHAT_MEDIA_MAX_BYTES = 1_500_000_000;
export const CHAT_CHECK_PROGRESS = 98;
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

interface RetryOptions {
  signal: AbortSignal;
  onWaiting?: (waiting: boolean) => void;
}
interface UploadOptions extends RetryOptions {
  purpose: "chat" | "avatar";
  conversation?: string;
  onProgress: (value: number) => void;
  onQueued?: (queued: boolean) => void;
  /** Owned by the local chat draft, only after all bytes were accepted. */
  resume?: { uploadId?: string };
}

function waitForRetry(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export function temporaryMediaFailure(error: unknown) {
  return error instanceof ApiError && !(error instanceof ChatSafetyError)
    && [0, 408, 429, 500, 502, 503, 504].includes(error.status);
}

// Grants and file transfers only retry explicit throttling. The two later
// operations are safe to repeat with the same IDs: the server shares the scan
// by upload ID and de-duplicates approved messages by sender, thread and client ID.
export async function retryMediaRequest<T>(
  request: () => Promise<T>, { signal, onWaiting }: RetryOptions,
  stage: "transfer" | "check" | "message" = "transfer",
): Promise<T> {
  const throttled = [5000, 15000, 45000];
  const transient = stage === "message" ? [1000, 3000, 6000, 12000] : [1000, 2000, 4000];
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try { return await request(); }
    catch (error) {
      signal.throwIfAborted();
      const limited = error instanceof RateLimitError;
      if (!limited && (stage === "transfer" || !temporaryMediaFailure(error))) throw error;
      const backoff = limited ? throttled : transient;
      if (attempt >= backoff.length) throw error;
      const delay = limited ? error.retryAfterMs ?? backoff[attempt] : backoff[attempt];
      if (delay > 120_000) throw error;
      onWaiting?.(true);
      await waitForRetry(Math.max(1000, delay), signal);
      onWaiting?.(false);
    }
  }
}

async function sendFile(file: File, grant: UploadGrant, options: UploadOptions) {
  const { signal, onProgress } = options;
  const chunked = file.size > CHUNK_BYTES;
  let signedAt = Date.now();
  for (let start = 0; start < file.size; start += CHUNK_BYTES) {
    signal.throwIfAborted();
    if (Date.now() - signedAt >= 45 * 60_000) {
      grant = await retryMediaRequest(() => apiFetch<UploadGrant>("/api/media/renew", {
        method: "POST", body: { uploadId: grant.uploadId }, signal,
      }), options);
      signedAt = Date.now();
      signal.throwIfAborted();
    }
    const end = Math.min(start + CHUNK_BYTES, file.size);
    const data = new FormData();
    Object.entries(grant.fields).forEach(([key, value]) => data.append(key, String(value)));
    data.append("file", chunked ? file.slice(start, end, file.type) : file, file.name);
    await retryMediaRequest(() => new Promise<void>((resolve, reject) => {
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
        else if (xhr.status === 429) reject(new RateLimitError(xhr.getResponseHeader("Retry-After")));
        else reject(new UserFacingError("We couldn’t upload this file. Check its format and try again."));
      };
      xhr.onerror = () => reject(new UserFacingError("Upload interrupted. Check your connection and try again."));
      xhr.ontimeout = () => reject(new UserFacingError("Upload timed out. Check your connection and try again."));
      xhr.onabort = () => reject(new DOMException("Upload canceled", "AbortError"));
      const abort = () => xhr.abort();
      signal.addEventListener("abort", abort, { once: true });
      xhr.onloadend = () => signal.removeEventListener("abort", abort);
      xhr.send(data);
    }), options);
  }
}

export const discardMedia = (uploadId: string) => apiFetch("/api/media/discard", { method: "POST", body: { uploadId } }).catch(() => undefined);

export async function uploadMedia(file: File, options: UploadOptions): Promise<MediaAttachment> {
  const kind = validateFile(file, options.purpose === "avatar");
  const { signal, resume, onProgress } = options;
  let uploadId = resume?.uploadId;
  try {
    signal.throwIfAborted();
    if (!uploadId) {
      if (options.purpose === "chat") file = await prepareChatFile(file, signal);
      const grant = await retryMediaRequest(() => apiFetch<UploadGrant>("/api/media/sign", { method: "POST", body: {
        purpose: options.purpose, kind, conversation: options.conversation, name: file.name.slice(0, 120), size: file.size,
      } }), options);
      uploadId = grant.uploadId;
      signal.throwIfAborted();
      await sendFile(file, grant, options);
      signal.throwIfAborted();
      if (resume) resume.uploadId = uploadId;
    }
    // The transfer has finished. Chat files still need server approval.
    onProgress(options.purpose === "chat" ? CHAT_CHECK_PROGRESS : 95);
    // Even an immediate 202 must leave a gap between status checks.
    while (true) {
      const result = await retryMediaRequest(() => apiFetch<{ attachment: MediaAttachment } | { scanning: true; queued?: boolean; retryAfterMs?: number }>(
        "/api/media/complete", { method: "POST", body: { uploadId }, signal },
      ), options, "check");
      signal.throwIfAborted();
      if ("attachment" in result) {
        if (resume) delete resume.uploadId;
        options.onQueued?.(false);
        onProgress(100);
        return result.attachment;
      }
      if (result.scanning !== true) throw new UserFacingError("Please try uploading again.");
      options.onQueued?.(result.queued === true);
      const delay = typeof result.retryAfterMs === "number" ? result.retryAfterMs : 2000;
      await waitForRetry(Math.min(30_000, Math.max(2000, delay)), signal);
    }
  } catch(error) {
    if (!signal.aborted && uploadId && resume?.uploadId === uploadId && temporaryMediaFailure(error)) {
      throw new UserFacingError("Your file uploaded. Tap retry to finish the safety check.");
    }
    if (resume) delete resume.uploadId;
    if (uploadId) void discardMedia(uploadId);
    if (error instanceof RateLimitError) throw new UserFacingError("Uploads are busy. Please retry later.");
    throw error;
  }
}
