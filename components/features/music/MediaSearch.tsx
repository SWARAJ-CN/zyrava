"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from "@heroui/dropdown";
import { ArrowUp, AudioLines, ChevronDown, Ear, ImagePlus, Languages, Mic, Music2, Search, Sparkle, Square, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { LOCALES } from "@/lib/i18n/locales";
import type { Song } from "@/lib/saavn";
import { startVoiceRecording } from "@/lib/voice-recording";
import { VoiceWaveform } from "../community/VoiceWaveform";
import { FeedCard } from "./FeedCard";
import { FeedTrackCards, type ViewMode } from "./HomeTrackCards";
import styles from "./MediaSearch.module.css";

const languages: Record<string, string> = {
  auto: "Auto-detect", ara: "Arabic", ben: "Bengali", eng: "English", fra: "French", deu: "German",
  guj: "Gujarati", hin: "Hindi", jpn: "Japanese", kan: "Kannada", kor: "Korean", mal: "Malayalam",
  mar: "Marathi", por: "Portuguese", pan: "Punjabi", rus: "Russian", spa: "Spanish", tam: "Tamil",
  tel: "Telugu", tha: "Thai", urd: "Urdu", vie: "Vietnamese",
};
const nativeNames = new Map(LOCALES.map(locale => [locale.englishName, locale.nativeName]));
nativeNames.set("Thai", "ไทย");
const voiceTypes = { music: "Music nearby", speech: "Spoken title" };
const tabs = [
  { id: "image", label: "Image search", Icon: ImagePlus },
  { id: "voice", label: "Voice search", Icon: Mic },
] as const;
const imageMessages = [
  ["Reading your image…", "Looking for song titles and artists."],
  ["Checking the artwork…", "Looking for albums and movie names."],
  ["Matching songs…", "Comparing recordings in the catalogue."],
] as const;
type Tab = typeof tabs[number]["id"];
type Mode = "image" | "music" | "speech";
type ScreenshotRow = { title: string; artist?: string; thumb?: string; songId?: string };
type Soundtrack = { title: string; language: string; songIds: string[] };
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90";

function SearchSetting({ image, value, onChange, portalContainer }: {
  image: boolean;
  value: string;
  onChange: (value: string) => void;
  portalContainer?: HTMLElement;
}) {
  const [search, setSearch] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const label = image ? "Image language" : "Listen for";
  const choices: Record<string, string> = image ? languages : voiceTypes;
  const query = search.trim().toLowerCase();
  const matches = Object.entries(choices).filter(([id, name]) =>
    name.toLowerCase().includes(query) || id.includes(query) || nativeNames.get(name)?.toLowerCase().includes(query)
  );

  return <Dropdown portalContainer={portalContainer} shouldCloseOnScroll={false} disableAnimation
    dialogProps={{ "aria-label": label }} classNames={{ content: styles.popover }}
    onOpenChange={open => {
      if (!open || !image) return;
      setSearch("");
      // HeroUI initially focuses the selected item. Let desktop users type
      // immediately, while leaving the phone keyboard closed until a tap.
      if (window.matchMedia("(pointer: fine)").matches) {
        requestAnimationFrame(() => menu.current?.querySelector("input")?.focus({ preventScroll: true }));
      }
    }}>
    <DropdownTrigger>
      <button type="button" className={styles.setting}>
        {image ? <Languages size={16} aria-hidden /> : <Ear size={16} aria-hidden />}
        {label}
        <span className={styles.field}>{choices[value]}<ChevronDown aria-hidden size={15} /></span>
      </button>
    </DropdownTrigger>
    <DropdownMenu ref={menu} aria-label={label} selectionMode="single" disallowEmptySelection
      selectedKeys={[value]} onAction={key => { if (key !== value) onChange(String(key)); }}
      classNames={{ base: styles.menu, list: styles.list, emptyContent: styles.empty }}
      itemClasses={{ base: styles.choice, title: styles.choiceTitle, selectedIcon: styles.check }}
      emptyContent={<span role="status">No matching languages</span>}
      topContent={image && <label className={styles.filter}>
        <Search size={16} aria-hidden />
        <input type="search" aria-label="Search languages" placeholder="Search languages" autoComplete="off"
          value={search} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            const first = menu.current?.querySelector<HTMLElement>('[role="menuitemradio"]');
            if (event.key === "ArrowDown" && first) {
              event.preventDefault();
              first.focus();
            } else if (event.key === "Enter" && matches.length === 1) {
              event.preventDefault();
              first?.click();
            }
          }} />
      </label>}>
      {matches.map(([id, name]) => {
        const native = nativeNames.get(name);
        return <DropdownItem key={id} textValue={name}>
          {name}{native && native !== name && <span className="text-xs text-muted" dir="auto">{native}</span>}
        </DropdownItem>;
      })}
    </DropdownMenu>
  </Dropdown>;
}

function SearchArt({ mode }: { mode: "image" | "voice" | "recording" | "analyzing" }) {
  return <span aria-hidden className={styles.art} data-mode={mode}>
    <Sparkle className={styles.star} fill="currentColor" />
    <Music2 className={styles.note} strokeWidth={2.5} />
    {mode === "image" ? <>
      <span className={styles.photo}>
        <Image src="/playlist-turntable.webp" alt="" width={112} height={112} draggable={false} unoptimized />
      </span>
      <span className={styles.upload}><ArrowUp size={20} strokeWidth={2.5} /></span>
    </> : mode === "analyzing" ? <span className={styles.equalizer}>
      {[12, 24, 38, 21, 48, 30, 42, 22, 12].map((height, i) =>
        <span key={i} style={{ height, animationDelay: `-${i * 115}ms` }} />)}
    </span> : <Image className={styles.mic} src="/podcast-studio-mic.webp" alt="" width={105} height={120} draggable={false} unoptimized />}
  </span>;
}

function ImageSearchStatus() {
  return <>
    <span className="sr-only">Searching for songs in your image…</span>
    <span className={styles.scanMessages} aria-hidden>
      {imageMessages.map(([title, hint]) => (
        <span key={title} className={styles.scanMessage}>
          <span className={styles.title}>{title}</span>
          <span className={styles.hint}>{hint}</span>
        </span>
      ))}
    </span>
  </>;
}

export function MediaSearch({ onPick, onDismiss, onSearch, portalContainer, activeId, view }: {
  activeId: string | null;
  view: ViewMode;
  onPick: (songs: Song[], index: number) => void;
  onDismiss: () => void;
  onSearch: (query: string) => void;
  portalContainer?: HTMLElement;
}) {
  const [tab, setTab] = useState<Tab>("image");
  const [voice, setVoice] = useState<"music" | "speech">("music");
  const [language, setLanguage] = useState("auto");
  const [stage, setStage] = useState<"ready" | "permission" | "recording" | "searching">("ready");
  const [elapsed, setElapsed] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [rows, setRows] = useState<ScreenshotRow[]>([]);
  const [soundtracks, setSoundtracks] = useState<Soundtrack[]>([]);
  const recordings = songs.map((track, index) => ({
    track,
    onSelect: () => {
      onPick(songs, index);
      if (songs.length === 1 && rows.length <= 1) onDismiss();
    },
  }));
  const byId = new Map(recordings.map(entry => [entry.track.id, entry]));
  const filmIds = new Set(soundtracks.flatMap(film => film.songIds));
  const results = rows.length ? rows.map(({ title, artist, thumb, songId }) => (songId && byId.get(songId)) || {
    track: { title, artist, image: thumb ? `data:image/jpeg;base64,${thumb}` : undefined },
    onSelect: () => onSearch([title, artist].filter(Boolean).join(" ")),
  }) : recordings.filter(entry => !filmIds.has(entry.track.id));
  const groups = [
    ...(results.length ? [{
      title: rows.length ? `${rows.length} songs detected · ${rows.filter(r => r.songId).length} playable`
        : `${results.length} ${results.length === 1 ? "match" : "matches"}`,
      tracks: results, numbered: rows.length > 0, detail: null,
    }] : []),
    ...soundtracks.map(({ title, language, songIds }) => ({
      title: `Songs from ${title}`,
      detail: <>
        {language && language !== "unknown" && <span className="capitalize">{language} · </span>}
        {songIds.length} {songIds.length === 1 ? "song" : "songs"}
      </>,
      tracks: songIds.flatMap(id => byId.get(id) ?? []), numbered: false,
    })),
  ];
  const hasResults = groups.length > 0;
  const [message, setMessage] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLHeadingElement>(null);
  const matches = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  const mic = useRef<ReturnType<typeof startVoiceRecording> | null>(null);
  const limit = voice === "music" ? 12 : 8;
  const image = tab === "image";
  const busy = stage !== "ready";

  function reset() {
    mic.current?.cancel();
    mic.current = null;
    request.current?.abort();
    request.current = null;
    setAnalyser(null);
    setDragging(false);
    setPreview(null);
    setStage("ready");
    setSongs([]);
    setRows([]);
    setSoundtracks([]);
    setMessage("");
    setElapsed(0);
  }

  useEffect(() => {
    const hide = () => { if (document.hidden && mic.current) reset(); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      mic.current?.cancel();
      request.current?.abort();
    };
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  // On short screens the first play can shrink the panel. Scroll only the
  // panel, and only if the chosen row or the start of the list gets cut off.
  useEffect(() => {
    const list = matches.current;
    const panel = list?.closest<HTMLElement>("#music-search-panel");
    if (!list || !panel || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const viewport = panel.getBoundingClientRect();
      const focused = list.querySelector("li:focus-within");
      const row = (focused ?? list.querySelector("li"))?.getBoundingClientRect();
      if (!row || row.bottom <= viewport.bottom) return;
      panel.scrollTop += focused ? row.bottom - viewport.bottom
        : Math.max(0, list.getBoundingClientRect().top - viewport.top);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [hasResults]);

  // The browser drops focus when the previous control becomes inert or
  // disappears. Keep Escape and Tab working without moving focus off a tab.
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement?.closest("[inert]")) {
      (stage === "ready" ? startButton : status).current?.focus({ preventScroll: true });
    }
  }, [stage]);

  function upload(files: FileList) {
    if (!image || busy || !files.length) return;
    if (files.length > 1) {
      reset();
      setMessage("Choose one image at a time. It can contain multiple songs.");
      return;
    }
    void identify(files[0], "image");
  }

  // Opening More leaves focus on the toolbar button outside the drop zone.
  const paste = useEffectEvent((event: ClipboardEvent) => {
    const files = event.clipboardData?.files;
    if (!image || busy || !files?.[0]?.type.startsWith("image/") || event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof Element && target !== document.body && !target.closest("#home-music-search")) return;
    event.preventDefault();
    upload(files);
  });
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => paste(event);
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, []);

  async function identify(file: File, mode: Mode) {
    reset();
    const image = mode === "image";
    if (image && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setMessage("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > (image ? 4 : 1) * 1024 * 1024) {
      setMessage(image ? "Crop the image to the song list or choose an image under 4 MB." : "Try a shorter clip.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    if (image) setPreview(URL.createObjectURL(file));
    setStage("searching");
    const params = new URLSearchParams({ mode });
    if (image && language !== "auto") params.set("lang", language);
    try {
      const response = await fetch("/api/music/identify?" + params, {
        method: "POST", body: file, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]),
      });
      const data = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (response.status === 429) setMessage("Search is busy. Try again in a moment.");
      else if (image && response.status === 504) {
        setMessage("Reading the image took too long. Crop to the song list or select the image language and try again.");
      } else if ([413, 415, 422].includes(response.status)) {
        setMessage(image ? "Choose a clear image under 4 MB." : "Try recording a longer, clearer sample.");
      } else if (!Array.isArray(data?.songs)) setMessage("Search is temporarily unavailable. Please try again.");
      else if (image && Array.isArray(data.rows) && data.rows.length) {
        setSongs(data.songs);
        setRows(data.rows);
      } else if (!data.songs.length) {
        setMessage(image && data.coverCount > 1 ? "Try a larger image with the song or movie titles visible."
          : image ? "No confident match. Crop closer to the song or movie title, or select the language."
          : mode === "speech" ? "No confident match. Say the title and artist together."
          : "No confident match. Move closer to the speaker and let the music play for 12 seconds.");
      } else {
        setSongs(data.songs);
        if (image && Array.isArray(data.soundtracks)) setSoundtracks(data.soundtracks);
        if (data.partial) setMessage(data.coverCount > 1
          ? `Matched ${data.matchedCount ?? data.songs.length} of ${data.coverCount} covers. Try a clearer image of the others.`
          : "Only verified matches are shown. Try a closer crop for missing tracks.");
      }
    } catch {
      if (!controller.signal.aborted) setMessage("Couldn’t finish the search. Please try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPreview(null);
        setStage("ready");
      }
    }
  }

  function listen() {
    reset();
    setStage("permission");
    mic.current = startVoiceRecording({
      onStart: meter => { setAnalyser(meter); setStage("recording"); },
      onTime: setElapsed,
      onProcessing: () => { setAnalyser(null); setStage("searching"); },
      onPreview: (file, duration) => {
        mic.current = null;
        if (duration < (voice === "music" ? 3.2 : 1.2)) {
          setStage("ready");
          setMessage("The clip was too short. Listen a little longer.");
          return;
        }
        void identify(file, voice);
      },
      onError: message => { mic.current = null; setAnalyser(null); setStage("ready"); setMessage(message); },
    }, { music: voice === "music", maxSeconds: limit });
  }

  function selectTab(next: Tab) {
    if (tab === next) return;
    reset();
    setTab(next);
  }

  return <div className={styles.panel}>
    <div role="tablist" aria-label="Search method" className={styles.tabs} data-tab={tab}>
      {tabs.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id}
        id={`search-${id}-tab`} aria-controls="media-search-content" tabIndex={tab === id ? 0 : -1}
        onClick={() => selectTab(id)}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "image" : event.key === "End" ? "voice" : image ? "voice" : "image";
          document.getElementById(`search-${next}-tab`)?.focus();
          selectTab(next);
        }}
        className="relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold @min-[22rem]:text-sm">
        <Icon className="size-4 shrink-0" aria-hidden />{label}
      </button>)}
    </div>
    <div role="tabpanel" aria-labelledby={`search-${tab}-tab`} id="media-search-content">
      <div className={styles.stage} data-results={hasResults}>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
          aria-label="Song screenshot" onChange={event => {
            if (event.target.files) upload(event.target.files);
            event.target.value = "";
          }} />
        <button ref={image ? startButton : null} type="button" aria-label="Choose image" aria-describedby="image-search-help"
          className={cn(styles.pane, styles.drop)} data-dragging={dragging} inert={!image || busy}
          onClick={() => fileInput.current?.click()}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            upload(event.dataTransfer.files);
          }}>
          <SearchArt mode="image" />
          <span className={styles.copy}>
            <span className={styles.title}>{dragging ? "Drop to find songs"
              : hasResults ? "Search another image" : "Find songs in screenshots or movie posters"}</span>
            <span className={styles.hint}>
              {dragging ? "Release the image to start searching." : <>
                <span className={styles.desktop}>Drop or paste an image, or <strong>browse files</strong></span>
                <span className={styles.touch}><strong>Tap to choose an image</strong> or paste one</span>
              </>}
            </span>
          </span>
        </button>

        <div className={cn(styles.pane, styles.voice)} inert={image || busy}>
          <SearchArt mode="voice" />
          <div className={styles.copy}>
            <h3 className={styles.title}>{voice === "music" ? "What’s playing?" : "Say the title and artist"}</h3>
            <p className={styles.hint}>{voice === "music" ? "Play up to 12 seconds of music. No lyrics needed."
              : "Speak clearly into your mic for up to 8 seconds."}</p>
            <button ref={image ? null : startButton} type="button" onClick={listen} className={action}>
              <AudioLines aria-hidden size={18} />Start listening
            </button>
          </div>
        </div>

        {busy && <div className={cn(styles.pane, styles.activity)}>
          {image && preview ? <span className={styles.art}>
            <span className={styles.preview}>
              <Image src={preview} alt="" width={112} height={112} unoptimized />
            </span>
          </span> : <SearchArt mode={stage === "recording" ? "recording" : stage === "permission" ? "voice" : "analyzing"} />}
          <div className={styles.copy}>
            <h3 ref={status} role="status" tabIndex={-1} className={image ? styles.scanStatus : styles.title}>
              {image ? <ImageSearchStatus /> : stage === "permission" ? "Waiting for microphone access…"
                : stage === "recording" ? "Listening…" : "Analyzing audio…"}
            </h3>
            {stage === "recording" ? <>
              <div className={styles.meter}>
                {analyser && <VoiceWaveform analyser={analyser} />}
                <span>{elapsed}s / {limit}s</span>
              </div>
              <button type="button" onClick={() => mic.current?.stop()} className={action}>
                <Square className="size-3 fill-current" aria-hidden />Stop and search
              </button>
            </> : !image && <p className={styles.hint}>{stage === "permission" ? "Allow access in your browser to start listening."
              : voice === "music"
                ? "Matching beats, vocals and instruments." : "Listening for the title and artist."}</p>}
          </div>
        </div>}
      </div>

      {busy ? <div className={styles.options}>
        <button type="button" onClick={reset} className="min-h-11 px-5 text-sm font-semibold text-muted hover:text-foreground">Cancel</button>
      </div> : <div key={tab} className={styles.options}>
        <SearchSetting image={image} value={image ? language : voice} portalContainer={portalContainer}
          onChange={value => {
            reset();
            if (image) setLanguage(value);
            else setVoice(value === "speech" ? "speech" : "music");
          }} />
        <p id={image ? "image-search-help" : undefined} className="text-xs text-muted">
          {image ? "JPEG, PNG or WebP · Up to 4 MB" : voice === "music" ? "Zyrava sends audio fingerprints to Shazam."
            : "Zyrava transcribes the clip on the server."}
        </p>
      </div>}
      {message && <p role="status" className="px-2 pb-3 text-center text-sm text-muted">{message}</p>}
      {hasResults && <section ref={matches} aria-label="Song matches" className="border-t border-separator">
        {groups.map(({ title, detail, tracks, numbered }, index) => (
          <div key={index} className="not-first:mt-4">
            <header className="flex items-center justify-between gap-2 py-1 ps-2">
              <div role="status" className="min-w-0">
                <h3 className="wrap-anywhere text-sm font-semibold">{title}</h3>
                {detail && <p className="text-xs text-muted">{detail}</p>}
              </div>
              {index === 0 && <button type="button" aria-label="Close results"
                className="flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-muted hover:bg-surface-secondary hover:text-foreground"
                onClick={() => {
                  reset();
                  startButton.current?.focus({ preventScroll: true });
                }}>
                <X aria-hidden className="size-4" />Close
              </button>}
            </header>
            <FeedCard className="@container/results">
              <FeedTrackCards tracks={tracks} activeId={activeId} view={view} numbered={numbered} />
            </FeedCard>
          </div>
        ))}
      </section>}
    </div>
  </div>;
}
