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
  type ReadingRecorder,
} from "@/lib/simple/reading-recorder";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function formatZeroPaddedMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface StageStep6ReadProps {
  story: StoryPart;
  sessionPaused?: boolean;
  textSizeLevel?: number;
  onChangeTextSizeLevel?: (nextLevel: number) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

function cancelAllSpeech(): void {
  audioManager.stop();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore speechSynthesis cancel errors in restricted environments
    }
  }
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

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [micUnavailable, setMicUnavailable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollZoneRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const circleBtnRef = useRef<HTMLButtonElement | null>(null);

  const mountedRef = useRef(true);
  const recorderRef = useRef<ReadingRecorder | null>(null);
  const displayIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const transitionLockRef = useRef(false);
  const advancingRef = useRef(false);
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const sessionPausedRef = useRef(sessionPaused);
  sessionPausedRef.current = sessionPaused;

  const clearDisplayInterval = useCallback(() => {
    if (displayIntervalRef.current !== null) {
      clearInterval(displayIntervalRef.current);
      displayIntervalRef.current = null;
    }
  }, []);

  const startDisplayInterval = useCallback(() => {
    clearDisplayInterval();
    displayIntervalRef.current = setInterval(() => {
      const rec = recorderRef.current;
      if (!rec || !mountedRef.current) return;
      setElapsedMs(rec.getElapsedMs());
    }, 200);
  }, [clearDisplayInterval]);

  // Cancel any prior TTS/audio on mount and dispose everything cleanly on unmount
  useEffect(() => {
    mountedRef.current = true;
    cancelAllSpeech();

    void checkMicAvailability().then((status) => {
      if (!mountedRef.current) return;
      if (!status.available) {
        setMicUnavailable(true);
      }
    });

    return () => {
      mountedRef.current = false;
      clearDisplayInterval();
      if (recorderRef.current) {
        recorderRef.current.dispose();
        recorderRef.current = null;
      }
      cancelAllSpeech();
    };
  }, [clearDisplayInterval]);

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
      isRecordingRef.current ||
      micUnavailable ||
      sessionPausedRef.current
    ) {
      return;
    }
    transitionLockRef.current = true;
    setIsBusy(true);
    cancelAllSpeech();

    const recorder = createReadingRecorder({
      storyId: story.id,
      onMicUnavailable: () => {
        if (mountedRef.current) {
          setMicUnavailable(true);
        }
      },
      onAutoStop: () => {
        clearDisplayInterval();
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        if (mountedRef.current) {
          setIsRecording(false);
          setElapsedMs(0);
        }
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

    setIsRecording(true);
    setElapsedMs(0);

    if (sessionPausedRef.current) {
      recorder.pause();
    } else {
      startDisplayInterval();
    }

    transitionLockRef.current = false;
    setIsBusy(false);
  }, [clearDisplayInterval, micUnavailable, startDisplayInterval, story.id]);

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || transitionLockRef.current) return;

    transitionLockRef.current = true;
    setIsBusy(true);
    clearDisplayInterval();

    try {
      await recorder.stop();
    } finally {
      recorder.dispose();
      if (recorderRef.current === recorder) {
        recorderRef.current = null;
      }
      if (mountedRef.current) {
        setIsRecording(false);
        setElapsedMs(0);
        setIsBusy(false);
      }
      transitionLockRef.current = false;
    }
  }, [clearDisplayInterval]);

  const handleCircleClick = useCallback(async () => {
    if (isRecordingRef.current) {
      await stopRecording();
    } else {
      await startRecording();
    }
  }, [startRecording, stopRecording]);

  // Enter stops ONLY while recording
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat) return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (!isRecordingRef.current || sessionPausedRef.current) return;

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
    if (recorderRef.current) {
      recorderRef.current.dispose();
      recorderRef.current = null;
    }
    setIsRecording(false);
    setElapsedMs(0);
    onBackStep?.();
  }, [clearDisplayInterval, onBackStep]);

  const handleFooterNext = useCallback(() => {
    if (advancingRef.current) return;
    advancingRef.current = true;

    const finishAdvance = () => {
      if (mountedRef.current) {
        onCompleteStep();
      }
      advancingRef.current = false;
    };

    if (recorderRef.current && isRecordingRef.current) {
      void stopRecording().then(finishAdvance, finishAdvance);
      return;
    }

    finishAdvance();
  }, [onCompleteStep, stopRecording]);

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

  return (
    <div
      ref={rootRef}
      data-testid="step6-read-root"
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

      {/* Static bottom gradient between scrolling story text and green circle/timer */}
      <div
        aria-hidden="true"
        data-testid="step6-read-gradient"
        className="dh-read-gradient pointer-events-none absolute -inset-x-10 -bottom-3 z-10 lg:-bottom-4"
      />

      {/* Bottom-centered green record circle + recording timer pill */}
      <div
        data-testid="step6-read-controls"
        className="pointer-events-none absolute inset-x-0 -bottom-3 z-20 flex flex-col items-center lg:-bottom-4"
      >
        <div
          style={{ marginBottom: "clamp(82px, 13.1vh, 106px)" }}
          className="relative flex flex-col items-center"
        >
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
              aria-label={isRecording ? "Stop recording" : "Start recording"}
              aria-pressed={isRecording}
              aria-disabled={micUnavailable || isBusy ? "true" : undefined}
              disabled={micUnavailable || isBusy}
              onClick={() => void handleCircleClick()}
              className={`pointer-events-auto relative flex size-full items-center justify-center rounded-full bg-[#1a3d2d] transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34d880] ${
                isRecording ? "border border-[#34d880]/30" : ""
              } ${
                micUnavailable
                  ? "cursor-not-allowed opacity-40"
                  : "cursor-pointer hover:brightness-105"
              }`}
            >
              <span aria-hidden="true" className="size-[78.41%] rounded-full bg-[#34d880]" />
            </button>
          </div>

          {isRecording && (
            <div
              style={{ top: "calc(100% + clamp(14px, 3vh, 26px))" }}
              className="pointer-events-none absolute inset-x-0 flex justify-center"
            >
              <div
                data-testid="step6-timer-pill"
                aria-live="off"
                className="dh-read-timer-pill flex h-[46px] min-w-[128px] shrink-0 items-center justify-center gap-2.5 rounded-[23px] border border-[#262224] bg-[#151315] px-4"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-[#34d880] shadow-[0_0_0_4px_rgba(52,216,128,0.2)]"
                />
                <span className="dh-simple-tabular text-[22px] font-bold leading-none text-[#f4f1f0]">
                  {formatZeroPaddedMmSs(elapsedMs / 1000)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
