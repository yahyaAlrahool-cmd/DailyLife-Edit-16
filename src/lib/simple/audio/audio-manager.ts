import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import {
  acquireSessionTimerMediaHold,
  notifySessionTimerActivity,
} from "@/lib/simple/session-timer";
import {
  markAudioSoundActivity,
  safeCancelSynth,
  safeStartHtmlAudio,
  scheduleSafeSpeak,
} from "@/lib/simple/audio/safe-start";

export interface AudioTimedSentence {
  text: string;
  startMs?: number;
  endMs?: number;
}

export interface SpeechVoiceLike {
  name?: string;
  lang: string;
  default?: boolean;
}

export interface AudioDiagnosticsSnapshot {
  voicesCount: number;
  selectedVoice: string | null;
  speaking: boolean;
  lastUtteranceEvent: string;
  lastUtteranceError: string | null;
}

export interface PlayTrackOptions {
  rawUrl: string | null | undefined;
  fallbackText?: string;
  sentences?: readonly AudioTimedSentence[];
  startIndex?: number;
  singleSentenceOnly?: boolean;
  rate?: number;
  startMs?: number;
  endMs?: number;
  onTimeMs?: (ms: number) => void;
  onSentenceChange?: (index: number) => void;
  onEnded?: () => void;
  onFallbackTts?: () => void;
  onWarning?: (message: string) => void;
}

export function splitSentencesForTts(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const parts = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [normalized];
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function selectPreferredEnglishVoice<T extends SpeechVoiceLike>(
  voices: readonly T[],
): T | null {
  if (voices.length === 0) return null;
  const normalized = voices.map((v) => ({ voice: v, lang: v.lang.toLowerCase() }));

  const exactUs =
    normalized.find((item) => item.lang === "en-us" && item.voice.default) ??
    normalized.find((item) => item.lang === "en-us");
  if (exactUs) return exactUs.voice;

  const exactGb =
    normalized.find((item) => item.lang === "en-gb" && item.voice.default) ??
    normalized.find((item) => item.lang === "en-gb");
  if (exactGb) return exactGb.voice;

  const anyEn = normalized.find((item) => item.lang.startsWith("en"));
  return anyEn ? anyEn.voice : null;
}

const MAX_POOL_SIZE = 3;
const CHROME_TTS_KEEPALIVE_MS = 10_000;
const TTS_STALL_TIMEOUT_MS = 22_000;
const ERROR_ADVANCE_DELAY_MS = 1_000;

/**
 * Unified singleton controlling all HTMLAudioElement playback and browser
 * speechSynthesis TTS in Simple Mode. Guarantees strictly one audio source
 * plays at a time and cleans up all timers on stop/pause/navigation/unmount.
 */
class SimpleAudioManager {
  private pool: HTMLAudioElement[] = [];
  private activeEl: HTMLAudioElement | null = null;
  private preloadedUrls = new Set<string>();
  private playbackToken = 0;

  private timeIntervalId: ReturnType<typeof setInterval> | null = null;
  private keepAliveIntervalId: ReturnType<typeof setInterval> | null = null;
  private stallTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private skipTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private pendingSpeakCleanup: (() => void) | null = null;
  private pendingAudioStartCleanup: (() => void) | null = null;

  private voicesListenerAttached = false;
  private cachedVoice: SpeechSynthesisVoice | null = null;
  private hasPendingSpeech = false;
  private timerHoldRelease: (() => void) | null = null;
  private diagListeners = new Set<(snap: AudioDiagnosticsSnapshot) => void>();
  private diagnostics: AudioDiagnosticsSnapshot = {
    voicesCount: 0,
    selectedVoice: null,
    speaking: false,
    lastUtteranceEvent: "idle",
    lastUtteranceError: null,
  };

  private onVoicesChanged = (): void => {
    this.syncVoicesSnapshot();
  };

  private syncVoicesSnapshot(): SpeechSynthesisVoice | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const synth = window.speechSynthesis;
    try {
      const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
      const count = voices ? voices.length : 0;
      const picked = count > 0 ? selectPreferredEnglishVoice(voices) : null;
      if (picked) {
        this.cachedVoice = picked;
      }
      if (!this.voicesListenerAttached && "onvoiceschanged" in synth) {
        this.voicesListenerAttached = true;
        synth.addEventListener?.("voiceschanged", this.onVoicesChanged);
      }
      this.reportDiagnostics({
        voicesCount: count,
        selectedVoice: this.cachedVoice
          ? `${this.cachedVoice.name || "voice"} (${this.cachedVoice.lang})`
          : null,
        speaking: Boolean(synth.speaking),
      });
    } catch {
      // ignore
    }
    return this.cachedVoice;
  }

  getPreferredVoice(): SpeechSynthesisVoice | null {
    return this.syncVoicesSnapshot();
  }

  getDiagnosticsSnapshot(): AudioDiagnosticsSnapshot {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const synth = window.speechSynthesis;
      const speaking = Boolean(synth.speaking);
      if (speaking !== this.diagnostics.speaking || !this.voicesListenerAttached) {
        this.syncVoicesSnapshot();
      }
    }
    return this.diagnostics;
  }

  subscribeDiagnostics(listener: (snap: AudioDiagnosticsSnapshot) => void): () => void {
    this.diagListeners.add(listener);
    listener(this.getDiagnosticsSnapshot());
    return () => {
      this.diagListeners.delete(listener);
    };
  }

  reportDiagnostics(patch: Partial<AudioDiagnosticsSnapshot>): void {
    const next: AudioDiagnosticsSnapshot = {
      ...this.diagnostics,
      ...patch,
    };
    if (
      next.voicesCount === this.diagnostics.voicesCount &&
      next.selectedVoice === this.diagnostics.selectedVoice &&
      next.speaking === this.diagnostics.speaking &&
      next.lastUtteranceEvent === this.diagnostics.lastUtteranceEvent &&
      next.lastUtteranceError === this.diagnostics.lastUtteranceError
    ) {
      return;
    }
    this.diagnostics = next;
    this.diagListeners.forEach((cb) => cb(this.diagnostics));
  }

  private beginTimerMediaHold(): void {
    if (!this.timerHoldRelease) {
      this.timerHoldRelease = acquireSessionTimerMediaHold();
    } else {
      notifySessionTimerActivity();
    }
  }

  private endTimerMediaHold(): void {
    if (this.timerHoldRelease) {
      const release = this.timerHoldRelease;
      this.timerHoldRelease = null;
      release();
    }
  }

  private clearTimers(): void {
    this.endTimerMediaHold();
    if (this.pendingSpeakCleanup) {
      this.pendingSpeakCleanup();
      this.pendingSpeakCleanup = null;
    }
    if (this.pendingAudioStartCleanup) {
      this.pendingAudioStartCleanup();
      this.pendingAudioStartCleanup = null;
    }
    if (this.timeIntervalId !== null) {
      clearInterval(this.timeIntervalId);
      this.timeIntervalId = null;
    }
    if (this.keepAliveIntervalId !== null) {
      clearInterval(this.keepAliveIntervalId);
      this.keepAliveIntervalId = null;
    }
    if (this.stallTimeoutId !== null) {
      clearTimeout(this.stallTimeoutId);
      this.stallTimeoutId = null;
    }
    if (this.skipTimeoutId !== null) {
      clearTimeout(this.skipTimeoutId);
      this.skipTimeoutId = null;
    }
  }

  private refreshPreferredVoice(): SpeechSynthesisVoice | null {
    return this.syncVoicesSnapshot();
  }

  private acquireAudioElement(): HTMLAudioElement | null {
    if (typeof window === "undefined" || typeof Audio === "undefined") return null;
    if (this.pool.length < MAX_POOL_SIZE) {
      const el = new Audio();
      el.preload = "auto";
      this.pool.push(el);
      return el;
    }
    const idle = this.pool.find((a) => a !== this.activeEl) ?? this.pool[0]!;
    try {
      idle.pause();
    } catch {
      // ignore
    }
    return idle;
  }

  preload(rawUrl: string | null | undefined): void {
    const url = resolveMediaUrl(rawUrl);
    if (!url || this.preloadedUrls.has(url)) return;
    if (typeof window === "undefined" || typeof Audio === "undefined") return;
    this.preloadedUrls.add(url);
    const el = this.pool.find((a) => a !== this.activeEl && a.paused) ?? this.acquireAudioElement();
    if (!el) return;
    el.src = url;
    try {
      el.load();
    } catch {
      // ignore in mocked environments
    }
  }

  stop(): void {
    this.playbackToken += 1;
    this.clearTimers();

    if (this.activeEl) {
      try {
        this.activeEl.pause();
      } catch {
        // ignore
      }
      this.activeEl.onended = null;
      this.activeEl.ontimeupdate = null;
      this.activeEl.onerror = null;
      this.activeEl = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const synth = window.speechSynthesis;
        const shouldCancel = this.hasPendingSpeech || Boolean(synth.speaking || synth.pending);
        this.hasPendingSpeech = false;
        if (shouldCancel) {
          safeCancelSynth(synth);
          this.reportDiagnostics({ speaking: false, lastUtteranceEvent: "canceled" });
        } else {
          this.reportDiagnostics({ speaking: false });
        }
      } catch {
        this.hasPendingSpeech = false;
      }
    } else {
      this.hasPendingSpeech = false;
    }
  }

  speakText(
    text: string,
    rateOrOptions:
      | number
      | {
          rate?: number;
          onEnded?: () => void;
          onWarning?: (msg: string) => void;
        } = 1,
    onEndedArg?: () => void,
  ): void {
    const rate = typeof rateOrOptions === "number" ? rateOrOptions : (rateOrOptions.rate ?? 1);
    const onEnded = typeof rateOrOptions === "number" ? onEndedArg : rateOrOptions.onEnded;
    const onWarning = typeof rateOrOptions === "number" ? undefined : rateOrOptions.onWarning;

    const sentences = splitSentencesForTts(text).map((s) => ({ text: s }));
    if (sentences.length === 0) {
      this.stop();
      onEnded?.();
      return;
    }

    this.speakSentences(sentences, {
      rate,
      startIndex: 0,
      ...(onEnded ? { onEnded } : {}),
      ...(onWarning ? { onWarning } : {}),
    });
  }

  speakSentences(
    sentences: readonly AudioTimedSentence[],
    options: {
      rate?: number;
      startIndex?: number;
      onSentenceChange?: (index: number) => void;
      onTimeMs?: (ms: number) => void;
      onEnded?: () => void;
      onWarning?: (msg: string) => void;
    } = {},
  ): void {
    this.stop();
    const token = this.playbackToken;
    const rate = options.rate ?? 1;
    const startIdx = Math.max(0, Math.min(sentences.length - 1, options.startIndex ?? 0));

    if (
      sentences.length === 0 ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      if (sentences.length > 0) {
        this.reportDiagnostics({
          speaking: false,
          lastUtteranceEvent: "no-speech-api",
          lastUtteranceError: "SpeechSynthesis API unavailable",
        });
        options.onWarning?.("Audio unavailable");
      }
      options.onEnded?.();
      return;
    }

    const synth = window.speechSynthesis;
    const preferredVoice = this.refreshPreferredVoice();

    // Chrome bug workaround: long utterances stall after ~15s without periodic pause/resume
    this.keepAliveIntervalId = setInterval(() => {
      if (this.playbackToken !== token) return;
      try {
        if (synth.speaking && !synth.paused) {
          synth.pause();
          synth.resume();
        }
      } catch {
        // ignore
      }
    }, CHROME_TTS_KEEPALIVE_MS);

    const speakIndex = (idx: number) => {
      if (this.playbackToken !== token) return;
      if (idx >= sentences.length) {
        this.clearTimers();
        options.onEnded?.();
        return;
      }

      const item = sentences[idx]!;
      options.onSentenceChange?.(idx);

      const baseStartMs = item.startMs ?? idx * 3200;
      const wordsCount = Math.max(1, item.text.split(/\s+/).length);
      const estimatedMs =
        item.endMs !== undefined && item.startMs !== undefined && item.endMs > item.startMs
          ? item.endMs - item.startMs
          : Math.max(1200, Math.round((wordsCount / (2.4 * rate)) * 1000));

      if (this.timeIntervalId !== null) {
        clearInterval(this.timeIntervalId);
        this.timeIntervalId = null;
      }
      if (this.stallTimeoutId !== null) {
        clearTimeout(this.stallTimeoutId);
        this.stallTimeoutId = null;
      }

      const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      this.beginTimerMediaHold();
      options.onTimeMs?.(baseStartMs);
      this.timeIntervalId = setInterval(() => {
        if (this.playbackToken !== token) return;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        const localElapsed = Math.min(estimatedMs, Math.max(0, now - startedAt));
        notifySessionTimerActivity();
        options.onTimeMs?.(Math.round(baseStartMs + localElapsed));
      }, 120);

      let settled = false;
      const advanceNext = () => {
        if (settled || this.playbackToken !== token) return;
        settled = true;
        if (this.stallTimeoutId !== null) {
          clearTimeout(this.stallTimeoutId);
          this.stallTimeoutId = null;
        }
        if (this.timeIntervalId !== null) {
          clearInterval(this.timeIntervalId);
          this.timeIntervalId = null;
        }
        options.onTimeMs?.(Math.round(baseStartMs + estimatedMs));
        speakIndex(idx + 1);
      };

      const failAndSkip = (reasonMsg: string) => {
        if (settled || this.playbackToken !== token) return;
        settled = true;
        if (this.stallTimeoutId !== null) {
          clearTimeout(this.stallTimeoutId);
          this.stallTimeoutId = null;
        }
        if (this.timeIntervalId !== null) {
          clearInterval(this.timeIntervalId);
          this.timeIntervalId = null;
        }
        options.onWarning?.(reasonMsg);
        this.skipTimeoutId = setTimeout(() => {
          this.skipTimeoutId = null;
          if (this.playbackToken === token) {
            speakIndex(idx + 1);
          }
        }, ERROR_ADVANCE_DELAY_MS);
      };

      // Safety watchdog in case Chrome drops onend silently
      const armStallWatchdog = () => {
        if (this.stallTimeoutId !== null) {
          clearTimeout(this.stallTimeoutId);
        }
        this.stallTimeoutId = setTimeout(
          () => {
            if (settled || this.playbackToken !== token) return;
            safeCancelSynth(synth);
            failAndSkip("Audio stalled briefly — moving to next sentence.");
          },
          Math.max(TTS_STALL_TIMEOUT_MS, estimatedMs + 8000),
        );
      };

      try {
        const u = new SpeechSynthesisUtterance(item.text);
        u.lang = preferredVoice?.lang ?? "en-US";
        if (preferredVoice) {
          u.voice = preferredVoice;
        }
        u.rate = rate;
        u.onstart = () => {
          if (this.playbackToken !== token) return;
          markAudioSoundActivity();
          this.reportDiagnostics({
            speaking: true,
            lastUtteranceEvent: "onstart",
            lastUtteranceError: null,
          });
        };
        u.onend = () => {
          if (this.playbackToken !== token) return;
          markAudioSoundActivity();
          this.hasPendingSpeech = false;
          this.reportDiagnostics({ speaking: false, lastUtteranceEvent: "onend" });
          advanceNext();
        };
        u.onerror = (evt) => {
          if (this.playbackToken !== token) return;
          const code = (evt as { error?: string } | undefined)?.error ?? "unknown";
          this.hasPendingSpeech = false;
          if (code === "canceled" || code === "interrupted") {
            this.reportDiagnostics({ speaking: false, lastUtteranceEvent: code });
            return;
          }
          this.reportDiagnostics({
            speaking: false,
            lastUtteranceEvent: "onerror",
            lastUtteranceError: code,
          });
          failAndSkip(`Audio unavailable (${code})`);
        };
        this.hasPendingSpeech = true;
        if (this.pendingSpeakCleanup) {
          this.pendingSpeakCleanup();
          this.pendingSpeakCleanup = null;
        }
        this.pendingSpeakCleanup = scheduleSafeSpeak({
          synth,
          utterance: u,
          isActive: () => this.playbackToken === token && !settled,
          onBeforeSpeak: () => {
            armStallWatchdog();
            this.reportDiagnostics({
              speaking: Boolean(synth.speaking),
              lastUtteranceEvent: "speak-called",
              lastUtteranceError: null,
            });
          },
          onError: () => {
            this.hasPendingSpeech = false;
            this.reportDiagnostics({
              speaking: false,
              lastUtteranceEvent: "speak-threw",
              lastUtteranceError: "exception",
            });
            failAndSkip("Audio unavailable");
          },
        });
      } catch {
        this.hasPendingSpeech = false;
        this.reportDiagnostics({
          speaking: false,
          lastUtteranceEvent: "speak-threw",
          lastUtteranceError: "exception",
        });
        failAndSkip("Audio unavailable");
      }
    };

    speakIndex(startIdx);
  }

  async playTrack(input: PlayTrackOptions): Promise<void> {
    this.stop();
    const token = this.playbackToken;
    const rate = input.rate ?? 1;
    const url = resolveMediaUrl(input.rawUrl);
    const el = url ? this.acquireAudioElement() : null;

    if (url && el) {
      try {
        el.src = url;
        el.playbackRate = rate;

        let lastSentIdx = -1;
        el.ontimeupdate = () => {
          if (this.playbackToken !== token) return;
          notifySessionTimerActivity();
          const ms = Math.round(el.currentTime * 1000);
          input.onTimeMs?.(ms);

          if (input.sentences && input.sentences.length > 0 && input.onSentenceChange) {
            const foundIdx = input.sentences.findIndex((s, i) => {
              const sStart = s.startMs ?? i * 3000;
              const sEnd = s.endMs ?? (i + 1) * 3000;
              return ms >= sStart && ms < sEnd;
            });
            const resolvedIdx = foundIdx >= 0 ? foundIdx : lastSentIdx;
            if (resolvedIdx >= 0 && resolvedIdx !== lastSentIdx) {
              lastSentIdx = resolvedIdx;
              input.onSentenceChange(resolvedIdx);
            }
          }

          if (input.endMs !== undefined && ms >= input.endMs) {
            this.pendingAudioStartCleanup?.();
            this.pendingAudioStartCleanup = null;
            try {
              el.pause();
            } catch {
              // ignore
            }
            el.ontimeupdate = null;
            el.onended = null;
            el.onerror = null;
            this.activeEl = null;
            this.endTimerMediaHold();
            markAudioSoundActivity();
            input.onEnded?.();
          }
        };

        el.onended = () => {
          if (this.playbackToken !== token) return;
          this.pendingAudioStartCleanup?.();
          this.pendingAudioStartCleanup = null;
          this.activeEl = null;
          this.endTimerMediaHold();
          markAudioSoundActivity();
          input.onEnded?.();
        };

        el.onerror = () => {
          if (this.playbackToken !== token) return;
          this.pendingAudioStartCleanup?.();
          this.pendingAudioStartCleanup = null;
          this.activeEl = null;
          this.endTimerMediaHold();
          input.onWarning?.("Audio file could not be played — switching to voice reader.");
          this.fallbackToTts(input);
        };

        this.activeEl = el;
        this.beginTimerMediaHold();
        const { cleanup } = safeStartHtmlAudio({
          audio: el,
          startMs: input.startMs,
          isActive: () => this.playbackToken === token && this.activeEl === el,
          onPlayRejected: () => {
            if (this.playbackToken !== token) return;
            this.pendingAudioStartCleanup = null;
            this.activeEl = null;
            this.endTimerMediaHold();
            this.fallbackToTts(input);
          },
        });
        this.pendingAudioStartCleanup = cleanup;
        return;
      } catch {
        this.pendingAudioStartCleanup?.();
        this.pendingAudioStartCleanup = null;
        this.activeEl = null;
        this.endTimerMediaHold();
        if (this.playbackToken !== token) return;
      }
    }

    this.fallbackToTts(input);
  }

  private fallbackToTts(input: PlayTrackOptions): void {
    input.onFallbackTts?.();

    const list: AudioTimedSentence[] =
      input.sentences && input.sentences.length > 0
        ? input.singleSentenceOnly
          ? [input.sentences[input.startIndex ?? 0] ?? input.sentences[0]!]
          : [...input.sentences]
        : input.fallbackText
          ? splitSentencesForTts(input.fallbackText).map((text) => ({ text }))
          : [];

    if (list.length === 0) {
      input.onEnded?.();
      return;
    }

    this.speakSentences(list, {
      rate: input.rate ?? 1,
      startIndex: input.singleSentenceOnly ? 0 : (input.startIndex ?? 0),
      ...(input.onSentenceChange
        ? {
            onSentenceChange: (idx) => {
              const adjusted = input.singleSentenceOnly ? (input.startIndex ?? 0) : idx;
              input.onSentenceChange?.(adjusted);
            },
          }
        : {}),
      ...(input.onTimeMs ? { onTimeMs: input.onTimeMs } : {}),
      ...(input.onEnded ? { onEnded: input.onEnded } : {}),
      ...(input.onWarning ? { onWarning: input.onWarning } : {}),
    });
  }
}

export const audioManager = new SimpleAudioManager();

export function subscribeAudioDiagnostics(
  listener: (snap: AudioDiagnosticsSnapshot) => void,
): () => void {
  return audioManager.subscribeDiagnostics(listener);
}

export function getAudioDiagnostics(): AudioDiagnosticsSnapshot {
  return audioManager.getDiagnosticsSnapshot();
}
