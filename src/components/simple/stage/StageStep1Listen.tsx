import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import type { SkipIntervalSec, StoryPart } from "@/lib/simple/schemas";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import {
  useSubtitleElapsed,
  useSubtitlePlayer,
  type SubtitlePlayerController,
} from "@/lib/simple/subtitle-player";
import { STEP1_SPEED_PRESETS, normalizePlaybackRate } from "@/lib/simple/subtitle-timing";
import { formatMmSs } from "@/lib/simple/session-timer";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";
import { StoryCoverCard } from "@/components/simple/stage/StoryCoverCard";
import { SpeedPopoverControl } from "@/components/simple/stage/SpeedPopoverControl";

interface StageStep1ListenProps {
  story: StoryPart;
  audioSpeed?: number;
  skipIntervalSec?: SkipIntervalSec;
  uiLang?: UiLang;
  initialElapsedMs?: number;
  sessionPaused?: boolean;
  onChangeSpeed?: (speed: number) => void;
  onProgressReport?: (elapsedMs: number) => void;
  onCompleteStep: () => void;
}

export const STEP1_WAVE_HEIGHTS = [
  22, 38, 29, 55, 44, 66, 33, 59, 48, 77, 42, 62, 35, 70, 49, 57, 31, 64, 44, 51, 27, 57, 40, 46,
  26, 49, 35, 42, 24, 37,
] as const;

const SWIPE_LOCK_THRESHOLD_PX = 8;

const WaveBarsLayer = memo(function WaveBarsLayer({ color }: { color: string }) {
  return (
    <>
      {STEP1_WAVE_HEIGHTS.map((h, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="rounded-full"
          style={{
            width: "2.2619%",
            height: `${h}%`,
            backgroundColor: color,
          }}
        />
      ))}
    </>
  );
});

function ListenElapsedCounter({
  controller,
  textRef,
  scrubbingRef,
}: {
  controller: SubtitlePlayerController;
  textRef: MutableRefObject<HTMLSpanElement | null>;
  scrubbingRef: MutableRefObject<boolean>;
}) {
  const { elapsedMs } = useSubtitleElapsed(controller);
  const formatted = formatMmSs(elapsedMs / 1000);
  return (
    <span
      ref={textRef}
      data-testid="step1-elapsed-time"
      className="dh-simple-tabular min-w-[44px] text-right text-base font-semibold text-[#a8a2a3] lg:text-lg"
    >
      {scrubbingRef.current && textRef.current ? textRef.current.textContent : formatted}
    </span>
  );
}

function ListenDurationCounter({ controller }: { controller: SubtitlePlayerController }) {
  const { totalMs } = useSubtitleElapsed(controller);
  return (
    <span
      data-testid="step1-total-time"
      className="dh-simple-tabular min-w-[44px] text-left text-base font-semibold text-[#a8a2a3] lg:text-lg"
    >
      {formatMmSs(totalMs / 1000)}
    </span>
  );
}

function WaveformAriaBridge({
  controller,
  waveformRef,
  scrubbingRef,
}: {
  controller: SubtitlePlayerController;
  waveformRef: RefObject<HTMLDivElement | null>;
  scrubbingRef: MutableRefObject<boolean>;
}) {
  const { elapsedMs, totalMs } = useSubtitleElapsed(controller);

  useEffect(() => {
    const el = waveformRef.current;
    if (!el || scrubbingRef.current) return;
    const totalSec = Math.max(0, Math.floor(totalMs / 1000));
    const elapsedSec = Math.min(totalSec, Math.max(0, Math.floor(elapsedMs / 1000)));
    el.setAttribute("aria-valuemax", String(totalSec));
    el.setAttribute("aria-valuenow", String(elapsedSec));
    el.setAttribute(
      "aria-valuetext",
      `${formatMmSs(elapsedMs / 1000)} of ${formatMmSs(totalMs / 1000)}`,
    );
  }, [controller, elapsedMs, scrubbingRef, totalMs, waveformRef]);

  return null;
}

function ListenSentenceProgressText({
  controller,
  totalSentences,
  uiLang,
}: {
  controller: SubtitlePlayerController;
  totalSentences: number;
  uiLang: UiLang;
}) {
  const { activeIndex, elapsedMs, totalMs } = useSubtitleElapsed(controller);
  const sentenceWord = pickUi(UI_STRINGS.listen.sentenceLabel, uiLang);
  const ofWord = pickUi(UI_STRINGS.listen.ofLabel, uiLang);
  return (
    <>
      {sentenceWord} {activeIndex + 1} {ofWord} {totalSentences} ·{" "}
      <span dir="ltr">
        {formatMmSs(elapsedMs / 1000)} / {formatMmSs(totalMs / 1000)}
      </span>
    </>
  );
}

export function StageStep1Listen({
  story,
  audioSpeed = 1,
  skipIntervalSec = 5,
  uiLang = "en",
  initialElapsedMs = 0,
  sessionPaused = false,
  onChangeSpeed,
  onProgressReport,
  onCompleteStep,
}: StageStep1ListenProps) {
  const initialSpeedRef = useRef<number>(normalizePlaybackRate(audioSpeed));
  const prevPropAudioSpeedRef = useRef<number>(audioSpeed);
  const [sessionSpeed, setSessionSpeed] = useState<number>(initialSpeedRef.current);

  const initialMediaMs =
    initialElapsedMs > 0 ? Math.round(initialElapsedMs * initialSpeedRef.current) : 0;

  const player = useSubtitlePlayer({
    sentences: story.sentences,
    audioUrl: story.audioUrl,
    explicitDurationSec: story.durationSec ?? null,
    rate: initialSpeedRef.current,
    initialMediaMs,
    paused: sessionPaused,
    trackElapsed: false,
    onAudioUnavailable: () => toast.info("Audio unavailable"),
  });

  const { setRate: setPlayerRate, controller } = player;

  useEffect(() => {
    if (prevPropAudioSpeedRef.current === audioSpeed) return;
    prevPropAudioSpeedRef.current = audioSpeed;
    const effective = setPlayerRate(normalizePlaybackRate(audioSpeed), {
      deferSpeechRestart: false,
    });
    setSessionSpeed(effective);
  }, [audioSpeed, setPlayerRate]);

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const lastLoggedListenMsRef = useRef(initialElapsedMs);

  const waveformRef = useRef<HTMLDivElement | null>(null);
  const greenOverlayRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const elapsedTextRef = useRef<HTMLSpanElement | null>(null);

  const scrubbingRef = useRef(false);
  const scrubRatioRef = useRef(controller.getLiveProgressRatio());
  const hoveredRef = useRef(false);
  const seekPlayheadVisibleRef = useRef(false);
  const seekPlayheadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const waveDragRef = useRef<{
    active: boolean;
    pointerId: number;
    left: number;
    width: number;
    mediaTotalMs: number;
    wasPlaying: boolean;
  } | null>(null);

  const swipeDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    locked: "h" | "v" | null;
    startMediaMs: number;
    mediaTotalMs: number;
    waveWidth: number;
    wasPlaying: boolean;
  } | null>(null);

  const syncPlayheadVisibility = useCallback(() => {
    const el = playheadRef.current;
    if (!el) return;
    const visible = hoveredRef.current || scrubbingRef.current || seekPlayheadVisibleRef.current;
    el.dataset["visible"] = visible ? "true" : "false";
  }, []);

  const applyVisualRatio = useCallback((rawRatio: number) => {
    const ratio = Number.isFinite(rawRatio) ? Math.min(1, Math.max(0, rawRatio)) : 0;
    scrubRatioRef.current = ratio;
    const overlay = greenOverlayRef.current;
    if (overlay) {
      const rightInsetPct = ((1 - ratio) * 100).toFixed(4);
      overlay.style.clipPath = `inset(0 ${rightInsetPct}% 0 0)`;
    }
    const playhead = playheadRef.current;
    if (playhead) {
      playhead.style.transform = `translate3d(${(ratio * 100).toFixed(4)}%, 0, 0)`;
    }
  }, []);

  const triggerSeekPlayhead = useCallback(() => {
    seekPlayheadVisibleRef.current = true;
    syncPlayheadVisibility();
    if (seekPlayheadTimerRef.current !== null) {
      clearTimeout(seekPlayheadTimerRef.current);
    }
    seekPlayheadTimerRef.current = setTimeout(() => {
      seekPlayheadTimerRef.current = null;
      seekPlayheadVisibleRef.current = false;
      syncPlayheadVisibility();
    }, 800);
  }, [syncPlayheadVisibility]);

  useEffect(() => {
    applyVisualRatio(controller.getLiveProgressRatio());
    const unsub = controller.subscribeFrame((ratio) => {
      if (scrubbingRef.current) return;
      applyVisualRatio(ratio);
    });
    return () => {
      unsub();
      if (seekPlayheadTimerRef.current !== null) {
        clearTimeout(seekPlayheadTimerRef.current);
        seekPlayheadTimerRef.current = null;
      }
    };
  }, [applyVisualRatio, controller]);

  const emitListenDelta = useCallback(() => {
    const curMs = Math.round(controllerRef.current.getTimeSnapshot().elapsedMs);
    const deltaSec = Math.floor((curMs - lastLoggedListenMsRef.current) / 1000);
    if (deltaSec >= 5) {
      lastLoggedListenMsRef.current += deltaSec * 1000;
      logActivity({
        type: "listening_tick",
        area: "listening",
        stageId: story.id,
        step: 1,
        seconds: deltaSec,
      });
    }
  }, [story.id]);

  useEffect(() => {
    const curMs = Math.round(controllerRef.current.getTimeSnapshot().elapsedMs);
    onProgressReport?.(curMs);
    emitListenDelta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.activeIndex, player.status]);

  useEffect(() => {
    return () => {
      const curMs = Math.round(controllerRef.current.getTimeSnapshot().elapsedMs);
      onProgressReport?.(curMs);
      const remSec = Math.floor((curMs - lastLoggedListenMsRef.current) / 1000);
      if (remSec >= 1) {
        logActivity({
          type: "listening_tick",
          area: "listening",
          stageId: story.id,
          step: 1,
          seconds: remSec,
        });
      }
      flushActivityQueueSync();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seekToMediaMs = useCallback(
    (targetMediaMs: number, options?: { resumePlayback?: boolean }) => {
      controllerRef.current.seekToMediaMs(targetMediaMs, options);
      applyVisualRatio(controllerRef.current.getLiveProgressRatio());
      triggerSeekPlayhead();
      onProgressReport?.(Math.round(controllerRef.current.getTimeSnapshot().elapsedMs));
    },
    [applyVisualRatio, onProgressReport, triggerSeekPlayhead],
  );

  const seekBySeconds = useCallback(
    (deltaSec: number) => {
      const curMediaMs = controllerRef.current.getLiveMediaElapsedMs();
      seekToMediaMs(curMediaMs + deltaSec * 1000);
    },
    [seekToMediaMs],
  );

  const handleStepArrowNav = useCallback(
    (dir: "prev" | "next") => {
      seekBySeconds(dir === "prev" ? -skipIntervalSec : skipIntervalSec);
      return true;
    },
    [seekBySeconds, skipIntervalSec],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (
        typeof document !== "undefined" &&
        document.querySelector('[role="alertdialog"], [aria-modal="true"]')
      ) {
        return;
      }

      const target = event.target instanceof HTMLElement ? event.target : null;
      const tag = (target?.tagName ?? "").toUpperCase();
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable ||
        target?.closest('[role="textbox"]')
      ) {
        return;
      }

      if (target?.closest('[role="dialog"]')) {
        return;
      }

      if (event.key === " " || event.code === "Space") {
        if (
          tag === "BUTTON" ||
          tag === "A" ||
          target?.closest('button, a, [role="button"], [role="radio"]')
        ) {
          return;
        }
        event.preventDefault();
        controllerRef.current.togglePlayPause();
        return;
      }

      if (target?.closest('[role="slider"]')) {
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekBySeconds(-skipIntervalSec);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekBySeconds(skipIntervalSec);
      } else if (event.key === "Home") {
        event.preventDefault();
        seekToMediaMs(0);
      } else if (event.key === "End") {
        event.preventDefault();
        seekToMediaMs(controllerRef.current.getBaseMediaTotalMs());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [seekBySeconds, seekToMediaMs, skipIntervalSec]);

  const updateScrubPreviewDom = useCallback(
    (ratio: number, mediaTotalMs: number) => {
      applyVisualRatio(ratio);
      const rate = normalizePlaybackRate(controllerRef.current.getRate());
      const previewSec = mediaTotalMs > 0 ? (ratio * mediaTotalMs) / 1000 / rate : 0;
      if (elapsedTextRef.current) {
        elapsedTextRef.current.textContent = formatMmSs(previewSec);
      }
      const waveEl = waveformRef.current;
      if (waveEl) {
        const totalSec = mediaTotalMs > 0 ? mediaTotalMs / 1000 / rate : 0;
        waveEl.setAttribute("aria-valuenow", String(Math.floor(previewSec)));
        waveEl.setAttribute(
          "aria-valuetext",
          `${formatMmSs(previewSec)} of ${formatMmSs(totalSec)}`,
        );
      }
    },
    [applyVisualRatio],
  );

  const handleRateChange = useCallback(
    (nextRate: number, options: { deferSpeechRestart: boolean; commit: boolean }) => {
      const effective = setPlayerRate(nextRate, {
        deferSpeechRestart: options.deferSpeechRestart,
      });
      setSessionSpeed(effective);
      if (options.commit) {
        onChangeSpeed?.(effective);
      }
    },
    [onChangeSpeed, setPlayerRate],
  );

  const coverSrc = resolveMediaUrl(story.coverUrl ?? story.pages[0]?.imageUrl);
  const totalSentences = Math.max(1, player.timedSentences.length);
  const isPlaying = player.status === "playing";
  const footerCenterNode = useMemo(
    () => (
      <ListenSentenceProgressText
        controller={controller}
        totalSentences={totalSentences}
        uiLang={uiLang}
      />
    ),
    [controller, totalSentences, uiLang],
  );

  useRegisterSessionFooter(
    {
      backDisabled: true,
      onBack: null,
      primaryLabel: pickUi(UI_STRINGS.session.next, uiLang),
      onPrimary: () => {
        player.pause();
        onProgressReport?.(Math.round(controllerRef.current.getTimeSnapshot().elapsedMs));
        onCompleteStep();
      },
      onStepArrowNav: handleStepArrowNav,
      centerStatNode: footerCenterNode,
      hideArrowHint: true,
    },
    [footerCenterNode, handleStepArrowNav, onCompleteStep, uiLang],
  );

  const backAriaLabel = pickUi(UI_STRINGS.listen.backNSeconds, uiLang).replace(
    "{n}",
    String(skipIntervalSec),
  );
  const forwardAriaLabel = pickUi(UI_STRINGS.listen.forwardNSeconds, uiLang).replace(
    "{n}",
    String(skipIntervalSec),
  );

  const initialRatio = controller.getLiveProgressRatio();
  const initialSnapshot = controller.getTimeSnapshot();
  const initialTotalSecInt = Math.max(0, Math.floor(initialSnapshot.totalMs / 1000));
  const initialElapsedSecInt = Math.min(
    initialTotalSecInt,
    Math.max(0, Math.floor(initialSnapshot.elapsedMs / 1000)),
  );

  return (
    <StageColumns
      layout="cover-left"
      side={<StoryCoverCard story={story} uiLang={uiLang} coverSrc={coverSrc} variant="listen" />}
      main={
        <div
          data-testid="step1-main-column"
          className="dh-fade-up flex h-full min-h-0 flex-col items-center justify-center px-2 pb-[5vh] text-center sm:px-6"
          style={{ touchAction: "pan-y" }}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === "mouse") return;
            const target = e.target instanceof HTMLElement ? e.target : null;
            if (
              target?.closest(
                'button, a, input, textarea, select, [role="slider"], [role="dialog"]',
              )
            ) {
              return;
            }
            const waveWidth = waveformRef.current?.getBoundingClientRect().width || 436;
            const mediaTotalMs = controllerRef.current.getBaseMediaTotalMs();
            swipeDragRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              locked: null,
              startMediaMs: controllerRef.current.getLiveMediaElapsedMs(),
              mediaTotalMs,
              waveWidth: Math.max(1, waveWidth),
              wasPlaying: controllerRef.current.getSnapshot().status === "playing",
            };
          }}
          onPointerMove={(e) => {
            const drag = swipeDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (drag.locked === null) {
              if (
                Math.abs(dx) < SWIPE_LOCK_THRESHOLD_PX &&
                Math.abs(dy) < SWIPE_LOCK_THRESHOLD_PX
              ) {
                return;
              }
              if (Math.abs(dy) > Math.abs(dx)) {
                drag.locked = "v";
                swipeDragRef.current = null;
                return;
              }
              drag.locked = "h";
              scrubbingRef.current = true;
              if (drag.wasPlaying) {
                controllerRef.current.pause();
              }
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore in test environments
              }
              syncPlayheadVisibility();
            }
            if (drag.locked === "h" && drag.mediaTotalMs > 0) {
              const startRatio = drag.startMediaMs / drag.mediaTotalMs;
              const nextRatio = Math.min(1, Math.max(0, startRatio + dx / drag.waveWidth));
              updateScrubPreviewDom(nextRatio, drag.mediaTotalMs);
            }
          }}
          onPointerUp={(e) => {
            const drag = swipeDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            swipeDragRef.current = null;
            if (drag.locked === "h") {
              scrubbingRef.current = false;
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // Ignore
              }
              const targetMs = Math.round(scrubRatioRef.current * drag.mediaTotalMs);
              seekToMediaMs(targetMs, { resumePlayback: drag.wasPlaying });
            }
          }}
          onPointerCancel={(e) => {
            const drag = swipeDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            swipeDragRef.current = null;
            if (drag.locked === "h") {
              scrubbingRef.current = false;
              const targetMs = Math.round(scrubRatioRef.current * drag.mediaTotalMs);
              seekToMediaMs(targetMs, { resumePlayback: drag.wasPlaying });
            }
          }}
        >
          <h2
            dir={uiLang === "ar" ? "rtl" : "ltr"}
            className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] lg:text-5xl"
          >
            {pickUi(UI_STRINGS.listen.title, uiLang)}
          </h2>

          {player.warning && (
            <p
              role="status"
              className="mx-auto mt-3 max-w-md rounded-xl border border-[#ffb454]/40 bg-[#ffb454]/10 px-3 py-2 text-xs text-[#ffb454]"
            >
              {player.warning}
            </p>
          )}

          <WaveformAriaBridge
            controller={controller}
            waveformRef={waveformRef}
            scrubbingRef={scrubbingRef}
          />

          <div
            ref={waveformRef}
            dir="ltr"
            role="slider"
            tabIndex={0}
            data-testid="step1-waveform"
            aria-label={pickUi(UI_STRINGS.listen.audioPosition, uiLang)}
            aria-valuemin={0}
            aria-valuemax={initialTotalSecInt}
            aria-valuenow={initialElapsedSecInt}
            aria-valuetext={`${formatMmSs(initialSnapshot.elapsedMs / 1000)} of ${formatMmSs(initialSnapshot.totalMs / 1000)}`}
            style={{ touchAction: "pan-y" }}
            className="relative mx-auto my-6 h-24 w-full max-w-[436px] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[#2fd37a]"
            onPointerEnter={(e) => {
              if (e.pointerType === "touch") return;
              hoveredRef.current = true;
              syncPlayheadVisibility();
            }}
            onPointerLeave={() => {
              hoveredRef.current = false;
              syncPlayheadVisibility();
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === "mouse") return;
              e.stopPropagation();
              const waveEl = waveformRef.current;
              if (!waveEl) return;
              const rect = waveEl.getBoundingClientRect();
              const width = Math.max(1, rect.width);
              const mediaTotalMs = controllerRef.current.getBaseMediaTotalMs();
              const wasPlaying = controllerRef.current.getSnapshot().status === "playing";
              scrubbingRef.current = true;
              if (wasPlaying) {
                controllerRef.current.pause();
              }
              waveDragRef.current = {
                active: true,
                pointerId: e.pointerId,
                left: rect.left,
                width,
                mediaTotalMs,
                wasPlaying,
              };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore in test environments
              }
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / width));
              updateScrubPreviewDom(ratio, mediaTotalMs);
              syncPlayheadVisibility();
            }}
            onPointerMove={(e) => {
              const drag = waveDragRef.current;
              if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
              const ratio = Math.min(1, Math.max(0, (e.clientX - drag.left) / drag.width));
              updateScrubPreviewDom(ratio, drag.mediaTotalMs);
            }}
            onPointerUp={(e) => {
              const drag = waveDragRef.current;
              if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
              waveDragRef.current = null;
              scrubbingRef.current = false;
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // Ignore
              }
              const targetMs = Math.round(scrubRatioRef.current * drag.mediaTotalMs);
              seekToMediaMs(targetMs, { resumePlayback: drag.wasPlaying });
            }}
            onPointerCancel={(e) => {
              const drag = waveDragRef.current;
              if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
              waveDragRef.current = null;
              scrubbingRef.current = false;
              const targetMs = Math.round(scrubRatioRef.current * drag.mediaTotalMs);
              seekToMediaMs(targetMs, { resumePlayback: drag.wasPlaying });
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                seekBySeconds(-skipIntervalSec);
              } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                seekBySeconds(skipIntervalSec);
              } else if (e.key === "Home") {
                e.preventDefault();
                e.stopPropagation();
                seekToMediaMs(0);
              } else if (e.key === "End") {
                e.preventDefault();
                e.stopPropagation();
                seekToMediaMs(controllerRef.current.getBaseMediaTotalMs());
              }
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-between"
            >
              <WaveBarsLayer color="#332e30" />
            </div>

            <div
              ref={greenOverlayRef}
              aria-hidden="true"
              data-testid="step1-waveform-progress"
              className="pointer-events-none absolute inset-0 flex items-center justify-between"
              style={{ clipPath: `inset(0 ${((1 - initialRatio) * 100).toFixed(4)}% 0 0)` }}
            >
              <WaveBarsLayer color="#2fd37a" />
            </div>

            <div
              ref={playheadRef}
              aria-hidden="true"
              data-testid="step1-waveform-playhead"
              data-visible="false"
              className="dh-wave-playhead pointer-events-none absolute inset-x-0 -bottom-1 -top-1"
              style={{ transform: `translate3d(${(initialRatio * 100).toFixed(4)}%, 0, 0)` }}
            >
              <span className="block h-full w-[2px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.45)]" />
            </div>
          </div>

          <div dir="ltr" className="flex items-center justify-center gap-6">
            <ListenElapsedCounter
              controller={controller}
              textRef={elapsedTextRef}
              scrubbingRef={scrubbingRef}
            />

            <button
              type="button"
              onClick={() => player.togglePlayPause()}
              aria-label={
                isPlaying
                  ? pickUi(UI_STRINGS.listen.pauseAudio, uiLang)
                  : pickUi(UI_STRINGS.listen.playAudio, uiLang)
              }
              aria-pressed={isPlaying}
              className={`flex size-20 items-center justify-center rounded-full bg-[#2fd37a] text-[#072213] shadow-lg transition-transform hover:scale-[1.03] active:scale-[0.98] ${
                isPlaying ? "dh-mic-pulse" : ""
              }`}
            >
              {isPlaying ? (
                <Pause className="size-8 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 size-8 fill-current" aria-hidden="true" />
              )}
            </button>

            <ListenDurationCounter controller={controller} />
          </div>

          <div
            dir="ltr"
            className="mt-5 grid w-full max-w-[436px] grid-cols-[1fr_auto_1fr] items-center gap-4"
          >
            <button
              type="button"
              data-testid="step1-rewind-button"
              aria-label={backAriaLabel}
              onClick={() => seekBySeconds(-skipIntervalSec)}
              className="inline-flex size-11 justify-self-end items-center justify-center rounded-full border border-[#2b2728] bg-[#1b1819] text-[#f4f1f0] transition-colors hover:bg-[#231f21]"
            >
              <RotateCcw className="size-[18px]" aria-hidden="true" />
            </button>

            <SpeedPopoverControl
              speed={sessionSpeed}
              presets={STEP1_SPEED_PRESETS}
              uiLang={uiLang}
              alignment="center"
              triggerVariant="step1"
              buttonTestId="step1-speed-button"
              popoverTestId="step1-speed-popover"
              sliderTestId="step1-speed-slider"
              onRateChange={handleRateChange}
            />

            <button
              type="button"
              data-testid="step1-forward-button"
              aria-label={forwardAriaLabel}
              onClick={() => seekBySeconds(skipIntervalSec)}
              className="inline-flex size-11 justify-self-start items-center justify-center rounded-full border border-[#2b2728] bg-[#1b1819] text-[#f4f1f0] transition-colors hover:bg-[#231f21]"
            >
              <RotateCw className="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>
      }
    />
  );
}
