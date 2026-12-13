import Link from "next/link";
import { Info } from "lucide-react";
import packageInfo from "@/package.json";
import { SettingsSection } from "./SettingsSection";

export function ZyravaCredit() {
  return (
    <footer className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-separator pt-4 text-xs text-muted">
      <span>© {new Date().getFullYear()} Zyrava</span>
      <span>Crafted with ❤️ in Kochi</span>
    </footer>
  );
}

export function AboutSettings() {
  return (
    <SettingsSection title="About" icon={Info}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-5 gap-y-3 text-sm">
        <dt className="text-muted">App name</dt><dd className="font-semibold">Zyrava</dd>
        <dt className="text-muted">Version</dt><dd className="tabular-nums">{packageInfo.version}</dd>
        <dt className="text-muted">Email</dt>
        <dd><a href="mailto:zyrava00@gmail.com" className="break-all text-brand hover:underline">zyrava00@gmail.com</a></dd>
        <dt className="text-muted">Legal</dt>
        <dd><Link href="/privacy" className="text-brand hover:underline">Privacy Policy</Link></dd>
      </dl>
      <ZyravaCredit />
    </SettingsSection>
  );
}
