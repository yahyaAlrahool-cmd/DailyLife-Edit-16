import { useCallback, useEffect, useRef, useState } from "react";
import {
  appendTranscript,
  classifyRecognitionError,
  getRecognitionConstructor,
  isRestartStorm,
  type RecognitionIssue,
  type SpeechRecognitionLike,
} from "@/lib/speech";
import { logPerfEvent } from "@/lib/simple/perf-logger";
import {
  acquireSessionTimerMediaHold,
  notifySessionTimerActivity,
} from "@/lib/simple/session-timer";

export const SPEECH_SILENCE_MS = 1000;

export type MicPermissionState = "granted" | "prompt" | "denied" | "unknown";
export type MicLifecycleState = "idle" | "listening" | "restarting" | "stopped" | "error";

export interface MicDiagnosticsSnapshot {
  state: MicLifecycleState;
  restarts: number;
  lastError: string | null;
}

const micDiagListeners = new Set<(snap: MicDiagnosticsSnapshot) => void>();
let currentMicDiagnostics: MicDiagnosticsSnapshot = {
  state: "idle",
  restarts: 0,
  lastError: null,
};

function publishMicDiagnostics(patch: Partial<MicDiagnosticsSnapshot>): void {
  const next: MicDiagnosticsSnapshot = {
    ...currentMicDiagnostics,
    ...patch,
  };
  if (
    next.state === currentMicDiagnostics.state &&
    next.restarts === currentMicDiagnostics.restarts &&
    next.lastError === currentMicDiagnostics.lastError
  ) {
    return;
  }
  currentMicDiagnostics = next;
  micDiagListeners.forEach((cb) => cb(currentMicDiagnostics));
}

export function getMicDiagnostics(): MicDiagnosticsSnapshot {
  return currentMicDiagnostics;
}

export function subscribeMicDiagnostics(
  listener: (snap: MicDiagnosticsSnapshot) => void,
): () => void {
  micDiagListeners.add(listener);
  listener(currentMicDiagnostics);
  return () => {
    micDiagListeners.delete(listener);
  };
}

const activeStopCallbacks = new Set<() => void>();

export function stopAllSpeechRecognition(): void {
  activeStopCallbacks.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore cleanup failures during route change
    }
  });
}

export function detectPreviewIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const PREVIEW_BLOCKED_HINT =
  "If the microphone is blocked in the preview, open the app in a new browser tab (or run npm run dev and open http://localhost:PORT) and allow the microphone.";

export function resolvePermissionGuidance(input: {
  supported: boolean;
  permissionState: MicPermissionState;
  isPreviewIframe: boolean;
}): string | null {
  if (!input.supported) {
    return "Speech recognition is unavailable in this browser. Use Type it below instead.";
  }
  if (input.permissionState === "denied") {
    return input.isPreviewIframe
      ? `${PREVIEW_BLOCKED_HINT} Then tap Try again.`
      : "Microphone access is blocked. Allow microphone permission in your browser settings and tap Try again.";
  }
  return null;
}

export function buildSpeechErrorState(
  errorCode: string,
  isPreviewIframe: boolean,
): RecognitionIssue & { shouldOpenTypedFallback: boolean } {
  const base = classifyRecognitionError(errorCode);
  if (errorCode === "not-allowed" || errorCode === "service-not-allowed") {
    return {
      ...base,
      message: isPreviewIframe
        ? `${PREVIEW_BLOCKED_HINT} Or type below instead.`
        : "Microphone permission denied. Allow microphone access in browser settings, then tap Try again.",
      shouldOpenTypedFallback: true,
    };
  }
  if (errorCode === "audio-capture") {
    return {
      ...base,
      message: "No microphone detected. Connect a microphone or type instead.",
      shouldOpenTypedFallback: true,
    };
  }
  if (errorCode === "network") {
    return {
      ...base,
      fatal: false,
      message: "Temporary speech connection issue — keeping mic active.",
      shouldOpenTypedFallback: false,
    };
  }
  if (errorCode === "no-speech") {
    return {
      ...base,
      fatal: false,
      message: "No speech heard yet — keep speaking clearly or tap Stop.",
      shouldOpenTypedFallback: false,
    };
  }
  if (errorCode === "aborted") {
    return {
      ...base,
      fatal: false,
      message: "",
      shouldOpenTypedFallback: false,
    };
  }
  return {
    ...base,
    shouldOpenTypedFallback: base.fatal,
  };
}

export function normalizeCombinedTranscript(finalText: string, interimText: string): string {
  const f = finalText.replace(/\s+/g, " ").trim();
  const i = interimText.replace(/\s+/g, " ").trim();
  if (!i) return f;
  return f ? `${f} ${i}` : i;
}

export interface UseSpeechRecognitionOptions {
  continuous?: boolean;
  interimResults?: boolean;
  lang?: string;
  initialTranscript?: string;
  paused?: boolean;
  onFinalSegment?: (segment: string, fullTranscript: string) => void;
}

export function useSpeechRecognition(options: UseSpeechRecognitionOptions = {}) {
  const {
    continuous = true,
    interimResults = true,
    lang = "en-US",
    initialTranscript = "",
    paused = false,
    onFinalSegment,
  } = options;

  const [supported, setSupported] = useState(false);
  const [permissionState, setPermissionState] = useState<MicPermissionState>("unknown");
  const [isPreviewIframe, setIsPreviewIframe] = useState(false);
  const [listening, setListening] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartCount, setRestartCount] = useState(0);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [transcript, setTranscript] = useState(initialTranscript);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [resultTick, setResultTick] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shouldFallbackToText, setShouldFallbackToText] = useState(false);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const permStatusRef = useRef<PermissionStatus | null>(null);
  const wantListeningRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartAttemptRef = useRef(0);
  const restartCountRef = useRef(0);
  const activeContinuousRef = useRef(continuous);
  // Strictly append-only ref holding finalized transcript across restarts & pauses
  const finalTranscriptRef = useRef(initialTranscript);
  const onFinalRef = useRef(onFinalSegment);
  onFinalRef.current = onFinalSegment;
  const restartTimestampsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const detachRecognition = useCallback(
    (rec: SpeechRecognitionLike | null, mode: "stop" | "abort") => {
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
    },
    [],
  );

  const refreshPermissionState = useCallback(async (): Promise<MicPermissionState> => {
    if (
      typeof navigator === "undefined" ||
      !navigator.permissions ||
      typeof navigator.permissions.query !== "function"
    ) {
      return "unknown";
    }
    try {
      const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
      const mapped: MicPermissionState =
        status.state === "granted" || status.state === "denied" || status.state === "prompt"
          ? status.state
          : "unknown";
      if (mountedRef.current) {
        setPermissionState(mapped);
        if (permStatusRef.current && permStatusRef.current !== status) {
          permStatusRef.current.onchange = null;
        }
        permStatusRef.current = status;
        status.onchange = () => {
          if (!mountedRef.current) return;
          setPermissionState(
            status.state === "granted" || status.state === "denied" || status.state === "prompt"
              ? status.state
              : "unknown",
          );
        };
      }
      return mapped;
    } catch {
      return "unknown";
    }
  }, []);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    clearRestartTimer();
    restartAttemptRef.current = 0;
    const rec = recRef.current;
    recRef.current = null;
    detachRecognition(rec, "stop");
    if (mountedRef.current) {
      setListening(false);
      setRestarting(false);
      setInterimTranscript("");
    }
    publishMicDiagnostics({ state: "stopped", restarts: restartCountRef.current });
  }, [clearRestartTimer, detachRecognition]);

  useEffect(() => {
    mountedRef.current = true;
    const hasCtor = getRecognitionConstructor() !== null;
    const inIframe = detectPreviewIframe();
    setSupported(hasCtor);
    setIsPreviewIframe(inIframe);
    void refreshPermissionState();
    activeStopCallbacks.add(stop);

    return () => {
      mountedRef.current = false;
      activeStopCallbacks.delete(stop);
      wantListeningRef.current = false;
      clearRestartTimer();
      if (permStatusRef.current) {
        permStatusRef.current.onchange = null;
        permStatusRef.current = null;
      }
      const rec = recRef.current;
      recRef.current = null;
      detachRecognition(rec, "abort");
      publishMicDiagnostics({ state: "idle", restarts: 0, lastError: null });
    };
  }, [refreshPermissionState, clearRestartTimer, detachRecognition, stop]);

  useEffect(() => {
    if (paused && (listening || restarting)) {
      stop();
    }
  }, [paused, listening, restarting, stop]);

  useEffect(() => {
    if (!listening && !restarting) return;
    return acquireSessionTimerMediaHold();
  }, [listening, restarting]);

  const startSession = useCallback(
    (overrideContinuous?: boolean, isAutoRestart = false): boolean => {
      const Ctor = getRecognitionConstructor();
      if (!Ctor) {
        setErrorMessage(
          "Voice recognition is not supported in this browser. Type your response below instead.",
        );
        setShouldFallbackToText(true);
        publishMicDiagnostics({ state: "error", lastError: "unsupported" });
        return false;
      }

      const useContinuous = overrideContinuous ?? continuous;
      activeContinuousRef.current = useContinuous;
      wantListeningRef.current = true;
      clearRestartTimer();

      if (!isAutoRestart) {
        restartAttemptRef.current = 0;
        restartCountRef.current = 0;
        restartTimestampsRef.current = [];
        setRestartCount(0);
        setErrorMessage(null);
        setLastErrorCode(null);
        publishMicDiagnostics({ state: "listening", restarts: 0, lastError: null });
      }

      // Cleanly close any lingering prior instance before spawning a fresh one
      if (recRef.current) {
        const prev = recRef.current;
        recRef.current = null;
        detachRecognition(prev, "abort");
      }

      try {
        const rec = new Ctor();
        rec.lang = lang;
        rec.continuous = useContinuous;
        rec.interimResults = interimResults;

        let lastFinalIdxProcessed = -1;

        rec.onstart = () => {
          if (!mountedRef.current) return;
          restartAttemptRef.current = 0;
          setListening(true);
          setRestarting(false);
          setErrorMessage(null);
          notifySessionTimerActivity();
          publishMicDiagnostics({
            state: "listening",
            restarts: restartCountRef.current,
          });
        };

        rec.onresult = (evt) => {
          if (!mountedRef.current) return;
          let finalAdd = "";
          let interim = "";
          const startIdx = Math.max(0, evt.resultIndex ?? 0);

          for (let i = startIdx; i < evt.results.length; i++) {
            const row = evt.results[i];
            const piece = row?.[0]?.transcript ?? "";
            if (!piece) continue;
            if (row?.isFinal) {
              if (i > lastFinalIdxProcessed) {
                lastFinalIdxProcessed = i;
                finalAdd = appendTranscript(finalAdd, piece);
              }
            } else {
              interim = appendTranscript(interim, piece);
            }
          }

          if (finalAdd || interim) {
            notifySessionTimerActivity();
            setResultTick((t) => t + 1);
          }
          setInterimTranscript(interim);
          if (finalAdd) {
            const nextFull = appendTranscript(finalTranscriptRef.current, finalAdd);
            finalTranscriptRef.current = nextFull;
            setTranscript(nextFull);
            setInterimTranscript("");
            onFinalRef.current?.(finalAdd, nextFull);
            if (!useContinuous) {
              wantListeningRef.current = false;
              setListening(false);
              setRestarting(false);
              publishMicDiagnostics({ state: "stopped", restarts: restartCountRef.current });
            }
          }
        };

        rec.onerror = (evt) => {
          if (!mountedRef.current) return;
          const code = evt?.error ?? "unknown";
          setLastErrorCode(code);
          logPerfEvent("mic:error", code);

          const mapped = buildSpeechErrorState(code, isPreviewIframe);
          if (mapped.message) {
            setErrorMessage(mapped.message);
          }
          if (mapped.shouldOpenTypedFallback) {
            setShouldFallbackToText(true);
          }
          publishMicDiagnostics({
            state: mapped.fatal ? "error" : wantListeningRef.current ? "listening" : "stopped",
            restarts: restartCountRef.current,
            lastError: code,
          });

          if (mapped.fatal) {
            wantListeningRef.current = false;
            clearRestartTimer();
            setListening(false);
            setRestarting(false);
            if (code === "not-allowed" || code === "service-not-allowed") {
              setPermissionState("denied");
            }
          }
        };

        rec.onend = () => {
          if (!mountedRef.current) return;
          // Detach ended instance cleanly; never erase finalTranscriptRef
          if (recRef.current === rec) {
            rec.onstart = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            recRef.current = null;
          }
          setInterimTranscript("");

          if (!wantListeningRef.current || !useContinuous) {
            setListening(false);
            setRestarting(false);
            publishMicDiagnostics({ state: "stopped", restarts: restartCountRef.current });
            return;
          }

          const now = Date.now();
          restartTimestampsRef.current = [
            ...restartTimestampsRef.current.filter((t) => now - t <= 6000),
            now,
          ];
          if (isRestartStorm(restartTimestampsRef.current, now, 12, 6000)) {
            wantListeningRef.current = false;
            setListening(false);
            setRestarting(false);
            setErrorMessage(
              "Speech recognition kept disconnecting. Check your microphone or tap Start again.",
            );
            setShouldFallbackToText(true);
            publishMicDiagnostics({
              state: "error",
              restarts: restartCountRef.current,
              lastError: "restart-storm",
            });
            return;
          }

          const attempt = restartAttemptRef.current;
          restartAttemptRef.current = attempt + 1;
          restartCountRef.current += 1;
          setRestartCount(restartCountRef.current);
          setRestarting(true);
          publishMicDiagnostics({
            state: "restarting",
            restarts: restartCountRef.current,
          });
          logPerfEvent("mic:autoRestart", `restart #${restartCountRef.current}`);

          const delayMs = Math.min(800, Math.round(160 * Math.pow(1.5, attempt)));
          restartTimerRef.current = setTimeout(() => {
            restartTimerRef.current = null;
            if (!mountedRef.current || !wantListeningRef.current) {
              if (mountedRef.current) {
                setListening(false);
                setRestarting(false);
              }
              return;
            }
            startSession(useContinuous, true);
          }, delayMs);
        };

        recRef.current = rec;
        rec.start();
        setListening(true);
        return true;
      } catch (err) {
        wantListeningRef.current = false;
        setListening(false);
        setRestarting(false);
        setShouldFallbackToText(true);
        const msg = err instanceof Error ? err.message : "start-failed";
        setLastErrorCode(msg);
        setErrorMessage("Could not start microphone. Type your response below instead.");
        publishMicDiagnostics({
          state: "error",
          restarts: restartCountRef.current,
          lastError: msg,
        });
        return false;
      }
    },
    [continuous, interimResults, lang, isPreviewIframe, clearRestartTimer, detachRecognition],
  );

  const start = useCallback(
    async (opts?: { continuous?: boolean }) => {
      const perm = await refreshPermissionState();
      if (perm === "denied") {
        const msg = resolvePermissionGuidance({
          supported: getRecognitionConstructor() !== null,
          permissionState: "denied",
          isPreviewIframe,
        });
        setErrorMessage(msg);
        setShouldFallbackToText(true);
        publishMicDiagnostics({ state: "error", lastError: "permission-denied" });
        return false;
      }
      return startSession(opts?.continuous, false);
    },
    [refreshPermissionState, isPreviewIframe, startSession],
  );

  const retryPermission = useCallback(async () => {
    setErrorMessage(null);
    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        if (mountedRef.current) setPermissionState("granted");
      } catch {
        const perm = await refreshPermissionState();
        if (mountedRef.current) {
          setPermissionState(perm === "unknown" ? "denied" : perm);
          setErrorMessage(
            resolvePermissionGuidance({
              supported: getRecognitionConstructor() !== null,
              permissionState: "denied",
              isPreviewIframe,
            }),
          );
          setShouldFallbackToText(true);
        }
        return false;
      }
    }
    return startSession(activeContinuousRef.current, false);
  }, [refreshPermissionState, isPreviewIframe, startSession]);

  const resetTranscript = useCallback((next = "") => {
    finalTranscriptRef.current = next;
    setTranscript(next);
    setInterimTranscript("");
    setResultTick(0);
  }, []);

  return {
    supported,
    permissionState,
    isPreviewIframe,
    listening: listening || restarting,
    restarting,
    restartCount,
    lastErrorCode,
    transcript,
    interimTranscript,
    resultTick,
    displayTranscript: normalizeCombinedTranscript(transcript, interimTranscript),
    errorMessage,
    permissionGuidance: resolvePermissionGuidance({
      supported,
      permissionState,
      isPreviewIframe,
    }),
    shouldFallbackToText,
    setShouldFallbackToText,
    setTranscript: resetTranscript,
    start,
    stop,
    retryPermission,
  };
}
