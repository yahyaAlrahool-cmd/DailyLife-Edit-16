import { selectPreferredEnglishVoice } from "@/lib/simple/audio/audio-manager";
import {
  SEGMENT_PREROLL_MS,
  markAudioSoundActivity,
  safeCancelSynth,
  safeStartHtmlAudio,
  scheduleSafeSpeak,
} from "@/lib/simple/audio/safe-start";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import { acquireSessionTimerMediaHold } from "@/lib/simple/session-timer";
import { normalizePlaybackRate } from "@/lib/simple/subtitle-timing";

export interface PhraseSpeakRequest {
  text: string;
  startMs?: number | null | undefined;
  endMs?: number | null | undefined;
  audioUrl?: string | null | undefined;
  rate?: number | undefined;
}

export interface PhraseSpeaker {
  speak: (request: PhraseSpeakRequest) => void;
  cancel: () => void;
  destroy: () => void;
}

export interface PhraseSpeakerAudioLike {
  src: string;
  preload?: string;
  playbackRate: number;
  preservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  currentTime: number;
  readyState?: number;
  volume?: number;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
}

export interface PhraseSpeakerUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice?: SpeechSynthesisVoice | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

export interface PhraseSpeakerSpeechSynthesisLike {
  speak: (utterance: PhraseSpeakerUtteranceLike) => void;
  cancel: () => void;
  resume?: () => void;
  paused?: boolean;
  speaking?: boolean;
  pending?: boolean;
  getVoices?: () => SpeechSynthesisVoice[];
}

export interface PhraseSpeakerDeps {
  createAudio?: (url: string) => PhraseSpeakerAudioLike;
  getSpeechSynthesis?: () => PhraseSpeakerSpeechSynthesisLike | null;
  createUtterance?: (text: string) => PhraseSpeakerUtteranceLike;
}

const SEGMENT_SAFETY_BUFFER_MS = 200;

function defaultCreateAudio(url: string): PhraseSpeakerAudioLike | null {
  if (typeof Audio === "undefined") return null;
  const el = new Audio(url);
  el.preload = "auto";
  return el;
}

function defaultGetSpeechSynthesis(): PhraseSpeakerSpeechSynthesisLike | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  return window.speechSynthesis as unknown as PhraseSpeakerSpeechSynthesisLike;
}

function defaultCreateUtterance(text: string): PhraseSpeakerUtteranceLike | null {
  if (typeof window === "undefined" || !("SpeechSynthesisUtterance" in window)) return null;
  return new SpeechSynthesisUtterance(text) as unknown as PhraseSpeakerUtteranceLike;
}

/**
 * Self-contained single-phrase speaker for Step 5 Write.
 * Plays the story audio segment when valid startMs/endMs cues & audioUrl exist,
 * otherwise falls back cleanly to browser SpeechSynthesis at session speed.
 * Strictly cancels active playback, timers, and listeners on advance/pause/unmount.
 */
export function createPhraseSpeaker(deps: PhraseSpeakerDeps = {}): PhraseSpeaker {
  let token = 0;
  let destroyed = false;
  let activeAudio: PhraseSpeakerAudioLike | null = null;
  let audioCleanupFns: Array<() => void> = [];
  let audioStartCleanup: (() => void) | null = null;
  let speakScheduleCleanup: (() => void) | null = null;
  let boundaryTimerId: ReturnType<typeof setTimeout> | null = null;
  let activeUtterance: PhraseSpeakerUtteranceLike | null = null;
  let speechActive = false;
  let timerHoldRelease: (() => void) | null = null;

  const releaseHold = () => {
    if (timerHoldRelease) {
      timerHoldRelease();
      timerHoldRelease = null;
    }
  };

  const clearBoundaryTimer = () => {
    if (boundaryTimerId !== null) {
      clearTimeout(boundaryTimerId);
      boundaryTimerId = null;
    }
  };

  const cleanupAudio = () => {
    if (audioStartCleanup) {
      audioStartCleanup();
      audioStartCleanup = null;
    }
    for (const fn of audioCleanupFns) {
      fn();
    }
    audioCleanupFns = [];
    if (activeAudio) {
      try {
        activeAudio.pause();
      } catch {
        // Ignore audio element teardown errors
      }
      activeAudio = null;
    }
  };

  const cleanupUtterance = (cancelSynth: boolean) => {
    if (speakScheduleCleanup) {
      speakScheduleCleanup();
      speakScheduleCleanup = null;
    }
    if (activeUtterance) {
      activeUtterance.onstart = null;
      activeUtterance.onend = null;
      activeUtterance.onerror = null;
      activeUtterance = null;
    }
    const synth = (deps.getSpeechSynthesis ?? defaultGetSpeechSynthesis)();
    if (cancelSynth && synth) {
      const hasPending = Boolean(speechActive || synth.speaking || synth.pending);
      if (hasPending) {
        safeCancelSynth(synth as never);
      }
    }
    speechActive = false;
  };

  const cancel = () => {
    token += 1;
    clearBoundaryTimer();
    cleanupAudio();
    cleanupUtterance(true);
    releaseHold();
  };

  const speakWithSpeechSynthesis = (text: string, rate: number, callToken: number) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean || destroyed || callToken !== token) {
      releaseHold();
      return;
    }

    const synth = (deps.getSpeechSynthesis ?? defaultGetSpeechSynthesis)();
    const createUtt = deps.createUtterance ?? defaultCreateUtterance;
    const utt = synth ? createUtt(clean) : null;
    if (!synth || !utt) {
      releaseHold();
      return;
    }

    utt.lang = "en-US";
    utt.rate = rate;
    try {
      const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
      const preferred = voices && voices.length > 0 ? selectPreferredEnglishVoice(voices) : null;
      if (preferred) {
        utt.voice = preferred;
      }
    } catch {
      // Ignore voice selection failure
    }

    if (!timerHoldRelease) {
      timerHoldRelease = acquireSessionTimerMediaHold();
    }
    activeUtterance = utt;
    speechActive = true;

    const finishSpeech = () => {
      if (callToken !== token) return;
      markAudioSoundActivity();
      cleanupUtterance(false);
      releaseHold();
    };

    utt.onstart = () => {
      if (callToken !== token) {
        cleanupUtterance(true);
        releaseHold();
        return;
      }
      markAudioSoundActivity();
    };
    utt.onend = finishSpeech;
    utt.onerror = finishSpeech;

    speakScheduleCleanup = scheduleSafeSpeak({
      synth: synth as never,
      utterance: utt,
      isActive: () => !destroyed && callToken === token,
      onError: finishSpeech,
    });
  };

  const speak = (request: PhraseSpeakRequest) => {
    if (destroyed) return;
    cancel();

    const callToken = token;
    const cleanText = request.text.replace(/\s+/g, " ").trim();
    if (!cleanText) return;

    const rate = normalizePlaybackRate(request.rate ?? 1);
    const resolvedUrl = resolveMediaUrl(request.audioUrl);
    const startMs = request.startMs;
    const endMs = request.endMs;
    const hasValidCue =
      resolvedUrl !== null &&
      typeof startMs === "number" &&
      typeof endMs === "number" &&
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      startMs >= 0 &&
      endMs > startMs;

    if (hasValidCue && resolvedUrl) {
      const audio = deps.createAudio
        ? deps.createAudio(resolvedUrl)
        : defaultCreateAudio(resolvedUrl);
      if (audio) {
        activeAudio = audio;
        timerHoldRelease = acquireSessionTimerMediaHold();

        try {
          audio.playbackRate = rate;
          audio.preservesPitch = true;
          audio.webkitPreservesPitch = true;
          audio.mozPreservesPitch = true;
        } catch {
          // Ignore rate setup errors in restricted environments
        }

        const endSec = endMs / 1000;

        const stopSegment = () => {
          if (callToken !== token) return;
          clearBoundaryTimer();
          cleanupAudio();
          markAudioSoundActivity();
          releaseHold();
        };

        const handleTimeUpdate = () => {
          if (callToken !== token || !activeAudio) return;
          if (activeAudio.currentTime >= endSec) {
            stopSegment();
          }
        };

        const handleEnded = () => {
          stopSegment();
        };

        const handleError = () => {
          if (callToken !== token) return;
          clearBoundaryTimer();
          cleanupAudio();
          speakWithSpeechSynthesis(cleanText, rate, callToken);
        };

        audio.addEventListener("timeupdate", handleTimeUpdate);
        audio.addEventListener("ended", handleEnded);
        audio.addEventListener("error", handleError);
        audioCleanupFns.push(
          () => audio.removeEventListener("timeupdate", handleTimeUpdate),
          () => audio.removeEventListener("ended", handleEnded),
          () => audio.removeEventListener("error", handleError),
        );

        const fallbackToSpeech = () => {
          if (callToken !== token) return;
          clearBoundaryTimer();
          cleanupAudio();
          speakWithSpeechSynthesis(cleanText, rate, callToken);
        };

        const { effectiveStartMs, cleanup } = safeStartHtmlAudio({
          audio,
          startMs,
          preRollMs: SEGMENT_PREROLL_MS,
          isActive: () => !destroyed && callToken === token && activeAudio === audio,
          onStarted: () => {
            if (callToken !== token || destroyed) return;
            const expectedMs = Math.max(
              250,
              Math.round((endMs - effectiveStartMs) / rate) + SEGMENT_SAFETY_BUFFER_MS,
            );
            clearBoundaryTimer();
            boundaryTimerId = setTimeout(stopSegment, expectedMs);
          },
          onPlayRejected: fallbackToSpeech,
        });
        audioStartCleanup = cleanup;
        return;
      }
    }

    speakWithSpeechSynthesis(cleanText, rate, callToken);
  };

  const destroy = () => {
    if (destroyed) return;
    cancel();
    destroyed = true;
  };

  return {
    speak,
    cancel,
    destroy,
  };
}
