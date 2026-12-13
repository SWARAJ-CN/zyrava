import Link from "next/link";
import { ChevronRight, Info, ShieldCheck } from "lucide-react";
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
      </dl>
      <Link href="/privacy" className="group mt-5 flex min-h-14 w-full items-center gap-3 rounded-xl border border-separator bg-surface-secondary px-3 text-sm font-semibold text-foreground hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-brand">
          <ShieldCheck size={19} />
        </span>
        <span className="flex-1">Privacy Policy</span>
        <ChevronRight aria-hidden size={17} className="shrink-0 text-muted group-hover:text-brand rtl:rotate-180" />
      </Link>
      <ZyravaCredit />
    </SettingsSection>
  );
}
