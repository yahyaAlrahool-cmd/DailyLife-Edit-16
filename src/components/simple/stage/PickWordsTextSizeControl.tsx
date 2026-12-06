import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import {
  TEXT_SIZE_MAX_LEVEL,
  TEXT_SIZE_MIN_LEVEL,
  clampTextSizeLevel,
} from "@/lib/simple/pick-words-layout";
import { REDUCED_MOTION_FADE_MS, useEffectiveReducedMotion } from "@/lib/simple/motion";
import { PopoverSlider } from "@/components/simple/stage/PopoverSlider";

interface PickWordsTextSizeControlProps {
  level: number;
  onChangeLevel: (nextLevel: number) => void;
}

export function PickWordsTextSizeControl({ level, onChangeLevel }: PickWordsTextSizeControlProps) {
  const safeLevel = clampTextSizeLevel(level);
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRafRef = useRef<number | null>(null);

  const reducedMotion = useEffectiveReducedMotion(undefined, rootRef);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openRafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(openRafRef.current);
      openRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    clearTimers();
    if (open) {
      setRendered(true);
      if (typeof requestAnimationFrame === "function") {
        openRafRef.current = requestAnimationFrame(() => {
          openRafRef.current = null;
          setVisible(true);
        });
      } else {
        setVisible(true);
      }
      return;
    }

    setVisible(false);
    if (!rendered) return;
    const exitMs = reducedMotion ? REDUCED_MOTION_FADE_MS : 200;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setRendered(false);
    }, exitMs);
  }, [open, rendered, reducedMotion, clearTimers]);

  useEffect(() => {
    if (!open || typeof document === "undefined" || typeof window === "undefined") return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (rootRef.current && target instanceof Node && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSliderChange = useCallback(
    (next: number) => {
      onChangeLevel(clampTextSizeLevel(Math.round(next)));
    },
    [onChangeLevel],
  );

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Text size"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="pick-words-aa-button"
        className="dh-aa-btn"
      >
        <span className="inline-flex items-baseline gap-[1px]">
          <span className="text-[15px] font-bold leading-none text-[#f4f1f0]">A</span>
          <span className="text-[11px] font-bold leading-none text-[#2fd37a]">a</span>
        </span>
      </button>

      {rendered && (
        <div
          role="dialog"
          aria-label="Text size"
          data-open={visible ? "true" : "false"}
          data-testid="pick-words-aa-popover"
          className="dh-aa-popover"
        >
          <PopoverSlider
            min={TEXT_SIZE_MIN_LEVEL}
            max={TEXT_SIZE_MAX_LEVEL}
            step={1}
            value={safeLevel}
            tickCount={TEXT_SIZE_MAX_LEVEL}
            ariaLabel="Text size level"
            ariaValueText={`${safeLevel} of ${TEXT_SIZE_MAX_LEVEL}`}
            testId="pick-words-size-slider"
            onChange={handleSliderChange}
            leftLabel={
              <span
                aria-hidden="true"
                className="select-none text-[13px] font-semibold text-[#a8a2a3]"
              >
                A
              </span>
            }
            rightLabel={
              <span
                aria-hidden="true"
                className="select-none text-[26px] font-bold leading-none text-[#f4f1f0]"
              >
                A
              </span>
            }
          />

          <div className="mt-3.5 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={safeLevel <= TEXT_SIZE_MIN_LEVEL}
              onClick={() => onChangeLevel(clampTextSizeLevel(safeLevel - 1))}
              aria-label="Decrease text size"
              data-testid="pick-words-size-decrease"
              className="inline-flex size-[38px] items-center justify-center rounded-full border border-[#2f292b] bg-[#1b1819] text-[#f4f1f0] transition-colors hover:border-[#423a3d] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>

            <span
              data-testid="pick-words-size-pill"
              className="dh-simple-tabular inline-flex h-[32px] min-w-[74px] items-center justify-center rounded-full bg-[#2fd37a] px-4 text-sm font-bold text-[#06150d]"
            >
              {safeLevel} / {TEXT_SIZE_MAX_LEVEL}
            </span>

            <button
              type="button"
              disabled={safeLevel >= TEXT_SIZE_MAX_LEVEL}
              onClick={() => onChangeLevel(clampTextSizeLevel(safeLevel + 1))}
              aria-label="Increase text size"
              data-testid="pick-words-size-increase"
              className="inline-flex size-[38px] items-center justify-center rounded-full border border-[rgba(47,211,122,0.4)] bg-[rgba(47,211,122,0.14)] text-[#2fd37a] transition-colors hover:bg-[rgba(47,211,122,0.22)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
