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
const DB_VERSION = 1;
const STORE_NAME = "attempts";

const memoryAttempts = new Map<string, ReadingAttempt>();

function getClockNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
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
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "storyId" });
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

export async function saveReadingAttempt(attempt: ReadingAttempt): Promise<void> {
  memoryAttempts.set(attempt.storyId, attempt);
  const db = await openAttemptsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(attempt);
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
  const cached = memoryAttempts.get(storyId);
  if (cached) return cached;
  const db = await openAttemptsDb();
  if (!db) return null;
  return new Promise<ReadingAttempt | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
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
  const db = await openAttemptsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(storyId);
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
          audioBlob: blob,
          transcript: combinedTranscript,
          wordEvents: [...wordEvents],
        };
        chunks = [];
        if (disposed) {
          resolve(null);
          return;
        }
        void saveReadingAttempt(attempt).finally(() => {
          stopPromise = null;
          resolve(attempt);
        });
      };

      if (!mr || mr.state === "inactive") {
        const blob =
          typeof Blob !== "undefined" ? new Blob(chunks, { type: recorderMimeType }) : null;
        completeWithBlob(blob);
        return;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        mr.ondataavailable = null;
        mr.onstop = null;
        mr.onerror = null;
        const mime = mr.mimeType || recorderMimeType || "audio/webm";
        const blob = typeof Blob !== "undefined" ? new Blob(chunks, { type: mime }) : null;
        completeWithBlob(blob);
      };

      mr.onstop = finish;
      mr.onerror = finish;

      try {
        mr.stop();
      } catch {
        finish();
        return;
      }

      stopSettleTimer = setTimeout(() => {
        finish();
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
        mediaRecorder = mr;
        mr.start();
      } catch {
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
