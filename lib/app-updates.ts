const checkInterval = 60_000;
const retryInterval = 5_000;
const reloadKey = "zyrava:last-update";

function canReload() {
  if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], form[aria-busy="true"]')) return false;
  if (document.activeElement?.matches('textarea, input:not([type="range"]), [contenteditable="true"]')) return false;
  return !Array.from(document.querySelectorAll<HTMLMediaElement>("audio, video")).some(media => !media.paused && !media.ended);
}

// During a rolling deployment a fresh navigation can still hit an old server.
function recentlyReloaded(build: string) {
  try {
    const [previous, target, timestamp] = (sessionStorage.getItem(reloadKey) ?? "").split(":");
    return (previous === build || target === build) && Date.now() - Number(timestamp) < 5 * 60_000;
  } catch {
    const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return navigation?.type === "reload" && performance.now() < checkInterval;
  }
}

export function startAppUpdates(isBusy: () => boolean) {
  const current = process.env.NEXT_PUBLIC_APP_BUILD;
  if (process.env.NODE_ENV !== "production" || !current) return;

  let stopped = false;
  let request: AbortController | undefined;
  let pending = "";
  let retry: number | undefined;

  async function check() {
    if (stopped || request || !navigator.onLine) return;
    request = new AbortController();
    const timeout = window.setTimeout(() => request?.abort(), 10_000);
    try {
      const response = await fetch("/app-version.js", {
        method: "HEAD", cache: "no-store", redirect: "error", signal: request.signal,
      });
      const build = response.headers.get("X-Zyrava-Build");
      if (stopped || !response.ok || !build || build === current || recentlyReloaded(build)) return;
      if (pending !== build) {
        pending = build;
        // A blocked or unsupported worker must not prevent a normal web update.
        void navigator.serviceWorker?.getRegistration("/").then(reg => reg?.update()).catch(() => {});
      }
      if (!navigator.onLine || isBusy() || !canReload()) {
        window.clearTimeout(retry);
        retry = window.setTimeout(retryWhenIdle, retryInterval);
        return;
      }
      stopped = true;
      try { sessionStorage.setItem(reloadKey, [current, build, Date.now()].join(":")); } catch { /* Storage may be disabled. */ }
      window.location.reload();
    } catch {
      // Offline, timeout or an incomplete deployment. Try on the next cycle.
    } finally {
      window.clearTimeout(timeout);
      request = undefined;
    }
  }

  function retryWhenIdle() {
    if (stopped || !navigator.onLine) return;
    if (isBusy() || !canReload()) retry = window.setTimeout(retryWhenIdle, retryInterval);
    else void check();
  }

  const onVisible = () => { if (!document.hidden) void check(); };
  const timer = window.setInterval(check, checkInterval);
  window.addEventListener("online", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", onVisible);
  navigator.serviceWorker?.addEventListener("controllerchange", check);
  void check();

  return () => {
    stopped = true;
    request?.abort();
    window.clearInterval(timer);
    window.clearTimeout(retry);
    window.removeEventListener("online", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.removeEventListener("controllerchange", check);
  };
}
