/**
 * Shared safe audio startup helper for Simple Mode.
 * Eliminates the first-syllable clipping / Bluetooth & decoder wake-up cuts across
 * speechSynthesis and HTMLAudioElement playback while guaranteeing zero timer/listener leaks.
 */

export const CANCEL_TO_SPEAK_DELAY_MS = 60;
export const HTML_AUDIO_SEEK_TIMEOUT_MS = 300;
export const SEGMENT_PREROLL_MS = 80;
export const SEGMENT_FADE_IN_MS = 30;
export const WEBAUDIO_WAKEUP_SILENCE_MS = 120;
export const IDLE_WAKEUP_THRESHOLD_MS = 3000;

export interface SafeSynthLike {
  speaking?: boolean;
  pending?: boolean;
  paused?: boolean;
  speak: (utterance: never) => void;
  cancel: () => void;
  resume?: () => void;
}

export interface SafeHtmlAudioLike {
  preload?: string;
  currentTime: number;
  readyState?: number;
  volume?: number;
  play: () => Promise<void> | void;
  pause: () => void;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
}

let lastSynthCancelAtMs = 0;
let lastAudioSoundAtMs = 0;
let speechSessionPrimed = false;
let sharedAudioContext: AudioContext | null = null;

export function resetSafeAudioStateForTests(): void {
  lastSynthCancelAtMs = 0;
  lastAudioSoundAtMs = 0;
  speechSessionPrimed = false;
  if (sharedAudioContext && typeof sharedAudioContext.close === "function") {
    try {
      void sharedAudioContext.close();
    } catch {
      // ignore close errors
    }
  }
  sharedAudioContext = null;
}

export function getLastSynthCancelAtMs(): number {
  return lastSynthCancelAtMs;
}

export function noteSynthCancel(nowMs = Date.now()): void {
  lastSynthCancelAtMs = nowMs;
}

export function markAudioSoundActivity(nowMs = Date.now()): void {
  lastAudioSoundAtMs = nowMs;
}

export function safeCancelSynth(synth: SafeSynthLike | null | undefined): boolean {
  if (!synth) return false;
  try {
    synth.cancel();
    noteSynthCancel();
    return true;
  } catch {
    return false;
  }
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioContext.state === "suspended" && typeof sharedAudioContext.resume === "function") {
    try {
      void sharedAudioContext.resume();
    } catch {
      // ignore autoplay restriction
    }
  }
  return sharedAudioContext;
}

/**
 * Plays a zero-amplitude WebAudio buffer for ~120ms when output has been idle (> 3s)
 * to wake Bluetooth headphones / OS audio pipelines before the first spoken syllable.
 * Returns the lead-in delay in milliseconds (0 if WebAudio unavailable or recently active).
 */
export function triggerWebAudioWakeupIfIdle(nowMs = Date.now()): number {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return 0;

  const isIdle =
    lastAudioSoundAtMs === 0 ||
    nowMs < lastAudioSoundAtMs ||
    nowMs - lastAudioSoundAtMs > IDLE_WAKEUP_THRESHOLD_MS;
  if (!isIdle) return 0;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return 0;

  try {
    const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
    const frameCount = Math.max(1, Math.round((sampleRate * WEBAUDIO_WAKEUP_SILENCE_MS) / 1000));
    if (typeof ctx.createBuffer === "function" && typeof ctx.createBufferSource === "function") {
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (typeof ctx.createGain === "function") {
        const gain = ctx.createGain();
        if (gain.gain) {
          gain.gain.value = 0;
        }
        source.connect(gain);
        gain.connect(ctx.destination);
      } else {
        source.connect(ctx.destination);
      }
      source.start(0);
      return WEBAUDIO_WAKEUP_SILENCE_MS;
    }
  } catch {
    // ignore WebAudio failures on restricted devices
  }
  return 0;
}

/**
 * Silently primes speechSynthesis and WebAudio once on the user's first interaction
 * of the session so subsequent real utterances do not clip on engine cold-start.
 */
export function primeAudioOnFirstGesture(): boolean {
  if (speechSessionPrimed) return false;
  speechSessionPrimed = true;

  getOrCreateAudioContext();

  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) return false;
    const silent = new SpeechSynthesisUtterance(" ");
    silent.lang = "en-US";
    silent.volume = 0;
    silent.rate = 1;
    synth.speak(silent);
    return true;
  } catch {
    return false;
  }
}

export interface ScheduleSafeSpeakOptions<U> {
  synth: SafeSynthLike;
  utterance: U;
  isActive: () => boolean;
  onBeforeSpeak?: () => void;
  onError?: () => void;
}

/**
 * Safely invokes synth.speak(utterance):
 * - Resumes speechSynthesis if paused.
 * - Never calls speak() in the same tick as cancel() (waits remaining CANCEL_TO_SPEAK_DELAY_MS).
 * - Adds WebAudio ~120ms silent lead-in when output has been idle > 3s (and WebAudio exists).
 * Returns a cleanup function that cancels any pending delay timer.
 */
export function scheduleSafeSpeak<U>(options: ScheduleSafeSpeakOptions<U>): () => void {
  const { synth, utterance, isActive, onBeforeSpeak, onError } = options;
  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const invokeSpeakNow = () => {
    if (cancelled || !isActive()) return;
    try {
      if (synth.paused && typeof synth.resume === "function") {
        synth.resume();
      }
    } catch {
      // ignore resume errors
    }
    try {
      markAudioSoundActivity();
      onBeforeSpeak?.();
      synth.speak(utterance as never);
    } catch {
      onError?.();
    }
  };

  const now = Date.now();
  const elapsedSinceCancelMs = now - lastSynthCancelAtMs;
  const cancelRemainingMs =
    lastSynthCancelAtMs > 0 && elapsedSinceCancelMs >= 0
      ? Math.max(0, CANCEL_TO_SPEAK_DELAY_MS - elapsedSinceCancelMs)
      : 0;
  const wakeupDelayMs = triggerWebAudioWakeupIfIdle(now);
  const totalDelayMs = Math.max(cancelRemainingMs, wakeupDelayMs);

  if (totalDelayMs <= 0) {
    invokeSpeakNow();
    return () => {
      cancelled = true;
    };
  }

  timerId = setTimeout(() => {
    timerId = null;
    invokeSpeakNow();
  }, totalDelayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };
}

export interface SafeStartHtmlAudioOptions {
  audio: SafeHtmlAudioLike;
  startMs?: number | null | undefined;
  preRollMs?: number;
  fadeInMs?: number;
  waitForSeeked?: boolean;
  isActive: () => boolean;
  onPlayRejected?: () => void;
  onStarted?: () => void;
}

/**
 * Safely seeks, waits for 'seeked'/'canplay' (with HTML_AUDIO_SEEK_TIMEOUT_MS fallback),
 * ramps volume over SEGMENT_FADE_IN_MS, and starts HTMLAudio playback cleanly.
 * Returns the computed seek target in ms plus a cleanup handle removing listeners & timers.
 */
export function safeStartHtmlAudio(options: SafeStartHtmlAudioOptions): {
  effectiveStartMs: number;
  cleanup: () => void;
} {
  const {
    audio,
    startMs,
    preRollMs = SEGMENT_PREROLL_MS,
    fadeInMs = SEGMENT_FADE_IN_MS,
    waitForSeeked,
    isActive,
    onPlayRejected,
    onStarted,
  } = options;

  let cleanedUp = false;
  let seekFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeInterval: ReturnType<typeof setInterval> | null = null;
  let fadeStepTimeout: ReturnType<typeof setTimeout> | null = null;
  let settleEventType: "seeked" | "canplay" | null = null;
  let onSettleHandler: (() => void) | null = null;

  try {
    audio.preload = "auto";
  } catch {
    // ignore readonly preload in mocks
  }

  const rawStartMs =
    typeof startMs === "number" && Number.isFinite(startMs) && startMs > 0 ? startMs : 0;
  const effectiveStartMs = rawStartMs > 0 ? Math.max(0, rawStartMs - preRollMs) : 0;

  if (typeof startMs === "number" && Number.isFinite(startMs) && startMs >= 0) {
    try {
      audio.currentTime = effectiveStartMs / 1000;
    } catch {
      // ignore pre-metadata seek error
    }
  }

  const supportsVolume =
    typeof audio.volume === "number" &&
    Boolean(Object.getOwnPropertyDescriptor(audio, "volume")?.writable ?? true);
  const originalVolume = supportsVolume && typeof audio.volume === "number" ? audio.volume : 1;

  const restoreVolume = () => {
    if (!supportsVolume) return;
    try {
      audio.volume = originalVolume;
    } catch {
      // ignore readonly volume
    }
  };

  const clearFade = () => {
    if (fadeInterval !== null) {
      clearInterval(fadeInterval);
      fadeInterval = null;
    }
    if (fadeStepTimeout !== null) {
      clearTimeout(fadeStepTimeout);
      fadeStepTimeout = null;
    }
  };

  const clearSeekWait = () => {
    if (seekFallbackTimer !== null) {
      clearTimeout(seekFallbackTimer);
      seekFallbackTimer = null;
    }
    if (settleEventType && onSettleHandler) {
      try {
        audio.removeEventListener(settleEventType, onSettleHandler);
      } catch {
        // ignore
      }
    }
    settleEventType = null;
    onSettleHandler = null;
  };

  const startFadeIn = () => {
    clearFade();
    if (!supportsVolume || fadeInMs <= 0 || originalVolume <= 0) return;
    try {
      audio.volume = 0;
    } catch {
      return;
    }
    const steps = 3;
    const stepMs = Math.max(5, Math.round(fadeInMs / steps));
    let currentStep = 0;
    fadeInterval = setInterval(() => {
      if (cleanedUp || !isActive()) {
        clearFade();
        restoreVolume();
        return;
      }
      currentStep += 1;
      const ratio = Math.min(1, currentStep / steps);
      try {
        audio.volume = Number((originalVolume * ratio).toFixed(3));
      } catch {
        clearFade();
        return;
      }
      if (currentStep >= steps) {
        clearFade();
        restoreVolume();
      }
    }, stepMs);
  };

  const beginPlayback = () => {
    if (cleanedUp || !isActive()) return;
    clearSeekWait();
    markAudioSoundActivity();
    if (effectiveStartMs > 0 || rawStartMs > 0) {
      startFadeIn();
    }
    try {
      const result = audio.play();
      onStarted?.();
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => {
          if (cleanedUp || !isActive()) return;
          clearFade();
          restoreVolume();
          onPlayRejected?.();
        });
      }
    } catch {
      clearFade();
      restoreVolume();
      onPlayRejected?.();
    }
  };

  const needsSeekWait = Boolean(waitForSeeked) || effectiveStartMs > 0;
  const needsCanPlayWait =
    !needsSeekWait && typeof audio.readyState === "number" && audio.readyState < 2;

  if (needsSeekWait || needsCanPlayWait) {
    settleEventType = needsSeekWait ? "seeked" : "canplay";
    onSettleHandler = () => {
      beginPlayback();
    };
    try {
      audio.addEventListener(settleEventType, onSettleHandler);
    } catch {
      // fallback immediately if mock lacks addEventListener
      beginPlayback();
      return {
        effectiveStartMs,
        cleanup: () => {
          cleanedUp = true;
          clearSeekWait();
          clearFade();
          restoreVolume();
        },
      };
    }
    seekFallbackTimer = setTimeout(() => {
      seekFallbackTimer = null;
      beginPlayback();
    }, HTML_AUDIO_SEEK_TIMEOUT_MS);
  } else {
    beginPlayback();
  }

  return {
    effectiveStartMs,
    cleanup: () => {
      cleanedUp = true;
      clearSeekWait();
      clearFade();
      restoreVolume();
    },
  };
}
