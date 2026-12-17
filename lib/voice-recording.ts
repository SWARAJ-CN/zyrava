import { UserFacingError, userMessage } from "./user-error";

const formats = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm", "audio/ogg"];
const MAX_CAPTURE_BYTES = 99_000_000;
const MAX_SECONDS = 180;
const extensions: Record<string, string> = {
  "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/aac": "aac", "audio/wav": "wav",
};

interface VoiceEvents {
  onStart: (meter: AnalyserNode | null) => void;
  onTime: (seconds: number) => void;
  onProcessing: () => void;
  onPreview: (file: File, duration: number) => void;
  onError: (message: string) => void;
}

/** Scale microphone power from -55 to -9 dBFS, keeping silence at zero. */
export function voiceLevel(samples: Float32Array) {
  let power = 0;
  for (const sample of samples) power += sample * sample;
  if (!power) return 0;
  return Math.max(0, Math.min(1, (10 * Math.log10(power / samples.length) + 55) / 46));
}

function makeRecorder(stream: MediaStream) {
  for (const mimeType of formats) {
    if (!MediaRecorder.isTypeSupported?.(mimeType)) continue;
    try {
      return new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 });
    } catch { /* Some browsers advertise a codec but reject the encoder options. */ }
  }
  return new MediaRecorder(stream);
}

function voiceFile(chunks: Blob[], mimeType: string) {
  if (!chunks.length) throw new UserFacingError("No audio was captured. Please try again.");
  // Use the actual container returned by the encoder, including when the
  // browser selected its own default. Chat accepts MIME types without codecs.
  for (const value of [chunks[0].type, mimeType]) {
    // The stream is audio-only, even when a default WebM/MP4 encoder
    // reports the generic video container type.
    const type = value.split(";")[0].trim().toLowerCase().replace(/^video\//, "audio/");
    if (Object.hasOwn(extensions, type)) return new File(chunks, `Voice note ${Date.now()}.${extensions[type]}`, { type });
  }
  throw new UserFacingError("This recording format isn’t supported. Try attaching an audio file.");
}

function microphoneError(error: unknown) {
  switch (error instanceof Error ? error.name : "") {
    case "NotAllowedError": return "Allow microphone access in your browser settings, then try again.";
    case "NotFoundError": return "No microphone was found. Connect a microphone and try again.";
    case "NotReadableError": return "The microphone is unavailable. Close any other app using it and try again.";
    default: return userMessage(error, "Couldn’t start recording. Check your microphone and try again.");
  }
}

/** One voice note owns its stream, optional level meter, timer and encoder. */
export function startVoiceRecording(events: VoiceEvents, options: { music?: boolean; maxSeconds?: number; meter?: boolean } = {}) {
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let context: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let finished = false;
  let started: number | null = null;
  let stopped: number | null = null;
  const elapsed = () => started === null ? 0 : (stopped ?? performance.now()) - started;

  function cancel() {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
      if (recorder.state !== "inactive") {
        try { recorder.stop(); } catch { /* The device may already have disconnected. */ }
      }
    }
    stream?.getTracks().forEach(track => track.stop());
    source?.disconnect();
    analyser?.disconnect();
    void context?.close().catch(() => {});
  }

  function stop() {
    if (finished || !recorder || recorder.state === "inactive") return;
    stopped = performance.now();
    clearInterval(timer);
    events.onProcessing();
    // Wait for the final dataavailable event before constructing the file.
    try { recorder.stop(); }
    catch {
      cancel();
      events.onError("Recording was interrupted. Please try again.");
    }
  }

  async function open() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      throw new UserFacingError("Recording needs HTTPS or localhost and a supported browser. You can attach an audio file instead.");
    }
    // Unlock Web Audio during the gesture, before the permission prompt.
    // Recording uses the original stream even if metering is unavailable.
    try {
      const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Context && options.meter !== false) {
        context = new Context();
        void context.resume().catch(() => {});
      }
    } catch { /* Optional live meter. */ }

    const input = await navigator.mediaDevices.getUserMedia({
      audio: options.music
        ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: true, noiseSuppression: true }, video: false,
    });
    if (finished) {
      input.getTracks().forEach(track => track.stop());
      return;
    }
    stream = input;
    if (!input.getAudioTracks().some(track => track.readyState === "live" && track.enabled)) {
      throw new UserFacingError("No active microphone was found. Check your input device and try again.");
    }
    if (context) {
      try {
        if (context.state === "suspended") void context.resume().catch(() => {});
        source = context.createMediaStreamSource(input);
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser); // Never route the microphone to the speakers.
      } catch { analyser = null; }
    }

    const active = makeRecorder(input);
    recorder = active;
    const chunks: Blob[] = [];
    let bytes = 0;
    active.ondataavailable = event => {
      if (!event.data.size) return;
      chunks.push(event.data);
      bytes += event.data.size;
      if (bytes >= MAX_CAPTURE_BYTES) stop();
    };
    active.onerror = () => {
      cancel();
      events.onError("Recording was interrupted. Please try again.");
    };
    active.onstop = () => {
      if (finished) return;
      const duration = Math.max(1, elapsed() / 1000);
      cancel();
      try { events.onPreview(voiceFile(chunks, active.mimeType), duration); }
      catch (error) { events.onError(userMessage(error, "Couldn’t save this recording.")); }
    };
    // Let the encoder finalize a seekable file with its full duration.
    // 500 ms slices can leave WebM without duration or expose only the
    // first fragment. At 96 kbps, a three-minute note is about 2.2 MB.
    active.start();
    started = performance.now();
    events.onStart(analyser);
    timer = setInterval(() => {
      const seconds = Math.floor(elapsed() / 1000);
      events.onTime(seconds);
      if (seconds >= (options.maxSeconds ?? MAX_SECONDS)) stop();
    }, 250);
  }

  void open().catch(error => {
    if (finished) return;
    cancel();
    events.onError(microphoneError(error));
  });
  return { cancel, stop, elapsed };
}
