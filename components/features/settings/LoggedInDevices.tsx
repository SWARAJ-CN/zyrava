"use client";

import { userMessage } from "@/lib/user-error";
import { useCallback, useEffect, useRef, useState } from "react";
import { Laptop, MonitorSmartphone, Smartphone } from "lucide-react";
import { apiFetch, reportSessionExpired } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DeviceLocation, type Coordinates } from "./DeviceLocation";
import { SettingsSection } from "./SettingsSection";

type DeviceSession = {
  id: string; current: boolean; device: string; model: string | null;
  browser: string; browserVersion: string | null; os: string;
  coordinates?: Coordinates | null; firstRecordedAt?: string | null;
  signedInAt: string | null; lastActiveAt: string | null; ip: string | null; location: string | null;
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
function deviceName(device: DeviceSession) {
  return device.model || (device.os === "Unknown" ? device.device : `${device.os} device`);
}

function formatTime(value?: string | null) {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? dateFormat.format(time) : "—";
}

export function LoggedInDevices() {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<DeviceSession[] | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [logoutTarget, setLogoutTarget] = useState<DeviceSession | null>(null);
  const [notice, setNotice] = useState("");
  const revision = useRef(0);

  const load = useCallback(async () => {
    const version = ++revision.current;
    try {
      const result = await apiFetch<{ devices: DeviceSession[] }>("/api/auth/devices");
      if (version === revision.current) { setDevices(result.devices); setError(""); }
    } catch (cause) {
      if (version === revision.current) setError(userMessage(cause, "Couldn’t load devices."));
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    const refresh = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("zyrava:device-location", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("zyrava:device-location", refresh);
    };
  }, [open, load]);

  async function revoke(device: DeviceSession) {
    if (pending) return;
    setPending(device.id); setError(""); setNotice("");
    try {
      await apiFetch<void>(`/api/auth/devices/${device.id}/logout`, { method: "POST" });
      revision.current++;
      if (device.current) { reportSessionExpired(); return; }
      setDevices(rows => rows?.filter(row => row.id !== device.id) ?? null);
      setNotice("Device logged out.");
    } catch (cause) {
      setError(userMessage(cause, "Couldn’t log out this device."));
    } finally { setPending(null); }
  }

  return <SettingsSection title="Logged-in devices" icon={MonitorSmartphone} onToggle={expanded => {
    revision.current++; setOpen(expanded);
    if (expanded) void load();
  }}>
    {devices === null && !error && <p role="status" className="text-sm text-muted">Loading devices…</p>}
    {error && <p role="alert" className="text-sm text-danger-soft-foreground">{error} <button type="button" className="underline" onClick={() => void load()}>Refresh list</button></p>}
    {devices?.length === 0 && <p className="text-sm text-muted">No active sessions.</p>}
    {!!devices?.length && <ul aria-label="Device sessions" tabIndex={devices.length > 3 ? 0 : undefined}
      className={`grid min-w-0 auto-rows-max grid-cols-1 gap-3 lg:grid-cols-2 ${devices.length > 3 ? "max-h-[min(65svh,42rem)] overflow-y-auto overscroll-contain pe-1" : ""}`}>
      {devices.map(device => {
        const Icon = ["Mobile", "Tablet"].includes(device.device) ? Smartphone : Laptop;
        const title = deviceName(device);
        return <li key={device.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-separator bg-surface">
          <div className="grid min-w-0 gap-3 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <Icon aria-hidden className="size-5 shrink-0 text-muted" />
                <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-2"><strong>{title}</strong>
                    {device.current && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-soft-foreground">This device</span>}
                  </div>
                  <p className="text-xs text-muted">{[device.browser, device.browserVersion].filter(Boolean).join(" ")} · {device.os}</p>
                </div>
              </div>
              <Button type="button" variant="secondary" size="sm" className="min-h-10 rounded-full px-3" disabled={!!pending} loading={pending === device.id}
                aria-haspopup="dialog" aria-label={`Log out ${device.current ? "this device" : title + " · " + device.browser}`} onClick={() => setLogoutTarget(device)}>Log out</Button>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs leading-relaxed [overflow-wrap:anywhere]">
              <div><dt className="text-muted">{device.signedInAt ? "Signed in" : "First recorded"}</dt><dd>{formatTime(device.signedInAt || device.firstRecordedAt)}</dd></div>
              <div><dt className="text-muted">Last active</dt><dd>{formatTime(device.lastActiveAt)}</dd></div>
              {device.ip && <div><dt className="text-muted">IP address</dt><dd>{device.ip}</dd></div>}
              {device.location && <div><dt className="text-muted">Approx. location</dt><dd>{device.location}</dd></div>}
            </dl>
            <p className="text-xs text-muted">Map location is estimated from this device’s network IP, without GPS.</p>
          </div>
          <DeviceLocation location={device.location} coordinates={device.coordinates} deviceName={title} />
        </li>;
      })}
    </ul>}
    {notice && <p role="status" className="text-sm text-brand">{notice}</p>}
    {logoutTarget && <ConfirmDialog open destructive title={logoutTarget.current ? "Log out of this device?" : `Log out of ${deviceName(logoutTarget)}?`}
      description={`This will end the ${logoutTarget.browser} session on ${logoutTarget.current ? "the device you’re using" : deviceName(logoutTarget)}.`}
      confirmLabel="Log out" cancelLabel="Cancel" onCancel={() => setLogoutTarget(null)}
      onConfirm={() => { setLogoutTarget(null); void revoke(logoutTarget); }} />}
  </SettingsSection>;
}
