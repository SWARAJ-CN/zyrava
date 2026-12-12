"use client";

import { Bell } from "lucide-react";
import { SettingsSection } from "./SettingsSection";
import { Switch } from "@/components/ui/Switch";
import { usePushNotifications } from "@/components/providers/PushNotificationsProvider";

export function PushSettings() {
  const { state, busy, error, toggle } = usePushNotifications();
  const hint = state === "blocked" ? "Allow notifications in your browser or device settings."
    : state === "unsupported" ? "Web Push is unavailable here. On iPhone, open Zyrava from the Home Screen." : "";
  return <SettingsSection title="Notifications" icon={Bell}>
    <div className="flex items-center justify-between gap-3">
      <label htmlFor="device-notifications" className="flex cursor-pointer items-center gap-2.5 text-base font-semibold">Notification on this device</label>
      <Switch id="device-notifications" checked={state === "on"} disabled={busy || !!hint} aria-busy={busy}
        aria-describedby={hint || error ? "device-notification-status" : undefined} onChange={() => void toggle()} />
    </div>
    {(hint || error) && <p id="device-notification-status" role="status" className="mt-2 text-sm text-muted">{error || hint}</p>}
  </SettingsSection>;
}
