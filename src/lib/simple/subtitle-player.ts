import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { StorySentence } from "@/lib/simple/schemas";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  SEGMENT_FADE_IN_MS,
  SEGMENT_PREROLL_MS,
  markAudioSoundActivity,
  safeCancelSynth,
  safeStartHtmlAudio,
  scheduleSafeSpeak,
} from "@/lib/simple/audio/safe-start";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import { logPerfEvent } from "@/lib/simple/perf-logger";
import {
  MIN_SENTENCE_SPEECH_MS_AT_1X,
  PAUSE_BETWEEN_SENTENCES_MS,
  estimateSentenceMediaDurationMs,
  estimateSentenceMediaSpeechMs,
  estimateTtsMediaTimeline,
  findSentenceIndexAtMs,
  normalizePlaybackRate,
  resolveSentenceTimings,
  type TimedSentence,
} from "@/lib/simple/subtitle-timing";

export type SubtitlePlaybackStatus = "idle" | "playing" | "paused" | "finished";

export interface SubtitleAudioLike {
  src: string;
  preload?: string;
  playbackRate: number;
  preservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  currentTime: number;
  duration: number;
  readyState?: number;
  volume?: number;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
}

export interface SubtitleUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice?: SpeechSynthesisVoice | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((evt?: { error?: string }) => void) | null;
}

export interface SubtitleSpeechSynthesisLike {
  speak: (utterance: SubtitleUtteranceLike) => void;
  cancel: () => void;
  speaking?: boolean;
  pending?: boolean;
  paused?: boolean;
  pause?: () => void;
  resume?: () => void;
  getVoices?: () => SpeechSynthesisVoice[];
}

export interface SubtitlePlayerSnapshot {
  status: SubtitlePlaybackStatus;
  activeIndex: number;
  elapsedMs: number;
  totalMs: number;
  totalDurationSec: number;
  progressRatio: number;
  timedSentences: TimedSentence[];
  warning: string | null;
  usingRealAudio: boolean;
  audioUnavailable: boolean;
}

export interface SubtitleTimeSnapshot {
  activeIndex: number;
  elapsedMs: number;
  totalMs: number;
  totalDurationSec: number;
  progressRatio: number;
}

export interface PlaybackTelemetrySnapshot {
  status: SubtitlePlaybackStatus;
  elapsedMs: number;
  totalMs: number;
  rate: number;
  activeIndex: number;
  sentenceCount: number;
}

type TelemetryListener = (snap: PlaybackTelemetrySnapshot | null) => void;
const telemetryListeners = new Set<TelemetryListener>();
let latestTelemetry: PlaybackTelemetrySnapshot | null = null;

function publishTelemetry(snap: PlaybackTelemetrySnapshot | null): void {
  latestTelemetry = snap;
  telemetryListeners.forEach((cb) => cb(snap));
}

export function subscribeSubtitleTelemetry(listener: TelemetryListener): () => void {
  telemetryListeners.add(listener);
  listener(latestTelemetry);
  return () => {
    telemetryListeners.delete(listener);
  };
}

export interface SubtitlePlayerOptions {
  sentences: readonly StorySentence[];
  audioUrl: string | null;
  explicitDurationSec?: number | null;
  rate?: number;
  initialIndex?: number;
  initialMediaMs?: number;
  now?: () => number;
  createAudio?: (url: string) => SubtitleAudioLike;
  getSpeechSynthesis?: () => SubtitleSpeechSynthesisLike | null;
  createUtterance?: (text: string) => SubtitleUtteranceLike;
  onSentenceChange?: (index: number, total: number) => void;
  onAudioUnavailable?: (reason: string) => void;
}

function clampIndex(idx: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(idx)));
}

function finiteNonNegative(val: number): number {
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function defaultPerfNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function applyAudioRate(el: SubtitleAudioLike, rate: number): number {
  const target = normalizePlaybackRate(rate);
  if ("preservesPitch" in el) {
    el.preservesPitch = true;
  }
  if ("webkitPreservesPitch" in el) {
    el.webkitPreservesPitch = true;
  }
  if ("mozPreservesPitch" in el) {
    el.mozPreservesPitch = true;
  }
  try {
    el.playbackRate = target;
    if (Number.isFinite(el.playbackRate) && el.playbackRate > 0) {
      return normalizePlaybackRate(el.playbackRate);
    }
  } catch {
    // Fallback if browser rejects an extreme playbackRate
    for (const fallback of [1.5, 1.25, 1, 0.75, 0.5]) {
      try {
        el.playbackRate = fallback;
        if (Number.isFinite(el.playbackRate) && el.playbackRate > 0) {
          return normalizePlaybackRate(el.playbackRate);
        }
      } catch {
        // continue trying fallback rates
      }
    }
  }
  return target;
}

export class SubtitlePlayerController {
  private sentences: readonly StorySentence[];
  private audioUrl: string | null;
  private explicitDurationSec: number | null;
  private rate: number;
  private status: SubtitlePlaybackStatus = "idle";
  private activeIndex: number;
  // All timeline progress is stored in 1x media milliseconds so rate changes scale cleanly.
  private mediaSettledMs = 0;
  private mediaElapsedMs = 0;
  private mediaRestartFloorMs = 0;
  private pendingInitialMediaMs: number | null = null;
  private seekedPartialSentence = false;
  private audioDurationSec: number | null = null;
  private mediaMeasuredMsByIdx: Record<number, number> = {};
  private warning: string | null = null;
  private usingRealAudio = false;
  private usingSilentFallback = false;
  private audioUnavailable = false;
  private singleSentenceOnly = false;
  private hasPendingUtterance = false;

  private audioEl: SubtitleAudioLike | null = null;
  private audioCleanup: (() => void) | null = null;
  private pendingAudioStartCleanup: (() => void) | null = null;
  private pendingSpeakCleanup: (() => void) | null = null;
  private displayRafId: number | null = null;
  private displayFallbackInterval: ReturnType<typeof setInterval> | null = null;
  private lastTimeEmitAtMs = 0;
  private pauseGapTimer: ReturnType<typeof setTimeout> | null = null;
  private startWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private silentAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private speechRateDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSpeechRateRestart = false;
  private activeUtteranceStartMs: number | null = null;
  private gapStartMs: number | null = null;
  private runToken = 0;
  private destroyed = false;

  private readonly now: () => number;
  private readonly createAudio: (url: string) => SubtitleAudioLike;
  private readonly getSpeechSynthesis: () => SubtitleSpeechSynthesisLike | null;
  private readonly createUtterance: (text: string) => SubtitleUtteranceLike;
  private readonly onSentenceChange?: (index: number, total: number) => void;
  private readonly onAudioUnavailable?: (reason: string) => void;
  private listeners = new Set<() => void>();
  private structuralListeners = new Set<() => void>();
  private timeListeners = new Set<() => void>();
  private frameListeners = new Set<(ratio: number) => void>();
  private cachedStructuralSnapshot: SubtitlePlayerSnapshot | null = null;
  private cachedTimeSnapshot: SubtitleTimeSnapshot | null = null;

  constructor(options: SubtitlePlayerOptions) {
    this.sentences = options.sentences;
    this.audioUrl = resolveMediaUrl(options.audioUrl);
    this.explicitDurationSec = options.explicitDurationSec ?? null;
    this.rate = normalizePlaybackRate(options.rate ?? 1);
    this.activeIndex = clampIndex(options.initialIndex ?? 0, this.sentences.length);
    this.now = options.now ?? defaultPerfNow;
    this.createAudio =
      options.createAudio ?? ((url) => new Audio(url) as unknown as SubtitleAudioLike);
    this.getSpeechSynthesis =
      options.getSpeechSynthesis ??
      (() =>
        typeof window !== "undefined" && "speechSynthesis" in window
          ? (window.speechSynthesis as unknown as SubtitleSpeechSynthesisLike)
          : null);
    this.createUtterance =
      options.createUtterance ??
      ((text) => new SpeechSynthesisUtterance(text) as unknown as SubtitleUtteranceLike);
    if (options.onSentenceChange) {
      this.onSentenceChange = options.onSentenceChange;
    }
    if (options.onAudioUnavailable) {
      this.onAudioUnavailable = options.onAudioUnavailable;
    }

    if (this.audioUrl && typeof window !== "undefined") {
      this.initAudioElement(this.audioUrl);
    }

    const initialTimeline = this.computeBaseMediaTimeline();
    const requestedInitialMs =
      typeof options.initialMediaMs === "number" &&
      Number.isFinite(options.initialMediaMs) &&
      options.initialMediaMs > 0
        ? Math.round(options.initialMediaMs)
        : null;

    if (requestedInitialMs !== null) {
      if (initialTimeline.hasKnownDuration && initialTimeline.mediaTotalMs > 0) {
        const clamped = Math.max(0, Math.min(initialTimeline.mediaTotalMs, requestedInitialMs));
        this.mediaSettledMs = clamped;
        this.mediaElapsedMs = clamped;
        this.activeIndex = clampIndex(
          findSentenceIndexAtMs(initialTimeline.timed, clamped),
          this.sentences.length,
        );
        if (this.audioEl) {
          this.audioEl.currentTime = clamped / 1000;
        }
      } else {
        this.pendingInitialMediaMs = requestedInitialMs;
      }
    } else {
      const initialMs = initialTimeline.timed[this.activeIndex]?.resolvedStartMs ?? 0;
      this.mediaSettledMs = initialMs;
      this.mediaElapsedMs = initialMs;
    }

    // Pre-warm voice lookup without calling speak/cancel
    audioManager.getPreferredVoice();
  }

  revive(): void {
    if (!this.destroyed) return;
    this.destroyed = false;
    this.runToken += 1;
    if (this.audioUrl && !this.audioEl && typeof window !== "undefined") {
      this.initAudioElement(this.audioUrl);
    }
  }

  private hasExplicitSentenceCues(): boolean {
    return (
      this.sentences.length > 0 &&
      this.sentences.every((s) => s.startMs !== null && s.endMs !== null && s.endMs > s.startMs)
    );
  }

  private initAudioElement(url: string): void {
    try {
      const el = this.createAudio(url);
      try {
        el.preload = "auto";
      } catch {
        // ignore readonly preload in mocks
      }
      this.audioEl = el;
      this.usingRealAudio = true;
      this.rate = applyAudioRate(el, this.rate);

      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.audioDurationSec = el.duration;
      }

      const applyPendingSeek = () => {
        if (this.pendingInitialMediaMs === null) return;
        const timeline = this.computeBaseMediaTimeline();
        if (!timeline.hasKnownDuration || timeline.mediaTotalMs <= 0) return;
        const target = Math.max(0, Math.min(timeline.mediaTotalMs, this.pendingInitialMediaMs));
        this.pendingInitialMediaMs = null;
        this.mediaSettledMs = target;
        this.mediaElapsedMs = target;
        this.activeIndex = clampIndex(
          findSentenceIndexAtMs(timeline.timed, target),
          this.sentences.length,
        );
        el.currentTime = target / 1000;
      };

      const syncRateAndDuration = () => {
        if (this.destroyed) return;
        this.rate = applyAudioRate(el, this.rate);
        if (Number.isFinite(el.duration) && el.duration > 0) {
          this.audioDurationSec = el.duration;
          applyPendingSeek();
        }
        this.emit();
      };

      const onCanPlay = () => {
        if (this.destroyed) return;
        const applied = applyAudioRate(el, this.rate);
        if (applied !== this.rate) {
          this.rate = applied;
          this.emit();
        }
        if (Number.isFinite(el.duration) && el.duration > 0 && this.audioDurationSec === null) {
          this.audioDurationSec = el.duration;
          applyPendingSeek();
          this.emit();
        }
      };

      const onTimeUpdate = () => {
        if (this.destroyed || this.status !== "playing") return;
        this.syncAudioProgress(el);
      };

      const onEnded = () => {
        if (this.destroyed) return;
        this.stopDisplayLoop();
        const { mediaTotalMs } = this.computeBaseMediaTimeline();
        const finalMediaMs =
          mediaTotalMs > 0 ? mediaTotalMs : Math.round(finiteNonNegative(el.currentTime) * 1000);
        this.status = "finished";
        this.activeIndex = clampIndex(this.sentences.length - 1, this.sentences.length);
        this.mediaSettledMs = finalMediaMs;
        this.mediaElapsedMs = finalMediaMs;
        this.mediaRestartFloorMs = 0;
        this.seekedPartialSentence = false;
        this.emit();
      };

      const onError = () => {
        if (this.destroyed) return;
        this.teardownAudio();
        this.usingRealAudio = false;
        this.warning = "Audio file unavailable — using browser voice.";
        if (this.status === "playing") {
          this.startDisplayLoop();
          this.speakSentenceAt(this.activeIndex, this.runToken);
        } else {
          this.stopDisplayLoop();
          this.emit();
        }
      };

      el.addEventListener("loadedmetadata", syncRateAndDuration);
      el.addEventListener("canplay", onCanPlay);
      el.addEventListener("timeupdate", onTimeUpdate);
      el.addEventListener("ended", onEnded);
      el.addEventListener("error", onError);

      this.audioCleanup = () => {
        el.removeEventListener("loadedmetadata", syncRateAndDuration);
        el.removeEventListener("canplay", onCanPlay);
        el.removeEventListener("timeupdate", onTimeUpdate);
        el.removeEventListener("ended", onEnded);
        el.removeEventListener("error", onError);
      };
    } catch {
      this.usingRealAudio = false;
      this.audioEl = null;
    }
  }

  private syncAudioProgress(el: SubtitleAudioLike): void {
    const ms = Math.round(finiteNonNegative(el.currentTime) * 1000);
    this.mediaSettledMs = ms;
    this.mediaElapsedMs = ms;
    const { timed } = this.computeBaseMediaTimeline();
    const nextIdx = clampIndex(findSentenceIndexAtMs(timed, ms), this.sentences.length);
    if (nextIdx !== this.activeIndex) {
      this.activeIndex = nextIdx;
      this.onSentenceChange?.(nextIdx, this.sentences.length);
    }
    this.emit();
  }

  private onDisplayFrame(): void {
    if (this.destroyed || this.status !== "playing") return;

    if (this.usingRealAudio && this.audioEl) {
      const ms = Math.round(finiteNonNegative(this.audioEl.currentTime) * 1000);
      this.mediaSettledMs = ms;
      this.mediaElapsedMs = ms;
      const { timed } = this.computeBaseMediaTimeline();
      const nextIdx = clampIndex(findSentenceIndexAtMs(timed, ms), this.sentences.length);
      if (nextIdx !== this.activeIndex) {
        this.activeIndex = nextIdx;
        this.onSentenceChange?.(nextIdx, this.sentences.length);
        this.emit();
        return;
      }
    } else {
      this.mediaElapsedMs = this.computeLiveMediaElapsedMs();
    }

    const { totalMs, elapsedMs } = this.computeTimeline();
    const ratio = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
    this.frameListeners.forEach((cb) => cb(ratio));

    const nowMs = this.now();
    if (nowMs - this.lastTimeEmitAtMs >= 250) {
      this.lastTimeEmitAtMs = nowMs;
      this.emitTimeOnly();
    }
  }

  private startDisplayLoop(): void {
    if (this.displayRafId !== null || this.displayFallbackInterval !== null) return;
    if (typeof requestAnimationFrame === "function") {
      const step = () => {
        this.displayRafId = null;
        if (this.destroyed || this.status !== "playing") return;
        this.onDisplayFrame();
        if (!this.destroyed && this.status === "playing") {
          this.displayRafId = requestAnimationFrame(step);
        }
      };
      this.displayRafId = requestAnimationFrame(step);
    } else {
      this.displayFallbackInterval = setInterval(() => {
        if (this.destroyed || this.status !== "playing") return;
        this.onDisplayFrame();
      }, 250);
    }
  }

  private stopDisplayLoop(): void {
    if (this.displayRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.displayRafId);
      this.displayRafId = null;
    }
    if (this.displayFallbackInterval !== null) {
      clearInterval(this.displayFallbackInterval);
      this.displayFallbackInterval = null;
    }
  }

  private clearPendingAudioStart(): void {
    if (this.pendingAudioStartCleanup) {
      this.pendingAudioStartCleanup();
      this.pendingAudioStartCleanup = null;
    }
  }

  private teardownAudio(): void {
    this.stopDisplayLoop();
    this.clearPendingAudioStart();
    if (this.audioCleanup) {
      this.audioCleanup();
      this.audioCleanup = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
      this.audioEl = null;
    }
  }

  private computeLiveMediaElapsedMs(): number {
    if (this.usingRealAudio && this.audioEl) {
      return Math.round(finiteNonNegative(this.audioEl.currentTime) * 1000);
    }
    if (this.status !== "playing") {
      return Math.round(finiteNonNegative(this.mediaElapsedMs));
    }
    const wallDelta =
      this.activeUtteranceStartMs !== null
        ? Math.max(0, this.now() - this.activeUtteranceStartMs)
        : this.gapStartMs !== null
          ? Math.max(0, this.now() - this.gapStartMs)
          : 0;
    const raw = Math.round(this.mediaSettledMs + wallDelta * this.rate);
    if (this.mediaRestartFloorMs > 0) {
      if (raw >= this.mediaRestartFloorMs) {
        this.mediaRestartFloorMs = 0;
        return raw;
      }
      return this.mediaRestartFloorMs;
    }
    return raw;
  }

  private computeBaseMediaTimeline(): {
    timed: TimedSentence[];
    mediaTotalMs: number;
    hasKnownDuration: boolean;
  } {
    if (this.usingRealAudio) {
      const realDuration =
        this.audioDurationSec && this.audioDurationSec > 0
          ? this.audioDurationSec
          : this.explicitDurationSec && this.explicitDurationSec > 0
            ? this.explicitDurationSec
            : null;
      const hasExplicitCues = this.hasExplicitSentenceCues();
      if (realDuration !== null || hasExplicitCues) {
        const timed = resolveSentenceTimings(this.sentences, realDuration);
        const lastEnd =
          realDuration !== null
            ? Math.round(realDuration * 1000)
            : (timed.at(-1)?.resolvedEndMs ?? 0);
        return {
          timed,
          mediaTotalMs: Math.max(0, lastEnd),
          hasKnownDuration: true,
        };
      }
      // External audio without metadata or explicit cues yet: wait cleanly at 0:00 / 0:00
      return {
        timed: this.sentences.map((s, index) => ({
          ...s,
          index,
          resolvedStartMs: 0,
          resolvedEndMs: 0,
        })),
        mediaTotalMs: 0,
        hasKnownDuration: false,
      };
    }

    const media = estimateTtsMediaTimeline(this.sentences, this.mediaMeasuredMsByIdx);
    return {
      timed: media.timed,
      mediaTotalMs: media.totalMs,
      hasKnownDuration: this.sentences.length > 0,
    };
  }

  private computeTimeline(): {
    timed: TimedSentence[];
    totalMs: number;
    totalDurationSec: number;
    elapsedMs: number;
  } {
    const base = this.computeBaseMediaTimeline();
    if (!base.hasKnownDuration) {
      return {
        timed: base.timed,
        totalMs: 0,
        totalDurationSec: 0,
        elapsedMs: 0,
      };
    }

    const currentMediaElapsed = this.computeLiveMediaElapsedMs();
    let mediaTotalMs = base.mediaTotalMs;

    if (!this.usingRealAudio) {
      const safeIdx = clampIndex(this.activeIndex, this.sentences.length);
      let remainingAfterActiveMediaMs = 0;
      for (let i = safeIdx + 1; i < this.sentences.length; i++) {
        remainingAfterActiveMediaMs += estimateSentenceMediaDurationMs(this.sentences[i]!.text);
      }

      mediaTotalMs =
        this.status === "finished"
          ? Math.max(0, currentMediaElapsed)
          : Math.max(base.mediaTotalMs, currentMediaElapsed + remainingAfterActiveMediaMs);
    }

    const safeRate = normalizePlaybackRate(this.rate);
    const totalMs = mediaTotalMs > 0 ? Math.max(0, Math.round(mediaTotalMs / safeRate)) : 0;
    const rawElapsedMs = currentMediaElapsed > 0 ? Math.round(currentMediaElapsed / safeRate) : 0;
    const elapsedMs = Math.min(totalMs, Math.max(0, rawElapsedMs));
    const totalDurationSec = totalMs > 0 ? Math.max(1, Math.ceil(totalMs / 1000)) : 0;

    return {
      timed: base.timed,
      totalMs,
      totalDurationSec,
      elapsedMs,
    };
  }

  getSnapshot(): SubtitlePlayerSnapshot {
    const { timed, totalMs, totalDurationSec, elapsedMs } = this.computeTimeline();
    const progressRatio = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
    return {
      status: this.status,
      activeIndex: clampIndex(this.activeIndex, this.sentences.length),
      elapsedMs,
      totalMs,
      totalDurationSec,
      progressRatio,
      timedSentences: timed,
      warning: this.warning,
      usingRealAudio: this.usingRealAudio,
      audioUnavailable: this.audioUnavailable,
    };
  }

  getStructuralSnapshot = (): SubtitlePlayerSnapshot => {
    const next = this.getSnapshot();
    const prev = this.cachedStructuralSnapshot;
    if (
      prev &&
      prev.status === next.status &&
      prev.activeIndex === next.activeIndex &&
      prev.warning === next.warning &&
      prev.usingRealAudio === next.usingRealAudio &&
      prev.audioUnavailable === next.audioUnavailable &&
      prev.totalMs === next.totalMs &&
      prev.totalDurationSec === next.totalDurationSec &&
      prev.timedSentences.length === next.timedSentences.length
    ) {
      return prev;
    }
    this.cachedStructuralSnapshot = next;
    return next;
  };

  getTimeSnapshot = (): SubtitleTimeSnapshot => {
    if (this.cachedTimeSnapshot) {
      return this.cachedTimeSnapshot;
    }
    const { totalMs, totalDurationSec, elapsedMs } = this.computeTimeline();
    const activeIndex = clampIndex(this.activeIndex, this.sentences.length);
    const progressRatio = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
    const next: SubtitleTimeSnapshot = {
      activeIndex,
      elapsedMs,
      totalMs,
      totalDurationSec,
      progressRatio,
    };
    this.cachedTimeSnapshot = next;
    return next;
  };

  getBaseMediaTotalMs(): number {
    return this.computeBaseMediaTimeline().mediaTotalMs;
  }

  getLiveMediaElapsedMs(): number {
    return this.computeLiveMediaElapsedMs();
  }

  getLiveProgressRatio(): number {
    const { totalMs, elapsedMs } = this.computeTimeline();
    return totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
  }

  subscribeFrame = (listener: (ratio: number) => void): (() => void) => {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  };

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeStructural = (listener: () => void): (() => void) => {
    this.structuralListeners.add(listener);
    return () => {
      this.structuralListeners.delete(listener);
    };
  };

  subscribeTime = (listener: () => void): (() => void) => {
    this.timeListeners.add(listener);
    return () => {
      this.timeListeners.delete(listener);
    };
  };

  private emitTimeOnly(): void {
    const { elapsedMs, totalMs } = this.computeTimeline();
    publishTelemetry({
      status: this.status,
      elapsedMs,
      totalMs,
      rate: this.rate,
      activeIndex: clampIndex(this.activeIndex, this.sentences.length),
      sentenceCount: this.sentences.length,
    });
    this.cachedTimeSnapshot = null;
    if (this.timeListeners.size > 0) {
      this.timeListeners.forEach((cb) => cb());
    }
    this.listeners.forEach((cb) => cb());
  }

  private emit(): void {
    const { elapsedMs, totalMs } = this.computeTimeline();
    this.lastTimeEmitAtMs = this.now();
    publishTelemetry({
      status: this.status,
      elapsedMs,
      totalMs,
      rate: this.rate,
      activeIndex: clampIndex(this.activeIndex, this.sentences.length),
      sentenceCount: this.sentences.length,
    });
    if (this.structuralListeners.size > 0) {
      const prevStructural = this.cachedStructuralSnapshot;
      const nextStructural = this.getStructuralSnapshot();
      if (nextStructural !== prevStructural) {
        this.structuralListeners.forEach((cb) => cb());
      }
    }
    this.cachedTimeSnapshot = null;
    if (this.timeListeners.size > 0) {
      this.timeListeners.forEach((cb) => cb());
    }
    if (this.frameListeners.size > 0) {
      const ratio = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
      this.frameListeners.forEach((cb) => cb(ratio));
    }
    this.listeners.forEach((cb) => cb());
  }

  private clearSpeechTimers(): void {
    if (this.pendingSpeakCleanup) {
      this.pendingSpeakCleanup();
      this.pendingSpeakCleanup = null;
    }
    if (this.pauseGapTimer !== null) {
      clearTimeout(this.pauseGapTimer);
      this.pauseGapTimer = null;
    }
    if (this.startWatchdogTimer !== null) {
      clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
    if (this.silentAdvanceTimer !== null) {
      clearTimeout(this.silentAdvanceTimer);
      this.silentAdvanceTimer = null;
    }
    if (this.keepAliveTimer !== null) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    if (this.speechRateDebounceTimer !== null) {
      clearTimeout(this.speechRateDebounceTimer);
      this.speechRateDebounceTimer = null;
    }
    this.pendingSpeechRateRestart = false;
    this.activeUtteranceStartMs = null;
    this.gapStartMs = null;
  }

  private cancelSpeech(): void {
    this.clearSpeechTimers();
    const synth = this.getSpeechSynthesis();
    const shouldCancel =
      this.hasPendingUtterance || Boolean(synth && (synth.speaking || synth.pending));
    this.hasPendingUtterance = false;
    if (synth && shouldCancel) {
      safeCancelSynth(synth as never);
      audioManager.reportDiagnostics({ speaking: false, lastUtteranceEvent: "canceled" });
    }
  }

  private restartSpeechAtCurrentSentence(): void {
    if (this.destroyed || this.status !== "playing" || this.usingRealAudio) return;
    const prevMediaElapsed = this.computeLiveMediaElapsedMs();
    this.runToken += 1;
    const token = this.runToken;
    this.cancelSpeech();
    this.mediaRestartFloorMs = Math.max(this.mediaSettledMs, prevMediaElapsed);
    this.mediaElapsedMs = this.mediaRestartFloorMs;
    this.emit();
    this.speakSentenceAt(this.activeIndex, token);
  }

  getRate(): number {
    return this.rate;
  }

  setRate(nextRate: number, options?: { deferSpeechRestart?: boolean }): number {
    let normalized = normalizePlaybackRate(nextRate);
    if (this.audioEl) {
      normalized = applyAudioRate(this.audioEl, normalized);
    }

    const rateChanged = this.rate !== normalized;
    this.rate = normalized;

    if (this.status === "playing" && !this.usingRealAudio && !this.destroyed) {
      if (options?.deferSpeechRestart) {
        if (rateChanged || this.pendingSpeechRateRestart) {
          this.pendingSpeechRateRestart = true;
          if (this.speechRateDebounceTimer !== null) {
            clearTimeout(this.speechRateDebounceTimer);
          }
          this.speechRateDebounceTimer = setTimeout(() => {
            this.speechRateDebounceTimer = null;
            if (!this.pendingSpeechRateRestart) return;
            this.pendingSpeechRateRestart = false;
            this.restartSpeechAtCurrentSentence();
          }, 250);
        }
        if (rateChanged) {
          this.emit();
        }
        return normalized;
      }

      if (rateChanged || this.pendingSpeechRateRestart) {
        this.pendingSpeechRateRestart = false;
        if (this.speechRateDebounceTimer !== null) {
          clearTimeout(this.speechRateDebounceTimer);
          this.speechRateDebounceTimer = null;
        }
        this.restartSpeechAtCurrentSentence();
        return normalized;
      }
    }

    if (rateChanged) {
      this.emit();
    }
    return normalized;
  }

  play(fromIndex?: number, singleSentence = false): void {
    if (this.destroyed || this.sentences.length === 0) return;

    audioManager.stop();
    this.warning = null;
    this.usingSilentFallback = false;
    this.audioUnavailable = false;
    this.singleSentenceOnly = singleSentence;

    const wasFinished = this.status === "finished";
    if (fromIndex !== undefined) {
      this.activeIndex = clampIndex(fromIndex, this.sentences.length);
      const { timed } = this.computeBaseMediaTimeline();
      const targetStartMs = timed[this.activeIndex]?.resolvedStartMs ?? 0;
      this.mediaSettledMs = targetStartMs;
      this.mediaElapsedMs = targetStartMs;
      this.mediaRestartFloorMs = 0;
      this.seekedPartialSentence = false;
    } else if (wasFinished) {
      this.activeIndex = 0;
      this.mediaMeasuredMsByIdx = {};
      this.mediaSettledMs = 0;
      this.mediaElapsedMs = 0;
      this.mediaRestartFloorMs = 0;
      this.seekedPartialSentence = false;
    } else if (this.status === "idle") {
      if (this.mediaElapsedMs > 0) {
        this.mediaSettledMs = this.mediaElapsedMs;
      } else {
        const { timed } = this.computeBaseMediaTimeline();
        const targetStartMs = timed[this.activeIndex]?.resolvedStartMs ?? 0;
        this.mediaSettledMs = targetStartMs;
        this.mediaElapsedMs = targetStartMs;
      }
      this.mediaRestartFloorMs = 0;
    } else if (this.status === "paused") {
      this.mediaSettledMs = this.mediaElapsedMs;
    }

    this.status = "playing";
    this.runToken += 1;
    const token = this.runToken;
    this.onSentenceChange?.(this.activeIndex, this.sentences.length);
    this.startDisplayLoop();
    this.emit();

    if (this.usingRealAudio && this.audioEl) {
      const el = this.audioEl;
      this.clearPendingAudioStart();
      this.rate = applyAudioRate(el, this.rate);
      const useSegmentPreRoll =
        this.mediaSettledMs > 0 && (fromIndex !== undefined || singleSentence);
      const { cleanup } = safeStartHtmlAudio({
        audio: el,
        startMs: this.mediaSettledMs,
        preRollMs: useSegmentPreRoll ? SEGMENT_PREROLL_MS : 0,
        fadeInMs: this.mediaSettledMs > 0 ? SEGMENT_FADE_IN_MS : 0,
        isActive: () => !this.destroyed && token === this.runToken && this.status === "playing",
        onPlayRejected: () => {
          if (this.destroyed || token !== this.runToken) return;
          this.teardownAudio();
          this.usingRealAudio = false;
          this.warning = "Browser voice fallback active.";
          this.startDisplayLoop();
          this.speakSentenceAt(this.activeIndex, token);
        },
      });
      this.pendingAudioStartCleanup = cleanup;
      return;
    }

    const base = this.computeBaseMediaTimeline();
    const sentenceEnd = base.timed[this.activeIndex]?.resolvedEndMs ?? this.mediaSettledMs;
    const partialRemaining = this.seekedPartialSentence
      ? Math.max(250, sentenceEnd - this.mediaSettledMs)
      : undefined;
    this.speakSentenceAt(
      this.activeIndex,
      token,
      partialRemaining !== undefined ? { partialRemainingMediaMs: partialRemaining } : undefined,
    );
  }

  playSingleSentence(index?: number): void {
    const target = index !== undefined ? index : this.activeIndex;
    this.play(target, true);
  }

  replay(): void {
    this.mediaMeasuredMsByIdx = {};
    this.mediaSettledMs = 0;
    this.mediaElapsedMs = 0;
    this.mediaRestartFloorMs = 0;
    this.seekedPartialSentence = false;
    this.play(0, false);
  }

  pause(): void {
    if (this.destroyed || this.status !== "playing") return;
    const capturedMedia = this.computeLiveMediaElapsedMs();
    this.runToken += 1;
    this.singleSentenceOnly = false;
    this.cancelSpeech();
    this.clearPendingAudioStart();
    this.stopDisplayLoop();
    if (this.audioEl) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
    }
    this.mediaSettledMs = capturedMedia;
    this.mediaElapsedMs = capturedMedia;
    this.mediaRestartFloorMs = 0;
    this.status = "paused";
    this.emit();
  }

  togglePlayPause(): void {
    if (this.status === "playing") {
      this.pause();
    } else {
      this.play();
    }
  }

  seekToMediaMs(targetMediaMs: number, options?: { resumePlayback?: boolean }): void {
    if (this.destroyed || this.sentences.length === 0) return;
    const base = this.computeBaseMediaTimeline();
    const safeTotal = base.hasKnownDuration ? Math.max(0, base.mediaTotalMs) : 0;
    const clamped = safeTotal > 0 ? Math.max(0, Math.min(safeTotal, Math.round(targetMediaMs))) : 0;

    if (safeTotal > 0 && clamped >= safeTotal) {
      this.runToken += 1;
      this.singleSentenceOnly = false;
      this.cancelSpeech();
      this.stopDisplayLoop();
      if (this.audioEl) {
        try {
          this.audioEl.pause();
          this.audioEl.currentTime = safeTotal / 1000;
        } catch {
          // ignore
        }
      }
      this.status = "finished";
      this.activeIndex = clampIndex(this.sentences.length - 1, this.sentences.length);
      this.mediaSettledMs = safeTotal;
      this.mediaElapsedMs = safeTotal;
      this.mediaRestartFloorMs = 0;
      this.seekedPartialSentence = false;
      this.onSentenceChange?.(this.activeIndex, this.sentences.length);
      this.emit();
      return;
    }

    const wasPlaying = this.status === "playing" || Boolean(options?.resumePlayback);
    const nextIdx = clampIndex(findSentenceIndexAtMs(base.timed, clamped), this.sentences.length);
    const sentenceStart = base.timed[nextIdx]?.resolvedStartMs ?? 0;

    this.runToken += 1;
    const token = this.runToken;
    this.singleSentenceOnly = false;
    this.cancelSpeech();
    this.clearPendingAudioStart();
    this.stopDisplayLoop();

    this.mediaSettledMs = clamped;
    this.mediaElapsedMs = clamped;
    this.mediaRestartFloorMs = 0;
    this.seekedPartialSentence = clamped > sentenceStart + 50;

    const idxChanged = nextIdx !== this.activeIndex;
    this.activeIndex = nextIdx;
    if (idxChanged) {
      this.onSentenceChange?.(nextIdx, this.sentences.length);
    }

    if (this.usingRealAudio && this.audioEl) {
      const el = this.audioEl;
      if (wasPlaying) {
        this.status = "playing";
        this.rate = applyAudioRate(el, this.rate);
        this.startDisplayLoop();
        this.emit();
        const { cleanup } = safeStartHtmlAudio({
          audio: el,
          startMs: clamped,
          preRollMs: 0,
          fadeInMs: clamped > 0 ? SEGMENT_FADE_IN_MS : 0,
          isActive: () => !this.destroyed && token === this.runToken && this.status === "playing",
          onPlayRejected: () => {
            if (this.destroyed || token !== this.runToken) return;
            this.teardownAudio();
            this.usingRealAudio = false;
            this.warning = "Browser voice fallback active.";
            this.startDisplayLoop();
            const sentenceEnd = base.timed[nextIdx]?.resolvedEndMs ?? clamped;
            this.speakSentenceAt(nextIdx, token, {
              partialRemainingMediaMs: Math.max(250, sentenceEnd - clamped),
            });
          },
        });
        this.pendingAudioStartCleanup = cleanup;
      } else {
        try {
          el.currentTime = clamped / 1000;
        } catch {
          // ignore
        }
        if (this.status === "finished" || (this.status === "idle" && clamped > 0)) {
          this.status = "paused";
        }
        this.emit();
      }
      return;
    }

    if (wasPlaying) {
      this.status = "playing";
      this.startDisplayLoop();
      this.emit();
      const sentenceEnd = base.timed[nextIdx]?.resolvedEndMs ?? clamped;
      this.speakSentenceAt(
        nextIdx,
        token,
        this.seekedPartialSentence
          ? { partialRemainingMediaMs: Math.max(250, sentenceEnd - clamped) }
          : undefined,
      );
    } else {
      if (this.status === "finished" || (this.status === "idle" && clamped > 0)) {
        this.status = "paused";
      }
      this.emit();
    }
  }

  seekByMediaMs(deltaMs: number, options?: { resumePlayback?: boolean }): void {
    if (this.destroyed || this.sentences.length === 0) return;
    const curMediaMs = this.computeLiveMediaElapsedMs();
    this.seekToMediaMs(curMediaMs + deltaMs, options);
  }

  jumpToSentence(index: number): void {
    if (this.destroyed || this.sentences.length === 0) return;
    const nextIdx = clampIndex(index, this.sentences.length);
    const wasPlaying = this.status === "playing";
    this.runToken += 1;
    this.singleSentenceOnly = false;
    this.cancelSpeech();
    this.stopDisplayLoop();

    this.activeIndex = nextIdx;
    const { timed } = this.computeBaseMediaTimeline();
    const startMs = timed[nextIdx]?.resolvedStartMs ?? 0;
    this.mediaSettledMs = startMs;
    this.mediaElapsedMs = startMs;
    this.mediaRestartFloorMs = 0;
    this.seekedPartialSentence = false;
    this.onSentenceChange?.(nextIdx, this.sentences.length);

    if (wasPlaying) {
      this.play(nextIdx);
      return;
    }

    if (this.usingRealAudio && this.audioEl) {
      this.audioEl.currentTime = startMs / 1000;
    }
    if (this.status === "finished") {
      this.status = "paused";
    }
    this.emit();
  }

  private activateSilentFallback(reason: string, idx: number, token: number): void {
    if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
    logPerfEvent("subtitle:fallback", `${reason} @ sentence ${idx + 1}`);
    const firstActivation = !this.audioUnavailable;
    this.usingSilentFallback = true;
    this.audioUnavailable = true;
    this.warning = "Audio unavailable — following silent timer.";
    audioManager.reportDiagnostics({
      speaking: false,
      lastUtteranceEvent: "silent-fallback",
      lastUtteranceError: reason,
    });
    if (firstActivation) {
      this.onAudioUnavailable?.(reason);
    }
    this.emit();
    this.runSilentSentence(idx, token);
  }

  private runSilentSentence(idx: number, token: number, customMediaDurMs?: number): void {
    if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
    const sentence = this.sentences[idx];
    if (!sentence) {
      this.mediaElapsedMs = Math.round(this.mediaSettledMs);
      this.mediaRestartFloorMs = 0;
      this.status = "finished";
      this.stopDisplayLoop();
      this.emit();
      return;
    }

    this.clearSpeechTimers();
    this.activeUtteranceStartMs = this.now();

    const defaultDur = this.singleSentenceOnly
      ? estimateSentenceMediaSpeechMs(sentence.text)
      : estimateSentenceMediaDurationMs(sentence.text);
    const mediaDur =
      typeof customMediaDurMs === "number" && customMediaDurMs > 0
        ? Math.min(defaultDur, customMediaDurMs)
        : defaultDur;
    const wasPartial = this.seekedPartialSentence;
    const wallDurationMs = Math.max(200, Math.round(mediaDur / this.rate));

    this.silentAdvanceTimer = setTimeout(() => {
      if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
      const startMs = this.activeUtteranceStartMs;
      const wallElapsed = startMs !== null ? Math.max(0, this.now() - startMs) : wallDurationMs;
      const mediaDelta = wallElapsed * this.rate;
      this.clearSpeechTimers();
      this.mediaSettledMs += mediaDelta;
      this.mediaRestartFloorMs = 0;
      this.mediaElapsedMs = Math.round(this.mediaSettledMs);
      if (!wasPartial) {
        this.mediaMeasuredMsByIdx[idx] = Math.max(
          MIN_SENTENCE_SPEECH_MS_AT_1X,
          Math.round(mediaDelta),
        );
      }
      this.seekedPartialSentence = false;

      if (this.singleSentenceOnly) {
        this.singleSentenceOnly = false;
        this.status = "paused";
        this.stopDisplayLoop();
        this.emit();
        return;
      }

      if (idx >= this.sentences.length - 1) {
        this.status = "finished";
        this.activeIndex = clampIndex(this.sentences.length - 1, this.sentences.length);
        this.stopDisplayLoop();
        this.emit();
        return;
      }

      const nextIdx = clampIndex(idx + 1, this.sentences.length);
      this.activeIndex = nextIdx;
      this.onSentenceChange?.(nextIdx, this.sentences.length);
      this.emit();
      this.runSilentSentence(nextIdx, token);
    }, wallDurationMs);
  }

  private speakSentenceAt(
    idx: number,
    token: number,
    options?: { partialRemainingMediaMs?: number },
  ): void {
    if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
    if (this.usingSilentFallback) {
      this.runSilentSentence(idx, token, options?.partialRemainingMediaMs);
      return;
    }
    const sentence = this.sentences[idx];
    if (!sentence) {
      this.mediaElapsedMs = Math.round(this.mediaSettledMs);
      this.mediaRestartFloorMs = 0;
      this.status = "finished";
      this.stopDisplayLoop();
      this.emit();
      return;
    }

    if (this.hasPendingUtterance) {
      this.cancelSpeech();
    } else {
      this.clearSpeechTimers();
    }

    const synth = this.getSpeechSynthesis();
    if (!synth) {
      this.activateSilentFallback("SpeechSynthesis unavailable", idx, token);
      return;
    }

    let utterance: SubtitleUtteranceLike;
    try {
      utterance = this.createUtterance(sentence.text);
    } catch {
      this.activateSilentFallback("SpeechSynthesisUtterance unavailable", idx, token);
      return;
    }
    const preferredVoice = audioManager.getPreferredVoice();
    if (preferredVoice) {
      try {
        utterance.voice = preferredVoice;
      } catch {
        // ignore mocked utterances without writable voice
      }
      utterance.lang = preferredVoice.lang || "en-US";
    } else {
      utterance.lang = "en-US";
    }
    utterance.rate = this.rate;

    // Watchdog in case Chrome silently drops onstart (e.g. 0 OS voices or autoplay block)
    const armStartWatchdog = () => {
      if (this.startWatchdogTimer !== null) {
        clearTimeout(this.startWatchdogTimer);
      }
      this.startWatchdogTimer = setTimeout(() => {
        if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
        if (this.activeUtteranceStartMs !== null) return;
        logPerfEvent("subtitle:watchdog", `onstart timeout @ sentence ${idx + 1}`, 850);
        this.hasPendingUtterance = false;
        safeCancelSynth(synth as never);
        this.activateSilentFallback("onstart timeout", idx, token);
      }, 850);
    };

    utterance.onstart = () => {
      if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
      if (this.startWatchdogTimer !== null) {
        clearTimeout(this.startWatchdogTimer);
        this.startWatchdogTimer = null;
      }
      markAudioSoundActivity();
      audioManager.reportDiagnostics({
        speaking: true,
        lastUtteranceEvent: "onstart",
        lastUtteranceError: null,
      });
      this.activeUtteranceStartMs = this.now();

      if (this.keepAliveTimer === null && synth.pause && synth.resume) {
        this.keepAliveTimer = setInterval(() => {
          if (this.destroyed || token !== this.runToken) return;
          try {
            if (synth.speaking && !synth.paused) {
              synth.pause?.();
              synth.resume?.();
            }
          } catch {
            // ignore
          }
        }, 10_000);
      }
    };

    const finishSentence = (wasError: boolean, errorCode?: string) => {
      if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
      const utteranceStart = this.activeUtteranceStartMs;
      this.hasPendingUtterance = false;
      this.clearSpeechTimers();

      if (wasError) {
        const capturedMedia = this.computeLiveMediaElapsedMs();
        this.mediaElapsedMs = capturedMedia;
        this.mediaSettledMs = capturedMedia;
        this.mediaRestartFloorMs = 0;
        this.activateSilentFallback(errorCode ?? "synthesis-error", idx, token);
        return;
      }

      const wasPartial = this.seekedPartialSentence;
      this.seekedPartialSentence = false;
      const spokenWallMs = utteranceStart !== null ? Math.max(0, this.now() - utteranceStart) : 0;
      const spokenMediaMs = spokenWallMs * this.rate;
      if (wasPartial) {
        const baseEnd =
          this.computeBaseMediaTimeline().timed[idx]?.resolvedEndMs ?? this.mediaSettledMs;
        this.mediaSettledMs = Math.max(this.mediaSettledMs, baseEnd);
      } else {
        this.mediaSettledMs += spokenMediaMs;
      }
      this.mediaRestartFloorMs = 0;
      this.mediaElapsedMs = Math.round(this.mediaSettledMs);

      if (this.singleSentenceOnly) {
        if (!wasPartial && utteranceStart !== null) {
          this.mediaMeasuredMsByIdx[idx] = Math.max(
            MIN_SENTENCE_SPEECH_MS_AT_1X,
            Math.round(spokenMediaMs),
          );
        }
        this.singleSentenceOnly = false;
        this.status = "paused";
        this.stopDisplayLoop();
        this.emit();
        return;
      }

      if (idx >= this.sentences.length - 1) {
        if (!wasPartial && utteranceStart !== null) {
          this.mediaMeasuredMsByIdx[idx] = Math.max(
            MIN_SENTENCE_SPEECH_MS_AT_1X,
            Math.round(spokenMediaMs),
          );
        }
        this.status = "finished";
        this.activeIndex = clampIndex(this.sentences.length - 1, this.sentences.length);
        this.stopDisplayLoop();
        this.emit();
        return;
      }

      this.gapStartMs = this.now();
      this.pauseGapTimer = setTimeout(() => {
        if (this.destroyed || token !== this.runToken || this.status !== "playing") return;
        const actualGapWallMs =
          this.gapStartMs !== null
            ? Math.max(0, this.now() - this.gapStartMs)
            : PAUSE_BETWEEN_SENTENCES_MS;
        const gapMediaMs = actualGapWallMs * this.rate;
        this.gapStartMs = null;
        if (!wasPartial && utteranceStart !== null) {
          this.mediaMeasuredMsByIdx[idx] = Math.max(
            MIN_SENTENCE_SPEECH_MS_AT_1X,
            Math.round(spokenMediaMs + gapMediaMs),
          );
        }
        if (!wasPartial) {
          this.mediaSettledMs += gapMediaMs;
        }
        this.mediaElapsedMs = Math.round(this.mediaSettledMs);

        const nextIdx = clampIndex(idx + 1, this.sentences.length);
        this.activeIndex = nextIdx;
        this.onSentenceChange?.(nextIdx, this.sentences.length);
        this.emit();
        this.speakSentenceAt(nextIdx, token);
      }, PAUSE_BETWEEN_SENTENCES_MS);
    };

    utterance.onend = () => {
      if (this.destroyed || token !== this.runToken) return;
      markAudioSoundActivity();
      audioManager.reportDiagnostics({ speaking: false, lastUtteranceEvent: "onend" });
      finishSentence(false);
    };
    utterance.onerror = (evt) => {
      if (this.destroyed || token !== this.runToken) return;
      const code = evt?.error ?? "unknown";
      if (code === "canceled" || code === "interrupted") {
        this.hasPendingUtterance = false;
        audioManager.reportDiagnostics({ speaking: false, lastUtteranceEvent: code });
        return;
      }
      audioManager.reportDiagnostics({
        speaking: false,
        lastUtteranceEvent: "onerror",
        lastUtteranceError: code,
      });
      finishSentence(true, code);
    };

    this.hasPendingUtterance = true;
    this.pendingSpeakCleanup = scheduleSafeSpeak({
      synth: synth as never,
      utterance,
      isActive: () => !this.destroyed && token === this.runToken && this.status === "playing",
      onBeforeSpeak: () => {
        armStartWatchdog();
        audioManager.reportDiagnostics({
          speaking: Boolean(synth.speaking),
          lastUtteranceEvent: "speak-called",
          lastUtteranceError: null,
        });
      },
      onError: () => {
        finishSentence(true, "speak-threw");
      },
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.runToken += 1;
    this.stopDisplayLoop();
    this.cancelSpeech();
    this.teardownAudio();
    this.listeners.clear();
    this.structuralListeners.clear();
    this.timeListeners.clear();
    this.frameListeners.clear();
    publishTelemetry(null);
  }
}

export function useSubtitleElapsed(controller: SubtitlePlayerController): SubtitleTimeSnapshot {
  return useSyncExternalStore(
    controller.subscribeTime,
    controller.getTimeSnapshot,
    controller.getTimeSnapshot,
  );
}

export function useSubtitlePlayer(options: {
  sentences: readonly StorySentence[];
  audioUrl: string | null;
  explicitDurationSec?: number | null;
  rate: number;
  initialIndex?: number;
  initialMediaMs?: number;
  paused?: boolean;
  trackElapsed?: boolean;
  onSentenceChange?: (index: number, total: number) => void;
  onAudioUnavailable?: (reason: string) => void;
}) {
  const trackElapsed = options.trackElapsed ?? true;
  const initialRateRef = useRef(options.rate);
  const initialIndexRef = useRef(options.initialIndex ?? 0);
  const initialMediaMsRef = useRef(options.initialMediaMs ?? 0);
  const onSentenceChangeRef = useRef(options.onSentenceChange);
  onSentenceChangeRef.current = options.onSentenceChange;
  const onAudioUnavailableRef = useRef(options.onAudioUnavailable);
  onAudioUnavailableRef.current = options.onAudioUnavailable;

  const controller = useMemo(
    () =>
      new SubtitlePlayerController({
        sentences: options.sentences,
        audioUrl: options.audioUrl,
        explicitDurationSec: options.explicitDurationSec ?? null,
        rate: initialRateRef.current,
        initialIndex: initialIndexRef.current,
        initialMediaMs: initialMediaMsRef.current,
        onSentenceChange: (idx, total) => onSentenceChangeRef.current?.(idx, total),
        onAudioUnavailable: (reason) => onAudioUnavailableRef.current?.(reason),
      }),
    [options.sentences, options.audioUrl, options.explicitDurationSec],
  );

  const [snapshot, setSnapshot] = useState<SubtitlePlayerSnapshot>(() =>
    trackElapsed ? controller.getSnapshot() : controller.getStructuralSnapshot(),
  );

  useEffect(() => {
    controller.revive();
    setSnapshot(trackElapsed ? controller.getSnapshot() : controller.getStructuralSnapshot());
    const unsub = trackElapsed
      ? controller.subscribe(() => {
          setSnapshot(controller.getSnapshot());
        })
      : controller.subscribeStructural(() => {
          setSnapshot(controller.getStructuralSnapshot());
        });
    return () => {
      unsub();
      controller.destroy();
    };
  }, [controller, trackElapsed]);

  useEffect(() => {
    controller.setRate(options.rate);
  }, [controller, options.rate]);

  useEffect(() => {
    if (options.paused && controller.getSnapshot().status === "playing") {
      controller.pause();
    }
  }, [controller, options.paused]);

  const actions = useMemo(
    () => ({
      play: (fromIndex?: number) => controller.play(fromIndex, false),
      playSingleSentence: (index?: number) => controller.playSingleSentence(index),
      pause: () => controller.pause(),
      replay: () => controller.replay(),
      togglePlayPause: () => controller.togglePlayPause(),
      jumpToSentence: (idx: number) => controller.jumpToSentence(idx),
      seekToMediaMs: (targetMediaMs: number, opts?: { resumePlayback?: boolean }) =>
        controller.seekToMediaMs(targetMediaMs, opts),
      seekByMediaMs: (deltaMs: number, opts?: { resumePlayback?: boolean }) =>
        controller.seekByMediaMs(deltaMs, opts),
      setRate: (nextRate: number, opts?: { deferSpeechRestart?: boolean }) =>
        controller.setRate(nextRate, opts),
    }),
    [controller],
  );

  return {
    ...snapshot,
    ...actions,
    controller,
  };
}
