import {
  appendTranscript,
  getRecognitionConstructor,
  type SpeechRecognitionLike,
} from "@/lib/speech";

/**
 * When true, uses the browser's built-in SpeechRecognition alongside MediaRecorder
 * to capture an English transcript and word events.
 * Note: In Chrome, SpeechRecognition streams audio to Google's remote speech
 * service; if unavailable or offline, recording seamlessly falls back to audio-only.
 */
export const ENABLE_BROWSER_TRANSCRIPT = true;

/** Hard cap for a single Read Aloud recording session (10 minutes). */
export const MAX_RECORDING_MS = 10 * 60 * 1000;

/** Evaluation & history retention thresholds (Step 6 Read Update). */
export const ESTIMATED_READING_WPM = 130;
export const MIN_SUCCESS_DURATION_MS = 5000;
export const MIN_DURATION_RATIO = 0.4;
export const MIN_RECOGNIZED_RATIO = 0.3;
export const MAX_HISTORY_METADATA_PER_STORY = 200;
export const MAX_HISTORY_AUDIO_PER_STORY = 10;

export interface ReadingWordEvent {
  word: string;
  timestampMs: number;
  isFinal: boolean;
}

export interface ReadingAttempt {
  storyId: string;
  startedAt: string;
  durationMs: number;
  audioBlob: Blob | null;
  transcript: string;
  wordEvents: ReadingWordEvent[];
  hadError?: boolean;
}

export interface ReadingEvaluationResult {
  ok: boolean;
  wpm: number;
  recognizedRatio: number | null;
  storyWordCount: number;
  minRequiredDurationMs: number;
  durationOk: boolean;
  transcriptOk: boolean;
}

export interface ReadingHistoryEntry {
  id: string;
  storyId: string;
  startedAt: string;
  durationMs: number;
  wordCount: number;
  wpm: number;
  recognizedRatio: number | null;
  transcript: string;
  audioBlob: Blob | null;
}

export interface ReadingProgressPoint {
  id: string;
  attemptNumber: number;
  label: string;
  wpm: number;
  startedAt: string;
}

export type ReadingProgressTrend = "up" | "down" | "steady";

export interface ReadingProgressSummary {
  points: ReadingProgressPoint[];
  deltaPct: number | null;
  trend: ReadingProgressTrend;
  totalAttempts: number;
}

/**
 * Future integration seam: ReadingReport is planned to merge with the
 * Free speaking SpeakingReport contract when AI reading feedback is enabled.
 * Kept unused at Step 6 runtime while AI stays disabled.
 */
export interface ReadingReport {
  storyId: string;
  attemptStartedAt: string;
  durationMs: number;
  transcript: string;
  wordsPerMinute: number | null;
  accuracyPct: number | null;
  notes: string[];
}

/**
 * Future analyzer interface for Read Aloud attempts; planned to unify with
 * the Free speaking report analyzer in a later phase.
 */
export interface ReadingAnalyzer {
  analyze(attempt: ReadingAttempt): Promise<ReadingReport>;
}

const DB_NAME = "dh-reading-attempts";
const DB_VERSION = 2;
const LEGACY_STORE_NAME = "attempts";
const HISTORY_STORE_NAME = "history";
const HISTORY_STORY_INDEX = "by_storyId";

const memoryAttempts = new Map<string, ReadingAttempt>();
const memoryHistory = new Map<string, ReadingHistoryEntry[]>();
let historySeq = 0;

function nextHistoryId(storyId: string): string {
  historySeq += 1;
  return `${storyId}:${Date.now()}:${historySeq}`;
}

export function tokenizeNormalizedWords(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/[^a-z0-9]/g, ""))
    .filter((tok) => tok.length > 0);
}

/**
 * Pure attempt evaluator for Step 6 Read Aloud:
 * - durationOk: valid audio (> 0 bytes), no mid-recording error, duration >= max(5000, 0.4 * estimatedMs)
 *   where estimatedMs = (storyWordCount / 130) * 60000
 * - transcriptOk: when non-empty transcript exists, distinct punctuation-stripped lowercase story
 *   words recognized >= 0.30; when transcript is "" (no SpeechRecognition), skips ratio check (null)
 * - wpm: rounded whole-story WPM over durationMs
 */
export function evaluateReadingAttempt(
  attempt: Pick<ReadingAttempt, "durationMs" | "audioBlob" | "transcript" | "hadError">,
  storyText: string,
): ReadingEvaluationResult {
  const storyWords = tokenizeNormalizedWords(storyText);
  const storyWordCount = storyWords.length;
  const estimatedMs = storyWordCount > 0 ? (storyWordCount / ESTIMATED_READING_WPM) * 60_000 : 0;
  const minRequiredDurationMs = Math.max(MIN_SUCCESS_DURATION_MS, MIN_DURATION_RATIO * estimatedMs);

  const hasAudio = Boolean(attempt.audioBlob && attempt.audioBlob.size > 0);
  const safeDurationMs =
    typeof attempt.durationMs === "number" && Number.isFinite(attempt.durationMs)
      ? Math.max(0, attempt.durationMs)
      : 0;
  const durationOk = hasAudio && !attempt.hadError && safeDurationMs >= minRequiredDurationMs;

  const trimmedTranscript = (attempt.transcript ?? "").trim();
  let recognizedRatio: number | null = null;
  let transcriptOk = true;

  if (trimmedTranscript.length > 0) {
    const storyWordSet = new Set(storyWords);
    const spokenWordSet = new Set(tokenizeNormalizedWords(trimmedTranscript));
    if (storyWordSet.size === 0) {
      recognizedRatio = 0;
      transcriptOk = false;
    } else {
      let matched = 0;
      for (const word of storyWordSet) {
        if (spokenWordSet.has(word)) {
          matched += 1;
        }
      }
      recognizedRatio = matched / storyWordSet.size;
      transcriptOk = recognizedRatio >= MIN_RECOGNIZED_RATIO;
    }
  }

  const wpm =
    safeDurationMs > 0 && storyWordCount > 0
      ? Math.round(storyWordCount / (safeDurationMs / 60_000))
      : 0;

  return {
    ok: durationOk && transcriptOk,
    wpm,
    recognizedRatio,
    storyWordCount,
    minRequiredDurationMs,
    durationOk,
    transcriptOk,
  };
}

/**
 * Pure report summary helper for ReadingProgressCard:
 * - Takes chronological or unsorted ReadingHistoryEntry items
 * - Returns up to the last 5 points, deltaPct (latest vs first shown point), and trend direction
 */
export function summarizeReadingProgress(
  attempts: readonly Pick<ReadingHistoryEntry, "id" | "startedAt" | "wpm">[],
): ReadingProgressSummary {
  if (!attempts || attempts.length === 0) {
    return {
      points: [],
      deltaPct: null,
      trend: "steady",
      totalAttempts: 0,
    };
  }

  const sorted = [...attempts].sort((a, b) => {
    const ta = Date.parse(a.startedAt);
    const tb = Date.parse(b.startedAt);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return ta - tb;
    }
    if (a.startedAt !== b.startedAt) {
      return a.startedAt.localeCompare(b.startedAt);
    }
    return a.id.localeCompare(b.id);
  });

  const sliceStart = Math.max(0, sorted.length - 5);
  const shown = sorted.slice(sliceStart);
  const points: ReadingProgressPoint[] = shown.map((entry, idx) => {
    const attemptNumber = sliceStart + idx + 1;
    return {
      id: entry.id,
      attemptNumber,
      label: `Attempt ${attemptNumber}`,
      wpm: Math.max(0, Math.round(entry.wpm)),
      startedAt: entry.startedAt,
    };
  });

  if (points.length < 2) {
    return {
      points,
      deltaPct: null,
      trend: "steady",
      totalAttempts: sorted.length,
    };
  }

  const firstWpm = points[0]!.wpm;
  const latestWpm = points[points.length - 1]!.wpm;
  const deltaPct = firstWpm > 0 ? Math.round(((latestWpm - firstWpm) / firstWpm) * 100) : 0;
  const trend: ReadingProgressTrend = deltaPct > 5 ? "up" : deltaPct < -5 ? "down" : "steady";

  return {
    points,
    deltaPct,
    trend,
    totalAttempts: sorted.length,
  };
}

function getClockNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function sortEntriesOldestFirst(entries: ReadingHistoryEntry[]): ReadingHistoryEntry[] {
  return [...entries].sort((a, b) => {
    const ta = Date.parse(a.startedAt);
    const tb = Date.parse(b.startedAt);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return ta - tb;
    }
    if (a.startedAt !== b.startedAt) {
      return a.startedAt.localeCompare(b.startedAt);
    }
    return a.id.localeCompare(b.id);
  });
}

function applyStoryRetention(entries: ReadingHistoryEntry[]): {
  kept: ReadingHistoryEntry[];
  deletedIds: string[];
  clearedAudioEntries: ReadingHistoryEntry[];
} {
  const ordered = sortEntriesOldestFirst(entries);
  const excessCount = Math.max(0, ordered.length - MAX_HISTORY_METADATA_PER_STORY);
  const deletedIds = ordered.slice(0, excessCount).map((e) => e.id);
  const keptRaw = ordered.slice(excessCount);

  const audioCutoff = Math.max(0, keptRaw.length - MAX_HISTORY_AUDIO_PER_STORY);
  const clearedAudioEntries: ReadingHistoryEntry[] = [];
  const kept = keptRaw.map((entry, idx) => {
    if (idx < audioCutoff && entry.audioBlob !== null) {
      const stripped: ReadingHistoryEntry = { ...entry, audioBlob: null };
      clearedAudioEntries.push(stripped);
      return stripped;
    }
    return entry;
  });

  return { kept, deletedIds, clearedAudioEntries };
}

function openAttemptsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const tx = req.transaction;
        if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          db.createObjectStore(LEGACY_STORE_NAME, { keyPath: "storyId" });
        }
        let historyStore: IDBObjectStore;
        if (!db.objectStoreNames.contains(HISTORY_STORE_NAME)) {
          historyStore = db.createObjectStore(HISTORY_STORE_NAME, { keyPath: "id" });
          historyStore.createIndex(HISTORY_STORY_INDEX, "storyId", { unique: false });
        } else if (tx) {
          historyStore = tx.objectStore(HISTORY_STORE_NAME);
          if (!historyStore.indexNames.contains(HISTORY_STORY_INDEX)) {
            historyStore.createIndex(HISTORY_STORY_INDEX, "storyId", { unique: false });
          }
        } else {
          return;
        }

        if (tx && db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          try {
            const legacyStore = tx.objectStore(LEGACY_STORE_NAME);
            const cursorReq = legacyStore.openCursor();
            cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (!cursor) return;
              const raw = cursor.value as Partial<ReadingAttempt> | undefined;
              if (raw && typeof raw.storyId === "string" && raw.storyId.length > 0) {
                const dur =
                  typeof raw.durationMs === "number" && Number.isFinite(raw.durationMs)
                    ? Math.max(0, raw.durationMs)
                    : 0;
                const migratedWordCount = tokenizeNormalizedWords(raw.transcript ?? "").length;
                const migratedWpm =
                  dur > 0 && migratedWordCount > 0
                    ? Math.round(migratedWordCount / (dur / 60_000))
                    : 0;
                const entry: ReadingHistoryEntry = {
                  id: `${raw.storyId}:migrated:${raw.startedAt ?? ""}`,
                  storyId: raw.storyId,
                  startedAt: raw.startedAt || new Date().toISOString(),
                  durationMs: dur,
                  wordCount: migratedWordCount,
                  wpm: migratedWpm,
                  recognizedRatio: null,
                  transcript: raw.transcript ?? "",
                  audioBlob: raw.audioBlob ?? null,
                };
                try {
                  historyStore.put(entry);
                } catch {
                  // ignore duplicate/constraint error on migration
                }
              }
              cursor.continue();
            };
          } catch {
            // ignore legacy migration failure so DB upgrade never breaks
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveSuccessfulReadingAttempt(input: {
  attempt: ReadingAttempt;
  wordCount: number;
  wpm: number;
  recognizedRatio: number | null;
}): Promise<ReadingHistoryEntry> {
  const { attempt, wordCount, wpm, recognizedRatio } = input;
  const entry: ReadingHistoryEntry = {
    id: nextHistoryId(attempt.storyId),
    storyId: attempt.storyId,
    startedAt: attempt.startedAt || new Date().toISOString(),
    durationMs: attempt.durationMs,
    wordCount,
    wpm,
    recognizedRatio,
    transcript: attempt.transcript,
    audioBlob: attempt.audioBlob,
  };

  memoryAttempts.set(attempt.storyId, attempt);
  const existingMem = memoryHistory.get(attempt.storyId) ?? [];
  const { kept } = applyStoryRetention([...existingMem, entry]);
  memoryHistory.set(attempt.storyId, kept);

  const db = await openAttemptsDb();
  if (!db) return entry;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_STORE_NAME, "readwrite");
      const store = tx.objectStore(HISTORY_STORE_NAME);
      const index = store.index(HISTORY_STORY_INDEX);
      const existingReq = index.getAll(attempt.storyId);

      existingReq.onsuccess = () => {
        const dbRows = (existingReq.result as ReadingHistoryEntry[] | undefined) ?? [];
        const combined = [...dbRows.filter((r) => r.id !== entry.id), entry];
        const retention = applyStoryRetention(combined);
        memoryHistory.set(attempt.storyId, retention.kept);

        store.put(entry);
        for (const oldId of retention.deletedIds) {
          store.delete(oldId);
        }
        for (const stripped of retention.clearedAudioEntries) {
          store.put(stripped);
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve();
    }
  });

  return entry;
}

export async function getReadingHistory(storyId: string): Promise<ReadingHistoryEntry[]> {
  const mem = memoryHistory.get(storyId);
  const db = await openAttemptsDb();
  if (!db) {
    return mem ? sortEntriesOldestFirst(mem) : [];
  }

  return new Promise<ReadingHistoryEntry[]>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_STORE_NAME, "readonly");
      const store = tx.objectStore(HISTORY_STORE_NAME);
      const index = store.index(HISTORY_STORY_INDEX);
      const req = index.getAll(storyId);
      req.onsuccess = () => {
        const rows = sortEntriesOldestFirst(
          (req.result as ReadingHistoryEntry[] | undefined) ?? [],
        );
        if (rows.length > 0) {
          memoryHistory.set(storyId, rows);
          db.close();
          resolve(rows);
        } else {
          db.close();
          resolve(mem ? sortEntriesOldestFirst(mem) : []);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(mem ? sortEntriesOldestFirst(mem) : []);
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve(mem ? sortEntriesOldestFirst(mem) : []);
    }
  });
}

export async function getAllReadingHistory(): Promise<ReadingHistoryEntry[]> {
  const collectMemory = () => {
    const all: ReadingHistoryEntry[] = [];
    for (const rows of memoryHistory.values()) {
      all.push(...rows);
    }
    return sortEntriesOldestFirst(all);
  };

  const db = await openAttemptsDb();
  if (!db) {
    return collectMemory();
  }

  return new Promise<ReadingHistoryEntry[]>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_STORE_NAME, "readonly");
      const store = tx.objectStore(HISTORY_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = sortEntriesOldestFirst(
          (req.result as ReadingHistoryEntry[] | undefined) ?? [],
        );
        db.close();
        resolve(rows.length > 0 ? rows : collectMemory());
      };
      req.onerror = () => {
        db.close();
        resolve(collectMemory());
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve(collectMemory());
    }
  });
}

export async function clearAllReadingHistory(): Promise<void> {
  memoryAttempts.clear();
  memoryHistory.clear();
  const db = await openAttemptsDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const storeNames: string[] = [];
      if (db.objectStoreNames.contains(HISTORY_STORE_NAME)) storeNames.push(HISTORY_STORE_NAME);
      if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) storeNames.push(LEGACY_STORE_NAME);
      if (storeNames.length === 0) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(storeNames, "readwrite");
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve();
    }
  });
}

export async function getReadingAttempt(storyId: string): Promise<ReadingAttempt | null> {
  const history = await getReadingHistory(storyId);
  const cached = memoryAttempts.get(storyId);
  if (history.length > 0) {
    const latest = history[history.length - 1]!;
    return {
      storyId: latest.storyId,
      startedAt: latest.startedAt,
      durationMs: latest.durationMs,
      audioBlob: latest.audioBlob,
      transcript: latest.transcript,
      wordEvents: cached && cached.startedAt === latest.startedAt ? cached.wordEvents : [],
    };
  }
  if (cached) return cached;
  const db = await openAttemptsDb();
  if (!db) return null;
  return new Promise<ReadingAttempt | null>((resolve) => {
    try {
      if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.close();
        resolve(null);
        return;
      }
      const tx = db.transaction(LEGACY_STORE_NAME, "readonly");
      const store = tx.objectStore(LEGACY_STORE_NAME);
      const req = store.get(storyId);
      req.onsuccess = () => {
        const val = (req.result as ReadingAttempt | undefined) ?? null;
        if (val) memoryAttempts.set(storyId, val);
        db.close();
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve(null);
    }
  });
}

export async function deleteReadingAttempt(storyId: string): Promise<void> {
  memoryAttempts.delete(storyId);
  memoryHistory.delete(storyId);
  const db = await openAttemptsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const storeNames: string[] = [];
      if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) storeNames.push(LEGACY_STORE_NAME);
      if (db.objectStoreNames.contains(HISTORY_STORE_NAME)) storeNames.push(HISTORY_STORE_NAME);
      if (storeNames.length === 0) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(storeNames, "readwrite");
      if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        tx.objectStore(LEGACY_STORE_NAME).delete(storyId);
      }
      if (db.objectStoreNames.contains(HISTORY_STORE_NAME)) {
        const histStore = tx.objectStore(HISTORY_STORE_NAME);
        const index = histStore.index(HISTORY_STORY_INDEX);
        const cursorReq = index.openCursor(IDBKeyRange.only(storyId));
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          cursor.delete();
          cursor.continue();
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve();
    }
  });
}

export function clearMemoryReadingAttempts(): void {
  memoryAttempts.clear();
  memoryHistory.clear();
  historySeq = 0;
}

export async function checkMicAvailability(): Promise<{
  available: boolean;
  permission: "granted" | "prompt" | "denied" | "unknown";
}> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return { available: false, permission: "denied" };
  }

  if (navigator.permissions && typeof navigator.permissions.query === "function") {
    try {
      const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
      if (status.state === "denied") {
        return { available: false, permission: "denied" };
      }
      if (status.state === "granted" || status.state === "prompt") {
        return { available: true, permission: status.state };
      }
    } catch {
      // permissions API may not recognize "microphone" in all browsers; assume available until getUserMedia resolves
    }
  }

  return { available: true, permission: "unknown" };
}

export interface ReadingRecorderOptions {
  storyId: string;
  onAutoStop?: (attempt: ReadingAttempt) => void;
  onMicUnavailable?: () => void;
}

export interface ReadingRecorder {
  start: () => Promise<boolean>;
  stop: () => Promise<ReadingAttempt | null>;
  pause: () => void;
  resume: () => void;
  dispose: () => void;
  getElapsedMs: () => number;
  isRecording: () => boolean;
  isPaused: () => boolean;
}

export function createReadingRecorder(options: ReadingRecorderOptions): ReadingRecorder {
  const { storyId, onAutoStop, onMicUnavailable } = options;

  let active = false;
  let paused = false;
  let disposed = false;
  let hadError = false;
  let startedAtIso = "";
  let accumulatedMs = 0;
  let segmentStartedClockMs: number | null = null;

  let stream: MediaStream | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let chunks: BlobPart[] = [];
  let recorderMimeType = "audio/webm";

  let recognition: SpeechRecognitionLike | null = null;
  let finalTranscript = "";
  let interimTranscript = "";
  const wordEvents: ReadingWordEvent[] = [];

  let autoStopTimer: ReturnType<typeof setTimeout> | null = null;
  let stopPromise: Promise<ReadingAttempt | null> | null = null;
  let stopSettleTimer: ReturnType<typeof setTimeout> | null = null;

  const clearAutoStopTimer = () => {
    if (autoStopTimer !== null) {
      clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
  };

  const clearStopSettleTimer = () => {
    if (stopSettleTimer !== null) {
      clearTimeout(stopSettleTimer);
      stopSettleTimer = null;
    }
  };

  const getElapsedMs = (): number => {
    const runningMs =
      active && !paused && segmentStartedClockMs !== null
        ? Math.max(0, getClockNow() - segmentStartedClockMs)
        : 0;
    return Math.min(MAX_RECORDING_MS, Math.round(accumulatedMs + runningMs));
  };

  const stopTracks = () => {
    if (!stream) return;
    try {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    } catch {
      // ignore track stop failures
    }
    stream = null;
  };

  const detachRecognition = (mode: "stop" | "abort") => {
    const rec = recognition;
    recognition = null;
    if (!rec) return;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      if (mode === "abort" && typeof rec.abort === "function") {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      try {
        rec.abort?.();
      } catch {
        // ignore
      }
    }
  };

  const startBrowserRecognition = () => {
    if (!ENABLE_BROWSER_TRANSCRIPT || disposed || !active || paused) return;
    const Ctor = getRecognitionConstructor();
    if (!Ctor) return;

    detachRecognition("abort");

    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.continuous = true;
      rec.interimResults = true;
      let lastFinalIdx = -1;

      rec.onresult = (evt) => {
        if (disposed || !active || paused) return;
        const tsMs = getElapsedMs();
        let nextInterim = "";
        const startIdx = Math.max(0, evt.resultIndex ?? 0);

        for (let i = startIdx; i < evt.results.length; i++) {
          const row = evt.results[i];
          const piece = row?.[0]?.transcript ?? "";
          if (!piece) continue;
          if (row?.isFinal) {
            if (i > lastFinalIdx) {
              lastFinalIdx = i;
              finalTranscript = appendTranscript(finalTranscript, piece);
              const tokens = piece.trim().split(/\s+/).filter(Boolean);
              for (const tok of tokens) {
                wordEvents.push({ word: tok, timestampMs: tsMs, isFinal: true });
              }
            }
          } else {
            nextInterim = appendTranscript(nextInterim, piece);
          }
        }
        interimTranscript = nextInterim;
      };

      rec.onerror = () => {
        // Fallback silently to audio-only capture on speech recognition errors
        detachRecognition("abort");
      };

      rec.onend = () => {
        if (recognition === rec) {
          recognition = null;
        }
        if (interimTranscript) {
          finalTranscript = appendTranscript(finalTranscript, interimTranscript);
          interimTranscript = "";
        }
      };

      recognition = rec;
      rec.start();
    } catch {
      recognition = null;
    }
  };

  const scheduleAutoStop = () => {
    clearAutoStopTimer();
    if (!active || paused || disposed) return;
    const remainingMs = Math.max(0, MAX_RECORDING_MS - getElapsedMs());
    autoStopTimer = setTimeout(() => {
      autoStopTimer = null;
      if (disposed || !active) return;
      void stop().then((attempt) => {
        if (attempt && !disposed) {
          onAutoStop?.(attempt);
        }
      });
    }, remainingMs);
  };

  const finalizeStop = (): Promise<ReadingAttempt | null> => {
    if (stopPromise) return stopPromise;
    if (!active) return Promise.resolve(null);

    if (!paused && segmentStartedClockMs !== null) {
      accumulatedMs += Math.max(0, getClockNow() - segmentStartedClockMs);
      segmentStartedClockMs = null;
    }

    const durationMs = Math.min(MAX_RECORDING_MS, Math.round(accumulatedMs));
    active = false;
    paused = false;
    clearAutoStopTimer();
    detachRecognition("stop");

    const combinedTranscript = appendTranscript(finalTranscript, interimTranscript);
    interimTranscript = "";

    const mr = mediaRecorder;
    mediaRecorder = null;

    stopPromise = new Promise<ReadingAttempt | null>((resolve) => {
      const completeWithBlob = (blob: Blob | null) => {
        clearStopSettleTimer();
        stopTracks();
        const attempt: ReadingAttempt = {
          storyId,
          startedAt: startedAtIso || new Date().toISOString(),
          durationMs,
          audioBlob: hadError ? null : blob,
          transcript: combinedTranscript,
          wordEvents: [...wordEvents],
          ...(hadError ? { hadError: true } : {}),
        };
        chunks = [];
        stopPromise = null;
        if (disposed) {
          resolve(null);
          return;
        }
        resolve(attempt);
      };

      if (!mr || mr.state === "inactive") {
        const blob =
          typeof Blob !== "undefined" ? new Blob(chunks, { type: recorderMimeType }) : null;
        completeWithBlob(blob);
        return;
      }

      let finished = false;
      const finish = (errored = false) => {
        if (finished) return;
        finished = true;
        if (errored) hadError = true;
        mr.ondataavailable = null;
        mr.onstop = null;
        mr.onerror = null;
        const mime = mr.mimeType || recorderMimeType || "audio/webm";
        const blob = typeof Blob !== "undefined" ? new Blob(chunks, { type: mime }) : null;
        completeWithBlob(blob);
      };

      mr.onstop = () => finish(false);
      mr.onerror = () => finish(true);

      try {
        mr.stop();
      } catch {
        finish(true);
        return;
      }

      stopSettleTimer = setTimeout(() => {
        finish(false);
      }, 400);
    });

    return stopPromise;
  };

  const start = async (): Promise<boolean> => {
    if (disposed || active) return false;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      onMicUnavailable?.();
      return false;
    }

    let acquiredStream: MediaStream;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!disposed) {
        onMicUnavailable?.();
      }
      return false;
    }

    if (disposed) {
      for (const track of acquiredStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      return false;
    }

    stream = acquiredStream;
    chunks = [];
    hadError = false;
    finalTranscript = "";
    interimTranscript = "";
    wordEvents.length = 0;
    accumulatedMs = 0;
    paused = false;
    startedAtIso = new Date().toISOString();

    if (typeof MediaRecorder !== "undefined") {
      try {
        const mr = new MediaRecorder(acquiredStream);
        recorderMimeType = mr.mimeType || "audio/webm";
        mr.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            chunks.push(evt.data);
          }
        };
        mr.onerror = () => {
          hadError = true;
        };
        mediaRecorder = mr;
        mr.start();
      } catch {
        hadError = true;
        mediaRecorder = null;
      }
    }

    active = true;
    segmentStartedClockMs = getClockNow();
    scheduleAutoStop();
    startBrowserRecognition();
    return true;
  };

  const stop = (): Promise<ReadingAttempt | null> => {
    return finalizeStop();
  };

  const pause = () => {
    if (!active || paused || disposed) return;
    paused = true;
    if (segmentStartedClockMs !== null) {
      accumulatedMs += Math.max(0, getClockNow() - segmentStartedClockMs);
      segmentStartedClockMs = null;
    }
    clearAutoStopTimer();
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try {
        mediaRecorder.pause();
      } catch {
        // ignore if mock MediaRecorder lacks pause()
      }
    }
    detachRecognition("stop");
  };

  const resume = () => {
    if (!active || !paused || disposed) return;
    paused = false;
    segmentStartedClockMs = getClockNow();
    if (mediaRecorder && mediaRecorder.state === "paused") {
      try {
        mediaRecorder.resume();
      } catch {
        // ignore if mock MediaRecorder lacks resume()
      }
    }
    scheduleAutoStop();
    startBrowserRecognition();
  };

  const dispose = () => {
    disposed = true;
    active = false;
    paused = false;
    clearAutoStopTimer();
    clearStopSettleTimer();
    detachRecognition("abort");
    if (mediaRecorder) {
      const mr = mediaRecorder;
      mediaRecorder = null;
      mr.ondataavailable = null;
      mr.onstop = null;
      mr.onerror = null;
      if (mr.state !== "inactive") {
        try {
          mr.stop();
        } catch {
          // ignore
        }
      }
    }
    stopTracks();
    chunks = [];
  };

  return {
    start,
    stop,
    pause,
    resume,
    dispose,
    getElapsedMs,
    isRecording: () => active,
    isPaused: () => paused,
  };
}
