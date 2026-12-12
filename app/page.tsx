"use client";

import { Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useCustomization } from "@/components/providers/CustomizationProvider";
import { CustomizationCredit } from "@/components/features/customization/CustomizationCredit";
import { PersonalDedication } from "@/components/PersonalDedication";
import { Pagination, SegmentedControl } from "@/components/ui/Controls";
import { Card, CardContent } from "@/components/ui/Card";
import { useRegionalFeed } from "@/components/features/music/useRegionalFeed";
import { AudioLines, Download, Heart, ListMusic, LoaderCircle, MapPin, Music2, Podcast, Radio, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState, Notice } from "@/components/ui/Feedback";
import { ChristmasIcon } from "@/components/ui/ChristmasIcon";
import { Icon } from "@/components/ui/icons";
import { RegionCarousel } from "@/components/features/music/RegionCarousel";
import { NowPlayingPanel } from "@/components/features/music/NowPlayingPanel";
import { HomeFeedOptions } from "@/components/features/music/HomeFeedOptions";
import { HomeTrackSkeleton, HomeTrackCards, type ViewMode } from "@/components/features/music/HomeTrackCards";
import { useSearchParams } from "next/navigation";
import { selectHomeTab } from "@/components/features/music/home-tab";
import { HomeHeader } from "@/components/features/music/HomeHeader";
import { SearchWithSuggestions } from "@/components/features/music/SearchWithSuggestions";
import { DiscoveryView } from "@/components/features/music/DiscoveryView";
import { PlaylistsView } from "@/components/features/music/PlaylistsView";
import { LikedView } from "@/components/features/music/LikedView";
import { DownloadsView, OfflineView } from "@/components/features/music/DeviceViews";
import { ImportSongsModal } from "@/components/features/music/ImportSongsModal";
import { useTaste } from "@/components/providers/TasteProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { LanguagePicker } from "@/components/features/music/LanguagePicker";
import { QuickAccess, type Shortcut } from "@/components/features/music/QuickAccess";
import { LinkSearch, type MatchedLink } from "@/components/features/music/LinkSearch";
import { PlaylistStrip } from "@/components/features/music/PlaylistStrip";
import { AnimatePresence, motion } from "framer-motion";
import { VIBES } from "@/components/features/music/filters";
import { REGIONS, addCatalogueLanguages } from "@/components/features/music/regions";
import { availableForDiscovery } from "@/lib/stream-recovery";
import { selectDiscoveryTracks } from "@/lib/discovery-feed";
import { rankSongs } from "@/lib/recommend";
import { mixFeedPools, pickFreshTrending, readMixHistory, MIX_HISTORY_KEY } from "@/lib/feed-mix";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { useOffline } from "@/components/providers/OfflineProvider";
import { cn } from "@/lib/cn";
import { dedupeSongs, songFingerprint, type Song } from "@/lib/saavn";

const PAGE_SIZE = 10;
/** How far into a query the browse feed may open. Every visit draws its own
 *  spot, so the same ten songs never meet you at the door twice. */
const FEED_ROTATION = 12;
/** How far playback may walk through the pages of one search on its own. */
const MAX_CHAIN_PAGES = 12;
/** The carousel re-cuts itself every calendar day, so the feed is never a rerun. */
const DAY_MS = 86_400_000;
const MIX_POOLS_PER_PAGE = 4;

const VIEW_OPTIONS = [
  { value: "list", label: "List", icon: <Icon name="list" aria-hidden /> },
  { value: "small", label: "Compact grid", icon: <Icon name="grid" aria-hidden /> },
  { value: "large", label: "Large grid", icon: <Icon name="image" aria-hidden /> },
] as const;

const DEFAULT_VIEW: ViewMode = "list";

const OFFLINE_TAB = { value: "offline", glyph: AudioLines, motif: "cabin", label: "Offline" } as const;

const HOME_TABS = [
  { value: "songs", glyph: Music2, motif: "santa", label: "Songs" },
  { value: "liked", glyph: Heart, motif: "mitten", label: "Liked songs" },
  { value: "playlists", glyph: ListMusic, motif: "tree", label: "Playlists" },
  { value: "podcasts", glyph: Podcast, motif: "mic", label: "Podcasts" },
  { value: "artists", glyph: Users, motif: "star", label: "Top Artists" },
  { value: "radio", glyph: Radio, motif: "radio", label: "Radio" },
  { value: "downloads", glyph: Download, motif: "stocking", label: "Downloads" },
  OFFLINE_TAB,
] as const;

type HomeTab = (typeof HOME_TABS)[number]["value"];

interface Library {
  /** The region label|attempt combo this chunk belongs to. */
  termKey: string;
  songs: Song[];
  total: number;
  /** True when a batch produced nothing new — pagination is pointless then. */
  drained: boolean;
}

type PagePayload = { songs?: Song[]; total?: number };
type PageResult = PagePayload | { error: string } | null;

export default function MusicPage() {
  return <Suspense fallback={<HomeContent requestedTab="songs" />}><HomeFromUrl /></Suspense>;
}

function HomeFromUrl() {
  const params = useSearchParams();
  return <HomeContent requestedTab={params.get("tab") ?? "songs"} />;
}

function revealHomeTab(rail: HTMLElement, selected: HTMLElement) {
  if (rail.scrollWidth <= rail.clientWidth) return;
  const bounds = rail.getBoundingClientRect();
  const tab = selected.getBoundingClientRect();
  const mobile = window.matchMedia("(width < 48rem)").matches;
  // Leave room beside the selected label for the next two mobile icons.
  const margin = mobile ? Math.max(0, Math.min(96, (bounds.width - tab.width) / 2)) : 6;
  const left = Math.min(0, tab.left - bounds.left - margin);
  const right = Math.max(0, tab.right - bounds.right + margin);
  if (Math.abs(left || right) < 1) return;
  const smooth = mobile && window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
  rail.scrollBy({ left: left || right, behavior: smooth ? "smooth" : "instant" });
}

function HomeContent({ requestedTab }: { requestedTab: string }) {
  const [regions, setRegions] = useState(REGIONS);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/music/languages", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const { languages } = await response.json();
        if (Array.isArray(languages) && !controller.signal.aborted) {
          setRegions(current => addCatalogueLanguages(current, languages));
        }
      }).catch(() => { /* The bundled catalogues remain available offline. */ });
    return () => controller.abort();
  }, []);
  const { personalThemeEnabled, showXmasUi } = useAuth();
  const { active:customization } = useCustomization();
  const [input, setInput] = useState("");
  const [matchedLink, setMatchedLink] = useState<MatchedLink | null>(null);
  const [term, setTerm] = useState<string>(regions[0].label);
  /** Pages skipped before the feed opens — drawn once per visit. */
  const [feedOffset, setFeedOffset] = useState(() =>
    Math.floor(Math.random() * FEED_ROTATION)
  );
  const mixQueries = useMemo(() => mixFeedPools([regions[0].queries]), [regions]);
  const regional = useRegionalFeed();
  const area = regional.area;
  const [browseBatch, setBrowseBatch] = useState(0);
  const [regionalBatch, setRegionalBatch] = useState(0);
  const batch = area ? regionalBatch : browseBatch;
  const setBatch = area ? setRegionalBatch : setBrowseBatch;
  /** Bumped by "Retry" to force a refetch without changing the query. */
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<ViewMode>(DEFAULT_VIEW);
  const { isGuest, requireAuth } = useGuestLock();
  const homeTab = isGuest ? "songs" : HOME_TABS.find(entry => entry.value === requestedTab)?.value ?? "songs";
  const [searchOpen, setSearchOpen] = useState(false);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const tabRail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rail = tabRail.current;
    const selected = rail?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!rail || !selected || searchOpen) return;
    let timer: number;
    // Measure once the selected label finishes expanding.
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => revealHomeTab(rail, selected), 50);
    });
    observer.observe(rail);
    observer.observe(selected);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [homeTab, searchOpen]);
  const [shortcut, setShortcut] = useState<Shortcut | null>(null);
  const pendingShortcut = useRef<Shortcut | null>(null);
  useEffect(() => {
    function reveal(id: string) {
      if (id !== "for-you" && id !== "on-repeat" && id !== "region-library") return;
      selectHomeTab("songs");
      setShortcut(id);
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ block: "center" });
      else pendingShortcut.current = id;
    }
    const fromHash = () => reveal(window.location.hash.slice(1));
    const fromDock = () => reveal("region-library");
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("zyrava:explore-languages", fromDock);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("zyrava:explore-languages", fromDock);
    };
  }, []);

  const [importOpen, setImportOpen] = useState(false);

  /* Multi-check filters — languages and "why am I listening" vibes. An empty
   * language set falls back to the active region, empty vibes to plain hits. */
  const [selectedLangs, setSelectedLangs] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedVibes, setSelectedVibes] = useState<string[]>([]);

  /** Cover images for the region cards, fetched once on mount. */
  const [covers, setCovers] = useState<Record<string, string>>({});

  const [library, setLibrary] = useState<Library>({
    termKey: "",
    songs: [],
    total: 0,
    drained: false,
  });
  const [error, setError] = useState<string | null>(null);

  // Playback state is app-wide — provided by the shell's MusicPlayerProvider
  // so the queue keeps playing across tab switches and in background tabs.
  const {
    queue,
    index,
    playing,
    queueLabel,
    startQueue,
    appendQueue,
    setQueueEnd,
    repeat,
    nowPlayingOpen,
    sidebarWide,
    setMobileNavOpen,
    shuffle,
    toggleShuffle,
  } = useMusicPlayer();

  const { locals } = useOffline();
  const { record: recordSearch } = useTaste();
  const lastSearchRef = useRef<string | null>(null);

  /** First look at the Offline tab is the import pitch — an empty list alone
   *  would just read as a broken feature. Only the song feed is a guest's to
   *  browse; the shelves that hold a listener's own things are not. */
  const openTab = (value: HomeTab) => {
    if (value !== "songs" && !requireAuth("tab")) return;
    selectHomeTab(value);
    if (value === "offline" && !locals.length) setImportOpen(true);
  };

  function sectionButton(entry: (typeof HOME_TABS)[number]) {
    const active = entry.value === homeTab;
    const Glyph = entry.glyph;
    return (
      <button key={entry.value} type="button" aria-label={entry.label} title={entry.label}
        aria-current={active || undefined} onClick={event => {
          if (active && tabRail.current) revealHomeTab(tabRail.current, event.currentTarget);
          openTab(entry.value);
        }}
        className={cn("home-section-button snow-tab", entry.value === "offline" && "home-offline-button")}>
        {showXmasUi ? <ChristmasIcon motif={entry.motif} className="size-6 shrink-0" /> :
          <Glyph aria-hidden className="size-[21px] shrink-0" strokeWidth={active ? 2.25 : 1.7} />}
        <span aria-hidden className="home-section-label"><span>{entry.label}</span></span>
      </button>
    );
  }

  const baseRegion = useMemo(
    () => regions.find((candidate) => candidate.label === term) ?? regions[0],
    [term, regions]
  );

  /** A region chip was picked (or nothing was typed) — otherwise this is a
   *  free-text search, and the typed phrase becomes the query itself. */
  const isRegion = useMemo(
    () => regions.some((candidate) => candidate.label === term),
    [term, regions]
  );
  const freeText = isRegion ? "" : term.trim();
  const resultTitle = matchedLink?.query === freeText ? matchedLink.displayTitle ?? freeText : freeText;
  /** Catalogue playlist query: the typed phrase, or the region's own opener. */
  const playlistQuery = freeText || (baseRegion.label === "Mix" ? "global hits" : baseRegion.queries[0]);
  /** Tracks per numbered page: ten songs, then next. */
  const pageSize = PAGE_SIZE;
  /** The browse feed opens on a fresh spot each visit; a typed search starts
   *  at its own first page, where the user expects it. */
  const firstPage = area || freeText ? 1 : feedOffset + 1;

  /** The regions the filter bar currently counts — selected, or the active one. */
  const activeRegions = useMemo(
    () =>
      selectedLangs.length
        ? regions.filter((candidate) => selectedLangs.includes(candidate.label))
        : [baseRegion],
    [selectedLangs, baseRegion, regions]
  );
  /** The checked vibes, resolved to full definitions (preserving chip order). */
  const activeVibes = useMemo(
    () => VIBES.filter((vibe) => selectedVibes.includes(vibe.value)),
    [selectedVibes]
  );
  /** Signature of the whole filter selection — any change is a new library. */
  const filterKey = area ? "nearby:" + (area.state || area.country) : `${selectedLangs.join(">")}|${selectedVibes.join(">")}`;

  const requestKey = `${term}|${filterKey}|${batch}|${attempt}|${feedOffset}`;
  const termKey = `${term}|${filterKey}|${attempt}|${feedOffset}`;
  const [loadedKey, setLoadedKey] = useState("");
  const fetching = loadedKey !== requestKey;

  const requestRef = useRef(0);

  /**
   * Page chaining: playback started from this list walks the numbered pages
   * 1 → 2 → 3 … instead of looping the ten songs it began with. `key` is the
   * term+filters the queue belongs to, `page` the last page already handed to
   * the queue, `firstId` the track that opened it and `turnToken` the position
   * that most recently asked for a page, so one page end turns exactly once.
   */
  const chain = useRef<{ key: string; page: number; firstId: string; turnToken: string; empties: number } | null>(
    null
  );

  const activeId = queue[index]?.id ?? null;

  /** Toggles a language chip — any change resets the page counter. */
  const toggleLang = (label: string) => {
    regional.turnOff();
    setBrowseBatch(0);
    pendingRegion.current = null;
    setSelectedLangs((prev) =>
      label === "Mix"
        ? ["Mix"]
        : prev.includes(label)
          ? prev.filter((value) => value !== label)
          : [...prev.filter((value) => value !== "Mix"), label]
    );
  };

  /** Toggles a vibe chip — same reset, new query shape. */
  const toggleVibe = (value: string) => {
    regional.turnOff();
    setBrowseBatch(0);
    pendingRegion.current = null;
    setSelectedVibes((prev) =>
      prev.includes(value) ? prev.filter((entry) => entry !== value) : [...prev, value]
    );
  };

  /** Clears every filter chip in one tap. */
  const clearFilters = () => {
    regional.turnOff();
    setBrowseBatch(0);
    setSelectedLangs([]);
    setSelectedVibes([]);
  };

  const searchScrollPending = useRef(false);
  const scrollToSearchResults = () => {
    const results = document.getElementById("library-list");
    if (results && searchScrollPending.current) {
      searchScrollPending.current = false;
      results.querySelector("h2")?.focus({ preventScroll: true });
      results.scrollIntoView({ block: "start" });
    }
  };

  /** Opens a region below and brings the library into view. A region card is
   * a single-language pick, so it also pins the language chips to just that
   * region — chips and cards never disagree about what should load. */
  const pendingRegion = useRef<string | null>(null);
  const toggleRegionalFeed = () => {
    pendingRegion.current = null;
    setRegionalBatch(0);
    setError(null);
    regional.toggle();
  };
  const changeSearch = (value: string) => {
    setMatchedLink(null);
    regional.turnOff();
    pendingRegion.current = null;
    setInput(value);
  };
  const backToHome = () => {
    searchScrollPending.current = false;
    changeSearch("");
    setSearchOpen(false);
    setTerm(regions[0].label);
    setBrowseBatch(0);
    setError(null);
    requestAnimationFrame(() => {
      tabRail.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
      document.getElementById("top")?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };
  const openRegion = (label: string, play = true) => {
    regional.turnOff();
    setBrowseBatch(0);
    pendingRegion.current = play ? label : null;
    setInput("");
    setTerm(label);
    if (label !== "Mix") setFeedOffset(0);
    setSelectedLangs([label]);
    setSelectedVibes([]);
    setAttempt((value) => value + 1);
    document
      .getElementById("library-list")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /** A page turn replaces the ten visible songs, then rests on the list. Page
   *  one is what a trial visitor was given; the rest of the run is theirs to
   *  ask for. */
  const openPage = (value: number) => {
    if (value > 0 && !requireAuth("paging")) return;
    setBatch(value);
    document
      .getElementById("library-list")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const restoreBrowseTerm = useEffectEvent(() => {
    setTerm(current => regions.some(region => region.label === current) ? current : regions[0].label);
  });

  // Debounced search — clearing the box returns to the region you were
  // browsing instead of snapping back to the first region.
  useEffect(() => {
    const value = input.trim();
    const timer = setTimeout(() => {
      if (value.length >= 2) {
        setTerm(value);
        setBrowseBatch(0);
        // Only the committed phrase is a signal, never the keystrokes that led to it.
        if (value !== lastSearchRef.current) {
          lastSearchRef.current = value;
          recordSearch("search", undefined, { q: value });
        }
      } else if (!value) {
        restoreBrowseTerm();
        setBrowseBatch(0);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [input, recordSearch]);

  const requestedCovers = useRef(new Set<string>());
  /* Limit background cover requests so the track list can load first. */
  useEffect(() => {
    const controller = new AbortController();
    const day = Math.floor(Date.now() / DAY_MS);
    let next = 0;
    async function loadCovers() {
      while (!controller.signal.aborted && next < regions.length) {
        const index = next++;
        const region = regions[index];
        if (requestedCovers.current.has(region.label)) continue;
        const params = new URLSearchParams({
          q: region.queries[day % region.queries.length], page: "1", limit: "12", mode: "browse",
        });
        try {
          const response = await fetch(`/api/music/search?${params}`, { signal: controller.signal });
          if (!response.ok) continue;
          const { songs = [] }: { songs?: Song[] } = await response.json();
          if (controller.signal.aborted) return;
          requestedCovers.current.add(region.label);
          const pick = songs[(day + index) % songs.length];
          const image = pick?.imageLarge || pick?.image;
          if (image && !controller.signal.aborted) setCovers(prev => ({ ...prev, [region.label]: image }));
        } catch { /* The tile keeps its fallback artwork. */ }
      }
    }
    for (let worker = 0; worker < 3; worker++) void loadCovers();
    return () => controller.abort();
  }, [regions]);

  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;

    const controller = new AbortController();
    if (area) {
      const params = new URLSearchParams({ country: area.country, page: String(batch + 1) });
      if (area.state) params.set("state", area.state);
      void fetch("/api/music/regional?" + params, { signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error("Regional tracks are temporarily unavailable.");
        const data: PagePayload = await response.json();
        if (controller.signal.aborted) return;
        const available = (data.songs ?? []).filter(availableForDiscovery);
        setLibrary({ termKey, songs: available, total: data.total ?? 0, drained: !available.length });
        setError(null);
        setLoadedKey(requestKey);
      }).catch((reason: Error) => {
        if (controller.signal.aborted) return;
        setError(reason.message);
        setLoadedKey(requestKey);
      });
      return () => controller.abort();
    }

    // Combos, cheapest meaningful set per selection:
    // · vibes: several angles per vibe — one rooted in the first language
    //   (e.g. "malayalam bus travel songs"), one open ("bus travel songs"),
    //   plus all other selected languages rooted — the pool gets ample
    //   candidates even for languages whose titles rarely carry vibe words;
    // · no vibes: the region's own queries as before.
    const combos: Array<{ query: string; page: number }> = [];
    if (freeText) {
      // Preserve exact search intent; browsing moods must not rewrite a song title.
      combos.push({ query: freeText, page: firstPage + batch });
    } else {
      for (const activeRegion of activeRegions) {
        if (activeVibes.length) continue;
        if (activeRegion.label === "Mix") {
          // Rotate through every catalogue before requesting deeper pages.
          const start = batch * MIX_POOLS_PER_PAGE;
          for (let slot = 0; slot < Math.min(MIX_POOLS_PER_PAGE, mixQueries.length); slot++) {
            const position = start + slot;
            const query = mixQueries[(feedOffset + position) % mixQueries.length];
            combos.push({ query, page: 1 + Math.floor(position / mixQueries.length) });
          }
        } else {
          for (const query of activeRegion.queries) {
            combos.push({ query, page: firstPage + batch });
          }
        }
      }
      if (activeVibes.length) {
        for (const vibe of activeVibes) {
          // Rooted in the first selected language first, then an open angle,
          // then the remaining languages rooted — all one page deep each.
          const angles: string[] = activeRegions.some((region) => region.label === "Mix")
            ? vibe.queries
            : [
                `${activeRegions[0].label.toLowerCase()} ${vibe.queries[0]}`,
                vibe.queries[1] ?? vibe.queries[0],
                ...activeRegions
                  .slice(1)
                  .map((candidate) => `${candidate.label.toLowerCase()} ${vibe.queries[0]}`),
              ];
          for (const query of angles.slice(0, 6)) {
            combos.push({ query, page: firstPage + batch });
          }
        }
      }
    }

    const fetchPage = (query: string, page: number): Promise<PageResult> => {
      const params = new URLSearchParams({
        q: query,
        page: String(page),
        limit: String(PAGE_SIZE),
        mode: freeText ? "search" : "browse",
      });
      return fetch(`/api/music/search?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          const payload = (await response.json().catch(() => null)) as
            | (PagePayload & { error?: string })
            | null;
          if (!response.ok) return { error: payload?.error ?? "Search failed." };
          return payload ?? { error: "Empty response." };
        })
        .catch((cause: unknown) => {
          if (cause instanceof Error && cause.name === "AbortError") throw cause;
          // One flaky page must not sink the whole batch.
          return { error: cause instanceof Error ? cause.message : "Search failed." };
        });
    };

    const trendingFirst = !freeText && batch === 0 && activeVibes.length === 0 &&
      activeRegions.some((region) => region.label === "Mix");
    const trends = trendingFirst ? fetch("/api/music/mix", { signal: controller.signal })
          .then(async (response) => response.ok ? (await response.json()).songs as Song[] : [])
          .catch(() => [] as Song[]) : Promise.resolve([] as Song[]);
    // Keep the discovery pool available if any chart service is unavailable.
    Promise.all([Promise.all(combos.map(({ query, page }) => fetchPage(query, page))), trends])
      .then(([responses, trendingSongs]) => {
        if (requestRef.current !== requestId) return;

        /** One deduped list per combo, in combo order for interleaving. */
        const usableByPosition: Song[][] = combos.map(() => []);
        const seen = new Set<string>();
        let failure: string | null = null;

        responses.forEach((response, position) => {
          if (!response) return;
          if ("error" in response) {
            failure ??= response.error;
            return;
          }
          const list = usableByPosition[position];
          for (const song of response.songs ?? []) {
            const key = songFingerprint(song);
            if (!seen.has(key)) {
              seen.add(key);
              list.push(song);
            }
          }
        });

        if (freeText) {
          const tags = usableByPosition.flatMap(pool => pool.map(song => song.language));
          setRegions(current => addCatalogueLanguages(current, tags));
        }

        if (!trendingSongs.length && !usableByPosition.some((list) => list.length > 0) && failure) {
          throw new Error(failure);
        }

        // Pool, dedupe, then rank: relevance to the typed phrase first, then
        // checked vibes, then the language mix. An artist cap spreads the page
        // across voices so one singer cannot own the whole list.
        const regionLabels = freeText
          ? regions.filter((candidate) => selectedLangs.includes(candidate.label)).map(
              (candidate) => candidate.label
            )
          : activeRegions.map((candidate) => candidate.label);
        const isMix = !freeText && activeRegions.some((region) => region.label === "Mix");
        const pooled = isMix ? mixFeedPools(usableByPosition) : usableByPosition.flat();
        const discovery = rankSongs(dedupeSongs(pooled), {
          query: freeText,
          vibes: activeVibes,
          regionLabels: isMix ? [] : regionLabels,
        });
        let recent: string[] = [];
        try { recent = readMixHistory(window.localStorage.getItem(MIX_HISTORY_KEY)); } catch { /* storage unavailable */ }
        const freshTrends = pickFreshTrending(trendingSongs, recent, pageSize);
        // Give discovery room even when the editorial charts can fill a whole page.
        const chartSlots = Math.ceil(pageSize / 2);
        const candidates = [...freshTrends.slice(0, chartSlots), ...discovery, ...freshTrends.slice(chartSlots)];
        const selected = freeText ? dedupeSongs(candidates).slice(0, pageSize) : selectDiscoveryTracks(candidates.filter(availableForDiscovery), pageSize, recent);
        if (!freeText && selected.length) {
          try {
            const history = [...new Set([...selected.map(song => song.id), ...recent])].slice(0, 30);
            window.localStorage.setItem(MIX_HISTORY_KEY, JSON.stringify(history));
          } catch { /* storage unavailable */ }
        }

        // The catalogue had nothing at this visit's opening spot — an unusual
        // query with fewer results than the pages skipped. Fall back to its
        // first page rather than showing an empty feed.
        if (!selected.length && firstPage > 1 && batch === 0) {
          setFeedOffset(0);
          return;
        }

        const total = responses.reduce(
          (sum, response) =>
            response && "total" in response && typeof response.total === "number"
              ? Math.max(sum, response.total)
              : sum,
          trendingSongs.length ? (firstPage - 1) * pageSize + trendingSongs.length : 0
        );

        setLibrary((prev) =>
          prev.termKey === termKey
            ? // A page turn replaces the visible ten with the fresh ten;
              // the old page stays visible until this batch lands.
              { ...prev, songs: selected, total: total || prev.total }
            : { termKey, songs: selected, total, drained: selected.length === 0 }
        );
        setError(null);
        setLoadedKey(requestKey);
      })
      .catch((cause: unknown) => {
        if (requestRef.current !== requestId) return;
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Search failed.");
        setLoadedKey(requestKey);
      });

    return () => controller.abort();
    // `library` is intentionally not a dependency: merges read-and-write via
    // the setState updater, and watching it would refetch on every merge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termKey, batch]);

  const songs = useMemo(() => library.termKey === termKey ? library.songs : [], [library, termKey]);
  /** True while the first results for a new query are still on the wire. */
  const listLoading = fetching && songs.length === 0;
  /** Pages left to walk, counted from wherever this visit opened. */
  const pageCount = Math.max(
    !area && !freeText && !activeVibes.length && activeRegions.some(region => region.label === "Mix")
      ? Math.ceil(mixQueries.length / MIX_POOLS_PER_PAGE) : 1,
    Math.ceil((library.total - (firstPage - 1) * pageSize) / pageSize)
  );

  // Restoring the player must not leave it in a one-song loop. Keep the saved
  // song/position intact and queue the visible feed behind it, excluding itself.
  useEffect(() => {
    if (isGuest || queueLabel !== "Recently played" || queue.length !== 1 || fetching || error) return;
    const fresh = songs.filter((song) => song.id !== queue[0].id);
    if (!fresh.length) return;
    chain.current = {
      key: termKey, page: batch, firstId: queue[0].id, turnToken: "", empties: 0,
    };
    appendQueue(fresh);
  }, [isGuest, queueLabel, queue, fetching, error, songs, termKey, batch, appendQueue]);

  /* ── Page chaining ───────────────────────────────────────────────────────
   * The last track of a page turns the page, and the fresh ten join the queue
   * instead of the queue running out and restarting from the top. Only a queue
   * started from this list participates — liked songs, playlists, related
   * tracks and shuffle keep their existing behaviour. */
  useEffect(() => {
    const active = chain.current;
    if (
      !active ||
      !playing ||
      shuffle ||
      repeat === "one" ||
      queue.length === 0 ||
      index < queue.length - 1 ||
      active.key !== termKey ||
      active.page !== batch ||
      queue[0]?.id !== active.firstId ||
      fetching ||
      error ||
      !songs.length ||
      batch + 1 >= pageCount ||
      batch >= MAX_CHAIN_PAGES
    ) {
      return;
    }
    // The turn is spent on the track that ends this run, so an all-duplicate
    // page cannot keep asking the catalogue for another one.
    const turnToken = queue[queue.length - 1]?.id ?? "";
    if (active.turnToken === turnToken) return;
    const frame = requestAnimationFrame(() => {
      active.turnToken = turnToken;
      // A page turn is the same `batch` move the numbered buttons make, just
      // one track early so the next ten are in hand before the queue runs dry.
      // It deliberately skips `openPage`, whose scroll would hijack the view.
      setBatch((value) => value + 1);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, shuffle, repeat, queue, index, termKey, batch, fetching, error, songs.length, pageCount, setBatch]);

  useEffect(() => {
    const active = chain.current;
    if (!active || active.key !== termKey || active.page + 1 !== batch) return;
    // The queue must still be the run this chain opened — a related-track or
    // playlist queue that started meanwhile owns its own length.
    if (queue.length === 0 || queue[0]?.id !== active.firstId) {
      chain.current = null;
      return;
    }
    if (fetching) return;
    const landed = library.termKey === termKey ? library.songs : [];
    if (!landed.length || error) {
      // Nothing to chain into: put the page that is still playing back on
      // screen and let the queue behave the way it always has.
      const frame = requestAnimationFrame(() => {
        chain.current = null;
        setBatch(active.page);
      });
      return () => cancelAnimationFrame(frame);
    }
    const held = new Set(queue.map((song) => song.id));
    // Queue data must land while the document is hidden too.
    appendQueue(landed);
    active.page = batch;
    active.empties = landed.some((song) => !held.has(song.id)) ? 0 : active.empties + 1;
    if (active.empties >= 2) chain.current = null;
  }, [batch, fetching, error, termKey, queue, library, appendQueue, setBatch]);

  /* Backstop for the chain above: when the last track of the run ends, ask for
   * its next page instead of looping the same ten or sitting silent. */
  useEffect(() => {
    setQueueEnd(() => {
      // Next can arrive before the initial feed response. The provider keeps
      // that advance pending until the restoration effect appends its songs.
      if (queueLabel === "Recently played" && queue.length === 1 && fetching && !error) return true;
      const active = chain.current;
      if (!active || active.key !== termKey || queue[0]?.id !== active.firstId) return false;
      // The prefetch may already have turned the page before Next was pressed.
      if (batch === active.page + 1 && !error) return true;
      if (active.page !== batch) return false;
      if (fetching || error || batch + 1 >= pageCount || batch >= MAX_CHAIN_PAGES) return false;
      setBatch((value) => value + 1);
      return true;
    });
    return () => setQueueEnd(null);
  }, [batch, error, fetching, pageCount, setQueueEnd, termKey, queue, queueLabel, setBatch]);

  /** Card heading: a typed phrase leads, then vibes, then the region mix. */
  const libraryTitle = area ? `${area.name} tracks` : freeText
    ? `${freeText}${activeVibes.length ? ` · ${activeVibes.map((vibe) => vibe.label).join(" + ")}` : ""}`
    : activeVibes.length
      ? activeRegions.length > 1 || activeVibes.length > 1
        ? `Filtered mix · ${activeVibes.map((vibe) => vibe.label).join(" + ")}`
        : `${activeRegions[0].label} · ${activeVibes[0].label}`
      : activeRegions.length > 1
        ? "Multi-language mix"
        : isRegion
          ? activeRegions[0].hint || activeRegions[0].label
          : "Search results";

  /** Queue the visible page and hand that run to the page chain, so playback
   *  walks into page 2, 3 … instead of looping these ten. A trial listener is
   *  never handed to the chain — left out here, the growers below all stand
   *  down and the ten stay ten. */
  const playFromPage = (songIndex: number) => {
    pendingRegion.current = null;
    if (!isGuest) {
      chain.current = {
        key: termKey,
        page: batch,
        // The queue's opening track, whatever position was pressed — it is the
        // fingerprint that says "this queue is still the run we started".
        firstId: songs[0]?.id ?? "",
        turnToken: "",
        empties: 0,
      };
    }
    startQueue(songs, area?.name ?? term, songIndex);
  };

  useEffect(() => {
    const label = pendingRegion.current;
    if (!label || term !== label || fetching || library.termKey !== termKey) return;
    pendingRegion.current = null;
    if (error || !songs.length) return;
    if (!isGuest) chain.current = {
      key: termKey, page: batch, firstId: songs[0].id, turnToken: "", empties: 0,
    };
    startQueue(songs, label, 0);
  }, [term, termKey, fetching, library.termKey, error, songs, batch, isGuest, startQueue]);

  /** Shuffle-play the visible list: mix the queue, then start at the top. */
  const shufflePlay = () => {
    if (!songs.length) return;
    // A shuffled run never reaches "the last track" in order, so it stays out
    // of the chain and keeps looping the list it was given.
    chain.current = null;
    const mixed = [...songs];
    for (let i = mixed.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
    if (!shuffle) toggleShuffle();
    startQueue(mixed, area?.name ?? term, 0);
  };

  /** Another spot in the catalogue, so the list is never the one you just saw.
   *  A typed search keeps its own ordering — only the browse feed moves. */
  const refreshFeed = () => {
    if (area) {
      // Paging stays behind the existing guest gate.
      if (!isGuest && pageCount > 1) setRegionalBatch((batch + 1) % pageCount);
      else setAttempt(value => value + 1);
      setError(null);
      return;
    }
    const step = 1 + Math.floor(Math.random() * (FEED_ROTATION - 1));
    setFeedOffset((value) => (value + step) % FEED_ROTATION);
    setBatch(0);
    setError(null);
  };

  const quickAccess = (
    <div ref={node => {
      if (node && pendingShortcut.current) {
        node.querySelector(`#${pendingShortcut.current}`)?.scrollIntoView({ block: "center" });
        pendingShortcut.current = null;
      }
    }}>
      <QuickAccess regions={regions} active={shortcut} onChange={setShortcut} covers={covers}
        nowPlaying={playing ? queueLabel : ""} onPlay={openRegion} />
      <LinkSearch onSearch={(query, link) => {
        clearFilters();
        changeSearch(query);
        setMatchedLink(link ?? null);
        setTerm(query);
        setAttempt(value => value + 1);
        searchScrollPending.current = true;
      }} />
    </div>
  );

  return (
    <main
      id="top"
      className={cn(
        "w-full px-4 pb-24 pt-[var(--home-top-gap)] sm:px-6 lg:px-10",
        (personalThemeEnabled || customization) && "personal-home",
        "dock-offset",
        !sidebarWide && "dock-offset--rail",
        nowPlayingOpen && activeId && "dock-offset--now-playing"
      )}
    >
      {/* Spotify-style side preview — fixed, wide screens only. */}
      <NowPlayingPanel />

      <HomeHeader
        title={homeTab === "songs" ? undefined : HOME_TABS.find(tab => tab.value === homeTab)?.label}
        personal={personalThemeEnabled}
        searchOpen={searchOpen}
        search={
          <SearchWithSuggestions
            open={searchOpen} setOpen={setSearchOpen} trigger={searchTrigger}
            value={matchedLink?.query === input ? matchedLink.displayTitle ?? input : input}
            onChange={changeSearch}
            onPick={(song) => startQueue([song], song.title, 0)}
            onCommit={query => {
              regional.turnOff();
              setBrowseBatch(0);
              setTerm(query);
              selectHomeTab("songs");
              searchScrollPending.current = true;
              requestAnimationFrame(scrollToSearchResults);
            }}
          />
        }
        tabs={
          <nav aria-label="Home sections" className="home-section-nav">
            <div ref={tabRail} className="home-section-rail">
              <div className="home-tabs">
                <button type="button" aria-label="Open the dock" aria-haspopup="dialog"
                  onClick={() => setMobileNavOpen(true)} className="home-section-button snow-tab md:hidden!">
                  <Icon name="menu" aria-hidden className="size-5" />
                </button>
                <button ref={searchTrigger} type="button" aria-label="Search music" title="Search music"
                  aria-expanded={searchOpen} aria-controls="home-music-search" onClick={() => setSearchOpen(true)}
                  className="home-section-button snow-tab">
                  <Icon name="search" aria-hidden className="size-5" />
                </button>
                {HOME_TABS.filter(entry => entry.value !== "offline").map(sectionButton)}
              </div>
              {sectionButton(OFFLINE_TAB)}
            </div>
          </nav>
        }
      />

      <HomeFeedOptions />

      <AnimatePresence mode="wait" initial={false}>
      {homeTab === "songs" ? (
        <motion.div
          key="songs"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
      {!freeText && <div className="mt-4 sm:mt-5">
        <RegionCarousel regions={regions} covers={covers} nowPlaying={playing ? queueLabel : ""} onPlay={openRegion} onSelect={label => openRegion(label, false)} />
      </div>}
      {!freeText && quickAccess}

      <div id="library-list" ref={node => { if (node) scrollToSearchResults(); }}
        className={cn("mt-6 flex flex-wrap items-center justify-between gap-3", freeText ? "scroll-mt-[calc(5rem+env(safe-area-inset-top))]" : "scroll-mt-4")}>
        {freeText && <div className="w-full">
          <button type="button" onClick={backToHome}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-separator bg-surface px-3.5 text-sm font-semibold hover:bg-surface-secondary">
            <Icon name="chevron-left" aria-hidden className="size-4" />Back to home
          </button>
        </div>}
        <div className="flex min-w-0 items-center gap-2">
          <h2 tabIndex={-1} className="min-w-0 break-words text-base font-bold tracking-tight text-foreground md:text-2xl">
            {freeText ? `Results for “${resultTitle}”` : libraryTitle === "Mix" ? "Mix tracks" : libraryTitle}
          </h2>
          {(libraryTitle === "Mix" || area || regional.locating) && <button
            type="button" aria-label="Regional tracks" aria-pressed={!!area || regional.locating}
            title={area ? "Turn off regional tracks" : regional.locating ? "Cancel location lookup" : "Show tracks for my region"}
            onClick={toggleRegionalFeed}
            className={cn("grid size-11 shrink-0 place-items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
              area || regional.locating ? "border-brand bg-accent-soft text-brand" : "border-separator text-muted hover:text-foreground")}>
            {regional.locating ? <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> : <MapPin aria-hidden className="size-4" />}
          </button>}
        </div>
        <div role="group" aria-label="Track controls"
          className="scrollbar-none relative flex w-full min-w-0 max-w-full items-center gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap p-1 sm:w-auto [&>*]:shrink-0 [&>button]:h-11">
          <button type="button" aria-expanded={filtersOpen} aria-controls="home-filters" onClick={() => setFiltersOpen(open => !open)}
            className={cn("flex items-center gap-2 rounded-full border px-3.5 text-xs font-semibold", filtersOpen ? "border-accent text-brand" : "border-separator text-foreground")}>
            <Icon name="sliders" className="size-4" />Filters
            {selectedLangs.length + selectedVibes.length > 0 && <span className="tabular-nums">{selectedLangs.length + selectedVibes.length}</span>}
          </button>
          <button
            type="button"
            onClick={shufflePlay}
            disabled={!songs.length}
            aria-pressed={shuffle}
            title="Play this list in a random order"
            className={cn(
              "flex items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40",
              shuffle
                ? "border-transparent bg-accent-soft text-brand"
                : "border-separator text-muted hover:border-border-strong hover:text-foreground"
            )}
          >
            <Icon name="shuffle" className="size-3.5" />
            Shuffle
          </button>
          {freeText ? null : (
            <button
              type="button"
              onClick={refreshFeed}
              disabled={fetching}
              title="Load a different set of songs"
              className="flex items-center gap-2 rounded-full border border-separator px-3.5 text-xs font-semibold text-muted transition-colors hover:border-border-strong hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              <Icon
                name="refresh"
                className={cn("size-3.5", fetching && "motion-safe:animate-spin")}
              />
              Refresh
            </button>
          )}
          <SegmentedControl
            className="h-11 max-w-none overflow-visible [&>button]:h-full"
            options={VIEW_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
              icon: option.icon,
            }))}
            value={view}
            onChange={(value) => setView(value as ViewMode)}
            ariaLabel="Library view"
          />
        </div>
      </div>

      <p role="status" className={regional.notice ? "mt-2 text-sm text-muted" : "sr-only"}>
        {regional.notice || (regional.locating ? "Finding your region…" : area ? "Showing tracks for " + area.name : "")}
      </p>
      <div id="home-filters" hidden={!filtersOpen} className="home-filters mt-3 space-y-4 rounded-2xl border border-separator bg-surface p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Language</legend>
          <LanguagePicker regions={regions} covers={covers} selected={selectedLangs.length ? selectedLangs : [baseRegion.label]} onPick={toggleLang} />
        </fieldset>
        <FilterGroup label="Vibe" options={VIBES} selected={selectedVibes} onToggle={toggleVibe} />
        {(selectedLangs.length > 0 || selectedVibes.length > 0) && <button type="button" onClick={clearFilters}
          className="min-h-10 rounded-full px-3 text-sm font-semibold text-brand hover:bg-accent-soft">Clear filters</button>}
      </div>

      {error ? (
        <div className="mt-4">
          <Notice
            tone="warning"
            title={area ? "Regional tracks are unavailable" : "Music search is unavailable"}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(null);
                  setAttempt((value) => value + 1);
                }}
              >
                Retry
              </Button>
            }
          >
            {error}
          </Notice>
        </div>
      ) : null}

      <Card aria-label={libraryTitle} aria-busy={fetching} className="mt-3 rounded-2xl border border-separator">
        {listLoading ? (
          <HomeTrackSkeleton view={view} />
        ) : songs.length ? (
          <HomeTrackCards songs={songs} view={view} activeId={activeId} onPlay={playFromPage} />
        ) : (
          <CardContent className="p-4">
            <EmptyState
              icon={
                <Icon name={activeVibes.length ? "sliders" : "search"} className="size-5" />
              }
              title={
                area ? "No regional tracks on this page" : activeVibes.length
                  ? "No songs matched the selected filters"
                  : matchedLink?.query === freeText && !error ? "Recording identified" : "Nothing matched that search"
              }
              description={
                area ? "Tap the location pin to return to Mix tracks." : activeVibes.length
                  ? "Even the mixed vibe-and-language pool came back empty — untick a vibe or language and retry."
                  : matchedLink?.query === freeText && !error ? "Zyrava couldn’t find this recording in its catalogue."
                  : "Try a shorter phrase, an artist name, or one of the regions above."
              }
              action={matchedLink && matchedLink.query === freeText && (
                <a href={matchedLink.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline">
                  Open on {matchedLink.label}
                </a>
              )}
            />
          </CardContent>
        )}
      </Card>

      {/* Numbered pages: 1 · 2 · 3 … next — each next lists ten more. */}
      {pageCount > 1 && (songs.length || (area && !fetching && library.termKey === termKey)) ? (
        <Pagination
          page={batch + 1}
          pageCount={pageCount}
          total={library.total}
          pageSize={pageSize}
          onChange={(value) => openPage(value - 1)}
          className="mt-2"
        />
      ) : null}

      {freeText && <PlaylistStrip query={freeText} onOpen={() => openTab("playlists")} />}
      {freeText && quickAccess}

      {/* Label line — the quiet footer, Zomato style. Large but faint, so it
          reads like the wordmark watermark at the top of the page. */}
      <footer className="mt-16 overflow-hidden px-2 pb-4 text-center sm:mt-20">
        {customization ? <CustomizationCredit/> : personalThemeEnabled ? <PersonalDedication className="mx-auto max-w-full" /> : (<p className="text-balance text-[clamp(1.5rem,6.5vw,5rem)] font-black leading-[1.05] tracking-tighter text-foreground/[0.07]">
          Crafted with{" "}
          <Icon
            name="heart"
            className="inline-block size-[0.52em] fill-danger align-baseline text-danger"
          />{" "}
          <span className="whitespace-nowrap">in Kochi, India</span>
        </p>)}
      </footer>
        </motion.div>
      ) : homeTab === "playlists" ? (
        <motion.div
          key="playlists"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <PlaylistsView query={playlistQuery} />
        </motion.div>
      ) : homeTab === "podcasts" || homeTab === "artists" || homeTab === "radio" ? (
        <DiscoveryView key={homeTab} section={homeTab} view={view} />
      ) : homeTab === "liked" ? (
        <motion.div
          key="liked"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <LikedView />
        </motion.div>
      ) : homeTab === "downloads" ? (
        <motion.div
          key="downloads"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <DownloadsView />
        </motion.div>
      ) : homeTab === "offline" ? (
        <motion.div
          key="offline"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <OfflineView onImport={() => setImportOpen(true)} />
        </motion.div>
      ) : null}
      </AnimatePresence>

      <ImportSongsModal open={importOpen} onClose={() => setImportOpen(false)} />
    </main>
  );
}

function FilterGroup({ label, options, selected, onToggle }: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return <fieldset>
    <legend className="mb-2 text-sm font-semibold">{label}</legend>
    <div className="flex flex-wrap gap-2">
      {options.map(option => {
        const checked = selected.includes(option.value);
        return <button key={option.value} type="button" aria-pressed={checked} onClick={() => onToggle(option.value)}
          className={cn("inline-flex min-h-10 items-center gap-1 rounded-full border px-3 text-xs font-semibold",
            checked ? "border-transparent bg-accent text-accent-foreground" : "border-separator hover:bg-surface-secondary")}>
          {checked && <Icon name="check" className="size-3.5" />}{option.label}
        </button>;
      })}
    </div>
  </fieldset>;
}
