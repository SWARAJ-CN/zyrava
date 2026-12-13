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

// Retire only the old opt-in player shortcuts when existing PWAs update.
async function closeLegacyPlayerNotifications() {
  try {
    const notices = await self.registration.getNotifications();
    for (const notice of notices) {
      if (notice.data?.action === "zyrava:player") notice.close();
    }
  } catch { /* Notification permissions must never block a worker update. */ }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => (key.startsWith("zyrava-shell-") || key.startsWith("zyrava-assets-")) && (development || (key !== SHELL && key !== ASSETS))).map((key) => caches.delete(key))
        )
      )
      .then(() => Promise.all([self.clients.claim(), closeLegacyPlayerNotifications()]))
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (development || request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // Cache sticker artwork on demand. Leave audio range requests to the browser.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/animations/") ||
    (request.destination === "image" && url.pathname.startsWith("/stickers/") && !url.search)
  ) {
    event.respondWith(
      caches.open(ASSETS).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.status === 200 && !response.redirected) {
          cache.put(request, response.clone()).catch(() => { /* Full cache, still display the response. */ });
        }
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

// Online alerts carry only a generic Community action, never a person's data.
self.addEventListener("notificationclick", (event) => {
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
