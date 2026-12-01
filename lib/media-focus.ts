"use client";
/** Coordinates chat clips. Only microphone capture also pauses the music player. */
export const MEDIA_FOCUS_EVENT = "zyrava:media-focus";
export function focusMedia(id: string) {
  window.dispatchEvent(new CustomEvent(MEDIA_FOCUS_EVENT, { detail: id }));
}
