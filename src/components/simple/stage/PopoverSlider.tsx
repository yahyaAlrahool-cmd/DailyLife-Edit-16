import { useCallback, useRef, type ReactNode } from "react";

interface PopoverSliderProps {
  min: number;
  max: number;
  step: number;
  shiftStep?: number;
  value: number;
  snapTargets?: readonly number[];
  snapTolerance?: number;
  tickCount: number;
  leftLabel?: ReactNode;
  rightLabel?: ReactNode;
  showBubble?: boolean;
  formatBubble?: (value: number) => string;
  ariaLabel: string;
  ariaValueText: string;
  testId?: string;
  onChange: (nextValue: number) => void;
  onChangeEnd?: (finalValue: number) => void;
}

function clampAndRound(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.max(min, Math.min(max, raw));
  const stepped = min + Math.round((clamped - min) / step) * step;
  const clampedStepped = Math.max(min, Math.min(max, stepped));
  return Math.round(clampedStepped * 100) / 100;
}

export function PopoverSlider({
  min,
  max,
  step,
  shiftStep,
  value,
  snapTargets,
  snapTolerance = 0,
  tickCount,
  leftLabel,
  rightLabel,
  showBubble = false,
  formatBubble,
  ariaLabel,
  ariaValueText,
  testId,
  onChange,
  onChangeEnd,
}: PopoverSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  const span = Math.max(0.0001, max - min);
  const clampedValue = Math.max(min, Math.min(max, value));
  const fraction = Math.max(0, Math.min(1, (clampedValue - min) / span));

  const computeFromClientX = useCallback(
    (clientX: number): number | null => {
      if (!Number.isFinite(clientX)) return null;
      const track = trackRef.current;
      if (!track) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const raw = min + ratio * span;
      if (snapTargets && snapTolerance > 0) {
        let bestTarget: number | null = null;
        let bestDiff = snapTolerance + 1e-9;
        for (const target of snapTargets) {
          const diff = Math.abs(raw - target);
          if (diff <= bestDiff) {
            bestDiff = diff;
            bestTarget = target;
          }
        }
        if (bestTarget !== null) {
          return Math.round(bestTarget * 100) / 100;
        }
      }
      return clampAndRound(raw, min, max, step);
    },
    [max, min, snapTargets, snapTolerance, span, step],
  );

  const commitKeyValue = useCallback(
    (rawNext: number) => {
      const next = clampAndRound(rawNext, min, max, step);
      latestValueRef.current = next;
      onChange(next);
      onChangeEnd?.(next);
    },
    [max, min, onChange, onChangeEnd, step],
  );

  return (
    <div className="flex items-center gap-3">
      {leftLabel}

      <div className={`relative flex-1 ${showBubble ? "pt-6" : ""} py-2`}>
        {showBubble && (
          <div
            data-testid={testId ? `${testId}-bubble` : undefined}
            className="dh-simple-tabular pointer-events-none absolute top-0 inline-flex h-[22px] min-w-[44px] items-center justify-center rounded-full bg-[#2fd37a] px-2 text-xs font-bold leading-none text-[#06150d] shadow-[0_0_10px_rgba(47,211,122,0.35)]"
            style={{
              left: `${fraction * 100}%`,
              transform: "translate3d(-50%, 0, 0)",
            }}
          >
            {formatBubble ? formatBubble(clampedValue) : ariaValueText}
          </div>
        )}

        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clampedValue}
          aria-valuetext={ariaValueText}
          data-testid={testId}
          onPointerDown={(e) => {
            draggingRef.current = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Pointer capture unavailable in synthetic test environments
            }
            const next = computeFromClientX(e.clientX);
            if (next !== null) {
              latestValueRef.current = next;
              onChange(next);
            }
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            const next = computeFromClientX(e.clientX);
            if (next !== null) {
              latestValueRef.current = next;
              onChange(next);
            }
          }}
          onPointerUp={(e) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // Ignore release error
            }
            onChangeEnd?.(latestValueRef.current);
          }}
          onPointerCancel={() => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            onChangeEnd?.(latestValueRef.current);
          }}
          onKeyDown={(e) => {
            const delta = e.shiftKey && shiftStep ? shiftStep : step;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              commitKeyValue(clampedValue + delta);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              commitKeyValue(clampedValue - delta);
            } else if (e.key === "Home") {
              e.preventDefault();
              e.stopPropagation();
              commitKeyValue(min);
            } else if (e.key === "End") {
              e.preventDefault();
              e.stopPropagation();
              commitKeyValue(max);
            }
          }}
          className="dh-aa-slider-track cursor-pointer touch-none focus-visible:outline-2 focus-visible:outline-[#2fd37a]"
        >
          <div className="dh-aa-slider-fill" style={{ transform: `scaleX(${fraction})` }} />
          <div
            className="dh-aa-slider-thumb"
            style={{
              left: `${fraction * 100}%`,
              transform: "translate3d(-50%, -50%, 0)",
            }}
          />
        </div>

        <div className="mt-[7px] flex items-center justify-between px-[1px]" aria-hidden="true">
          {Array.from({ length: tickCount }, (_, idx) => {
            const tickFraction = tickCount <= 1 ? 0 : idx / (tickCount - 1);
            const activeTick = tickFraction <= fraction + 1e-6;
            return (
              <span
                key={idx}
                className={`h-[5px] w-px ${activeTick ? "bg-[#2fd37a]/55" : "bg-[#3b3436]"}`}
              />
            );
          })}
        </div>
      </div>

      {rightLabel}
    </div>
  );
}
