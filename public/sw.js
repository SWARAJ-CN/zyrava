/*
 * Offline shell for the installed app.
 *
 * Only static assets and a dedicated anonymous document can enter the cache.
 * Never persist navigation responses, account data or API errors.
 */
const development = self.location?.search === "?dev";
if (!development) importScripts("/app-version.js");
const SHELL = "zyrava-shell-" + self.zyravaBuild;
const ASSETS = "zyrava-assets-" + self.zyravaBuild;

const offlinePath = "/offline-shell";

async function cacheShell() {
  const cache = await caches.open(SHELL);
  if (await cache.match(offlinePath)) return;
  const response = await fetch(offlinePath, {
    credentials: "omit", redirect: "error", cache: "no-cache", referrerPolicy: "no-referrer",
  });
  if (response.status !== 200 || response.redirected || response.url !== self.location.origin + offlinePath ||
      !/^text\/html(?:;|$)/i.test(response.headers.get("Content-Type") || "") ||
      /private|no-store/i.test(response.headers.get("Cache-Control") || "")) {
    throw new Error("Offline shell unavailable");
  }
  // The static offline route has its own page chunk. Warm it before taking
  // over from the previous build, even if the user never visits that route.
  const html = await response.clone().text();
  const paths = new Set();
  for (const [, path] of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)) {
    const url = new URL(path, self.location.origin);
    if (url.pathname.startsWith("/_next/static/")) paths.add(url.href);
  }
  const assets = await caches.open(ASSETS);
  await assets.addAll([...paths]);
  await cache.put(offlinePath, response);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    if (!development) {
      try { await cacheShell(); }
      catch (error) {
        // Keep a working offline install until the complete release is available.
        if (self.registration.active) {
          await Promise.all([caches.delete(SHELL), caches.delete(ASSETS)]);
          throw error;
        }
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => (key.startsWith("zyrava-shell-") || key.startsWith("zyrava-assets-")) && (development || (key !== SHELL && key !== ASSETS))).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (development || request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // Named icons and animations also get a fresh cache on each deployment.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/animations/")
  ) {
    event.respondWith(
      caches.open(ASSETS).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })
    );
    return;
  }

  if (request.mode === "navigate") {
    if (url.pathname === "/") event.waitUntil(cacheShell().catch(() => {}));
    event.respondWith(fetch(request, { cache: "no-store" }).catch(async () => {
      const cache = await caches.open(SHELL);
      return (await cache.match(offlinePath)) ?? Response.error();
    }));
  }
});


self.addEventListener("push", (event) => {
  let payload;
  try { payload = event.data?.json(); } catch { /* Use a generic alert for an older payload. */ }
  const community = ["online", "message", "request"].includes(payload?.kind);
  event.waitUntil(self.registration.showNotification(payload?.title || "ZYRAVA", {
    body: payload?.body || "You have a notification from ZYRAVA.",
    icon: "/icons/pwa-192x192.png",
    badge: "/icons/pwa-192x192.png",
    tag: payload?.tag,
    data: { action: community ? "zyrava:open-community" : "zyrava:open-app" },
  }));
});

// A user-enabled, silent shortcut alongside Chrome's native transport.
// Address only the requesting tab, even when another Zyrava window has focus.
self.addEventListener("message", (event) => {
  const { data, source } = event;
  if (!source?.id || source.type !== "window") return;
  const tag = "zyrava:player:" + source.id;
  if (data?.type === "zyrava:player-close") {
    event.waitUntil(self.registration.getNotifications({ tag }).then(items => items.forEach(item => item.close())));
    return;
  }
  if (data?.type !== "zyrava:player-show") return;
  const actions = [];
  if (typeof data.liked === "boolean") {
    actions.push(data.liked ? { action: "unlike", title: "♥ Liked" } : { action: "like", title: "♡ Like" });
  }
  actions.push(data.playing ? { action: "pause", title: "Pause" } : { action: "play", title: "Play" });
  event.waitUntil(self.registration.showNotification(data.title || "ZYRAVA", {
    tag, silent: true, renotify: false, requireInteraction: true,
    body: [data.artist, "ZYRAVA"].filter(Boolean).join(" · "),
    icon: "/icons/pwa-192x192.png", badge: "/icons/music-badge.png",
    actions: actions.slice(0, Notification.maxActions),
    data: { action: "zyrava:player", clientId: source.id, version: data.version },
  }).catch(() => source.postMessage({ type: "zyrava:player-action", version: data.version, action: "failed" })));
});

async function playerAction(notification, action) {
  const { clientId, version } = notification.data;
  const client = await self.clients.get(clientId);
  if (!client) { notification.close(); return; }
  if (!action) { await client.focus(); return; }
  client.postMessage({ type: "zyrava:player-action", version, action });
}

self.addEventListener("notificationclose", (event) => {
  if (event.notification.data?.action === "zyrava:player") {
    event.waitUntil(playerAction(event.notification, "dismiss"));
  }
});

// Online alerts carry only a generic Community action, never a person's data.
self.addEventListener("notificationclick", (event) => {
  if (event.notification.data?.action === "zyrava:player") {
    event.waitUntil(playerAction(event.notification, event.action));
    return;
  }
  const community = event.notification.data?.action === "zyrava:open-community";
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find((window) => window.focused) ?? windows[0];
    if (client) {
      try {
        await client.focus();
        if (community) client.postMessage({ type: "zyrava:open-community" });
        return;
      } catch { /* If the old window is gone, open the app below. */ }
    }
    await self.clients.openWindow(community ? "/?community=1" : "/");
  })());
});
