"use client";
import { usePushNotifications } from "@/components/providers/PushNotificationsProvider";
import { Button } from "@/components/ui/Button";

export function PushSettings({ guest = false }: { guest?: boolean }) {
  const notifications = usePushNotifications();
  return (
    <section className="space-y-2 border-t border-separator p-5 sm:p-8" aria-label="Device notifications">
      <h2 className="text-xl font-semibold">Notifications on this device</h2>
      <p className="text-sm text-muted">{notifications.state === "unsupported"
        ? "Use a browser that supports Web Push. On iPhone, open ZYRAVA from the Home Screen."
        : notifications.state === "blocked" ? "Allow notifications in your browser or device settings to receive alerts."
        : guest ? "Receive listening reminders when ZYRAVA is closed."
          : "Receive chat messages, community updates, listening reminders and announcements, even when ZYRAVA is closed."}</p>
      {notifications.state !== "unsupported" && notifications.state !== "blocked" && <Button type="button" loading={notifications.busy} onClick={() => void notifications.toggle()}>
        {notifications.state === "on" ? "Turn off push notifications" : "Enable push notifications"}
      </Button>}
      {notifications.error && <p role="alert" className="text-sm text-danger-soft-foreground">{notifications.error}</p>}
    </section>
  );
}
