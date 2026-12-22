"use client";

export function selectHomeTab(tab: string, push = false, playlist?: string, focusPlaying = false) {
  const url = new URL(window.location.href);
  const samePlaylist = url.searchParams.get("playlist") === playlist;
  if (tab === "songs") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  if (playlist) url.searchParams.set("playlist", playlist);
  else url.searchParams.delete("playlist");
  if (focusPlaying) url.searchParams.set("focus", "playing");
  else url.searchParams.delete("focus");
  url.hash = "";
  if (url.href === window.location.href) return;
  if (push && !samePlaylist) window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
