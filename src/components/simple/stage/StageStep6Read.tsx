import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { StoryPart } from "@/lib/simple/schemas";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { safeCancelSynth } from "@/lib/simple/audio/safe-start";
import {
  DEFAULT_PICK_COLUMN_WIDTH_PX,
  TEXT_SIZE_DEFAULT_LEVEL,
  buildStoryParagraphs,
  clampTextSizeLevel,
  measureParagraphLastLineAlignment,
  textSizeLevelToPx,
} from "@/lib/simple/pick-words-layout";
import {
  checkMicAvailability,
  createReadingRecorder,
  evaluateReadingAttempt,
  getReadingHistory,
  saveSuccessfulReadingAttempt,
  type ReadingAttempt,
  type ReadingRecorder,
} from "@/lib/simple/reading-recorder";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export const RESULT_TIMER_HOLD_MS = 3000;
export const RESULT_TIMER_EXIT_MS = 700;
export const CHOICE_SPLIT_ANIM_MS = 320;
export const REDUCED_MOTION_MS = 150;

export type Step6CircleState = "idle" | "recording" | "success" | "failed" | "choice";
export type Step6TimerState = "recording" | "success" | "failed";
export type Step6TimerPhase = "hidden" | "recording" | "result-hold" | "result-exiting";

function formatZeroPaddedMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function isReducedMotionActive(rootEl: HTMLElement | null): boolean {
  const simpleRoot = rootEl?.closest(".dh-simple") ?? document.querySelector(".dh-simple");
  const mode = simpleRoot?.getAttribute("data-motion");
  if (mode === "reduce") return true;
  if (mode === "always") return false;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

function cancelAllSpeech(): void {
  audioManager.stop();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      safeCancelSynth(window.speechSynthesis as unknown as never);
    } catch {
      // ignore speechSynthesis cancel errors in restricted environments
    }
  }
}

function Step6CheckSvg({
  strokeColor = "#06231a",
  strokeWidth = 6,
  className = "",
}: {
  strokeColor?: string;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 60 60" fill="none" aria-hidden="true" className={className}>
      <path
        d="M15 31.5L25 41.5L45 19.5"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Step6RedoSvg({
  strokeColor = "#06231a",
  strokeWidth = 5,
  className = "",
}: {
  strokeColor?: string;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 60 60" fill="none" aria-hidden="true" className={className}>
      <path
        d="M42.6 34.8A13.6 13.6 0 1 1 39.8 20.4"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M40.8 13.6L40.4 21.4L32.6 21"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface StageStep6ReadProps {
  story: StoryPart;
  sessionPaused?: boolean;
  textSizeLevel?: number;
  onChangeTextSizeLevel?: (nextLevel: number) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

export function StageStep6Read({
  story,
  sessionPaused = false,
  textSizeLevel: propTextSizeLevel,
  onChangeTextSizeLevel,
  onBackStep,
  onCompleteStep,
}: StageStep6ReadProps) {
  const storeTextSizeLevel = useSimpleStoreSelector(
    (s) => s.settings.textSizeLevel ?? TEXT_SIZE_DEFAULT_LEVEL,
  );
  const { updateSettings } = useSimpleStoreActions();

  const effectiveSizeLevel = clampTextSizeLevel(propTextSizeLevel ?? storeTextSizeLevel);
  const fontSizePx = textSizeLevelToPx(effectiveSizeLevel);
  const fontStyle: CSSProperties = useMemo(() => ({ fontSize: `${fontSizePx}px` }), [fontSizePx]);

  const setTextSizeLevel = useCallback(
    (nextLevel: number) => {
      const clamped = clampTextSizeLevel(nextLevel);
      if (onChangeTextSizeLevel) {
        onChangeTextSizeLevel(clamped);
      } else {
        void updateSettings({ textSizeLevel: clamped });
      }
    },
    [onChangeTextSizeLevel, updateSettings],
  );

  const paragraphs = useMemo(() => buildStoryParagraphs(story), [story]);
  const fullStoryText = useMemo(() => paragraphs.map((p) => p.text).join(" "), [paragraphs]);

  const [circleState, setCircleState] = useState<Step6CircleState>("idle");
  const [hasPriorSuccess, setHasPriorSuccess] = useState(false);
  const [choiceClosing, setChoiceClosing] = useState(false);

  const [timerPhase, setTimerPhase] = useState<Step6TimerPhase>("hidden");
  const [timerState, setTimerState] = useState<Step6TimerState>("recording");
  const [elapsedMs, setElapsedMs] = useState(0);

  const [micUnavailable, setMicUnavailable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollZoneRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const circleBtnRef = useRef<HTMLButtonElement | null>(null);
  const choiceContainerRef = useRef<HTMLDivElement | null>(null);

  const mountedRef = useRef(true);
  const hasInteractedRef = useRef(false);
  const recorderRef = useRef<ReadingRecorder | null>(null);
  const displayIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resultHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const choiceCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const transitionLockRef = useRef(false);
  const advancingRef = useRef(false);
  const circleStateRef = useRef(circleState);
  circleStateRef.current = circleState;
  const hasPriorSuccessRef = useRef(hasPriorSuccess);
  hasPriorSuccessRef.current = hasPriorSuccess;
  const choiceClosingRef = useRef(choiceClosing);
  choiceClosingRef.current = choiceClosing;
  const sessionPausedRef = useRef(sessionPaused);
  sessionPausedRef.current = sessionPaused;

  const clearDisplayInterval = useCallback(() => {
    if (displayIntervalRef.current !== null) {
      clearInterval(displayIntervalRef.current);
      displayIntervalRef.current = null;
    }
  }, []);

  const clearResultTimers = useCallback(() => {
    if (resultHoldTimerRef.current !== null) {
      clearTimeout(resultHoldTimerRef.current);
      resultHoldTimerRef.current = null;
    }
    if (resultExitTimerRef.current !== null) {
      clearTimeout(resultExitTimerRef.current);
      resultExitTimerRef.current = null;
    }
  }, []);

  const clearChoiceTimer = useCallback(() => {
    if (choiceCloseTimerRef.current !== null) {
      clearTimeout(choiceCloseTimerRef.current);
      choiceCloseTimerRef.current = null;
    }
  }, []);

  const hideResultTimerImmediately = useCallback(() => {
    clearResultTimers();
    setTimerPhase("hidden");
  }, [clearResultTimers]);

  const scheduleResultTimerDismissal = useCallback(() => {
    clearResultTimers();
    const reduced = isReducedMotionActive(rootRef.current);
    const exitMs = reduced ? REDUCED_MOTION_MS : RESULT_TIMER_EXIT_MS;

    resultHoldTimerRef.current = setTimeout(() => {
      resultHoldTimerRef.current = null;
      if (!mountedRef.current) return;
      setTimerPhase("result-exiting");
      resultExitTimerRef.current = setTimeout(() => {
        resultExitTimerRef.current = null;
        if (!mountedRef.current) return;
        setTimerPhase("hidden");
      }, exitMs);
    }, RESULT_TIMER_HOLD_MS);
  }, [clearResultTimers]);

  const startDisplayInterval = useCallback(() => {
    clearDisplayInterval();
    displayIntervalRef.current = setInterval(() => {
      const rec = recorderRef.current;
      if (!rec || !mountedRef.current) return;
      setElapsedMs(rec.getElapsedMs());
    }, 200);
  }, [clearDisplayInterval]);

  const processCompletedAttempt = useCallback(
    async (attempt: ReadingAttempt | null, options?: { skipResultUi?: boolean }) => {
      if (!attempt) {
        if (mountedRef.current && !options?.skipResultUi) {
          setCircleState("failed");
          setTimerState("failed");
          setElapsedMs(0);
          setTimerPhase("result-hold");
          scheduleResultTimerDismissal();
        }
        return;
      }

      const evaluation = evaluateReadingAttempt(attempt, fullStoryText);
      if (evaluation.ok) {
        await saveSuccessfulReadingAttempt({
          attempt,
          wordCount: evaluation.storyWordCount,
          wpm: evaluation.wpm,
          recognizedRatio: evaluation.recognizedRatio,
        });
      }

      if (!mountedRef.current || options?.skipResultUi) return;

      setElapsedMs(attempt.durationMs);
      if (evaluation.ok) {
        setHasPriorSuccess(true);
        setCircleState("success");
        setTimerState("success");
      } else {
        setCircleState("failed");
        setTimerState("failed");
      }
      setTimerPhase("result-hold");
      scheduleResultTimerDismissal();
    },
    [fullStoryText, scheduleResultTimerDismissal],
  );

  // Cancel any prior TTS/audio on mount, check mic & prior success history, and clean up all resources on unmount
  useEffect(() => {
    mountedRef.current = true;
    hasInteractedRef.current = false;
    cancelAllSpeech();

    void checkMicAvailability().then((status) => {
      if (!mountedRef.current) return;
      if (!status.available) {
        setMicUnavailable(true);
      }
    });

    void getReadingHistory(story.id).then((history) => {
      if (!mountedRef.current) return;
      if (history.length > 0 && !hasInteractedRef.current && circleStateRef.current === "idle") {
        setHasPriorSuccess(true);
        setCircleState("success");
      }
    });

    return () => {
      mountedRef.current = false;
      clearDisplayInterval();
      clearResultTimers();
      clearChoiceTimer();
      if (recorderRef.current) {
        recorderRef.current.dispose();
        recorderRef.current = null;
      }
      cancelAllSpeech();
    };
  }, [clearChoiceTimer, clearDisplayInterval, clearResultTimers, story.id]);

  // Re-check justify last-line alignment on mount, resize, or Aa text size change
  useIsomorphicLayoutEffect(() => {
    const syncLastLines = () => {
      const zoneEl = scrollZoneRef.current;
      if (!zoneEl) return;
      const colWidth =
        columnRef.current?.clientWidth || zoneEl.clientWidth || DEFAULT_PICK_COLUMN_WIDTH_PX;
      const pEls = zoneEl.querySelectorAll<HTMLElement>("[data-pick-para]");
      for (const pEl of pEls) {
        measureParagraphLastLineAlignment(pEl, colWidth);
      }
    };

    syncLastLines();

    if (typeof window !== "undefined") {
      window.addEventListener("resize", syncLastLines);
    }

    const colEl = columnRef.current;
    const observer =
      typeof ResizeObserver === "function" && colEl
        ? new ResizeObserver(() => {
            syncLastLines();
          })
        : null;
    if (observer && colEl) {
      observer.observe(colEl);
    }

    return () => {
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", syncLastLines);
      }
    };
  }, [paragraphs, fontSizePx]);

  // Support Ctrl++/Ctrl+-/Ctrl+wheel text size shortcuts consistent with Step 2 & Step 3
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (
          event.key === "+" ||
          event.key === "=" ||
          event.code === "Equal" ||
          event.code === "NumpadAdd"
        ) {
          event.preventDefault();
          setTextSizeLevel(effectiveSizeLevel + 1);
          return;
        }
        if (
          event.key === "-" ||
          event.key === "_" ||
          event.code === "Minus" ||
          event.code === "NumpadSubtract"
        ) {
          event.preventDefault();
          setTextSizeLevel(effectiveSizeLevel - 1);
        }
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (event.deltaY < 0) {
          setTextSizeLevel(effectiveSizeLevel + 1);
        } else if (event.deltaY > 0) {
          setTextSizeLevel(effectiveSizeLevel - 1);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [effectiveSizeLevel, setTextSizeLevel]);

  // Freeze/resume active recording cleanly when the session Pause header toggle changes
  useEffect(() => {
    const rec = recorderRef.current;
    if (!rec || !rec.isRecording()) return;

    if (sessionPaused) {
      rec.pause();
      clearDisplayInterval();
      setElapsedMs(rec.getElapsedMs());
    } else {
      rec.resume();
      startDisplayInterval();
    }
  }, [sessionPaused, clearDisplayInterval, startDisplayInterval]);

  const startRecording = useCallback(async () => {
    if (
      transitionLockRef.current ||
      circleStateRef.current === "recording" ||
      micUnavailable ||
      sessionPausedRef.current
    ) {
      return;
    }
    hasInteractedRef.current = true;
    transitionLockRef.current = true;
    setIsBusy(true);
    clearChoiceTimer();
    setChoiceClosing(false);
    hideResultTimerImmediately();
    cancelAllSpeech();

    const recorder = createReadingRecorder({
      storyId: story.id,
      onMicUnavailable: () => {
        if (mountedRef.current) {
          setMicUnavailable(true);
        }
      },
      onAutoStop: (attempt) => {
        clearDisplayInterval();
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        recorder.dispose();
        void processCompletedAttempt(attempt);
      },
    });
    recorderRef.current = recorder;

    const started = await recorder.start();
    if (!mountedRef.current) {
      recorder.dispose();
      if (recorderRef.current === recorder) {
        recorderRef.current = null;
      }
      transitionLockRef.current = false;
      return;
    }

    if (!started) {
      recorder.dispose();
      if (recorderRef.current === recorder) {
        recorderRef.current = null;
      }
      transitionLockRef.current = false;
      setIsBusy(false);
      return;
    }

    setCircleState("recording");
    setTimerState("recording");
    setElapsedMs(0);
    setTimerPhase("recording");

    if (sessionPausedRef.current) {
      recorder.pause();
    } else {
      startDisplayInterval();
    }

    transitionLockRef.current = false;
    setIsBusy(false);
  }, [
    clearChoiceTimer,
    clearDisplayInterval,
    hideResultTimerImmediately,
    micUnavailable,
    processCompletedAttempt,
    startDisplayInterval,
    story.id,
  ]);

  const stopRecording = useCallback(
    async (options?: { skipResultUi?: boolean }) => {
      const recorder = recorderRef.current;
      if (!recorder || transitionLockRef.current) return;

      transitionLockRef.current = true;
      setIsBusy(true);
      clearDisplayInterval();

      let attempt: ReadingAttempt | null = null;
      try {
        attempt = await recorder.stop();
      } finally {
        recorder.dispose();
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        if (mountedRef.current) {
          setIsBusy(false);
        }
        transitionLockRef.current = false;
      }

      await processCompletedAttempt(attempt, options);
    },
    [clearDisplayInterval, processCompletedAttempt],
  );

  const closeChoiceToSuccess = useCallback(() => {
    if (circleStateRef.current !== "choice" || choiceClosingRef.current) return;
    clearChoiceTimer();
    const reduced = isReducedMotionActive(rootRef.current);
    const closeMs = reduced ? REDUCED_MOTION_MS : CHOICE_SPLIT_ANIM_MS;
    setChoiceClosing(true);
    choiceCloseTimerRef.current = setTimeout(() => {
      choiceCloseTimerRef.current = null;
      if (!mountedRef.current) return;
      setChoiceClosing(false);
      setCircleState(hasPriorSuccessRef.current ? "success" : "idle");
    }, closeMs);
  }, [clearChoiceTimer]);

  // Outside click and Escape return "choice" cleanly to "success"
  useEffect(() => {
    if (circleState !== "choice" || choiceClosing) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && choiceContainerRef.current?.contains(target)) {
        return;
      }
      closeChoiceToSuccess();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeChoiceToSuccess();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [choiceClosing, circleState, closeChoiceToSuccess]);

  const handleMainCircleClick = useCallback(async () => {
    hasInteractedRef.current = true;
    const state = circleStateRef.current;

    if (state === "recording") {
      await stopRecording();
      return;
    }

    if (state === "success" || (state === "idle" && hasPriorSuccessRef.current)) {
      hideResultTimerImmediately();
      clearChoiceTimer();
      setChoiceClosing(false);
      setCircleState("choice");
      return;
    }

    await startRecording();
  }, [clearChoiceTimer, hideResultTimerImmediately, startRecording, stopRecording]);

  // Enter stops ONLY while recording
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat) return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (circleStateRef.current !== "recording" || sessionPausedRef.current) return;

      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target) {
        if (target.closest('[role="dialog"], [role="alertdialog"]')) return;
        const btn = target.closest("button");
        if (btn && btn !== circleBtnRef.current) return;
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      event.preventDefault();
      void stopRecording();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stopRecording]);

  const handleFooterBack = useCallback(() => {
    clearDisplayInterval();
    clearResultTimers();
    clearChoiceTimer();
    if (recorderRef.current) {
      recorderRef.current.dispose();
      recorderRef.current = null;
    }
    setTimerPhase("hidden");
    setElapsedMs(0);
    setCircleState(hasPriorSuccessRef.current ? "success" : "idle");
    onBackStep?.();
  }, [clearChoiceTimer, clearDisplayInterval, clearResultTimers, onBackStep]);

  const handleFooterNext = useCallback(() => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    clearResultTimers();
    clearChoiceTimer();

    const finishAdvance = () => {
      if (mountedRef.current) {
        onCompleteStep();
      }
      advancingRef.current = false;
    };

    if (recorderRef.current && circleStateRef.current === "recording") {
      void stopRecording({ skipResultUi: true }).then(finishAdvance, finishAdvance);
      return;
    }

    finishAdvance();
  }, [clearChoiceTimer, clearResultTimers, onCompleteStep, stopRecording]);

  useRegisterSessionFooter(
    {
      backLabel: "Back",
      onBack: handleFooterBack,
      backDisabled: !onBackStep,
      primaryLabel: "Next",
      onPrimary: handleFooterNext,
      primaryDisabled: false,
      hideCenterStat: true,
      hideArrowHint: true,
    },
    [handleFooterBack, handleFooterNext, onBackStep],
  );

  const formattedTime = formatZeroPaddedMmSs(elapsedMs / 1000);
  const isRecording = circleState === "recording";
  const showTimerPill = circleState !== "choice" && timerPhase !== "hidden";

  const mainCircleAriaLabel =
    circleState === "recording"
      ? "Stop recording"
      : circleState === "success"
        ? "Keep or redo recording"
        : circleState === "failed"
          ? "Redo recording"
          : "Start recording";

  return (
    <div
      ref={rootRef}
      data-testid="step6-read-root"
      data-circle-state={circleState}
      dir="ltr"
      className="relative flex h-full min-h-0 w-full flex-col overflow-visible"
    >
      <div
        ref={scrollZoneRef}
        data-testid="step6-read-text-surface"
        dir="ltr"
        className="dh-read-scroll-zone flex-1 min-h-0 select-none"
      >
        <div ref={columnRef} className="dh-pick-column">
          {paragraphs.map((para, pIdx) => (
            <p key={para.id} data-pick-para={pIdx} className="dh-pick-paragraph" style={fontStyle}>
              {para.text}
            </p>
          ))}
        </div>
      </div>

      {/* Static bottom gradient between scrolling story text and bottom controls */}
      <div
        aria-hidden="true"
        data-testid="step6-read-gradient"
        className="dh-read-gradient pointer-events-none absolute -inset-x-10 -bottom-3 z-10 lg:-bottom-4"
      />

      {/* Bottom-centered green record / result / keep-or-redo controls + mm:ss pill */}
      <div
        data-testid="step6-read-controls"
        className="pointer-events-none absolute inset-x-0 -bottom-3 z-20 flex flex-col items-center lg:-bottom-4"
      >
        <div
          style={{ marginBottom: "clamp(82px, 13.1vh, 106px)" }}
          className="relative flex flex-col items-center"
        >
          {circleState === "choice" ? (
            <div
              ref={choiceContainerRef}
              data-testid="step6-choice-circles"
              className="pointer-events-auto flex min-h-[clamp(128px,34vw,176px)] items-center justify-center gap-[clamp(24px,6vw,56px)]"
            >
              {/* Left circle: Keep */}
              <div
                data-closing={choiceClosing ? "true" : "false"}
                className="dh-read-choice-left flex size-[clamp(96px,26vw,120px)] items-center justify-center"
              >
                <button
                  type="button"
                  data-testid="step6-choice-keep"
                  aria-label="Keep recording"
                  disabled={choiceClosing}
                  onClick={closeChoiceToSuccess}
                  className="relative flex size-full cursor-pointer items-center justify-center rounded-full bg-[#1a3d2d] transition-opacity hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34d880]"
                >
                  <span className="flex size-[76.67%] items-center justify-center rounded-full bg-[#34d880]">
                    <Step6CheckSvg
                      strokeColor="#06231a"
                      strokeWidth={6}
                      className="size-[43.48%]"
                    />
                  </span>
                </button>
              </div>

              {/* Right circle: Redo */}
              <div
                data-closing={choiceClosing ? "true" : "false"}
                className="dh-read-choice-right flex size-[clamp(96px,26vw,120px)] items-center justify-center"
              >
                <button
                  type="button"
                  data-testid="step6-choice-redo"
                  aria-label="Redo recording"
                  disabled={choiceClosing || micUnavailable || isBusy}
                  onClick={() => void startRecording()}
                  className={`relative flex size-full items-center justify-center rounded-full bg-[#1a3d2d] transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34d880] ${
                    micUnavailable
                      ? "cursor-not-allowed opacity-40"
                      : "cursor-pointer hover:brightness-105"
                  }`}
                >
                  <span className="flex size-[76.67%] items-center justify-center rounded-full border-[1.5px] border-[#2a6b48] bg-[#151315]">
                    <Step6RedoSvg strokeColor="#34d880" strokeWidth={5} className="size-[43.48%]" />
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="relative flex size-[clamp(128px,34vw,176px)] items-center justify-center">
              {isRecording && (
                <>
                  <span
                    aria-hidden="true"
                    data-testid="step6-pulse-ring-1"
                    data-paused={sessionPaused ? "true" : "false"}
                    className="dh-read-pulse-ring"
                  />
                  <span
                    aria-hidden="true"
                    data-testid="step6-pulse-ring-2"
                    data-paused={sessionPaused ? "true" : "false"}
                    className="dh-read-pulse-ring dh-read-pulse-ring-2"
                  />
                </>
              )}

              <button
                ref={circleBtnRef}
                type="button"
                data-testid="step6-record-circle"
                aria-label={mainCircleAriaLabel}
                aria-pressed={isRecording}
                aria-disabled={micUnavailable || isBusy ? "true" : undefined}
                disabled={micUnavailable || isBusy}
                onClick={() => void handleMainCircleClick()}
                className={`pointer-events-auto relative flex size-full items-center justify-center rounded-full bg-[#1a3d2d] transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34d880] ${
                  isRecording ? "border border-[#34d880]/30" : ""
                } ${
                  micUnavailable
                    ? "cursor-not-allowed opacity-40"
                    : "cursor-pointer hover:brightness-105"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="flex size-[78.41%] items-center justify-center rounded-full bg-[#34d880]"
                >
                  {circleState === "success" && (
                    <span
                      data-testid="step6-icon-check"
                      className="dh-read-icon-in flex size-[43.48%] items-center justify-center"
                    >
                      <Step6CheckSvg strokeColor="#06231a" strokeWidth={6} className="size-full" />
                    </span>
                  )}
                  {circleState === "failed" && (
                    <span
                      data-testid="step6-icon-redo"
                      className="dh-read-icon-in flex size-[43.48%] items-center justify-center"
                    >
                      <Step6RedoSvg strokeColor="#06231a" strokeWidth={5} className="size-full" />
                    </span>
                  )}
                </span>
              </button>
            </div>
          )}

          {showTimerPill && (
            <div
              style={{ top: "calc(100% + clamp(14px, 3vh, 26px))" }}
              className="pointer-events-none absolute inset-x-0 flex justify-center"
            >
              <div
                data-testid="step6-timer-pill"
                data-timer-state={timerState}
                data-timer-exiting={timerPhase === "result-exiting" ? "true" : "false"}
                aria-live="off"
                className="dh-read-timer-pill relative flex h-[46px] min-w-[128px] shrink-0 items-center justify-center overflow-hidden rounded-[23px] px-4"
              >
                {/* Stacked opacity layer 1: Recording (dark) */}
                <span
                  aria-hidden="true"
                  className={`dh-read-timer-layer pointer-events-none absolute inset-0 rounded-[23px] border border-[#262224] bg-[#151315] ${
                    timerState === "recording" ? "opacity-100" : "opacity-0"
                  }`}
                />
                {/* Stacked opacity layer 2: Success (green) */}
                <span
                  aria-hidden="true"
                  className={`dh-read-timer-layer pointer-events-none absolute inset-0 rounded-[23px] border border-[#1f6b45] bg-[#0f2a1c] ${
                    timerState === "success" ? "opacity-100" : "opacity-0"
                  }`}
                />
                {/* Stacked opacity layer 3: Failed (red) */}
                <span
                  aria-hidden="true"
                  className={`dh-read-timer-layer pointer-events-none absolute inset-0 rounded-[23px] border border-[#6b2428] bg-[#2a1214] ${
                    timerState === "failed" ? "opacity-100" : "opacity-0"
                  }`}
                />

                <div className="relative z-10 flex items-center justify-center gap-2.5">
                  <span aria-hidden="true" className="relative size-2 shrink-0">
                    <span
                      className={`dh-read-timer-layer absolute inset-0 rounded-full bg-[#34d880] shadow-[0_0_0_4px_rgba(52,216,128,0.2)] ${
                        timerState === "failed" ? "opacity-0" : "opacity-100"
                      }`}
                    />
                    <span
                      className={`dh-read-timer-layer absolute inset-0 rounded-full bg-[#ff5d5d] shadow-[0_0_0_4px_rgba(255,93,93,0.2)] ${
                        timerState === "failed" ? "opacity-100" : "opacity-0"
                      }`}
                    />
                  </span>

                  <span className="relative dh-simple-tabular text-[22px] font-bold leading-none">
                    <span
                      className={`dh-read-timer-layer text-[#f4f1f0] ${
                        timerState === "recording" ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      {formattedTime}
                    </span>
                    <span
                      aria-hidden="true"
                      data-time={formattedTime}
                      className={`dh-read-timer-layer dh-read-timer-time-overlay pointer-events-none absolute inset-0 text-[#34d880] ${
                        timerState === "success" ? "opacity-100" : "opacity-0"
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      data-time={formattedTime}
                      className={`dh-read-timer-layer dh-read-timer-time-overlay pointer-events-none absolute inset-0 text-[#ff5d5d] ${
                        timerState === "failed" ? "opacity-100" : "opacity-0"
                      }`}
                    />
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
