import type { ReactNode } from "react";

export function InstagramLink({ className, children }: { className: string; children: ReactNode }) {
  return (
    <a
      href="https://www.instagram.com/zyrav_a/"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="@zyrav_a on Instagram (opens in a new tab)"
      title="@zyrav_a on Instagram"
      className={className}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4 shrink-0">
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
      {children}
    </a>
  );
}
