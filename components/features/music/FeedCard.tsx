import type { HTMLAttributes, ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";

export function FeedCard({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <Card className={cn("min-w-0 rounded-2xl border border-separator", className)} {...props} />;
}

export const feedGrid = "grid min-w-0 gap-3 p-3 sm:gap-4 sm:p-4";
export const feedArtwork = "snow-card relative aspect-square w-full overflow-hidden rounded-lg shadow-field motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:scale-[1.02]";

export function FeedActions({ title, className, children }: {
  title: string;
  className: string;
  children: ReactNode;
}) {
  return <div role="group" aria-label={`Actions for ${title}`}
    className={cn("grid items-center justify-items-center [&>button]:h-11 md:[&>button]:h-10 [&>button]:w-full", className)}>
    {children}
  </div>;
}
