"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DiscoveryItem, Song } from "@/lib/saavn";
import { samePlaylistRow, type PlaylistPlayback } from "@/lib/playlist-playback";
import { appIcon, brandedCover, mediaArtwork, syncPosition } from "@/lib/media-session";
import { LAST_PLAYED_KEY, readLastPlayed, serializeLastPlayed } from "@/lib/player-memory";
import { searchSongs } from "@/lib/saavn";
import { clearStreamFailure, createStreamRecovery, refreshRecordingUrls, rememberStreamFailure } from "@/lib/stream-recovery";
import { playbackKind, buildRadioFor, type FetchPool } from "@/lib/taste";
import { useTaste } from "@/components/providers/TasteProvider";
import { useOffline } from "@/components/providers/OfflineProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { playPad as firePad, type PadName } from "@/lib/dj/pads";

/* ------------------------------------------------------------------ *
 * DJ rig — repeat modes, the effect-rack wet levels and the FX names. *
 * ------------------------------------------------------------------ */
export type RepeatMode = "off" | "all" | "one";

/** Every page load starts at full app volume, with Flat EQ and space off. */
export const DEFAULT_VOLUME = 1;

/** What a visitor who has not signed in gets to hear: one page of tracks.
 *  Matches the library's own `PAGE_SIZE`, and is the reason a trial queue is
 *  capped where it is built rather than only where the buttons are. */
export const GUEST_PLAY_LIMIT = 10;

/** Slider → loudness curve. Perceived volume is logarithmic, so a raw 0.01
 *  is inaudible; the fifth-power curve lands 1% on a solid, comfortably loud
 *  listening level (~40% gain) and full scale still reaches 1. */
export function appliedVolume(slider: number): number {
  return slider <= 0 ? 0 : Math.pow(slider, 0.2);
}

/** The graph's final gain: the fader's loudness-curved level, with any
 *  pre-amp boost cancelled so no stage but the master moves the volume. */
function masterLevel(volume: number, muted: boolean, preampDb: number): number {
  return muted ? 0 : appliedVolume(volume) * Math.pow(10, -Math.max(0, preampDb) / 20);
}

/** EQ presets move the tone, never the loudness: the ladder's added energy
 *  — halfway between its single biggest boost and the average of all bands —
 *  is trimmed back at its output. Full-max trimming made every un-boosted
 *  preset ~9 dB quieter than Flat, so switching back to Flat exploded;
 *  trimming by perceived energy keeps both directions near level. */
function eqMakeupGain(gains: number[]): number {
  const maxBoost = Math.max(0, ...gains);
  const rms = Math.sqrt(gains.reduce((sum, g) => sum + g * g, 0) / gains.length);
  return Math.pow(10, -(maxBoost + rms) / 2 / 20);
}

export const FX_ORDER = [
  "echo",
  "reverb",
  "flanger",
  "chorus",
  "phaser",
  "drive",
  "roll",
  "stutter",
] as const;
export type FxName = (typeof FX_ORDER)[number];
export type FxLevels = Record<FxName, number>;

export const FX_LABELS: Record<FxName, string> = {
  echo: "Echo",
  reverb: "Reverb",
  flanger: "Flanger",
  chorus: "Chorus",
  phaser: "Phaser",
  drive: "Distortion",
  roll: "Beat roll",
  stutter: "Stutter",
};

/** One serial FX slot: a dry/wet crossfade pair around the effect nodes. */
interface FxStage {
  input: GainNode;
  output: GainNode;
  dry: GainNode;
  wet: GainNode;
}



/* ------------------------------------------------------------------ *
 * Equalizer — ten peaking filters wired into the Web Audio graph
 * (the full classic 31 Hz – 16 kHz octave ladder).
 * ------------------------------------------------------------------ */
export const EQ_BANDS = [
  { frequency: 31, label: "31" },
  { frequency: 62, label: "62" },
  { frequency: 125, label: "125" },
  { frequency: 250, label: "250" },
  { frequency: 500, label: "500" },
  { frequency: 1000, label: "1k" },
  { frequency: 2000, label: "2k" },
  { frequency: 4000, label: "4k" },
  { frequency: 8000, label: "8k" },
  { frequency: 16000, label: "16k" },
];

export interface EqPreset {
  label: string;
  gains: number[];
  /** Heavy-duty profiles ask before engaging — big lows want a warning. */
  heavy?: boolean;
}

/*
 * Ten-band presets — each array maps onto EQ_BANDS, low → high.
 * Values stay within ±12 dB so the sum can never clip the bus.
 */
export const EQ_PRESETS: EqPreset[] = [
  { label: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { label: "Bass boost", gains: [9, 7.5, 5, 2.5, 0, -0.5, -1, -1, 0, 0.5], heavy: true },
  { label: "Sub bass", gains: [11, 9, 4, 1, 0, 0, 0, -0.5, -1, -1.5], heavy: true },
  { label: "Vocal", gains: [-2, -2.5, -1, 1.5, 3.5, 4.5, 4, 2, 0.5, 0] },
  { label: "Acoustic", gains: [2, 3, 1.5, 0.5, 2, 1.5, 2.5, 3, 2.5, 1] },
  { label: "Treble", gains: [-1, -1.5, -2, -1, 0, 1, 2.5, 4.5, 6.5, 7.5] },
  { label: "Party", gains: [7, 6, 3, 1, -1, 0.5, 1.5, 2.5, 4.5, 5.5] },
  { label: "Soft", gains: [2.5, 1.5, 0, -2.5, -4, -1.5, 0.5, 1.5, 2.5, 3.5] },
  { label: "Rock", gains: [6, 5, 3, 0.5, -1, -0.5, 1.5, 3.5, 5, 5.5] },
  { label: "Pop", gains: [-1, 1, 3, 4, 2.5, 0, -1.5, -1, 1.5, 2] },
  { label: "Hip hop", gains: [9, 8, 2, 3, -1, -1.5, 1, 2, 3.5, 2], heavy: true },
  { label: "Dance", gains: [9, 6, 2, -0.5, 2, 3.5, 4, 2.5, 0, 0] },
  { label: "Classical", gains: [5, 4, 2.5, 0.5, -1.5, -1.5, 0, 1.5, 2.5, 4] },
  { label: "Podcast", gains: [-6, -5, -2.5, 1, 4, 5.5, 3, 1.5, -1, -3] },
  { label: "Late night", gains: [3, 2.5, 1, 0, -0.5, -1, -1.5, -0.5, 1.5, 2] },
  /*
   * Heavy-duty rigs — big speaker stacks, party PA and tourist-bus thumpers.
   * Subs sit at the ceiling of the gain range; the highs are pushed to keep
   * the whole stack audible over the road and the crowd, and the mids are
   * pulled back just enough that the low end stays clean.
   */
  {
    label: "Boom bass",
    gains: [12, 10.5, 6.5, 1.5, -2, -0.5, 0, 1, 2, 2.5],
    heavy: true,
  },
  {
    label: "Party hall PA",
    gains: [11, 9.5, 5.5, 1, -2, 0, 2, 3.5, 4.5, 5.5],
    heavy: true,
  },
  {
    label: "Tourist bus",
    gains: [12, 11.5, 8, 2.5, -2.5, -1, 0, 2, 3, 4],
    heavy: true,
  },
];

export const BASS_PRESET_LABEL = "Bass boost";

/** Auto recommendation feed switch: remembered like the rest of the studio. */
const AUTO_FEED_KEY = "zyrava:auto-feed";

function readAutoFeed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_FEED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Immersive playback modes wired in between the EQ and the analyser. */
export type SpatialMode =
  | "off"
  | "stereo"
  | "mono"
  | "wide"
  | "8d"
  | "3d"
  | "surround"
  | "stack"
  | "pan"
  | "telephone"
  | "echo";

export const SPATIAL_MODES: Array<{ value: SpatialMode; label: string; hint: string }> = [
  { value: "off", label: "Off", hint: "Raw stream" },
  { value: "stereo", label: "Stereo", hint: "Standard two-channel" },
  { value: "mono", label: "Mono", hint: "Both channels summed" },
  { value: "wide", label: "Wide", hint: "Extra-wide stereo field" },
  { value: "8d", label: "8D", hint: "Slow orbit around your head" },
  { value: "3d", label: "3D", hint: "HRTF room feel" },
  { value: "surround", label: "Surround", hint: "Widened stereo field" },
  { value: "stack", label: "PA stack", hint: "Mono sub, stereo tops" },
  { value: "pan", label: "Auto pan", hint: "Fast ping-pong pan" },
  { value: "telephone", label: "Telephone", hint: "Restrained AM-radio band" },
  { value: "echo", label: "Echo", hint: "Warm space tail" },
];

/** All FX slots silent — the console's starting point. */
const FX_SILENCE: FxLevels = {
  echo: 0,
  reverb: 0,
  flanger: 0,
  chorus: 0,
  phaser: 0,
  drive: 0,
  roll: 0,
  stutter: 0,
};

interface QueueOptions {
  station?: DiscoveryItem;
  playlist?: PlaylistPlayback;
  loading?: AbortController;
}

interface MusicPlayerValue {
  queue: Song[];
  queueLabel: string;
  queuePlaylist: PlaylistPlayback | null;
  radioStation: DiscoveryItem | null;
  index: number;
  current: Song | null;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  muted: boolean;
  playerError: string | null;
  visualizerReady: boolean;
  /** Spotify-style right-side "Now playing" preview panel. */
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  lyricsFullscreenOpen: boolean;
  setLyricsFullscreenOpen: (open: boolean) => void;
  eqPreset: string;
  eqGains: number[];
  spatialMode: SpatialMode;
  getAnalyser: () => AnalyserNode | null;
  startQueue: (list: Song[], label: string, position: number, options?: QueueOptions) => void;
  /** Ordered playlist batches share a controller. Discovery pages dedupe by track ID. */
  appendQueue: (list: Song[], loading?: AbortController, rows?: number[]) => void;
  /** Registers the handler asked for more tracks when a queue runs out. */
  setQueueEnd: (handler: (() => boolean) | null) => void;
  togglePlay: () => void;
  stepTrack: (direction: 1 | -1) => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  setMuted: (value: boolean) => void;
  applyPreset: (preset: EqPreset) => void;
  /** Call after a manual band move so the preset name stops claiming a curve. */
  markEqCustom: (gains: number[]) => void;
  /** Restore the saved custom curve and keep its label. */
  applyCustomPreset: () => void;
  setEqGains: (gains: number[]) => void;
  setSpatialMode: (mode: SpatialMode) => void;
  /** Studio mixer — gain, balance and tempo ride the Web Audio graph. */
  preampDb: number;
  setPreampDb: (value: number) => void;
  balance: number;
  setBalance: (value: number) => void;
  rate: number;
  setRate: (value: number) => void;
  /** Left dock — rail ⇄ wide dashboard/mixer state. */
  sidebarWide: boolean;
  setSidebarWide: (wide: boolean) => void;
  /** Dashboard telemetry: seconds heard and tracks queued this session. */
  listenedSeconds: number;
  sessionPlays: number;
  /** Live graph facts for the dashboard. */
  getGraphInfo: () => {
    webAudio: boolean;
    sampleRate: number | null;
    channels: number | null;
  };
  /** True stereo level pairs for the console's VU meters. */
  getLevels: () => [number, number];
  /** Low-cut (rumble/hiss) stage engaged. */
  loCut: boolean;
  setLoCut: (on: boolean) => void;
  /* ── DJ transport ── */
  repeat: RepeatMode;
  cycleRepeat: () => void;
  shuffle: boolean;
  toggleShuffle: () => void;
  /** Taste-driven queue top-ups while playing (the sparkle switch near shuffle). */
  autoFeed: boolean;
  toggleAutoFeed: () => void;
  stop: () => void;
  /** Stop, clear the queue and close the studio panels (sign-out). */
  endSession: () => void;
  jumpTo: (position: number) => void;
  /** End-fade transition length in seconds (Auto DJ hand-off). */
  crossfade: number;
  setCrossfade: (value: number) => void;
  /* ── DJ effect rack (wet levels 0..1) ── */
  fx: FxLevels;
  setFx: (patch: Partial<FxLevels>) => void;
  /** Filter sweep: −1 high-pass gate … 0 neutral … +1 low-pass fade. */
  sweep: number;
  setSweep: (value: number) => void;
  /** Dedicated sub-bass shelf ±12 dB around 55 Hz. */
  subDb: number;
  setSubDb: (value: number) => void;
  /** Bus dynamics. */
  compAmt: number;
  setCompAmt: (value: number) => void;
  limiterOn: boolean;
  setLimiterOn: (on: boolean) => void;
  loudnessOn: boolean;
  setLoudnessOn: (on: boolean) => void;
  /** One-tap party pads, synthesized straight on the audio context. */
  playPad: (name: PadName) => void;
  /** Full-screen hardware console. */
  mixerOpen: boolean;
  setMixerOpen: (open: boolean) => void;
  /** The dock as a phone-sized drawer (below the md breakpoint). */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
}

const MusicPlayerContext = createContext<MusicPlayerValue | null>(null);

/**
 * Synthesized wet-noise impulse for the reverb convolver.
 *
 * Convolution does not preserve loudness: the output's RMS is the input's
 * times sqrt(Σ h²), so a raw ±1 noise tail of this length reaches the sum
 * about 60× (+36 dB) hotter than the track and clips on any wet setting.
 * Each channel is scaled to unit energy instead, which makes the slot
 * level-neutral — the wet crossfade alone decides how much room is heard.
 */
function makeReverbIr(context: AudioContext, seconds = 1.4, decay = 2.6): AudioBuffer {
  const rate = context.sampleRate;
  const length = Math.floor(seconds * rate);
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let energy = 0;
    for (let sample = 0; sample < length; sample += 1) {
      const value = (Math.random() * 2 - 1) * Math.pow(1 - sample / length, decay);
      data[sample] = value;
      energy += value * value;
    }
    const normalize = energy > 0 ? 1 / Math.sqrt(energy) : 0;
    for (let sample = 0; sample < length; sample += 1) data[sample] *= normalize;
  }
  return buffer;
}

/** Tanh transfer curve for the distortion drive (0 → clean, 1 → crushed). */
function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const size = 1024;
  const curve = new Float32Array(new ArrayBuffer(size * 4));
  const drive = 1 + amount * 40;
  const norm = Math.tanh(drive);
  for (let index = 0; index < size; index += 1) {
    const x = (index / (size - 1)) * 2 - 1;
    curve[index] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

/**
 * Waits between the attempts to take a track back: a quick one for a hiccup,
 * a patient one for a device that was asleep.
 */
const PLAYBACK_RETRY_AFTER = [150, 700, 1800, 4000, 9000];

/** Milliseconds between two watchdog checks of a playing track. */
const WATCHDOG_EVERY = 6_000;

/**
 * A short silent clip, built on the spot. Covering an arbitrary CDN in one
 * byte string would expire; a proper 16-bit PCM WAV of zeros needs no network
 * and is the one thing autoplay-locked devices will start under any gesture.
 */
function makeSilentBlob(): string | null {
  try {
    const rate = 22050;
    const frames = Math.floor(rate * 0.3);
    const buffer = new ArrayBuffer(44 + frames * 2);
    const view = new DataView(buffer);
    const write = (offset: number, text: string) => {
      for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
      }
    };
    write(0, "RIFF");
    view.setUint32(4, 36 + frames * 2, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, frames * 2, true);
    /* The sample data stays zeroed — the clip is silence, the element is open. */
    return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  } catch {
    return null;
  }
}

/**
 * App-wide music playback.
 *
 * Lives beside the data providers (not inside /music) so the queue and the
 * <audio> element survive page navigation — switching tabs keeps the music
 * running, and Chrome's background tab continues it too. MediaSession hooks
 * hand the OS lock screen / mini-player controls.
 */
export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const { personalExperience } = useAuth();
  const { openPlaybackUrl, ready: deviceReady, playableIds } = useOffline();
  const { isGuest, requestLogin } = useGuestLock();
  const [queue, setQueue] = useState<Song[]>([]);
  const [queueLabel, setQueueLabel] = useState("");
  const [queuePlaylist, setQueuePlaylist] = useState<PlaylistPlayback | null>(null);
  const [radioStation, setRadioStation] = useState<DiscoveryItem | null>(null);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(DEFAULT_VOLUME);
  const [muted, setMutedState] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [eqPreset, setEqPreset] = useState("Flat");
  const [eqGains, setEqGains] = useState<number[]>([...EQ_PRESETS[0].gains]);
  /** The user's own ten-band curve, saved separately from the factory presets. */
  const [customEqGains, setCustomEqGains] = useState<number[]>([...EQ_PRESETS[0].gains]);
  const [spatialMode, setSpatialModeState] = useState<SpatialMode>("off");
  const [visualizerReady, setVisualizerReady] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpenState] = useState(false);
  const [lyricsFullscreenOpen, setLyricsFullscreenOpen] = useState(false);

  /* Studio mixer values — refs mirror them so the graph reads the freshest
   * value the moment nodes are built. */
  const [preampDb, setPreampDbState] = useState(0);
  const [balance, setBalanceState] = useState(0);
  const [rate, setRateState] = useState(1);
  const preampDbRef = useRef(preampDb);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const balanceRef = useRef(balance);
  const rateRef = useRef(rate);

  /* Session telemetry for the dashboard. */
  const [listenedSeconds, setListenedSeconds] = useState(0);
  const [sessionPlays, setSessionPlays] = useState(0);
  const lastTickRef = useRef(0);
  const pendingListenedRef = useRef(0);

  /* DJ transport — repeat / shuffle / transition hand-off. */
  const [repeat, setRepeatState] = useState<RepeatMode>("off");
  const [shuffle, setShuffleState] = useState(false);
  const [crossfade, setCrossfadeState] = useState(0);
  const crossfadeRef = useRef(crossfade);

  /* Auto recommendation feed — taste-driven top-ups of the queue while it
   * plays. Deliberately separate from auto-next: the player always advances
   * the way the listener set it; this only keeps the shelf below the needle. */
  const [autoFeed, setAutoFeedState] = useState(readAutoFeed);
  const autoFeedBusyRef = useRef(false);

  /* DJ effect rack + dynamics + sweep/sub trim. */
  const [fx, setFxState] = useState<FxLevels>({ ...FX_SILENCE });
  const [sweep, setSweepState] = useState(0);
  const [subDb, setSubDbState] = useState(0);
  const [compAmt, setCompAmtState] = useState(0);
  const [limiterOn, setLimiterOnState] = useState(false);
  const [loudnessOn, setLoudnessOnState] = useState(false);

  /* The FX rack / dynamics nodes, captured at graph build. */
  const djInRef = useRef<GainNode | null>(null);
  const djOutRef = useRef<GainNode | null>(null);
  const fxStagesRef = useRef<Map<FxName, FxStage> | null>(null);
  const subShelfRef = useRef<BiquadFilterNode | null>(null);
  const sweepLpRef = useRef<BiquadFilterNode | null>(null);
  const sweepHpRef = useRef<BiquadFilterNode | null>(null);
  const compRef = useRef<DynamicsCompressorNode | null>(null);
  const limitRef = useRef<DynamicsCompressorNode | null>(null);
  const loudLowRef = useRef<BiquadFilterNode | null>(null);
  const loudHighRef = useRef<BiquadFilterNode | null>(null);
  const padBusRef = useRef<GainNode | null>(null);
  /** Context created solely for pads when the stream graph doesn't exist yet. */
  const padContextRef = useRef<AudioContext | null>(null);
  /** Stutter amplitude node pair + the distortion shaper. */
  const stGainRef = useRef<GainNode | null>(null);
  const stDepthRef = useRef<GainNode | null>(null);
  const shaperRef = useRef<WaveShaperNode | null>(null);

  /* The left dock: rail ⇄ wide dashboard. Wide is the desktop default. */
  const [sidebarWide, setSidebarWideState] = useState(true);
  /* The full-screen hardware console. */
  const [mixerOpen, setMixerOpenState] = useState(false);
  /* The dock as a drawer below the md breakpoint. */
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  /** Post-balance stereo meter taps for the console's VU bridge. */
  const metersRef = useRef<[AnalyserNode | null, AnalyserNode | null]>([null, null]);
  /** The node the routing currently feeds — reconnects only on real changes. */
  const routeTargetRef = useRef<AudioNode | null>(null);
  /** Low-cut stage state + mirror for the graph build. */
  const [loCut, setLoCutState] = useState(false);
  const loCutRef = useRef(loCut);
  /** The high-pass node for the low-cut stage in the graph. */
  const loCutNodeRef = useRef<BiquadFilterNode | null>(null);

  useEffect(() => {
    if (!personalExperience) return;
    // Batch the account-change reset after the authentication commit.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setMixerOpenState(false);
      setEqPreset("Flat");
      setEqGains([...EQ_PRESETS[0].gains]);
      setSpatialModeState("off");
      setFxState({ ...FX_SILENCE });
      setPreampDbState(0);
      setBalanceState(0);
      setRateState(1);
      setSweepState(0);
      setSubDbState(0);
      setCompAmtState(0);
      setLimiterOnState(false);
      setLoudnessOnState(false);
      setLoCutState(false);
    });
    return () => { active = false; };
  }, [personalExperience]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  // Unlock during a gesture without diverting the media element into Web Audio.
  const preparedContextRef = useRef<AudioContext | null>(null);
  const graphWantedRef = useRef(false);
  const activateGraphRef = useRef<(() => void) | null>(null);
  const prepareAudioContext = useCallback(() => {
    const existing = audioContextRef.current ?? preparedContextRef.current;
    if (existing && existing.state !== "closed") {
      void existing.resume().then(() => activateGraphRef.current?.()).catch(() => {});
      return existing;
    }
    const Context = window.AudioContext ?? (
      window as unknown as { webkitAudioContext?: typeof AudioContext }
    ).webkitAudioContext;
    if (!Context) return null;
    try {
      const context = new Context();
      preparedContextRef.current = context;
      void context.resume().then(() => activateGraphRef.current?.()).catch(() => {});
      return context;
    } catch {
      return null;
    }
  }, []);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  /** Post-EQ trim that cancels the curve's biggest boost (makeup gain). */
  const eqTrimRef = useRef<GainNode | null>(null);
  /** Post-rack trim cancelling sub/loudness/compression gain the same way. */
  const busTrimRef = useRef<GainNode | null>(null);
  /** The one true volume control — final stage before the speakers. */
  const masterGainRef = useRef<GainNode | null>(null);
  const eqGainsRef = useRef<number[]>(eqGains);
  /** Fixed entry/exit gains that the spatial FX rewire between. */
  const spaceInRef = useRef<GainNode | null>(null);
  const spaceOutRef = useRef<GainNode | null>(null);
  /** The mixer section every route passes through: gain then balance. */
  const preampNodeRef = useRef<GainNode | null>(null);
  const panNodeRef = useRef<StereoPannerNode | null>(null);
  /** Stops LFOs / disconnects the current spatial chain. */
  const spatialCleanupRef = useRef<() => void>(() => {});
  const spatialModeRef = useRef<SpatialMode>(spatialMode);
  /** Global CORS probe cache: hostname → analyser allowed. */
  const corsCacheRef = useRef<Map<string, boolean>>(new Map());
  /** The element's tap into the Web Audio graph (created at most once). */
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  // Play intent is read at track-switch time; state would force the loader
  // effect to re-run on clicks.
  const shouldPlayRef = useRef(false);
  /** Whether the side preview's first auto-open has already happened. */
  const panelShownRef = useRef(false);
  /** The DJ rack present between the mixer head and the output. */
  const rackReadyRef = useRef(false);
  const rackBuildingRef = useRef(false);
  /** Built on demand by applyRouting and the DJ-engagement watcher. */
  const ensureRackRef = useRef<() => void>(() => {});
  /** Any DJ feature engaged — the mirror that decides the rack gets built. */
  const djEngagedRef = useRef(false);
  /** The loader for the active track — the stall watchdog re-runs it. */
  const startStreamRef = useRef<((restart?: boolean) => void) | null>(null);
  /** Automatic re-arms the active track has already burned. */
  const streamFailuresRef = useRef(0);
  const refreshStreamRef = useRef<(() => Promise<boolean>) | null>(null);
  /** The active row as a render-stable mirror for interval callbacks. */
  const currentRef = useRef<Song | null>(null);
  /** The element opened by an in-gesture silent start (autoplay locks). */
  const unlockedRef = useRef(false);

  useEffect(() => {
    eqGainsRef.current = eqGains;
  }, [eqGains]);

  /** What the rack exists for right now — read by applyRouting and the loader. */
  useEffect(() => {
    djEngagedRef.current =
      fx.echo > 0 ||
      fx.reverb > 0 ||
      fx.flanger > 0 ||
      fx.chorus > 0 ||
      fx.phaser > 0 ||
      fx.drive > 0 ||
      fx.roll > 0 ||
      fx.stutter > 0 ||
      sweep !== 0 ||
      subDb !== 0 ||
      compAmt > 0 ||
      limiterOn ||
      loudnessOn;
  }, [fx, sweep, subDb, compAmt, limiterOn, loudnessOn]);

  /** Opening any DJ feature builds the rack once — while the rack is closed
   *  the feature simply has no nodes to land on, so this is the moment. The
   *  EQ curve and space mode are watched too: a rebuilt light graph has an
   *  empty rack, and settings left on from before must reopen it on their
   *  own, without the console being opened first. */
  useEffect(() => {
    const eqWanted = eqGains.some((gain) => gain !== 0);
    const spaceWanted = spatialMode !== "off" && spatialMode !== "stereo";
    if (
      (djEngagedRef.current || eqWanted || spaceWanted) &&
      !rackReadyRef.current
    ) {
      ensureRackRef.current();
    }
  }, [fx, sweep, subDb, compAmt, limiterOn, loudnessOn, eqGains, spatialMode]);

  const userPausedRef = useRef(false);
  const pendingEndRef = useRef(false);
  const memoryRestoredRef = useRef(false);
  const restoredPositionRef = useRef<{ id: string; position: number } | null>(null);
  const rememberCurrent = useCallback(() => {
    const song = currentRef.current;
    if (!song) return;
    const position = restoredPositionRef.current?.id === song.id
      ? restoredPositionRef.current.position : audioRef.current?.currentTime ?? 0;
    try { window.localStorage.setItem(LAST_PLAYED_KEY, serializeLastPlayed(song, position)); } catch { /* storage unavailable */ }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (memoryRestoredRef.current || currentRef.current || shouldPlayRef.current) return;
      memoryRestoredRef.current = true;
      try {
        const saved = readLastPlayed(window.localStorage.getItem(LAST_PLAYED_KEY));
        if (!saved) return;
        shouldPlayRef.current = false;
        userPausedRef.current = true;
        restoredPositionRef.current = { id: saved.song.id, position: saved.position };
        setQueue([saved.song]);
        setQueueLabel("Recently played");
        setIndex(0);
        setDuration(saved.song.duration);
        setProgress(saved.position);
      } catch { /* storage unavailable */ }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(rememberCurrent, 5000);
    window.addEventListener("pagehide", rememberCurrent);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", rememberCurrent);
      rememberCurrent();
    };
  }, [rememberCurrent]);

  const current = queue[index] ?? null;

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  useEffect(() => {
    const timer = setTimeout(rememberCurrent, 0);
    return () => clearTimeout(timer);
  }, [current, playing, rememberCurrent]);

  const getAnalyser = useCallback(() => analyserRef.current, []);

  // CORS check — the analyser needs the stream to be readable from JS, and so
  // does the Web Audio path: a tainted (non-CORS) media element is downgraded
  // by Chromium. The CDN grants CORS on GET responses only — HEAD misses the
  // headers entirely — so the probe is a tiny ranged GET, matching how the
  // element itself will fetch.
  const probeCors = useCallback(async (url: string, hostname: string): Promise<boolean> => {
    const cached = corsCacheRef.current.get(hostname);
    if (cached !== undefined) return cached;
    let allowed = false;
    try {
      const response = await fetch(url, {
        mode: "cors",
        headers: { Range: "bytes=0-63" },
      });
      allowed = response.ok;
    } catch {
      allowed = false;
    }
    corsCacheRef.current.set(hostname, allowed);
    return allowed;
  }, []);



  /**
   * Rewires the spatial section between `spaceIn` and `spaceOut` for the
   * active mode. The EQ ladder feeds this section and the section hands the
   * result to the DJ bus; the visualiser tap sits earlier, off the source,
   * so nothing here changes what the wave reads.
   */
  const applySpatial = useCallback(() => {
    const context = audioContextRef.current;
    const input = spaceInRef.current;
    const output = spaceOutRef.current;
    if (!context || !input || !output) return;

    spatialCleanupRef.current();
    spatialCleanupRef.current = () => {};
    input.disconnect();

    const mode = spatialModeRef.current;
    if (mode === "off" || mode === "stereo") {
      // "Stereo" is the deliberate pass-through mode (same signal path as
      // off, minus the automatic shortcut).
      input.connect(output);
      return;
    }

    try {
      if (mode === "mono") {
        // Sum both halves into one bus; halve each so the sum can't clip.
        const splitter = context.createChannelSplitter(2);
        const sum = context.createGain();
        const halfL = context.createGain();
        const halfR = context.createGain();
        halfL.gain.value = 0.5;
        halfR.gain.value = 0.5;
        splitter.connect(halfL, 0);
        splitter.connect(halfR, 1);
        halfL.connect(sum);
        halfR.connect(sum);
        input.connect(splitter);
        sum.connect(output);
        spatialCleanupRef.current = () => {
          try {
            splitter.disconnect();
            halfL.disconnect();
            halfR.disconnect();
            sum.disconnect();
          } catch {
            // already disconnected
          }
        };
        return;
      }

      if (mode === "8d") {
        // Slow circular orbit: a sub-0.1 Hz sine breathes the stereo pan.
        const panner = context.createStereoPanner();
        const lfo = context.createOscillator();
        const depth = context.createGain();
        lfo.type = "sine";
        lfo.frequency.value = 0.08;
        depth.gain.value = 0.95;
        lfo.connect(depth);
        depth.connect(panner.pan);
        input.connect(panner);
        panner.connect(output);
        lfo.start();
        spatialCleanupRef.current = () => {
          try {
            lfo.stop();
            lfo.disconnect();
            depth.disconnect();
            panner.disconnect();
          } catch {
            // already stopped
          }
        };
        return;
      }

      if (mode === "3d") {
        // HRTF binaural placement with a gentle lateral drift.
        const panner = context.createPanner();
        panner.panningModel = "HRTF";
        panner.distanceModel = "inverse";
        panner.refDistance = 0.5;
        panner.rolloffFactor = 0.4;
        panner.positionZ.value = -0.9;
        panner.positionY.value = -0.1;
        const lfo = context.createOscillator();
        const depth = context.createGain();
        lfo.type = "sine";
        lfo.frequency.value = 0.05;
        depth.gain.value = 1.8;
        lfo.connect(depth);
        depth.connect(panner.positionX);
        input.connect(panner);
        panner.connect(output);
        lfo.start();
        spatialCleanupRef.current = () => {
          try {
            lfo.stop();
            lfo.disconnect();
            depth.disconnect();
            panner.disconnect();
          } catch {
            // already stopped
          }
        };
        return;
      }

      if (mode === "stack") {
        // PA stack topology: everything below ~130 Hz is summed to one mono
        // sub bus (speakers can hold their phase), while the tops keep the
        // original stereo sides.
        const splitter = context.createChannelSplitter(2);
        const merger = context.createChannelMerger(2);
        const subL = context.createGain();
        const subR = context.createGain();
        const subSum = context.createGain();
        const subLow = context.createBiquadFilter();
        const topL = context.createGain();
        const topR = context.createGain();
        subL.gain.value = 0.5;
        subR.gain.value = 0.5;
        subLow.type = "lowpass";
        subLow.frequency.value = 130;
        subLow.Q.value = 0.7;
        topL.gain.value = 0.95;
        topR.gain.value = 0.95;
        splitter.connect(subL, 0);
        splitter.connect(subR, 1);
        subL.connect(subSum);
        subR.connect(subSum);
        subSum.connect(subLow);
        subLow.connect(merger, 0, 0);
        subLow.connect(merger, 0, 1);
        splitter.connect(topL, 0);
        splitter.connect(topR, 1);
        topL.connect(merger, 0, 0);
        topR.connect(merger, 0, 1);
        input.connect(splitter);
        merger.connect(output);
        spatialCleanupRef.current = () => {
          try {
            splitter.disconnect();
            merger.disconnect();
            subL.disconnect();
            subR.disconnect();
            subSum.disconnect();
            subLow.disconnect();
            topL.disconnect();
            topR.disconnect();
          } catch {
            // already disconnected
          }
        };
        return;
      }

      if (mode === "wide") {
        // Mid/side expander: each ear hears its own channel reinforced by a
        // phase-inverted sliver of the opposite one. Gains stay under unity
        // in sum so the widened signal cannot clip.
        const splitter = context.createChannelSplitter(2);
        const merger = context.createChannelMerger(2);
        const straightL = context.createGain();
        const straightR = context.createGain();
        const crossL = context.createGain();
        const crossR = context.createGain();
        straightL.gain.value = 0.85;
        straightR.gain.value = 0.85;
        crossL.gain.value = -0.45;
        crossR.gain.value = -0.45;
        splitter.connect(straightL, 0);
        splitter.connect(crossR, 0);
        splitter.connect(straightR, 1);
        splitter.connect(crossL, 1);
        straightL.connect(merger, 0, 0);
        crossL.connect(merger, 0, 0);
        crossR.connect(merger, 0, 1);
        straightR.connect(merger, 0, 1);
        input.connect(splitter);
        merger.connect(output);
        spatialCleanupRef.current = () => {
          try {
            splitter.disconnect();
            merger.disconnect();
            straightL.disconnect();
            straightR.disconnect();
            crossL.disconnect();
            crossR.disconnect();
          } catch {
            // already disconnected
          }
        };
        return;
      }

      if (mode === "pan") {
        // Fast ping-pong: the stereo axis swings quicker and shallower than
        // 8D — audible motion without the full orbit.
        const panner = context.createStereoPanner();
        const lfo = context.createOscillator();
        const depth = context.createGain();
        lfo.type = "sine";
        lfo.frequency.value = 0.45;
        depth.gain.value = 0.7;
        lfo.connect(depth);
        depth.connect(panner.pan);
        input.connect(panner);
        panner.connect(output);
        lfo.start();
        spatialCleanupRef.current = () => {
          try {
            lfo.stop();
            lfo.disconnect();
            depth.disconnect();
            panner.disconnect();
          } catch {
            // already stopped
          }
        };
        return;
      }

      if (mode === "telephone") {
        // Band-limited to the voice range — the classic AM-radio filter.
        const band = context.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = 1400;
        band.Q.value = 1.1;
        const level = context.createGain();
        level.gain.value = 1.6;
        input.connect(band);
        band.connect(level);
        level.connect(output);
        spatialCleanupRef.current = () => {
          try {
            band.disconnect();
            level.disconnect();
          } catch {
            // already disconnected
          }
        };
        return;
      }

      if (mode === "echo") {
        // A short warm tail: dry signal stays up front, a low-passed feedback
        // delay sits just behind it.
        const dry = context.createGain();
        dry.gain.value = 0.85;
        const delay = context.createDelay(1.2);
        delay.delayTime.value = 0.32;
        const damp = context.createBiquadFilter();
        damp.type = "lowpass";
        damp.frequency.value = 3200;
        const feedback = context.createGain();
        feedback.gain.value = 0.38;
        const wet = context.createGain();
        wet.gain.value = 0.5;
        input.connect(dry);
        dry.connect(output);
        input.connect(delay);
        delay.connect(damp);
        damp.connect(feedback);
        feedback.connect(delay);
        damp.connect(wet);
        wet.connect(output);
        spatialCleanupRef.current = () => {
          try {
            dry.disconnect();
            delay.disconnect();
            damp.disconnect();
            feedback.disconnect();
            wet.disconnect();
          } catch {
            // already disconnected
          }
        };
        return;
      }

      // Surround: cross-bled Haas widener — each side hears a slightly
      // delayed ghost of the *other* channel, so the stage opens outward.
      // Both sides must be treated identically: feeding the bleed into one
      // merger input only (the old wiring) left the pair unequal and panned
      // the track off centre instead of widening it.
      const splitter = context.createChannelSplitter(2);
      const merger = context.createChannelMerger(2);
      const ghostToRight = context.createDelay(0.05);
      const ghostToLeft = context.createDelay(0.05);
      ghostToRight.delayTime.value = 0.018;
      ghostToLeft.delayTime.value = 0.018;
      const bleedRight = context.createGain();
      const bleedLeft = context.createGain();
      bleedRight.gain.value = 0.32;
      bleedLeft.gain.value = 0.32;

      input.connect(splitter);
      splitter.connect(merger, 0, 0);
      splitter.connect(merger, 1, 1);
      splitter.connect(ghostToRight, 0);
      ghostToRight.connect(bleedRight);
      bleedRight.connect(merger, 0, 1);
      splitter.connect(ghostToLeft, 1);
      ghostToLeft.connect(bleedLeft);
      bleedLeft.connect(merger, 0, 0);
      merger.connect(output);
      spatialCleanupRef.current = () => {
        try {
          splitter.disconnect();
          ghostToRight.disconnect();
          ghostToLeft.disconnect();
          bleedRight.disconnect();
          bleedLeft.disconnect();
          merger.disconnect();
        } catch {
          // already disconnected
        }
      };
    } catch {
      // Node types unavailable — stay silent-equivalent (direct).
      input.connect(output);
    }
  }, []);

  /**
   * Parameter worker for the whole DJ rack: wet/dry crossfades, distortion
   * curve, sweep filters, sub shelf, stutter depth and the dynamics section.
   * Everything is set in place on existing nodes — zero rewiring, zero clicks.
   */
  const applyFX = useCallback(() => {
    /* Every knob write glides. A bare `.value =` on a live node is a step
       discontinuity — the source of the grainy crackle while dragging
       faders or toggling stages. */
    const context = audioContextRef.current;
    if (!context) return;
    const glide = (param: AudioParam, value: number, tc = 0.04) =>
      param.setTargetAtTime(value, context.currentTime, tc);
    const stages = fxStagesRef.current;
    if (stages) {
      FX_ORDER.forEach((name) => {
        const stage = stages.get(name);
        if (!stage) return;
        const wet = Math.min(1, Math.max(0, fx[name]));
        /* Flanger, chorus and phaser *are* the interference between the note
           and a shifted copy of itself, so their dry leg has to stay up: the
           one crossfade rule for every slot faded the dry to 0.15, which both
           flattened the effect and took 8-9 dB off the track at full wet.
           Those three mix in instead. Echo, reverb, roll and drive replace,
           where pulling the dry down is what keeps the wet leg intelligible. */
        const blendIn = name === "flanger" || name === "chorus" || name === "phaser";
        glide(stage.dry.gain, blendIn ? 1 : 1 - wet * 0.85);
        glide(stage.wet.gain, blendIn ? wet * 0.7 : wet);
      });
    }
    if (shaperRef.current) shaperRef.current.curve = driveCurve(fx.drive);
    if (sweepLpRef.current && sweepHpRef.current) {
      const lp = sweepLpRef.current;
      const hp = sweepHpRef.current;
      if (sweep <= 0) {
        // Negative: high-pass gate closing toward 3 kHz.
        glide(lp.frequency, 20000, 0.03);
        glide(hp.frequency, 20 + Math.pow(-sweep, 1.6) * 3000, 0.03);
      } else {
        // Positive: low-pass fade sliding down to 300 Hz.
        glide(hp.frequency, 20, 0.03);
        glide(lp.frequency, Math.max(300, 20000 * Math.pow(0.015, sweep)), 0.03);
      }
    }
    if (subShelfRef.current) glide(subShelfRef.current.gain, subDb);
    if (stGainRef.current && stDepthRef.current) {
      const depth = Math.min(0.5, fx.stutter * 0.45);
      glide(stGainRef.current.gain, 1 - depth);
      glide(stDepthRef.current.gain, depth);
    }
    if (compRef.current) {
      if (compAmt <= 0) {
        glide(compRef.current.threshold, 0);
        glide(compRef.current.ratio, 1);
        glide(compRef.current.knee, 30);
      } else {
        glide(compRef.current.threshold, -2 - 36 * compAmt);
        glide(compRef.current.ratio, 1 + 11 * compAmt);
        glide(compRef.current.knee, 8);
        glide(compRef.current.attack, 0.004);
        glide(compRef.current.release, 0.18);
      }
    }
    if (limitRef.current) {
      /* A limiter is the loudest thing in the rack to switch: jumping
         instantly to 20:1 at −2 dB with a hard knee makes the detector slam
         the current passage, which is heard as a click and a level drop.
         Everything glides, so engaging it is a soft landing instead. */
      if (!limiterOn) {
        glide(limitRef.current.threshold, 0);
        glide(limitRef.current.ratio, 1);
        glide(limitRef.current.knee, 30);
      } else {
        glide(limitRef.current.threshold, -2, 0.08);
        glide(limitRef.current.ratio, 20, 0.08);
        glide(limitRef.current.knee, 0, 0.08);
        glide(limitRef.current.attack, 0.001);
        glide(limitRef.current.release, 0.07);
      }
    }
    if (loudLowRef.current) glide(loudLowRef.current.gain, loudnessOn ? 4 : 0);
    if (loudHighRef.current) glide(loudHighRef.current.gain, loudnessOn ? 2.5 : 0);
    if (busTrimRef.current) {
      const addedDb = Math.max(0, subDb) + (loudnessOn ? 4 : 0) + compAmt * 6;
      glide(busTrimRef.current.gain, Math.pow(10, -addedDb / 20));
    }
  }, [fx, sweep, subDb, compAmt, limiterOn, loudnessOn]);

  // Run the rack parameters whenever any DJ control moves (and once after
  // the graph is built — applyFX() also runs inside ensureGraph).
  useEffect(() => {
    applyFX();
  }, [applyFX]);

  /**
   * Routes the mixer head's low-cut output between the untouched straight
   * line and the effects chain (EQ → spatial). The connection is only
   * re-wired when the route *type* actually changes — dragging EQ faders
   * updates filter gain values in place without touching the wiring, which
   * keeps the signal click-free (a bare disconnect() mid-buffer breaks audio).
   * The meter tap is attached off the balance stage permanently.
   */
  const applyRouting = useCallback(() => {
    const context = audioContextRef.current;
    const head = loCutNodeRef.current;
    if (!context || !head) return;
    /* The wish comes from the listener's state, never from the rack's
       contents: a rebuilt graph starts with an empty rack, but a saved EQ
       curve or an active space mode is still wanted and must reopen it. */
    const eqOn = eqGainsRef.current.some((gain) => gain !== 0);
    const spaceOn =
      spatialModeRef.current !== "off" && spatialModeRef.current !== "stereo";
    /**
     * The heavy rack is opt-in now: anything that needs it builds it once, and
     * until then the light path keeps running — plain playback carries no
     * convolver, no compressors and no EQ, so weak devices stop glitching.
     */
    if ((eqOn || spaceOn || djEngagedRef.current) && !rackReadyRef.current) {
      ensureRackRef.current();
    }
    /* Once the rack exists the head stays wired to the EQ ladder for good:
       flat filters and a unity trim are sonically transparent, and keeping
       one permanent route means preset switches only ever move gains — no
       mid-song rewiring, which was the source of the crackle on Bass boost
       → Flat. */
    const target: AudioNode =
      filtersRef.current.length > 0
        ? filtersRef.current[0]
        : djOutRef.current ?? context.destination;
    if (routeTargetRef.current === target) return; // unchanged route — no rewiring, no click
    if (routeTargetRef.current) {
      try {
        head.disconnect(routeTargetRef.current);
      } catch {
        // already detached
      }
    }
    try {
      head.connect(target);
      routeTargetRef.current = target;
    } catch {
      // routing unavailable
    }
  }, []);

  /**
   * Wires the audio graph exactly once, in its light form: source → analyser
   * tap + the mixer head (gain pre-amp → balance → low-cut) → master gain →
   * speakers. The EQ/spatial/DJ rack is attached later by ensureRack(), the
   * first time any of those features engages — so the plain player costs a
   * handful of nodes instead of a convolver and two compressors, which is
   * what used to glitch playback on weaker devices. Creating a
   * MediaElementSource twice throws, so this is guarded by the context ref.
   */
  const ensureGraph = useCallback((): AnalyserNode | null => {
    const audio = audioRef.current;
    if (!audio || audioContextRef.current) return analyserRef.current;
    const context = preparedContextRef.current;
    // A suspended context accepts play() but emits silence. Keep native audio
    // until the gesture-unlocked context is actually running.
    if (!context || context.state !== "running" || !graphWantedRef.current) return null;
    try {
      /* Mixer head — gain pre-amp → balance → low-cut → routed output. */
      const preamp = context.createGain();
      preamp.gain.value = Math.pow(10, preampDbRef.current / 20);
      const panNode = context.createStereoPanner();
      panNode.pan.value = balanceRef.current;
      const loCutNode = context.createBiquadFilter();
      loCutNode.type = "highpass";
      loCutNode.frequency.value = loCutRef.current ? 40 : 4; // 4 Hz ≡ transparent
      preamp.connect(panNode);
      panNode.connect(loCutNode);

      /* Light path: head → master gain → speakers. djOut stays out front so
         the Auto DJ crossfade envelope already has its endpoint. The final
         masterGain node is the one true volume control — the slider's level
         with pre-amp boost cancelled — so no other stage can move loudness. */
      const djOut = context.createGain();
      djOut.gain.value = 1;
      loCutNode.connect(djOut);
      const masterGain = context.createGain();
      masterGain.gain.value = masterLevel(
        volumeRef.current,
        mutedRef.current,
        preampDbRef.current
      );
      djOut.connect(masterGain);
      masterGain.connect(context.destination);
      masterGainRef.current = masterGain;
      // The master node owns the level from here — left at its fallback the
      // element's own volume would attenuate the signal a second time.
      audio.volume = 1;
      audio.muted = false;

      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      /* The analyser is a parallel tap straight off the source: it reads the
         untouched stream, so the wave and the beat keep their shape however
         the EQ, space mode or volume are set. */

      // Stereo meter bridge: post-balance left / right RMS pair for the
      // console's VU meters — fan-out off the balance stage.
      const meterSplit = context.createChannelSplitter(2);
      const meterL = context.createAnalyser();
      const meterR = context.createAnalyser();
      meterL.fftSize = 1024;
      meterR.fftSize = 1024;
      meterL.smoothingTimeConstant = 0;
      meterR.smoothingTimeConstant = 0;
      panNode.connect(meterSplit);
      meterSplit.connect(meterL, 0);
      meterSplit.connect(meterR, 1);
      metersRef.current = [meterL, meterR];

      // Pads fire on this bus so effects never colour the one-tap sounds —
      // but it still ends at the master gain, because the volume slider and
      // mute have to own them like anything else you can hear.
      const padBus = context.createGain();
      padBus.gain.value = 0.9;
      padBus.connect(masterGain);
      padBusRef.current = padBus;

      // Build all output nodes before binding: createMediaElementSource is
      // irreversible for this element and must never strand it on failure.
      const source = context.createMediaElementSource(audio);
      audioContextRef.current = context;
      preparedContextRef.current = null;
      sourceRef.current = source;
      source.connect(preamp);
      source.connect(analyser);
      analyserRef.current = analyser;
      preampNodeRef.current = preamp;
      panNodeRef.current = panNode;
      loCutNodeRef.current = loCutNode;
      djOutRef.current = djOut;
      djInRef.current = null;
      filtersRef.current = [];
      spaceInRef.current = null;
      spaceOutRef.current = null;
      fxStagesRef.current = null;
      subShelfRef.current = null;
      sweepLpRef.current = null;
      sweepHpRef.current = null;
      compRef.current = null;
      limitRef.current = null;
      loudLowRef.current = null;
      loudHighRef.current = null;
      stGainRef.current = null;
      stDepthRef.current = null;
      shaperRef.current = null;
      routeTargetRef.current = djOut; // the wiring above, already in place
      rackReadyRef.current = false;
      rackBuildingRef.current = false;
      // Saved sub/sweep/dynamics values ride along; on the light path they
      // are null-guarded no-ops until the rack exists.
      applyFX();
      // Picks the route again — and builds the rack first when a DJ feature
      // was left engaged from before the graph was rebuilt.
      applyRouting();
      return analyser;
    } catch {
      const source = sourceRef.current;
      if (source && masterGainRef.current) {
        source.disconnect();
        source.connect(masterGainRef.current);
      } else {
        masterGainRef.current = null;
        audio.volume = appliedVolume(volumeRef.current);
        audio.muted = mutedRef.current;
      }
      analyserRef.current = null;
      return null;
    }
  }, [applyRouting, applyFX]);

  const latestEnsureGraphRef = useRef(ensureGraph);
  useEffect(() => { latestEnsureGraphRef.current = ensureGraph; }, [ensureGraph]);

  // Keep ordinary phone playback outside Web Audio until
  // the listener actually requests audio processing. Do not reload on app hide.
  useEffect(() => {
    const mobile = window.matchMedia("(pointer: coarse)").matches;
    graphWantedRef.current = !mobile || eqGains.some((gain) => gain !== 0) ||
      (spatialMode !== "off" && spatialMode !== "stereo") || preampDb !== 0 ||
      balance !== 0 || loCut || crossfade > 0 || djEngagedRef.current || mixerOpen;
    if (graphWantedRef.current) activateGraphRef.current?.();
  }, [eqGains, spatialMode, preampDb, balance, loCut, crossfade, fx, sweep, subDb, compAmt, limiterOn, loudnessOn, mixerOpen]);

  /**
   * Builds the heavy section in place: the EQ ladder → spatial section, plus
   * the master DJ bus (sub shelf → sweep → FX slots → stutter → dynamics →
   * loudness shelf). It splices between the mixer head and the existing djOut
   * gain, so the light path above stands otherwise untouched. It runs at most
   * once per context — a rebuild would need a disconnect mid-buffer, which
   * clicks — and idle rack nodes barely cost anything kept around.
   */
  const ensureRack = useCallback((): boolean => {
    const context = audioContextRef.current;
    if (!context) return false;
    if (rackReadyRef.current) return true;
    if (rackBuildingRef.current) return false;
    const output = djOutRef.current;
    const head = loCutNodeRef.current;
    if (!output || !head) return false;
    rackBuildingRef.current = true;

    try {
      /* EQ — ten peaking filters wired into the effects path. */
      const filters = EQ_BANDS.map((band, bandIndex) => {
        const filter = context.createBiquadFilter();
        filter.type = "peaking";
        filter.frequency.value = band.frequency;
        filter.Q.value = 1;
        filter.gain.value = eqGainsRef.current[bandIndex];
        return filter;
      });
      const spaceIn = context.createGain();
      const spaceOut = context.createGain();
      // Effects chain: filters → makeup trim → spatial section → the DJ bus.
      const eqTrim = context.createGain();
      eqTrim.gain.value = eqMakeupGain(eqGainsRef.current);
      let node: AudioNode = filters[0];
      for (let filterIndex = 1; filterIndex < filters.length; filterIndex += 1) {
        node.connect(filters[filterIndex]);
        node = filters[filterIndex];
      }
      node.connect(eqTrim);
      eqTrim.connect(spaceIn);

      /* ── DJ rack — the master bus every route drains into. ── */
      const djIn = context.createGain();

      const subShelf = context.createBiquadFilter();
      subShelf.type = "lowshelf";
      subShelf.frequency.value = 55;
      subShelf.gain.value = 0; // applyFX() hot-loads the saved value below.

      const sweepLp = context.createBiquadFilter();
      sweepLp.type = "lowpass";
      sweepLp.frequency.value = 20000;
      sweepLp.Q.value = 0.71;
      const sweepHp = context.createBiquadFilter();
      sweepHp.type = "highpass";
      sweepHp.frequency.value = 20;
      sweepHp.Q.value = 0.71;

      const comp = context.createDynamicsCompressor();
      const limit = context.createDynamicsCompressor();
      const loudLow = context.createBiquadFilter();
      loudLow.type = "lowshelf";
      loudLow.frequency.value = 100;
      const loudHigh = context.createBiquadFilter();
      loudHigh.type = "highshelf";
      loudHigh.frequency.value = 11000;

      const mkStage = (): FxStage => {
        const stageInput = context.createGain();
        const stageOutput = context.createGain();
        const dry = context.createGain();
        const wet = context.createGain();
        dry.gain.value = 1;
        wet.gain.value = 0;
        stageInput.connect(dry);
        dry.connect(stageOutput);
        wet.connect(stageOutput);
        return { input: stageInput, output: stageOutput, dry, wet };
      };
      /* Effects land on stage.wet — one crossfade per slot. */
      const stages = new Map<FxName, FxStage>();
      (
        ["echo", "reverb", "flanger", "chorus", "phaser", "drive", "roll"] as const
      ).forEach((name) => {
        stages.set(name, mkStage());
      });

      // Echo: 1/8-ish delay with a dark feedback tail.
      const echoDelay = context.createDelay(1.5);
      echoDelay.delayTime.value = 0.31;
      const echoFb = context.createGain();
      echoFb.gain.value = 0.42;
      echoDelay.connect(echoFb);
      echoFb.connect(echoDelay);
      stages.get("echo")!.input.connect(echoDelay);
      echoDelay.connect(stages.get("echo")!.wet);

      // Reverb: convolver on a synthesized decaying-noise impulse.
      const convolver = context.createConvolver();
      convolver.buffer = makeReverbIr(context);
      stages.get("reverb")!.input.connect(convolver);
      convolver.connect(stages.get("reverb")!.wet);

      // Flanger: 3 ms delay, slow LFO on the delay time, feedback loop.
      const flDelay = context.createDelay(0.05);
      flDelay.delayTime.value = 0.003;
      const flFb = context.createGain();
      flFb.gain.value = 0.5;
      flDelay.connect(flFb);
      flFb.connect(flDelay);
      const flLfo = context.createOscillator();
      flLfo.frequency.value = 0.16;
      const flDepth = context.createGain();
      flDepth.gain.value = 0.0022;
      flLfo.connect(flDepth);
      flDepth.connect(flDelay.delayTime);
      stages.get("flanger")!.input.connect(flDelay);
      flDelay.connect(stages.get("flanger")!.wet);
      flLfo.start();

      // Chorus: two modulated detune delays merged.
      const chorusWet = context.createGain();
      (
        [
          [0.017, 0.48, 0.005],
          [0.026, 0.34, 0.0065],
        ] as Array<[number, number, number]>
      ).forEach(([time, lfoRate, depth]) => {
        const delay = context.createDelay(0.05);
        delay.delayTime.value = time;
        const lfo = context.createOscillator();
        lfo.frequency.value = lfoRate;
        const chorusDepth = context.createGain();
        chorusDepth.gain.value = depth;
        lfo.connect(chorusDepth);
        chorusDepth.connect(delay.delayTime);
        stages.get("chorus")!.input.connect(delay);
        delay.connect(chorusWet);
        lfo.start();
      });
      chorusWet.connect(stages.get("chorus")!.wet);

      // Phaser: four all-pass stages, their corner frequencies swept.
      const phLfo = context.createOscillator();
      phLfo.frequency.value = 0.3;
      const phDepth = context.createGain();
      phDepth.gain.value = 520;
      phLfo.connect(phDepth);
      let phNode: AudioNode = stages.get("phaser")!.input;
      [280, 740, 1700, 2800].forEach((freq) => {
        const allPass = context.createBiquadFilter();
        allPass.type = "allpass";
        allPass.frequency.value = freq;
        allPass.Q.value = 1.4;
        phDepth.connect(allPass.frequency);
        phNode.connect(allPass);
        phNode = allPass;
      });
      phNode.connect(stages.get("phaser")!.wet);
      phLfo.start();

      // Distortion: tanh waveshaper; the drive follows the wet level.
      const shaper = context.createWaveShaper();
      shaper.curve = driveCurve(0);
      stages.get("drive")!.input.connect(shaper);
      shaper.connect(stages.get("drive")!.wet);

      // Beat roll: a short repeating delay — 1/16 at ~90 BPM.
      const rollDelay = context.createDelay(1);
      rollDelay.delayTime.value = 0.166;
      /* A feedback loop resonates at 1/(1-g): the old 0.92 stood for +22 dB
         of stacked repeats, so opening this slot alone could redline the
         master. 0.5 keeps the loop under +6 dB — still four or five audible
         hits — and the dark filter inside the loop sheds the buildup that
         would otherwise ring at the top end. */
      const rollDamp = context.createBiquadFilter();
      rollDamp.type = "lowpass";
      rollDamp.frequency.value = 4200;
      rollDamp.Q.value = 0.7;
      const rollFb = context.createGain();
      rollFb.gain.value = 0.5;
      rollDelay.connect(rollDamp);
      rollDamp.connect(rollFb);
      rollFb.connect(rollDelay);
      stages.get("roll")!.input.connect(rollDelay);
      rollDelay.connect(stages.get("roll")!.wet);

      // Stutter: square-LFO amplitude chop in the main path (0 = transparent).
      const stGain = context.createGain();
      stGain.gain.value = 1;
      const stLfo = context.createOscillator();
      stLfo.type = "square";
      stLfo.frequency.value = 3.4;
      const stDepth = context.createGain();
      stDepth.gain.value = 0;
      stLfo.connect(stDepth);
      stDepth.connect(stGain.gain);
      stLfo.start();

      /* Serial power chain: djIn → sub → sweep → FX slots → stutter →
         dynamics → loudness shelf → djOut. */
      let chain: AudioNode = djIn;
      const link = (stage: AudioNode) => {
        chain.connect(stage);
        chain = stage;
      };
      link(subShelf);
      link(sweepLp);
      link(sweepHp);
      (
        ["echo", "reverb", "flanger", "chorus", "phaser", "drive", "roll"] as const
      ).forEach((name) => {
        const stage = stages.get(name)!;
        /* Enter at the slot's input and leave at its output: the input is
           already wired to dry → output and wet → output inside the stage.
           Linking input to output as well adds a second copy of the track
           per slot — seven slots is 128× the level, which buried every
           preset under clipping and left "Flat" sounding boosted. */
        chain.connect(stage.input);
        chain = stage.output;
      });
      link(stGain);
      link(comp);
      link(limit);
      link(loudLow);
      link(loudHigh);
      // Bus trim: the DJ stages only ever add loudness (sub shelf, loudness
      // shelves, compression makeup) — this cancels exactly that, so no mode
      // changes the level. The master fader stays the only volume control.
      const busTrim = context.createGain();
      chain.connect(busTrim);
      busTrim.connect(output);
      spaceOut.connect(djIn);

      // The head leaves the light path; applyRouting picks its target after.
      try {
        head.disconnect(output);
      } catch {
        // not wired
      }

      filtersRef.current = filters;
      eqTrimRef.current = eqTrim;
      busTrimRef.current = busTrim;
      djInRef.current = djIn;
      subShelfRef.current = subShelf;
      sweepLpRef.current = sweepLp;
      sweepHpRef.current = sweepHp;
      compRef.current = comp;
      limitRef.current = limit;
      loudLowRef.current = loudLow;
      loudHighRef.current = loudHigh;
      fxStagesRef.current = stages;
      stGainRef.current = stGain;
      stDepthRef.current = stDepth;
      shaperRef.current = shaper;
      spaceInRef.current = spaceIn;
      spaceOutRef.current = spaceOut;
      routeTargetRef.current = null;
      rackReadyRef.current = true;

      applySpatial();
      applyFX();
      applyRouting();
      return true;
    } catch {
      rackReadyRef.current = false;
      return false;
    } finally {
      rackBuildingRef.current = false;
    }
  }, [applySpatial, applyRouting, applyFX]);

  useEffect(() => {
    ensureRackRef.current = ensureRack;
  }, [ensureRack]);

  // Retry decoder stalls and failed play attempts. A real pause event may
  // come directly from the OS without a Media Session action callback.
  const recoveryRef = useRef<number | null>(null);
  /** How many times the current interruption has been retried. */
  const attemptsRef = useRef(0);
  /** A source swap pauses the element on its way through — not an interruption. */
  const swapUntilRef = useRef(0);
  /** The retry chain lives here so it can call itself. */
  const retryRef = useRef<() => void>(() => {});

  const clearRecovery = useCallback(() => {
    if (recoveryRef.current !== null) window.clearTimeout(recoveryRef.current);
    recoveryRef.current = null;
    attemptsRef.current = 0;
  }, []);

  useEffect(() => {
    const attempt = () => {
      recoveryRef.current = null;
      const audio = audioRef.current;
      if (!audio || audio.error || !shouldPlayRef.current || userPausedRef.current) return;
      audioContextRef.current?.resume().catch(() => {});
      // Still decoding, so whatever stalled has already worked itself out.
      if (!audio.paused) {
        attemptsRef.current = 0;
        return;
      }
      audio.play().catch(() => {
        if (audio.error || !shouldPlayRef.current || userPausedRef.current) return;
        const wait = PLAYBACK_RETRY_AFTER[attemptsRef.current];
        attemptsRef.current += 1;
        if (wait === undefined) {
          attemptsRef.current = 0;
          shouldPlayRef.current = false;
          setPlaying(false);
          setPlayerError("Playback was interrupted — press play to continue.");
          return;
        }
        recoveryRef.current = window.setTimeout(attempt, wait);
      });
    };
    retryRef.current = attempt;
    return () => {
      if (recoveryRef.current !== null) window.clearTimeout(recoveryRef.current);
      recoveryRef.current = null;
      retryRef.current = () => {};
    };
  }, []);

  const recoverPlayback = useCallback(() => {
    if (!shouldPlayRef.current || userPausedRef.current) return;
    if (recoveryRef.current !== null || Date.now() < swapUntilRef.current) return;
    attemptsRef.current = 1;
    recoveryRef.current = window.setTimeout(() => retryRef.current(), PLAYBACK_RETRY_AFTER[0]);
  }, []);

  const handlePause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio?.paused || !currentRef.current) return; // A newer play already won.
    if (audio.error || (audio.readyState === 0 && Date.now() < swapUntilRef.current)) return;
    setPlaying(false);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
    syncPosition(audio);
    if (audio.ended) return;
    // A headset or Chrome may pause the element directly. Retrying that pause
    // 150 ms later makes it look like the notification ignored the tap.
    userPausedRef.current = true;
    shouldPlayRef.current = false;
    pendingEndRef.current = false;
    clearRecovery();
  }, [clearRecovery]);

  const handlePlay = useCallback(() => {
    const audio = audioRef.current;
    // A queued play event can arrive after a newer Pause. Trust the live
    // element, including a native Resume that bypassed setActionHandler.
    if (!audio || audio.paused || !currentRef.current) return;
    shouldPlayRef.current = true;
    userPausedRef.current = false;
    clearRecovery();
    setPlaying(true);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "playing";
    syncPosition(audio);
    void audioContextRef.current?.resume().catch(() => {});
  }, [clearRecovery]);

  /**
   * Release graph resources only when the provider is torn down. The element
   * remains bound to its MediaElementSource for its lifetime.
   */
  const releaseGraph = useCallback(() => {
    spatialCleanupRef.current();
    spatialCleanupRef.current = () => {};
    const context = audioContextRef.current;
    audioContextRef.current = null;
    sourceRef.current = null;
    analyserRef.current = null;
    filtersRef.current = [];
    eqTrimRef.current = null;
    busTrimRef.current = null;
    masterGainRef.current = null;
    // Back on the element's own volume until the graph returns.
    const audio = audioRef.current;
    if (audio) {
      audio.volume = appliedVolume(volumeRef.current);
      audio.muted = mutedRef.current;
    }
    preampNodeRef.current = null;
    panNodeRef.current = null;
    loCutNodeRef.current = null;
    routeTargetRef.current = null;
    djInRef.current = null;
    djOutRef.current = null;
    fxStagesRef.current = null;
    subShelfRef.current = null;
    sweepLpRef.current = null;
    sweepHpRef.current = null;
    compRef.current = null;
    limitRef.current = null;
    loudLowRef.current = null;
    loudHighRef.current = null;
    stGainRef.current = null;
    stDepthRef.current = null;
    shaperRef.current = null;
    metersRef.current = [null, null];
    spaceInRef.current = null;
    spaceOutRef.current = null;
    /* The pads live on this context too. Left pointing at a closed graph,
       the next tap would wire oscillators from the fallback context into a
       bus from a dead one and go silent. */
    padBusRef.current = null;
    rackReadyRef.current = false;
    rackBuildingRef.current = false;
    void context?.close().catch(() => undefined);
    void preparedContextRef.current?.close().catch(() => undefined);
    preparedContextRef.current = null;
  }, []);

  // Keep the graph attached for its lifetime. Closing a MediaElementSource's
  // context does not return its element to native output and can leave it silent.
  useEffect(() => {
    const session = (navigator as Navigator & {
      audioSession?: { type: string };
    }).audioSession;
    if (!session) return;
    const previous = session.type;
    try { session.type = "playback"; } catch { /* Unsupported browser. */ }
    return () => {
      try { session.type = previous; } catch { /* Page teardown. */ }
    };
  }, []);

  // Best-effort lifecycle hint on supporting browsers, not an OS wake lock.
  useEffect(() => {
    const locks = navigator.locks;
    if (!locks || !current) return;
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    void locks.request("zyrava-playback", () => held).catch(() => undefined);
    return () => release();
  }, [current]);

  // Apply EQ changes live. Once the rack exists the head stays wired into the
  // ladder, so a preset switch only ever moves filter gains — an all-zero
  // curve is a transparent ladder, not a rewiring.
  useEffect(() => {
    eqGainsRef.current = eqGains;
    filtersRef.current.forEach((filter, filterIndex) => {
      filter.gain.setTargetAtTime(
        eqGains[filterIndex],
        filter.context.currentTime,
        0.04
      );
    });
    const trim = eqTrimRef.current;
    if (trim)
      trim.gain.setTargetAtTime(
        eqMakeupGain(eqGains),
        trim.context.currentTime,
        0.04
      );
    applyRouting();
  }, [eqGains, applyRouting]);

  /* What the listener did to the track that just ended, and to the one
   * starting. Every start path funnels through the track change, so the log
   * gets one line per track instead of one per call site. */
  const { record: recordTaste, vector: tasteVector } = useTaste();
  const tasteSongRef = useRef<Song | null>(null);
  const queueEndRef = useRef<(() => boolean) | null>(null);
  const tastePositionRef = useRef(0);
  const tasteEndedRef = useRef(false);
  const tasteDoneRef = useRef(false);

  useEffect(() => {
    const previous = tasteSongRef.current;
    // tasteDoneRef still describes the outgoing track here: a listen that passed
    // 90% is already logged, and a second line would count as another hearing.
    if (previous && previous.id !== current?.id && !tasteDoneRef.current) {
      const duration = previous.duration || 0;
      const pct = duration ? tastePositionRef.current / duration : 0;
      recordTaste(
        playbackKind(pct, tastePositionRef.current, tasteEndedRef.current),
        previous,
        { pct }
      );
    }
    tastePositionRef.current = 0;
    tasteEndedRef.current = false;
    tasteDoneRef.current = false;
    tasteSongRef.current = current ?? null;
    if (current && shouldPlayRef.current) recordTaste("play", current, { pct: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  // A restored queue can arrive before the folder index. Retry that source
  // when permission returns, without restarting it on routine rescans.
  const deviceSource = !current?.offline ? null : playableIds.has(current.offline.id)
    ? "available" : deviceReady ? "missing" : "loading";

  // Load a fresh stream whenever the active track changes. The CORS decision
  // comes first and synchronously when it is known, so the element's first
  // play() lands inside the tap's activation window — a round trip before it
  // is what left autoplay dead on some devices.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !current || deviceSource === "loading") return;
    let cancelled = false;
    let pendingUpgrade: (() => void) | null = null;

    const restored = restoredPositionRef.current;
    setProgress(restored?.id === current.id ? restored.position : 0);
    setDuration(current.duration || 0);
    syncPosition(null);
    setPlayerError(null);
    streamFailuresRef.current = 0;
    currentRef.current = current;

    const arm = (source: string) => {
      // A source swap pauses the element on its way through — that pair of
      // events is not the interruption the recovery watches for.
      swapUntilRef.current = Date.now() + 1500;
      if (shouldPlayRef.current) userPausedRef.current = false;
      clearRecovery();
      audio.src = source;
      audio.playbackRate = rateRef.current;
      audio.load();
      if (!shouldPlayRef.current) return;
      audioContextRef.current?.resume().catch(() => {});
      void padContextRef.current?.resume().catch(() => {});
      // Fresh track: the crossfade envelope starts wide open.
      const envelope = djOutRef.current;
      if (envelope)
        envelope.gain.setTargetAtTime(1, envelope.context.currentTime, 0.02);
      audio.play().catch(() => {
        if (cancelled || audio.error) return;
        // A hand-off while the page is off screen commonly refuses the first
        // try and takes a later one, so this is a retry rather than a failure.
        swapUntilRef.current = 0;
        recoverPlayback();
      });
    };

    let activationPending = false;
    const activateGraph = () => {
      if (!graphWantedRef.current || cancelled || document.hidden || pendingUpgrade || activationPending || audioContextRef.current) return;
      const context = preparedContextRef.current;
      if (!context || context.state !== "running") return;
      if (current.offline || audio.crossOrigin === "anonymous") {
        setVisualizerReady(Boolean(latestEnsureGraphRef.current()));
        return;
      }
      let hostname = "";
      try { hostname = new URL(audio.src).hostname; } catch { return; }
      if (!hostname) return;
      const source = audio.src;
      activationPending = true;
      void probeCors(source, hostname).then((allowed) => {
        activationPending = false;
        if (!allowed || !graphWantedRef.current || cancelled || document.hidden ||
          currentRef.current?.id !== current.id || audio.src !== source || audioContextRef.current ||
          preparedContextRef.current?.state !== "running") return;
        const resumeAt = audio.currentTime;
        swapUntilRef.current = Date.now() + 2500;
        const upgrade = () => {
          audio.removeEventListener("canplay", upgrade);
          pendingUpgrade = null;
          if (cancelled || currentRef.current?.id !== current.id) return;
          setVisualizerReady(Boolean(latestEnsureGraphRef.current()));
          if (resumeAt > 0 && Math.abs(audio.currentTime - resumeAt) > 0.4) audio.currentTime = resumeAt;
          if (shouldPlayRef.current && !userPausedRef.current) audio.play().catch(() => recoverPlayback());
        };
        pendingUpgrade = upgrade;
        audio.addEventListener("canplay", upgrade, { once: true });
        audio.crossOrigin = "anonymous";
        audio.src = source;
        audio.load();
      });
    };
    activateGraphRef.current = activateGraph;

    let activeUrl = current.streamUrl;
    let nextUrl = createStreamRecovery(current, refreshRecordingUrls);
    let recovery: Promise<boolean> | null = null;
    const startStream = async (restart = false) => {
      if (restart) {
        if (recovery) return;
        nextUrl = createStreamRecovery(current, refreshRecordingUrls);
        activeUrl = current.streamUrl;
        streamFailuresRef.current = 0;
        setPlayerError(null);
      }
      // A copy held on this device is an object URL: no handshake, no probe,
      // and being same-origin it is analyserable too.
      if (current.offline) {
        const local = await openPlaybackUrl(current.offline.id);
        if (cancelled) return;
        if (!local) {
          audio.pause();
          setPlayerError("Can’t open this file. Refresh Downloads or reconnect the music folder.");
          setPlaying(false);
          return;
        }
        audio.crossOrigin = "anonymous";
        setVisualizerReady(Boolean(latestEnsureGraphRef.current()));
        arm(local);
        return;
      }

      let hostname = "";
      try {
        hostname = new URL(activeUrl).hostname;
      } catch {
        // Unusual but possible; treat as non-analyserable.
      }
      const cached = hostname ? corsCacheRef.current.get(hostname) : false;
      if (cached === true) {
        // The analyser — and, in Chromium, audibility through Web Audio —
        // only works with crossorigin="anonymous" on the element.
        audio.crossOrigin = "anonymous";
        setVisualizerReady(Boolean(latestEnsureGraphRef.current()));
        arm(activeUrl);
        return;
      }

      // Unknown or already refused: native playback, not a probe. The element
      // without `crossorigin` streams anything, and a Web Audio tap left
      // attached would silence the track the moment the stream taints.
      if (audioContextRef.current) audio.crossOrigin = "anonymous";
      else audio.removeAttribute("crossorigin");
      // Without CORS the wave falls back to its CSS mimic; the probe running
      // below warms the cache so the following tracks take the full graph.
      setVisualizerReady(false);
      arm(activeUrl);
      if (hostname) activateGraph();
    };
    const refresh = () => {
      recovery ??= (async () => {
        const url = await nextUrl();
        if (!url || cancelled || !shouldPlayRef.current || userPausedRef.current) return false;
        if (pendingUpgrade) audio.removeEventListener("canplay", pendingUpgrade);
        pendingUpgrade = null;
        const position = audio.currentTime || tastePositionRef.current;
        if (position > 0) restoredPositionRef.current = { id: current.id, position };
        activeUrl = url;
        await startStream();
        return true;
      })().finally(() => { recovery = null; });
      return recovery;
    };
    refreshStreamRef.current = refresh;
    startStreamRef.current = startStream;

    void startStream();
    return () => {
      cancelled = true;
      if (refreshStreamRef.current === refresh) refreshStreamRef.current = null;
      if (pendingUpgrade) audio.removeEventListener("canplay", pendingUpgrade);
      if (activateGraphRef.current === activateGraph) activateGraphRef.current = null;
      if (startStreamRef.current === startStream) startStreamRef.current = null;
    };
    // The track id is the real trigger; `shouldPlayRef` is consumed above at
    // switch time and re-running on its change would restart finished tracks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.offline?.id, deviceSource]);

  /**
   * The stall watchdog. Nobody in the background is around to press play
   * again: a paused element gets its play back, and a position frozen across
   * two checks is a parked decoder or a dead link — re-arm first, then
   * re-resolve the stream once the re-arms stop helping.
   */
  useEffect(() => {
    if (!playing) return;
    let lastAt = -1;
    let stalls = 0;
    const watch = window.setInterval(() => {
      const audio = audioRef.current;
      const track = currentRef.current;
      if (!audio || !track || !shouldPlayRef.current || userPausedRef.current) return;
      if (Date.now() < swapUntilRef.current) return;
      if (audio.paused) {
        recoverPlayback();
        return;
      }
      const at = audio.currentTime;
      if (at === lastAt) {
        stalls += 1;
        if (stalls >= 2) {
          stalls = 0;
          lastAt = -1;
          if (track.offline) return; // only the network copy can go stale
          streamFailuresRef.current += 1;
          if (streamFailuresRef.current >= 3) {
            streamFailuresRef.current = 0;
            void refreshStreamRef.current?.();
          } else {
            startStreamRef.current?.();
          }
        }
      } else {
        stalls = 0;
        lastAt = at;
      }
    }, WATCHDOG_EVERY);
    return () => window.clearInterval(watch);
  }, [playing, recoverPlayback]);

  /* A queue that ran out while waiting for more tracks moves the moment they
   * arrive, so the listener hears one short beat instead of a stopped player. */
  useEffect(() => {
    if (!pendingEndRef.current || index + 1 >= queue.length) return;
    // Animation frames stop in hidden documents; queue advancement must not.
    pendingEndRef.current = false;
    shouldPlayRef.current = true;
    setIndex(index + 1);
  }, [queue, index]);

  /** The paged surfaces register their own "give me the next page" here. */
  const setQueueEnd = useCallback((handler: (() => boolean) | null) => {
    queueEndRef.current = handler;
  }, []);

  // Volume/mute land on the graph's master gain when it exists — the single
  // stage that decides loudness. Without a graph (native playback) the
  // element itself carries the level.
  useEffect(() => {
    volumeRef.current = volume;
    mutedRef.current = muted;
    const master = masterGainRef.current;
    const audio = audioRef.current;
    if (master) {
      master.gain.setTargetAtTime(
        masterLevel(volume, muted, preampDbRef.current),
        master.context.currentTime,
        0.03
      );
      if (audio) {
        audio.volume = 1;
        audio.muted = false;
      }
    } else if (audio) {
      audio.volume = appliedVolume(volume);
      audio.muted = muted;
    }
  }, [volume, muted]);

  // Mixer head values ride along live — the nodes already sit in the path.
  // The refs keep the freshest value so a graph rebuild restores the ride.
  // Every write glides: these nodes carry the signal at all times, and a bare
  // `.value =` is a step, which is what crackles when a knob is dragged.
  useEffect(() => {
    preampDbRef.current = preampDb;
    const node = preampNodeRef.current;
    if (node)
      node.gain.setTargetAtTime(
        Math.pow(10, preampDb / 20),
        node.context.currentTime,
        0.04
      );
    // Its boost is cancelled again at the master, so it drives the chain's
    // texture without ever moving the output level.
    const master = masterGainRef.current;
    if (master) {
      master.gain.setTargetAtTime(
        masterLevel(volumeRef.current, mutedRef.current, preampDb),
        master.context.currentTime,
        0.03
      );
    }
  }, [preampDb]);

  useEffect(() => {
    balanceRef.current = balance;
    const node = panNodeRef.current;
    if (node) node.pan.setTargetAtTime(balance, node.context.currentTime, 0.04);
  }, [balance]);

  // Low-cut stage: 40 Hz engaged, 4 Hz bypassed — retuning the same node
  // avoids any rewiring, and the glide keeps the corner sweep from thumping
  // the bass it is cutting.
  useEffect(() => {
    loCutRef.current = loCut;
    const node = loCutNodeRef.current;
    if (node)
      node.frequency.setTargetAtTime(
        loCut ? 40 : 4,
        node.context.currentTime,
        0.05
      );
  }, [loCut]);

  // Tempo: pitch-true time stretch on the media element.
  useEffect(() => {
    rateRef.current = rate;
    const audio = audioRef.current;
    if (audio) audio.playbackRate = rate;
  }, [rate]);

  /**
   * Time tick handler — tracks listening seconds for the dashboard while the
   * progress state the seek bar consumes keeps updating as before.
   */
  const handleTimeUpdate = useCallback((event: React.SyntheticEvent<HTMLAudioElement>) => {
    const time = event.currentTarget.currentTime;
    // OS transport and accounting keep running while hidden; React's entire
    // player UI does not need to render every decoder tick in the background.
    if (!document.hidden) setProgress(time);
    syncPosition(event.currentTarget);
    const last = lastTickRef.current;
    tastePositionRef.current = time;
    // A track that reaches its end counts as finished even if the tab closes
    // before the element gets to report it.
    const playing = tasteSongRef.current;
    if (playing && !tasteDoneRef.current && playing.duration && time / playing.duration >= 0.9) {
      tasteDoneRef.current = true;
      recordTaste("complete", playing, { pct: time / playing.duration });
    }
    // Only count genuine forward plays; big jumps (seeks) don't count.
    if (time > last && time - last < 5) {
      pendingListenedRef.current += time - last;
    }
    if (!document.hidden && pendingListenedRef.current > 0) {
      const elapsed = pendingListenedRef.current;
      pendingListenedRef.current = 0;
      setListenedSeconds((seconds) => seconds + elapsed);
    }
    lastTickRef.current = time;
    // Auto DJ hand-off: the master envelope glides down over the final
    // crossfade seconds, then rides back up through the next track's start.
    const djOut = djOutRef.current;
    if (djOut) {
      const length = event.currentTarget.duration;
      const fade = crossfadeRef.current;
      const wanted =
        length && Number.isFinite(length) && fade > 0 && length - time < fade
          ? Math.max(0, (length - time) / fade)
          : 1;
      /* timeupdate only lands about four times a second, so writing the gain
         straight turned the hand-off into an audible staircase. Gliding
         between the ticks keeps the curve continuous — and the ride back up
         at the next track's start arrives as a ramp instead of a step. */
      djOut.gain.setTargetAtTime(wanted, djOut.context.currentTime, 0.1);
    }
    // The taste recorder is a stable bound method; refs carry the rest.
  }, [recordTaste]);

  // Release the audio graph when the provider unmounts (page teardown).
  useEffect(
    () => () => {
      releaseGraph();
      void padContextRef.current?.close();
      padContextRef.current = null;
      padBusRef.current = null;
    },
    [releaseGraph]
  );

  const pausePlayback = useCallback(() => {
    // The OS may pause the element before dispatching its Pause action.
    // Always record intent and cancel recovery, even when already paused.
    userPausedRef.current = true;
    shouldPlayRef.current = false;
    pendingEndRef.current = false;
    clearRecovery();
    audioRef.current?.pause();
    setPlaying(false);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
    syncPosition(audioRef.current);
  }, [clearRecovery]);

  const playPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentRef.current) return;
    shouldPlayRef.current = true;
    userPausedRef.current = false;
    clearRecovery();
    audioContextRef.current?.resume().catch(() => {});
    if (audio.error && startStreamRef.current) {
      startStreamRef.current(true);
      return;
    }
    const started = audio.play();
    if (!audio.paused && navigator.mediaSession) {
      navigator.mediaSession.playbackState = "playing";
      syncPosition(audio);
    }
    started.catch(() => {
      if (!audio.paused || userPausedRef.current || audio !== audioRef.current) return;
      if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
      swapUntilRef.current = 0;
      recoverPlayback();
    });
  }, [clearRecovery, recoverPlayback]);

  useEffect(() => {
    const pauseForChat = (event: Event) => {
      // Keep playback independent of outgoing messages and chat playback.
      const activity = (event as CustomEvent<string>).detail;
      if (activity === "voice-recording" || activity === "capture") pausePlayback();
    };
    window.addEventListener("zyrava:media-focus", pauseForChat);
    return () => window.removeEventListener("zyrava:media-focus", pauseForChat);
  }, [pausePlayback]);

  const togglePlay = useCallback(() => {
    if (audioRef.current?.paused) playPlayback();
    else pausePlayback();
  }, [playPlayback, pausePlayback]);

  const loadingPlaylist = useRef<AbortController | null>(null);
  useEffect(() => () => loadingPlaylist.current?.abort(), []);
  const startQueue = useCallback(
    (list: Song[], label: string, position: number, { station, loading, playlist }: QueueOptions = {}) => {
      /* A trial run is ten tracks long no matter which surface started it — a
         catalogue playlist or a related-songs rail would otherwise hand over
         its whole length in one go. A press past the tenth lands on the last
         song they are owed rather than on nothing. */
      // Device files are playable offline even when the session cannot refresh.
      const run = isGuest && !list.every(song => song.offline) ? list.slice(0, GUEST_PLAY_LIMIT) : list;
      const track = run[Math.min(position, run.length - 1)];
      if (!track || loading?.signal.aborted) return;
      // Pressing the tile that is already active toggles playback.
      const sameTrack = queue[index]?.id === track.id && queue[index]?.offline?.id === track.offline?.id;
      if (!loading && sameTrack && (!station || station.id === radioStation?.id)
          && (!playlist || samePlaylistRow(queuePlaylist, index, playlist, position))) {
        togglePlay();
        return;
      }
      loadingPlaylist.current?.abort();
      loadingPlaylist.current = loading ?? null;
      pendingEndRef.current = false;
      userPausedRef.current = false;
      shouldPlayRef.current = true;
      setQueue(run);
      setQueueLabel(label);
      setQueuePlaylist(playlist ?? null);
      setRadioStation(station ?? null);
      setIndex(Math.min(position, run.length - 1));
      if (sameTrack && audioRef.current?.paused) playPlayback();
      setSessionPlays((plays) => plays + 1);
      // The first play slides the side preview in — after that the user owns
      // the panel's visibility.
      if (!panelShownRef.current) {
        panelShownRef.current = true;
        setNowPlayingOpenState(true);
      }
    },
    [queue, queuePlaylist, index, togglePlay, isGuest, radioStation, playPlayback]
  );

  const setNowPlayingOpen = useCallback((open: boolean) => {
    setNowPlayingOpenState(open);
  }, []);

  /** Only the active import may add its next songs. Playlist repeats are intentional. */
  const appendQueue = useCallback(
    (list: Song[], loading?: AbortController, rows?: number[]) => {
      /* Every grower goes through here — a paged list walking into its next
         page and the auto-feed padding the taste queue — so the trial's ten
         are refused at one door rather than at each. */
      if (isGuest || !list.length) return;
      if (loading) {
        if (loadingPlaylist.current === loading && !loading.signal.aborted) {
          setQueue(previous => [...previous, ...list]);
          if (rows) setQueuePlaylist(previous => previous?.rows
            ? { ...previous, rows: [...previous.rows, ...rows] } : previous);
        }
        return;
      }
      if (loadingPlaylist.current && !loadingPlaylist.current.signal.aborted) return;
      setQueue((previous) => {
        const held = new Set(previous.map((song) => song.id));
        const fresh = list.filter((song) => !held.has(song.id));
        return fresh.length ? [...previous, ...fresh] : previous;
      });
    },
    [isGuest]
  );

  /* Auto recommendation feed: while playing, keep at least two tracks of the
   * listener's taste ready below the needle. Radio is grown around whichever
   * track is actually on, seeded with the taste vector's artist words — the
   * auto-next behaviour is left untouched, this only widens the queue. */
  useEffect(() => {
    if (!autoFeed || !playing || !current) return;
    if (loadingPlaylist.current && !loadingPlaylist.current.signal.aborted) return;
    if (queueLabel === "Recently played" && queue.length === 1) return;
    // Stop padding early: the last three tracks are already on deck.
    if (queue.length - (index + 1) > 2) return;
    if (autoFeedBusyRef.current) return;

    let alive = true;
    autoFeedBusyRef.current = true;
    const pool: FetchPool = async (phrase, limit) => {
      const found = await searchSongs(phrase, limit, 1);
      return found.songs;
    };
    buildRadioFor(current, tasteVector?.artistWords ?? new Set<string>(), pool, 8)
      .then((picks) => {
        if (alive) appendQueue(picks.map((pick) => pick.song));
      })
      .catch(() => {
        /* silence is the right fail — the next track change retries */
      })
      .finally(() => {
        autoFeedBusyRef.current = false;
      });
    return () => {
      alive = false;
    };
  }, [autoFeed, playing, current, queue, queueLabel, index, tasteVector?.artistWords, appendQueue]);

  const setPreampDb = useCallback((value: number) => {
    setPreampDbState(value);
  }, []);

  const setBalance = useCallback((value: number) => {
    setBalanceState(value);
  }, []);

  const setRate = useCallback((value: number) => {
    setRateState(value);
  }, []);

  const setSidebarWide = useCallback((wide: boolean) => {
    setSidebarWideState(wide);
  }, []);

  /** Live graph facts — the dashboard reads these on render. */
  const getGraphInfo = useCallback(() => {
    const context = audioContextRef.current;
    return {
      webAudio: context !== null,
      sampleRate: context?.sampleRate ?? null,
      channels: context?.destination.channelCount ?? null,
    };
  }, []);

  /** Stereo RMS pair from the meter taps (0 → silence, ~1 → full swing). */
  const getLevels = useCallback((): [number, number] => {
    return metersRef.current.map((meter) => {
      if (!meter) return 0;
      const buffer = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const sample of buffer) sum += sample * sample;
      return Math.sqrt(sum / buffer.length);
    }) as [number, number];
  }, []);

  const setMixerOpen = useCallback((open: boolean) => {
    setMixerOpenState(open && !personalExperience);
  }, [personalExperience]);

  const setLoCut = useCallback((on: boolean) => {
    setLoCutState(on);
  }, []);

  /* ── DJ transport ── */
  const cycleRepeat = useCallback(() => {
    setRepeatState((mode) => (mode === "off" ? "all" : mode === "all" ? "one" : "off"));
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffleState((on) => !on);
  }, []);

  const toggleAutoFeed = useCallback(() => {
    setAutoFeedState((on) => {
      try {
        window.localStorage.setItem(AUTO_FEED_KEY, on ? "0" : "1");
      } catch {
        /* storage off costs only the memory of the switch */
      }
      return !on;
    });
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    pausePlayback();
    audio.currentTime = 0;
    setProgress(0);
    if (djOutRef.current)
      djOutRef.current.gain.setTargetAtTime(1, djOutRef.current.context.currentTime, 0.02);
  }, [pausePlayback]);

  const endSession = useCallback(() => {
    loadingPlaylist.current?.abort();
    loadingPlaylist.current = null;
    memoryRestoredRef.current = true;
    restoredPositionRef.current = null;
    currentRef.current = null;
    pendingListenedRef.current = 0;
    try { window.localStorage.removeItem(LAST_PLAYED_KEY); } catch { /* storage unavailable */ }
    stop();
    shouldPlayRef.current = false;
    setQueue([]);
    setQueueLabel("");
    setQueuePlaylist(null);
    setRadioStation(null);
    setIndex(-1);
    setDuration(0);
    setProgress(0);
    setPlaying(false);
    setNowPlayingOpenState(false);
    setMixerOpenState(false);
  }, [stop]);

  const jumpTo = useCallback(
    (position: number) => {
      if (!queue[position]) return;
      shouldPlayRef.current = true;
      setIndex(position);
      setSessionPlays((plays) => plays + 1);
    },
    [queue]
  );

  const setCrossfade = useCallback((value: number) => {
    crossfadeRef.current = value;
    setCrossfadeState(value);
  }, []);

  /** One-tap party pad — synthesized straight on the audio context. */
  const playPad = useCallback((name: PadName) => {
    let context = audioContextRef.current;
    if (!context) {
      if (!padContextRef.current) {
        const Ctor = window.AudioContext ?? (
          window as unknown as { webkitAudioContext?: typeof AudioContext }
        ).webkitAudioContext;
        if (!Ctor) return;
        padContextRef.current = new Ctor();
      }
      context = padContextRef.current;
    }
    let bus = padBusRef.current;
    if (!bus) {
      bus = context.createGain();
      bus.gain.value = 0.9;
      bus.connect(context.destination);
      padBusRef.current = bus;
    }
    void context.resume().catch(() => {});
    firePad(context, bus, name);
  }, []);

  const setFx = useCallback((patch: Partial<FxLevels>) => {
    setFxState((levels) => ({ ...levels, ...patch }));
  }, []);

  const setSweep = useCallback((value: number) => {
    setSweepState(Math.min(1, Math.max(-1, Math.round(value * 100) / 100)));
  }, []);

  const setSubDb = useCallback((value: number) => {
    setSubDbState(value);
  }, []);

  const setCompAmt = useCallback((value: number) => {
    setCompAmtState(value);
  }, []);

  const setLimiterOn = useCallback((on: boolean) => {
    setLimiterOnState(on);
  }, []);

  const setLoudnessOn = useCallback((on: boolean) => {
    setLoudnessOnState(on);
  }, []);

  const stepTrack = useCallback(
    (direction: 1 | -1) => {
      if (index < 0) return;
      const audio = audioRef.current;
      // The first "previous" within the opening seconds restarts the track.
      if (direction === -1 && audio && audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }
      const next = index + direction;
      if (next < 0) {
        if (audio) audio.currentTime = 0;
        return;
      }
      // Shuffle picks a random other track; advance wraps the queue so a long
      // listening session never dead-ends.
      if (shuffle && queue.length > 1) {
        shouldPlayRef.current = true;
        let random = index;
        while (random === index) random = Math.floor(Math.random() * queue.length);
        setIndex(random);
        return;
      }
      /* A trial listener's run ends at the last song they were handed: the
         advance that would wrap is the wall, so the player stops and asks. */
      if (isGuest && !queue[index]?.offline && next >= queue.length) {
        stop();
        requestLogin("playback");
        return;
      }
      shouldPlayRef.current = true;
      userPausedRef.current = false;
      if (next >= queue.length) {
        if (queueEndRef.current?.()) {
          pendingEndRef.current = true;
          return;
        }
        pendingEndRef.current = false;
        if (queue.length === 1 && audio) {
          if (queueLabel === "Recently played") {
            setPlayerError("The feed isn't ready yet. Open Songs and try Next again.");
            return;
          }
          audio.currentTime = 0;
          void audio.play().catch(recoverPlayback);
          return;
        }
      }
      setIndex(next >= queue.length ? 0 : next);
    },
    [index, queue, queueLabel, shuffle, isGuest, requestLogin, stop, recoverPlayback]
  );

  /** Track end: repeat-one restarts in place; otherwise the queue advances
   * (random pick under shuffle) and never dead-ends. */
  const handleEnded = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    const atEnd = index + 1 >= queue.length;
    tasteEndedRef.current = true;
    tastePositionRef.current = current.duration || audio.duration || tastePositionRef.current;
    if (repeat === "one") {
      audio.currentTime = 0;
      void audio.play().catch(() => {});
      return;
    }
    if (shuffle && queue.length > 1) {
      let random = index;
      while (random === index) random = Math.floor(Math.random() * queue.length);
      shouldPlayRef.current = true;
      setIndex(random);
      return;
    }
    if (atEnd) {
      /* The trial's ten songs are the whole allowance: the last one ending is
         a stop, not a return to the top, so the paged surfaces are never asked
         to extend it. */
      if (isGuest && !current.offline) {
        stop();
        requestLogin("playback");
        return;
      }
      /* The run is out of tracks. Ask the surface that started it for more
         first — a paged list walks into its next page here instead of
         restarting from the top or sitting silent. */
      const extended = queueEndRef.current?.() ?? false;
      if (extended) {
        pendingEndRef.current = true;
        return;
      }
      if (queue.length === 1) {
        if (queueLabel === "Recently played") {
          shouldPlayRef.current = false;
          setPlaying(false);
          setPlayerError("The feed isn't ready yet. Open Songs to continue listening.");
          return;
        }
        // One track in the queue: jumping to "the next" is jumping to itself,
        // which would not reload anything. Restart it where it stands.
        audio.currentTime = 0;
        void audio.play().catch(() => {});
        return;
      }
    }
    shouldPlayRef.current = true;
    setIndex(atEnd ? 0 : index + 1);
  }, [current, repeat, shuffle, queue, queueLabel, index, isGuest, requestLogin, stop]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!Number.isFinite(seconds)) return;
    const limit = Number.isFinite(audio.duration) ? audio.duration : Infinity;
    audio.currentTime = Math.max(0, Math.min(limit, seconds));
    setProgress(audio.currentTime);
    syncPosition(audio);
    if (djOutRef.current)
      djOutRef.current.gain.setTargetAtTime(1, djOutRef.current.context.currentTime, 0.02);
  }, []);



  const setVolume = useCallback((value: number) => {
    setVolumeState(value);
    setMutedState(false);
  }, []);

  const setMuted = useCallback((value: boolean) => {
    setMutedState(value);
  }, []);

  const applyPreset = useCallback((preset: EqPreset) => {
    setEqPreset(preset.label);
    setEqGains([...preset.gains]);
  }, []);

  const markEqCustom = useCallback((gains: number[]) => {
    setCustomEqGains([...gains]);
    setEqPreset("Custom");
  }, []);

  const applyCustomPreset = useCallback(() => {
    setEqPreset("Custom");
    setEqGains([...customEqGains]);
  }, [customEqGains]);

  const setSpatialMode = useCallback((mode: SpatialMode) => {
      spatialModeRef.current = mode;
      setSpatialModeState(mode);
      applySpatial();
      applyRouting();
    },
    [applySpatial, applyRouting]
  );

  // Keep transport bindings installed across queue changes and metadata
  // updates. Only the skip callbacks need to read a changing queue/index.
  const skipFromSession = useEffectEvent((direction: 1 | -1) => stepTrack(direction));
  const hasTrack = !!current;
  useEffect(() => {
    const session = navigator.mediaSession;
    if (!session || !hasTrack) return;
    const installed: MediaSessionAction[] = [];
    function register(action: MediaSessionAction, handler: MediaSessionActionHandler) {
      try {
        session.setActionHandler(action, handler);
        installed.push(action);
      } catch { /* Unsupported controls should not disable Play or Pause. */ }
    }
    register("play", playPlayback);
    register("pause", pausePlayback);
    register("nexttrack", () => skipFromSession(1));
    register("previoustrack", () => skipFromSession(-1));
    register("stop", stop);
    register("seekbackward", ({ seekOffset }) => seek((audioRef.current?.currentTime ?? 0) - (seekOffset ?? 10)));
    register("seekforward", ({ seekOffset }) => seek((audioRef.current?.currentTime ?? 0) + (seekOffset ?? 10)));
    register("seekto", ({ seekTime }) => {
      if (seekTime !== undefined) seek(seekTime);
    });
    return () => {
      for (const action of installed) session.setActionHandler(action, null);
      session.metadata = null;
      session.playbackState = "none";
      syncPosition(null);
    };
  }, [hasTrack, playPlayback, pausePlayback, stop, seek]);

  useEffect(() => {
    if (!current || !navigator.mediaSession) return;
    const metadata = {
      title: current.title.trim() || "ZYRAVA",
      artist: current.artist.trim() || "ZYRAVA",
      album: current.album ? current.album + " · ZYRAVA" : "ZYRAVA",
    };
    try {
      const artwork = mediaArtwork(current);
      const track = new MediaMetadata({ ...metadata, artwork });
      navigator.mediaSession.metadata = track;
      if (artwork[0].src !== appIcon) {
        void brandedCover(artwork).then(cover => {
          // A slow cover must never replace a newer song on the lock screen.
          if (navigator.mediaSession.metadata === track) track.artwork = [cover];
        }).catch(() => { /* Chrome can still display the original artwork. */ });
      }
    } catch {
      // A malformed URL must not leave the previous song on the lock screen.
      try { navigator.mediaSession.metadata = new MediaMetadata(metadata); }
      catch { navigator.mediaSession.metadata = null; }
    }
  }, [current]);

  useEffect(() => {
    if (!hasTrack || !navigator.mediaSession) return;
    const audio = audioRef.current;
    navigator.mediaSession.playbackState = audio && !audio.paused ? "playing" : "paused";
  }, [hasTrack, playing]);

  /*
   * Locking the phone suspends the AudioContext, and nothing here brought it
   * back: the element keeps decoding while the Web Audio chain stays silent, so
   * the song sounds like it stopped. Resume the context whenever the browser
   * pulls it out from under a playing track.
   */
  useEffect(() => {
    const context = audioContextRef.current;
    if (!context) return;
    const revive = () => {
      // iOS reports a non-standard "interrupted" state, so anything short of
      // "running" while audio is playing needs the same treatment.
      if (context.state !== "running" && !audioRef.current?.paused) {
        void context.resume().catch(() => {});
      }
    };
    const onStateChange = () => {
      revive();
    };
    const onVisible = () => {
      if (document.hidden) return;
      revive();
      // Whatever the engine took while the page was off screen comes back now.
      recoverPlayback();
    };
    context.addEventListener("statechange", onStateChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      context.removeEventListener("statechange", onStateChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [visualizerReady, current, recoverPlayback]);

  /*
   * Waking up is a second chance to recover: a bfcache restore (pageshow) and
   * a process resume (the Page Lifecycle "resume" event on devices that froze
   * the page) both mean the engine returned with the transport parked. The
   * graph-level revive above only runs while a context exists — this pair
   * covers the return with no graph at all.
   */
  useEffect(() => {
    const onWakeup = () => {
      if (document.hidden) return;
      const audio = audioRef.current;
      if (audio) setProgress(audio.currentTime);
      if (pendingListenedRef.current > 0) {
        const elapsed = pendingListenedRef.current;
        pendingListenedRef.current = 0;
        setListenedSeconds((seconds) => seconds + elapsed);
      }
      void audioContextRef.current?.resume().catch(() => {});
      void padContextRef.current?.resume().catch(() => {});
      recoverPlayback();
    };
    window.addEventListener("pageshow", onWakeup);
    document.addEventListener("resume", onWakeup);
    document.addEventListener("visibilitychange", onWakeup);
    return () => {
      window.removeEventListener("pageshow", onWakeup);
      document.removeEventListener("resume", onWakeup);
      document.removeEventListener("visibilitychange", onWakeup);
    };
  }, [recoverPlayback]);

  /* ── The autoplay unlock ─────────────────────────────────────────────
   * Devices that only grant audio inside a gesture's activation window need
   * the element opened while the tap is still alive. A silent clip armed on
   * the first tap anywhere does that once; every later play() — store tile,
   * media key, notification button — then works without waiting for that
   * window again.
   */
  useEffect(() => {
    let unlockUrl: string | null = null;
    const onGesture = () => {
      const audio = audioRef.current;
      if (audio) prepareAudioContext();
      void padContextRef.current?.resume().catch(() => {});
      if (!audio || unlockedRef.current || audio.src) return;
      unlockedRef.current = true;
      unlockUrl = makeSilentBlob();
      if (!unlockUrl) return;
      // The teardown only fires when the element still holds the silent clip:
      // a real track armed meanwhile is already where the listener wants it.
      const done = () => {
        if (audioRef.current?.src === unlockUrl) {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
        }
      };
      try {
        audio.src = unlockUrl;
        audio.play().then(done, () => {
          if (audioRef.current?.src === unlockUrl) {
            audio.removeAttribute("src");
            audio.load();
          }
        });
      } catch {
        done();
      }
    };
    window.addEventListener("click", onGesture, { capture: true });
    window.addEventListener("pointerdown", onGesture, { capture: true });
    window.addEventListener("keydown", onGesture, { capture: true });
    return () => {
      window.removeEventListener("click", onGesture, true);
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      if (unlockUrl) URL.revokeObjectURL(unlockUrl);
    };
  }, [prepareAudioContext]);

  const value = useMemo<MusicPlayerValue>(
    () => ({
      queue,
      queueLabel,
      queuePlaylist,
      radioStation,
      index,
      current,
      playing,
      progress,
      duration,
      volume,
      muted,
      playerError,
      visualizerReady,
      nowPlayingOpen,
      setNowPlayingOpen,
      lyricsFullscreenOpen,
      setLyricsFullscreenOpen,
      eqPreset,
      eqGains,
      getAnalyser,
      startQueue,
      appendQueue,
      setQueueEnd,
      togglePlay,
      stepTrack,
      seek,
      setVolume,
      setMuted,
      applyPreset,
      markEqCustom,
      applyCustomPreset,
      setEqGains,
      spatialMode,
      setSpatialMode,
      preampDb,
      setPreampDb,
      balance,
      setBalance,
      rate,
      setRate,
      sidebarWide,
      setSidebarWide,
      listenedSeconds,
      sessionPlays,
      getGraphInfo,
      getLevels,
      loCut,
      setLoCut,
      repeat,
      cycleRepeat,
      shuffle,
      toggleShuffle,
      autoFeed,
      toggleAutoFeed,
      stop,
      endSession,
      jumpTo,
      crossfade,
      setCrossfade,
      fx,
      setFx,
      sweep,
      setSweep,
      subDb,
      setSubDb,
      compAmt,
      setCompAmt,
      limiterOn,
      setLimiterOn,
      loudnessOn,
      setLoudnessOn,
      playPad,
      mixerOpen,
      setMixerOpen,
      mobileNavOpen,
      setMobileNavOpen,
    }),
    [
      queue,
      queueLabel,
      queuePlaylist,
      radioStation,
      index,
      current,
      playing,
      progress,
      duration,
      volume,
      muted,
      playerError,
      visualizerReady,
      nowPlayingOpen,
      setNowPlayingOpen,
      lyricsFullscreenOpen,
      eqPreset,
      eqGains,
      getAnalyser,
      startQueue,
      appendQueue,
      setQueueEnd,
      togglePlay,
      stepTrack,
      seek,
      setVolume,
      setMuted,
      applyPreset,
      markEqCustom,
      applyCustomPreset,
      setEqGains,
      spatialMode,
      setSpatialMode,
      preampDb,
      setPreampDb,
      balance,
      setBalance,
      rate,
      setRate,
      sidebarWide,
      setSidebarWide,
      listenedSeconds,
      sessionPlays,
      getGraphInfo,
      getLevels,
      loCut,
      setLoCut,
      repeat,
      cycleRepeat,
      shuffle,
      toggleShuffle,
      autoFeed,
      toggleAutoFeed,
      stop,
      endSession,
      jumpTo,
      crossfade,
      setCrossfade,
      fx,
      setFx,
      sweep,
      setSweep,
      subDb,
      setSubDb,
      compAmt,
      setCompAmt,
      limiterOn,
      setLimiterOn,
      loudnessOn,
      setLoudnessOn,
      playPad,
      mixerOpen,
      setMixerOpen,
      mobileNavOpen,
      setMobileNavOpen,
    ]
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      {children}
      {/* The singleton media element — persists through navigation. */}
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={handlePlay}
        onDurationChange={event => syncPosition(event.currentTarget)}
        onRateChange={event => syncPosition(event.currentTarget)}
        onSeeked={event => syncPosition(event.currentTarget)}
        onPlaying={() => { if (current) clearStreamFailure(current.id); }}
        onPause={handlePause}
        onStalled={recoverPlayback}
        onWaiting={recoverPlayback}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={(event) => {
          const audio = event.currentTarget;
          const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
          setDuration(duration);
          const restored = restoredPositionRef.current;
          if (restored && restored.id === currentRef.current?.id) {
            const position = duration ? Math.min(restored.position, duration) : restored.position;
            audio.currentTime = position;
            setProgress(position);
            restoredPositionRef.current = null;
          }
          syncPosition(audio);
        }}
        onEnded={handleEnded}
        onError={() => {
          if (!current) return;
          if (current.offline) {
            shouldPlayRef.current = false;
            setPlayerError("Can’t open this file. Refresh Downloads or reconnect the music folder.");
            setPlaying(false);
            return;
          }
          const refresh = refreshStreamRef.current;
          if (!refresh || !shouldPlayRef.current || userPausedRef.current) return;
          clearRecovery();
          void refresh().then(recovered => {
            if (recovered || refreshStreamRef.current !== refresh || !shouldPlayRef.current || userPausedRef.current) return;
            // A transient disconnect can also affect the last good source.
            if (streamFailuresRef.current++ === 0) {
              window.setTimeout(() => {
                if (refreshStreamRef.current === refresh && shouldPlayRef.current && !userPausedRef.current) startStreamRef.current?.();
              }, 1000);
              return;
            }
            shouldPlayRef.current = false;
            clearRecovery();
            setPlaying(false);
            if (navigator.onLine) rememberStreamFailure(current.id);
            setPlayerError("Audio is unavailable for this recording. Try again later.");
          });
        }}
      />
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer(): MusicPlayerValue {
  const value = useContext(MusicPlayerContext);
  if (!value) throw new Error("useMusicPlayer must be used within MusicPlayerProvider");
  return value;
}
