"use client";

import { apiFetch } from "./api";

export function registerWorker() {
  const url = process.env.NODE_ENV === "production" ? "/sw.js" : "/sw.js?dev";
  return navigator.serviceWorker.register(url, { scope: "/", updateViaCache: "none" });
}
let publicKeyRequest: Promise<{ publicKey: string }> | undefined;
const disabledKey = "zyrava:push-disabled";
const ownerKey = "zyrava:push-owner";
export function supportsPush() {
  return window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export function pushDisabled() {
  try { return localStorage.getItem(disabledKey) === "1"; }
  catch { return true; }
}
export function preferPush(enabled: boolean) {
  if (enabled) localStorage.removeItem(disabledKey);
  else localStorage.setItem(disabledKey, "1");
}

export async function syncDevice(userId: string | undefined, stillCurrent: () => boolean, requested = false) {
  if (!supportsPush() || Notification.permission !== "granted" || pushDisabled() || !stillCurrent()) return false;
  const owner = localStorage.getItem(ownerKey);
  const switchingOwner = !!owner && userId !== owner;
  if (switchingOwner && !requested) return false;
  publicKeyRequest ??= apiFetch<{ publicKey: string }>("/api/push/key", { auth: false }).catch(error => {
    publicKeyRequest = undefined;
    throw error;
  });
  const { publicKey } = await publicKeyRequest;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  if (!await navigator.serviceWorker.getRegistration("/")) await registerWorker();
  const registration = await navigator.serviceWorker.ready;
  if (!stillCurrent() || pushDisabled()) return false;
  let sub = await registration.pushManager.getSubscription();
  const oldKey = sub?.options.applicationServerKey;
  if (sub && (switchingOwner || (oldKey && new Uint8Array(oldKey).join() !== key.join()))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  if (!stillCurrent() || pushDisabled()) return false;
  await apiFetch(userId ? "/api/push/subscribe" : "/api/push/guest/subscribe", {
    method: "POST", body: sub.toJSON(), auth: !!userId,
  });
  if (stillCurrent()) {
    if (userId) localStorage.setItem(ownerKey, userId);
    else localStorage.removeItem(ownerKey);
  }
  return true;
}

export async function detachPushDevice() {
  if (!supportsPush()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) { localStorage.removeItem(ownerKey); return; }
  const owner = localStorage.getItem(ownerKey);
  // Invalidate the browser's endpoint even if the account server is offline.
  const subscription = sub.toJSON();
  await sub.unsubscribe();
  localStorage.removeItem(ownerKey);
  await apiFetch(owner ? "/api/push/unsubscribe" : "/api/push/guest/unsubscribe", {
    method: "POST", body: subscription, auth: !!owner,
  });
}
