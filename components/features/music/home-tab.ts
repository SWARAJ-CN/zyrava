"use client";

export function selectHomeTab(tab: string, push = false) {
  const url = new URL(window.location.href);
  if (tab === (url.searchParams.get("tab") ?? "songs")) return;
  if (tab === "songs") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  url.hash = "";
  if (push) window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
