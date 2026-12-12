import { Card } from "@/components/ui/Card";
import { HomeTrackSkeleton, type ViewMode } from "./HomeTrackCards";
import { Skeleton } from "@/components/ui/Feedback";
import type { DiscoverySection } from "@/lib/saavn";

import artistStyles from "./TopArtistsView.module.css";

const rows = [0, 1, 2, 3, 4, 5];
const labels = {
  podcasts: ["Loading podcasts…", "Loading episodes…"],
  artists: ["Loading artists…", "Loading popular tracks…"],
  radio: ["Loading stations…", "Loading station tracks…"],
};

function TitleLines() {
  return <div className="min-w-0 flex-1 space-y-2">
    <Skeleton className="h-4 w-3/4 max-w-60" />
    <Skeleton className="h-3 w-1/2 max-w-40" />
  </div>;
}

function CatalogueGrid({ section }: { section: DiscoverySection }) {
  const podcast = section === "podcasts";
  return <>
    {podcast && <div className="mb-7 flex items-center gap-4 rounded-3xl bg-surface p-5 sm:gap-7 sm:p-8">
      <Skeleton className="size-20 shrink-0 rounded-xl sm:size-36" />
      <div className="flex-1 space-y-3">
        <Skeleton className="h-3 w-20" /><Skeleton className="h-7 w-3/4 max-w-xs" /><Skeleton className="h-8 w-24 rounded-full" />
      </div>
    </div>}
    {section !== "radio" && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      {podcast && <Skeleton className="h-7 w-32" />}
      <Skeleton className={podcast ? "h-11 w-full rounded-xl sm:w-64" : "h-11 w-full rounded-full sm:w-80"} />
    </div>}
    {section === "artists" ? <div className={artistStyles.grid}>
      <Skeleton className={`${artistStyles.featured} ${artistStyles.sleeveSize} rounded-3xl`} />
      {rows.map(row => <div key={row} className={artistStyles.artistRow}>
        <Skeleton className="size-[52px] shrink-0 rounded-full" /><TitleLines />
      </div>)}
    </div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map(row => <div key={row} className="flex min-h-20 items-center gap-3 rounded-2xl border border-separator bg-surface p-3">
        <Skeleton className={podcast ? "size-14 shrink-0 rounded-xl sm:size-[60px]" : "size-14 shrink-0 rounded-xl sm:size-16"} />
        <TitleLines />
      </div>)}
    </div>}
  </>;
}

function TrackList({ section, view }: { section: DiscoverySection; view: ViewMode }) {
  return <div className={section === "radio" ? undefined : "mt-6"}>
    <Skeleton className="mb-3 h-7 w-32" />
    {section === "radio" ? <div className="divide-y divide-separator overflow-hidden rounded-2xl border border-separator bg-surface">
      {rows.map(row => <div key={row} className="flex h-16 items-center gap-3 px-3 sm:px-5">
        <Skeleton className="size-12 shrink-0 rounded-xl" />
        <TitleLines />
        <Skeleton className="h-3 w-9" />
        <Skeleton className="size-8 shrink-0 rounded-full" />
      </div>)}
    </div> : <Card className="rounded-2xl border border-separator"><HomeTrackSkeleton view={view} /></Card>}
  </div>;
}

export function DiscoverySkeleton({ section, detail, view = "list" }: { section: DiscoverySection; detail: boolean; view?: ViewMode }) {
  return <div role="status" className="motion-reduce:[&_.skeleton]:animate-none motion-reduce:[&_.skeleton::after]:animate-none">
    <span className="sr-only">{labels[section][detail ? 1 : 0]}</span>
    <div aria-hidden="true">{detail ? <TrackList section={section} view={view} /> : <CatalogueGrid section={section} />}</div>
  </div>;
}
