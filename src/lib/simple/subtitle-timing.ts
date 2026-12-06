import type { StorySentence } from "@/lib/simple/schemas";

export const PAUSE_BETWEEN_SENTENCES_MS = 300;
export const WORDS_PER_SECOND_AT_1X = 2.5;
export const MIN_SENTENCE_SPEECH_MS_AT_1X = 600;

export const PLAYBACK_RATE_MIN = 0.25;
export const PLAYBACK_RATE_MAX = 2;
export const PLAYBACK_RATE_STEP = 0.05;
export const PLAYBACK_RATE_SHIFT_STEP = 0.25;
export const PLAYBACK_RATE_SNAP_TOLERANCE = 0.03;
export const STEP1_SPEED_PRESETS = [0.5, 0.75, 1, 1.5, 2] as const;
export const STEP2_SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export interface TimedSentence extends StorySentence {
  index: number;
  resolvedStartMs: number;
  resolvedEndMs: number;
}

export function countSentenceWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function normalizePlaybackRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 1;
  const clamped = Math.max(PLAYBACK_RATE_MIN, Math.min(PLAYBACK_RATE_MAX, rate));
  return Math.round(clamped * 100) / 100;
}

export function quantizePlaybackRate(
  rawRate: number,
  options?: { snapToPresets?: boolean; presets?: readonly number[] },
): number {
  if (!Number.isFinite(rawRate) || rawRate <= 0) return 1;
  const clamped = Math.max(PLAYBACK_RATE_MIN, Math.min(PLAYBACK_RATE_MAX, rawRate));
  if (options?.snapToPresets) {
    const targets = options.presets ?? STEP2_SPEED_PRESETS;
    let bestPreset: number | null = null;
    let bestDiff = PLAYBACK_RATE_SNAP_TOLERANCE + 1e-9;
    for (const preset of targets) {
      const diff = Math.abs(clamped - preset);
      if (diff <= bestDiff) {
        bestDiff = diff;
        bestPreset = preset;
      }
    }
    if (bestPreset !== null) {
      return bestPreset;
    }
  }
  const stepped = Math.round(clamped / PLAYBACK_RATE_STEP) * PLAYBACK_RATE_STEP;
  return normalizePlaybackRate(stepped);
}

export function formatPlaybackRate(rate: number): string {
  const safe = normalizePlaybackRate(rate);
  return `${Number(safe.toFixed(2))}x`;
}

export function estimateSentenceMediaSpeechMs(text: string): number {
  const words = Math.max(1, countSentenceWords(text));
  return Math.max(
    MIN_SENTENCE_SPEECH_MS_AT_1X,
    Math.round((words / WORDS_PER_SECOND_AT_1X) * 1000),
  );
}

export function estimateSentenceMediaDurationMs(text: string): number {
  return estimateSentenceMediaSpeechMs(text) + PAUSE_BETWEEN_SENTENCES_MS;
}

export function estimateSentenceSpeechMs(text: string, rate = 1): number {
  const safeRate = normalizePlaybackRate(rate);
  return Math.round(estimateSentenceMediaSpeechMs(text) / safeRate);
}

export function estimateSentenceDurationMs(text: string, rate = 1): number {
  const safeRate = normalizePlaybackRate(rate);
  return Math.round(estimateSentenceMediaDurationMs(text) / safeRate);
}

export interface EstimatedTtsTimeline {
  timed: TimedSentence[];
  totalMs: number;
  totalDurationSec: number;
}

/**
 * Estimates sentence timings in 1x media time from word count (~2.5 words/sec + 300ms pause).
 * Measured durations passed here are in 1x media ms.
 */
export function estimateTtsMediaTimeline(
  sentences: readonly StorySentence[],
  measuredMediaMsByIdx: Readonly<Record<number, number>> = {},
): EstimatedTtsTimeline {
  if (sentences.length === 0) {
    return { timed: [], totalMs: 0, totalDurationSec: 0 };
  }

  let cursorMs = 0;
  const timed: TimedSentence[] = sentences.map((s, index) => {
    const measured = measuredMediaMsByIdx[index];
    const durationMs =
      typeof measured === "number" && Number.isFinite(measured) && measured > 0
        ? Math.round(measured)
        : estimateSentenceMediaDurationMs(s.text);
    const start = cursorMs;
    const end = start + durationMs;
    cursorMs = end;
    return {
      ...s,
      index,
      resolvedStartMs: start,
      resolvedEndMs: end,
    };
  });

  const totalMs = cursorMs;
  const totalDurationSec = totalMs > 0 ? Math.max(1, Math.ceil(totalMs / 1000)) : 0;
  return { timed, totalMs, totalDurationSec };
}

/**
 * Estimates rate-scaled sentence timings for TTS playback from 1x media time divided by rate.
 * Total = measured real durations so far + pure text estimate for remaining sentences.
 */
export function estimateTtsTimeline(
  sentences: readonly StorySentence[],
  rate = 1,
  measuredMediaMsByIdx: Readonly<Record<number, number>> = {},
): EstimatedTtsTimeline {
  if (sentences.length === 0) {
    return { timed: [], totalMs: 0, totalDurationSec: 0 };
  }

  const safeRate = normalizePlaybackRate(rate);
  const media = estimateTtsMediaTimeline(sentences, measuredMediaMsByIdx);
  if (safeRate === 1) {
    return media;
  }

  const timed = media.timed.map((s) => ({
    ...s,
    resolvedStartMs: Math.round(s.resolvedStartMs / safeRate),
    resolvedEndMs: Math.round(s.resolvedEndMs / safeRate),
  }));
  const totalMs = Math.round(media.totalMs / safeRate);
  const totalDurationSec = totalMs > 0 ? Math.max(1, Math.ceil(totalMs / 1000)) : 0;
  return { timed, totalMs, totalDurationSec };
}

/**
 * Resolves 1x sentence timing using explicit startMs/endMs when present;
 * splits explicit totalDurationSec proportionally by character count when provided;
 * otherwise uses word-count 1x TTS estimation (never a hardcoded 180s fallback).
 */
export function resolveSentenceTimings(
  sentences: readonly StorySentence[],
  totalDurationSec?: number | null,
): TimedSentence[] {
  if (sentences.length === 0) return [];
  if (totalDurationSec === null || totalDurationSec === undefined || totalDurationSec <= 0) {
    return estimateTtsMediaTimeline(sentences).timed;
  }

  const totalMs = Math.max(1000, Math.round(totalDurationSec * 1000));
  const totalChars = sentences.reduce((acc, s) => acc + Math.max(1, s.text.length), 0);

  let cursorMs = 0;
  return sentences.map((s, index) => {
    if (s.startMs !== null && s.endMs !== null && s.endMs > s.startMs) {
      cursorMs = s.endMs;
      return {
        ...s,
        index,
        resolvedStartMs: s.startMs,
        resolvedEndMs: s.endMs,
      };
    }

    const weight = Math.max(1, s.text.length) / Math.max(1, totalChars);
    const sliceMs =
      index === sentences.length - 1
        ? totalMs - cursorMs
        : Math.max(800, Math.round(totalMs * weight));
    const start = cursorMs;
    const end = Math.min(totalMs, start + sliceMs);
    cursorMs = end;
    return {
      ...s,
      index,
      resolvedStartMs: start,
      resolvedEndMs: Math.max(start + 500, end),
    };
  });
}

export function findSentenceIndexAtMs(timed: readonly TimedSentence[], ms: number): number {
  if (timed.length === 0) return 0;
  for (let i = 0; i < timed.length; i++) {
    const row = timed[i]!;
    if (ms >= row.resolvedStartMs && ms < row.resolvedEndMs) return i;
  }
  return ms >= (timed.at(-1)?.resolvedEndMs ?? 0) ? timed.length - 1 : 0;
}
