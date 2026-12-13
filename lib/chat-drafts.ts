import { safetyMessages } from "./api";
import { requestsIntimateImage } from "./chat-moderation/intimate.mjs";
import { findProfanity } from "./chat-moderation/profanity.mjs";

export function reviewDraft(text: string) {
  if (!text) return null;
  if (requestsIntimateImage(text)) return { message: safetyMessages.intimate_request, start: 0, end: 0 };
  const match = findProfanity(text);
  return match ? { ...match, message: safetyMessages.abuse } : null;
}

type Draft = { text: string; notice?: string };
export type ChatDrafts = Record<string, Draft[]>;

// Delayed rejections belong to the original account and thread. If a new
// message is already being typed, keep it first and restore the blocked text
// when that draft is sent or cleared. Drafts never leave memory for preview.
export function updateDraft(drafts: ChatDrafts, key: string, text: string, notice?: string): ChatDrafts {
  const queue = drafts[key] ?? [];
  const next = notice ? [...queue, { text, notice }] : queue.slice(1);
  if (!notice && text) next.unshift({ text });
  return { ...drafts, [key]: next };
}
