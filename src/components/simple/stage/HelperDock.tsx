import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { GripHorizontal, Minimize2, RotateCcw, SlidersHorizontal, X } from "lucide-react";

interface DockPersistedState {
  x: number;
  y: number;
  minimized: boolean;
}

const DOCK_STORAGE_PREFIX = "dh-helper-dock-pos-v1:";
const memoryDockStore = new Map<string, DockPersistedState>();

function readDockState(stepKey?: string): DockPersistedState {
  const fallback: DockPersistedState = { x: 0, y: 0, minimized: false };
  if (!stepKey) return fallback;
  const mem = memoryDockStore.get(stepKey);
  if (mem) return mem;
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(`${DOCK_STORAGE_PREFIX}${stepKey}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DockPersistedState>;
    const x = typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : 0;
    const y = typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : 0;
    const minimized = typeof parsed.minimized === "boolean" ? parsed.minimized : false;
    const next = { x, y, minimized };
    memoryDockStore.set(stepKey, next);
    return next;
  } catch {
    return fallback;
  }
}

function writeDockState(stepKey: string | undefined, state: DockPersistedState): void {
  if (!stepKey) return;
  memoryDockStore.set(stepKey, state);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${DOCK_STORAGE_PREFIX}${stepKey}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota / security errors cleanly
  }
}

export function clearHelperDockMemoryForTest(): void {
  memoryDockStore.clear();
  if (typeof window === "undefined") return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(DOCK_STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

interface HelperDockProps {
  title: string;
  stepKey?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allowClose?: boolean;
  children: ReactNode;
  className?: string;
}

export function HelperDock({
  title,
  stepKey,
  open,
  onOpenChange,
  allowClose = true,
  children,
  className = "",
}: HelperDockProps) {
  const initialState = readDockState(stepKey);
  const [minimized, setMinimized] = useState(initialState.minimized);
  const [offset, setOffset] = useState<{ x: number; y: number }>({
    x: initialState.x,
    y: initialState.y,
  });
  const [dragging, setDragging] = useState(false);

  const dockRef = useRef<HTMLElement | null>(null);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const minimizedRef = useRef(minimized);
  minimizedRef.current = minimized;
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    const next = readDockState(stepKey);
    setOffset({ x: next.x, y: next.y });
    setMinimized(next.minimized);
  }, [stepKey]);

  const persistState = useCallback(
    (nextOffset: { x: number; y: number }, nextMin: boolean) => {
      writeDockState(stepKey, { x: nextOffset.x, y: nextOffset.y, minimized: nextMin });
    },
    [stepKey],
  );

  const detachListeners = useCallback(() => {
    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detachListeners();
    };
  }, [detachListeners]);

  const clampOffset = useCallback((nextX: number, nextY: number): { x: number; y: number } => {
    if (typeof window === "undefined") return { x: nextX, y: nextY };
    const elWidth = dockRef.current?.offsetWidth ?? 320;
    const elHeight = dockRef.current?.offsetHeight ?? 200;
    const maxLeft = Math.max(240, window.innerWidth - elWidth - 48);
    const halfH = Math.max(120, Math.round((window.innerHeight - elHeight - 160) / 2));
    return {
      x: Math.max(-maxLeft, Math.min(0, Math.round(nextX))),
      y: Math.max(-halfH, Math.min(halfH, Math.round(nextY))),
    };
  }, []);

  const handleDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button > 0) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    if (typeof window === "undefined") return;

    detachListeners();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const baseOffset = offsetRef.current;
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      if (!mountedRef.current) return;
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      const next = clampOffset(baseOffset.x + dx, baseOffset.y + dy);
      setOffset(next);
      persistState(next, minimizedRef.current);
    };

    const onEnd = () => {
      detachListeners();
      if (mountedRef.current) {
        setDragging(false);
        persistState(offsetRef.current, minimizedRef.current);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    dragCleanupRef.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
  };

  const handleDragKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 12;
    let next: { x: number; y: number } | null = null;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      next = clampOffset(offsetRef.current.x - step, offsetRef.current.y);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      next = clampOffset(offsetRef.current.x + step, offsetRef.current.y);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      next = clampOffset(offsetRef.current.x, offsetRef.current.y - step);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      next = clampOffset(offsetRef.current.x, offsetRef.current.y + step);
    }
    if (next) {
      setOffset(next);
      persistState(next, minimizedRef.current);
    }
  };

  if (!open) return null;

  const isMoved = offset.x !== 0 || offset.y !== 0;

  return (
    <div
      data-testid="helper-dock-layer"
      data-step-key={stepKey ?? undefined}
      className="pointer-events-none fixed inset-x-0 bottom-[76px] z-40 px-3 sm:px-6 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:px-0"
    >
      <div className="mx-auto flex w-full max-w-[1600px] justify-end lg:px-10">
        <aside
          ref={dockRef}
          aria-label={title}
          data-testid="helper-dock"
          data-step-key={stepKey ?? undefined}
          data-dragging={dragging ? "true" : undefined}
          data-minimized={minimized ? "true" : "false"}
          style={
            isMoved ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : undefined
          }
          className={`dh-helper-dock pointer-events-auto w-full rounded-t-[20px] rounded-b-[16px] border border-[#2b2728] bg-[#141112] shadow-2xl lg:rounded-[18px] ${
            minimized ? "lg:w-auto" : "lg:w-[320px] xl:w-[340px]"
          } ${className}`}
        >
          <div
            role="group"
            tabIndex={0}
            aria-label={`Move ${title} panel with pointer or arrow keys`}
            onPointerDown={handleDragStart}
            onKeyDown={handleDragKeyDown}
            className="flex cursor-grab flex-col gap-1 px-3.5 pt-2 pb-2 active:cursor-grabbing"
          >
            <span
              aria-hidden="true"
              className="mx-auto block h-1 w-8 rounded-full bg-[#3a3537]"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <GripHorizontal className="size-3.5 shrink-0 text-[#5d5658]" aria-hidden="true" />
                <SlidersHorizontal className="size-3.5 shrink-0 text-[#2fd37a]" aria-hidden="true" />
                <span className="truncate text-[11px] font-bold uppercase tracking-wider text-[#a8a2a3]">
                  {title}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isMoved && (
                  <button
                    type="button"
                    onClick={() => {
                      const reset = { x: 0, y: 0 };
                      setOffset(reset);
                      persistState(reset, minimizedRef.current);
                    }}
                    aria-label="Reset bar position"
                    title="Reset position"
                    className="flex size-7 items-center justify-center rounded-lg text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const nextMin = !minimizedRef.current;
                    setMinimized(nextMin);
                    persistState(offsetRef.current, nextMin);
                  }}
                  aria-label={minimized ? `Expand ${title}` : `Minimize ${title}`}
                  title={minimized ? "Show" : "Minimize"}
                  className="flex size-7 items-center justify-center rounded-lg text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
                >
                  <Minimize2 className="size-3.5" aria-hidden="true" />
                </button>
                {allowClose && (
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    aria-label={`Hide ${title}`}
                    title="Hide"
                    className="flex size-7 items-center justify-center rounded-lg text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {!minimized && (
            <div className="border-t border-[#2b2728] px-4 py-3.5 text-left">{children}</div>
          )}
        </aside>
      </div>
    </div>
  );
}
