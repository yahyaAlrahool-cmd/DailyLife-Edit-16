import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  PLAYBACK_RATE_SHIFT_STEP,
  PLAYBACK_RATE_SNAP_TOLERANCE,
  PLAYBACK_RATE_STEP,
  formatPlaybackRate,
  normalizePlaybackRate,
} from "@/lib/simple/subtitle-timing";
import { REDUCED_MOTION_FADE_MS, useEffectiveReducedMotion } from "@/lib/simple/motion";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";
import { PopoverSlider } from "@/components/simple/stage/PopoverSlider";

interface SpeedPopoverControlProps {
  speed: number;
  presets: readonly number[];
  uiLang?: UiLang;
  alignment?: "left" | "center";
  triggerVariant?: "step1" | "step2";
  buttonTestId: string;
  popoverTestId: string;
  sliderTestId: string;
  onRateChange: (
    nextRate: number,
    options: { deferSpeechRestart: boolean; commit: boolean },
  ) => void;
}

export function SpeedPopoverControl({
  speed,
  presets,
  uiLang = "en",
  alignment = "left",
  triggerVariant = "step2",
  buttonTestId,
  popoverTestId,
  sliderTestId,
  onRateChange,
}: SpeedPopoverControlProps) {
  const [speedOpen, setSpeedOpen] = useState(false);
  const [speedRendered, setSpeedRendered] = useState(false);
  const [speedVisible, setSpeedVisible] = useState(false);
  const [placeAbove, setPlaceAbove] = useState(false);
  const [nudgeX, setNudgeX] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const speedCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speedOpenRafRef = useRef<number | null>(null);
  const sliderRafRef = useRef<number | null>(null);
  const pendingSliderRateRef = useRef<number | null>(null);
  const reducedMotion = useEffectiveReducedMotion(undefined, containerRef);

  const clearTimers = useCallback(() => {
    if (speedCloseTimerRef.current !== null) {
      clearTimeout(speedCloseTimerRef.current);
      speedCloseTimerRef.current = null;
    }
    if (speedOpenRafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(speedOpenRafRef.current);
      speedOpenRafRef.current = null;
    }
    if (sliderRafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(sliderRafRef.current);
      sliderRafRef.current = null;
    }
    pendingSliderRateRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    clearTimers();
    if (speedOpen) {
      setSpeedRendered(true);
      if (typeof requestAnimationFrame === "function") {
        speedOpenRafRef.current = requestAnimationFrame(() => {
          speedOpenRafRef.current = null;
          setSpeedVisible(true);
        });
      } else {
        setSpeedVisible(true);
      }
      return;
    }

    setSpeedVisible(false);
    if (!speedRendered) return;
    const exitMs = reducedMotion ? REDUCED_MOTION_FADE_MS : 200;
    speedCloseTimerRef.current = setTimeout(() => {
      speedCloseTimerRef.current = null;
      setSpeedRendered(false);
    }, exitMs);
  }, [speedOpen, speedRendered, reducedMotion, clearTimers]);

  useLayoutEffect(() => {
    if (!speedRendered || alignment !== "center" || typeof window === "undefined") {
      setPlaceAbove(false);
      setNudgeX(0);
      return;
    }

    const trigger = triggerRef.current;
    if (!trigger) return;
    const triggerRect = trigger.getBoundingClientRect();
    const popEl = popoverRef.current;
    const popWidth = Math.min(392, Math.max(220, window.innerWidth - 20));
    const popHeight = popEl && popEl.offsetHeight > 0 ? popEl.offsetHeight : 148;

    const footerEl = typeof document !== "undefined" ? document.querySelector("footer") : null;
    const footerRect = footerEl?.getBoundingClientRect();
    const bottomBoundary =
      footerRect && footerRect.height > 0
        ? Math.min(window.innerHeight, footerRect.top)
        : window.innerHeight;
    const availableBelow = bottomBoundary - triggerRect.bottom - 12;
    const availableAbove = triggerRect.top - 72;
    setPlaceAbove(availableBelow < popHeight && availableAbove >= popHeight);

    const centerX = triggerRect.left + triggerRect.width / 2;
    const idealLeft = centerX - popWidth / 2;
    const clampedLeft = Math.max(10, Math.min(window.innerWidth - popWidth - 10, idealLeft));
    setNudgeX(Math.round(clampedLeft - idealLeft));
  }, [speedRendered, alignment]);

  useEffect(() => {
    if (!speedOpen || typeof document === "undefined" || typeof window === "undefined") return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setSpeedOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSpeedOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [speedOpen]);

  const handleSliderChange = useCallback(
    (rawNext: number) => {
      const next = normalizePlaybackRate(rawNext);
      pendingSliderRateRef.current = next;

      if (typeof requestAnimationFrame !== "function") {
        pendingSliderRateRef.current = null;
        onRateChange(next, { deferSpeechRestart: true, commit: false });
        return;
      }

      onRateChange(next, { deferSpeechRestart: true, commit: false });
      if (sliderRafRef.current !== null) return;
      sliderRafRef.current = requestAnimationFrame(() => {
        sliderRafRef.current = null;
        const target = pendingSliderRateRef.current;
        pendingSliderRateRef.current = null;
        if (target === null) return;
        onRateChange(target, { deferSpeechRestart: true, commit: false });
      });
    },
    [onRateChange],
  );

  const handleSliderChangeEnd = useCallback(
    (rawFinal: number) => {
      if (sliderRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(sliderRafRef.current);
        sliderRafRef.current = null;
      }
      pendingSliderRateRef.current = null;
      const next = normalizePlaybackRate(rawFinal);
      onRateChange(next, { deferSpeechRestart: false, commit: true });
    },
    [onRateChange],
  );

  const handleSelectPreset = useCallback(
    (presetRate: number) => {
      if (sliderRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(sliderRafRef.current);
        sliderRafRef.current = null;
      }
      pendingSliderRateRef.current = null;
      onRateChange(presetRate, { deferSpeechRestart: false, commit: true });
    },
    [onRateChange],
  );

  const formattedSpeed = formatPlaybackRate(speed);
  const speedAriaBase = pickUi(UI_STRINGS.listen.playbackSpeed, uiLang);
  const presetsAriaLabel = pickUi(UI_STRINGS.listen.speedPresets, uiLang);
  const gridColsClass = presets.length === 5 ? "grid-cols-5" : "grid-cols-6";

  const triggerClass =
    triggerVariant === "step1"
      ? `inline-flex min-h-[44px] min-w-[68px] items-center justify-center rounded-full border px-5 text-sm font-bold text-[#f4f1f0] transition-colors dh-simple-tabular cursor-pointer select-none ${
          speedOpen
            ? "border-[#2fd37a]/65 bg-[#1b1819]"
            : "border-[#2b2728] bg-[#1b1819] hover:bg-[#231f21]"
        }`
      : "dh-simple-btn dh-simple-btn-surface dh-simple-tabular !min-h-[44px] !rounded-[12px] !px-3.5 !text-sm";

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setSpeedOpen((prev) => !prev)}
        aria-label={`${speedAriaBase} ${formattedSpeed}`}
        aria-expanded={speedOpen}
        aria-haspopup="dialog"
        data-testid={buttonTestId}
        className={triggerClass}
      >
        {formattedSpeed}
      </button>

      {speedRendered && (
        <div
          ref={popoverRef}
          dir="ltr"
          role="dialog"
          aria-label={speedAriaBase}
          data-open={speedVisible ? "true" : "false"}
          data-align={alignment}
          data-placement={placeAbove ? "above" : "below"}
          data-testid={popoverTestId}
          style={
            alignment === "center"
              ? ({ "--dh-speed-nudge-x": `${nudgeX}px` } as React.CSSProperties)
              : undefined
          }
          className="dh-speed-popover"
        >
          <PopoverSlider
            min={PLAYBACK_RATE_MIN}
            max={PLAYBACK_RATE_MAX}
            step={PLAYBACK_RATE_STEP}
            shiftStep={PLAYBACK_RATE_SHIFT_STEP}
            snapTargets={presets}
            snapTolerance={PLAYBACK_RATE_SNAP_TOLERANCE}
            tickCount={8}
            showBubble
            formatBubble={formatPlaybackRate}
            value={speed}
            ariaLabel={speedAriaBase}
            ariaValueText={formattedSpeed}
            testId={sliderTestId}
            leftLabel={
              <span
                aria-hidden="true"
                className="dh-simple-tabular select-none text-xs font-semibold text-[#a8a2a3]"
              >
                {formatPlaybackRate(PLAYBACK_RATE_MIN)}
              </span>
            }
            rightLabel={
              <span
                aria-hidden="true"
                className="dh-simple-tabular select-none text-sm font-extrabold text-[#f4f1f0]"
              >
                {formatPlaybackRate(PLAYBACK_RATE_MAX)}
              </span>
            }
            onChange={handleSliderChange}
            onChangeEnd={handleSliderChangeEnd}
          />

          <div
            role="radiogroup"
            aria-label={presetsAriaLabel}
            className={`mt-3 grid ${gridColsClass} gap-1.5`}
          >
            {presets.map((rate) => {
              const selected = Math.abs(speed - rate) < 0.001;
              const label = formatPlaybackRate(rate);
              return (
                <button
                  key={rate}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-active={selected ? "true" : "false"}
                  onClick={() => handleSelectPreset(rate)}
                  className="dh-simple-pill dh-simple-tabular w-full !min-h-[34px] !px-0 !text-xs font-bold"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
