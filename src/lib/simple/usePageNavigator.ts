import { useCallback, useEffect, useRef, useState } from "react";
import type { MotionSetting } from "@/lib/simple/schemas";
import { REDUCED_MOTION_FADE_MS, useEffectiveReducedMotion } from "@/lib/simple/motion";
import {
  cancelAutoAdvance,
  computeSwipeOffset,
  createInitialPageNavState,
  evaluatePageArrowKey,
  evaluateSwipeCommit,
  finishPageTransition,
  jumpToPageState,
  requestPageMove,
  scheduleAutoAdvance,
  SWIPE_DIRECTION_LOCK_PX,
  syncTotalPages,
  triggerAutoAdvance,
  type NavDirection,
  type PageNavState,
} from "@/lib/simple/navigator-state";

export interface UsePageNavigatorOptions {
  totalPages: number;
  initialIndex?: number;
  syncToIndex?: number;
  preloadImageUrls?: ReadonlyArray<string | null>;
  autoAdvanceEnabled?: boolean;
  autoAdvanceDelayMs?: number;
  motion?: MotionSetting;
  reduceMotion?: boolean;
  /** When false, caller (e.g. StageSessionPage footer) owns the single global capture key listener. */
  handleArrowKeys?: boolean;
  typingInProgress?: boolean;
  modalOpen?: boolean;
  onEdgeNext?: () => void;
  onEdgeBack?: () => void;
  onPageChange?: (newIndex: number, direction: NavDirection) => void;
}

const INTERACTIVE_SWIPE_IGNORE_SELECTOR =
  "input, textarea, select, button, a, [data-swipe-ignore='true'], [role='slider']";

export function usePageNavigator(options: UsePageNavigatorOptions) {
  const {
    totalPages,
    initialIndex = 0,
    syncToIndex,
    preloadImageUrls,
    autoAdvanceEnabled = true,
    autoAdvanceDelayMs = 500,
    motion,
    reduceMotion,
    handleArrowKeys = true,
    typingInProgress = false,
    modalOpen = false,
    onEdgeNext,
    onEdgeBack,
    onPageChange,
  } = options;

  const storeReduced = useEffectiveReducedMotion(motion);
  const effectiveReduced = reduceMotion !== undefined ? reduceMotion : storeReduced;
  const effectiveReducedRef = useRef(effectiveReduced);
  effectiveReducedRef.current = effectiveReduced;

  const [nav, setNav] = useState<PageNavState>(() =>
    createInitialPageNavState(totalPages, syncToIndex ?? initialIndex),
  );
  const navRef = useRef(nav);
  navRef.current = nav;

  const mountedRef = useRef(true);
  const decodedImagesRef = useRef(new Set<string>());
  const pendingImageGateRef = useRef<number>(0);

  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const springTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decodeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const activeLayerRef = useRef<HTMLDivElement | null>(null);

  const onEdgeNextRef = useRef(onEdgeNext);
  onEdgeNextRef.current = onEdgeNext;
  const onEdgeBackRef = useRef(onEdgeBack);
  onEdgeBackRef.current = onEdgeBack;

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    locked: "horizontal" | "vertical" | null;
    lastDx: number;
    rafId: number | null;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTime: 0,
    locked: null,
    lastDx: 0,
    rafId: null,
  });

  useEffect(() => {
    setNav((prev) => syncTotalPages(prev, totalPages));
  }, [totalPages]);

  const clearAutoTimer = useCallback(() => {
    if (autoTimerRef.current !== null) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const decodeTimers = decodeTimersRef.current;
    return () => {
      mountedRef.current = false;
      pendingImageGateRef.current += 1;
      clearAutoTimer();
      clearFallbackTimer();
      if (springTimerRef.current !== null) {
        clearTimeout(springTimerRef.current);
        springTimerRef.current = null;
      }
      for (const timer of decodeTimers) {
        clearTimeout(timer);
      }
      decodeTimers.clear();
      if (dragRef.current.rafId !== null) {
        cancelAnimationFrame(dragRef.current.rafId);
        dragRef.current.rafId = null;
      }
    };
  }, [clearAutoTimer, clearFallbackTimer]);

  const completeTransition = useCallback(() => {
    clearFallbackTimer();
    if (!mountedRef.current) return;
    setNav((prev) => {
      if (!prev.isTransitioning) return prev;
      return finishPageTransition(prev);
    });
  }, [clearFallbackTimer]);

  const waitForTargetImageDecode = useCallback(
    async (targetIdx: number): Promise<void> => {
      const url = preloadImageUrls?.[targetIdx];
      if (!url || decodedImagesRef.current.has(url) || typeof Image === "undefined") {
        return;
      }
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          decodeTimersRef.current.delete(timer);
          resolve();
        };
        const timer = setTimeout(finish, 250);
        decodeTimersRef.current.add(timer);

        const img = new Image();
        img.src = url;
        if (typeof img.decode === "function") {
          void img
            .decode()
            .then(() => {
              decodedImagesRef.current.add(url);
              finish();
            })
            .catch(() => finish());
        } else {
          img.onload = () => {
            decodedImagesRef.current.add(url);
            finish();
          };
          img.onerror = () => finish();
        }
      });
    },
    [preloadImageUrls],
  );

  // Proactively warm adjacent page image into decoded cache
  useEffect(() => {
    const nextUrl = preloadImageUrls?.[nav.currentIndex + 1];
    if (!nextUrl || decodedImagesRef.current.has(nextUrl) || typeof Image === "undefined") return;
    const img = new Image();
    img.src = nextUrl;
    if (typeof img.decode === "function") {
      void img
        .decode()
        .then(() => decodedImagesRef.current.add(nextUrl))
        .catch(() => {});
    }
  }, [nav.currentIndex, preloadImageUrls]);

  const move = useCallback(
    (dir: NavDirection) => {
      clearAutoTimer();
      const targetIdx =
        dir === "next" ? navRef.current.currentIndex + 1 : navRef.current.currentIndex - 1;
      const url = preloadImageUrls?.[targetIdx];
      if (url && !decodedImagesRef.current.has(url)) {
        const token = ++pendingImageGateRef.current;
        void waitForTargetImageDecode(targetIdx).then(() => {
          if (!mountedRef.current || pendingImageGateRef.current !== token) return;
          setNav((prev) => {
            const next = requestPageMove(prev, dir);
            if (next.currentIndex !== prev.currentIndex) {
              onPageChange?.(next.currentIndex, dir);
            }
            return next;
          });
        });
        return;
      }

      setNav((prev) => {
        const next = requestPageMove(prev, dir);
        if (next.currentIndex !== prev.currentIndex) {
          onPageChange?.(next.currentIndex, dir);
        }
        return next;
      });
    },
    [clearAutoTimer, onPageChange, preloadImageUrls, waitForTargetImageDecode],
  );

  // Schedule 300ms transitionend fallback (or 165ms in 150ms opacity cross-fade mode)
  useEffect(() => {
    if (!nav.isTransitioning) return;
    clearFallbackTimer();
    fallbackTimerRef.current = setTimeout(
      () => {
        completeTransition();
      },
      effectiveReduced ? REDUCED_MOTION_FADE_MS + 15 : 300,
    );
    return clearFallbackTimer;
  }, [
    nav.isTransitioning,
    nav.currentIndex,
    effectiveReduced,
    completeTransition,
    clearFallbackTimer,
  ]);

  const goNext = useCallback(() => move("next"), [move]);
  const goBack = useCallback(() => move("prev"), [move]);

  const triggerPageCompleted = useCallback(() => {
    clearAutoTimer();
    if (!autoAdvanceEnabled) return;
    setNav((prev) => scheduleAutoAdvance(prev));
    autoTimerRef.current = setTimeout(() => {
      autoTimerRef.current = null;
      if (!mountedRef.current) return;
      setNav((prev) => {
        if (!prev.autoAdvancePending) return prev;
        const next = triggerAutoAdvance(prev);
        if (next.currentIndex !== prev.currentIndex) {
          onPageChange?.(next.currentIndex, "next");
        }
        return next;
      });
    }, autoAdvanceDelayMs);
  }, [autoAdvanceEnabled, autoAdvanceDelayMs, clearAutoTimer, onPageChange]);

  const cancelPendingAutoAdvance = useCallback(() => {
    clearAutoTimer();
    setNav((prev) => cancelAutoAdvance(prev));
  }, [clearAutoTimer]);

  const jumpToPage = useCallback(
    (index: number) => {
      clearAutoTimer();
      setNav((prev) => {
        const next = jumpToPageState(prev, index);
        if (next.currentIndex !== prev.currentIndex) {
          onPageChange?.(next.currentIndex, next.direction);
        }
        return next;
      });
    },
    [clearAutoTimer, onPageChange],
  );

  // Synchronize external index (e.g. Pages drawer jump or multi-sentence audio tracking)
  useEffect(() => {
    if (syncToIndex === undefined) return;
    if (syncToIndex === navRef.current.currentIndex) return;
    setNav((prev) => jumpToPageState(prev, syncToIndex));
  }, [syncToIndex]);

  // Capture-phase keyboard Left/Right arrows (when standalone or owning keyboard navigation)
  useEffect(() => {
    if (!handleArrowKeys || typeof window === "undefined") return;
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const dir = evaluatePageArrowKey({
        key: e.key,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        targetTagName: target?.tagName ?? null,
        isContentEditable: Boolean(target?.isContentEditable),
        isInsideTextRole: Boolean(target?.closest?.('[role="textbox"]')),
        typingInProgress,
        modalOpen,
      });
      if (!dir) return;

      if (dir === "next") {
        if (navRef.current.currentIndex < navRef.current.totalPages - 1) {
          e.preventDefault();
          e.stopPropagation();
          goNext();
        } else if (onEdgeNextRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onEdgeNextRef.current();
        }
      } else {
        if (navRef.current.currentIndex > 0) {
          e.preventDefault();
          e.stopPropagation();
          goBack();
        } else if (onEdgeBackRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onEdgeBackRef.current();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [handleArrowKeys, typingInProgress, modalOpen, goNext, goBack]);

  // Pointer Events swipe that follows the finger via rAF + DOM ref (zero setState on move)
  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SWIPE_IGNORE_SELECTOR)) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      locked: null,
      lastDx: 0,
      rafId: null,
    };
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.locked === null) {
      if (Math.abs(dx) < SWIPE_DIRECTION_LOCK_PX && Math.abs(dy) < SWIPE_DIRECTION_LOCK_PX) {
        return;
      }
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.locked = "vertical";
        drag.active = false;
        return;
      }
      drag.locked = "horizontal";
    }

    if (drag.locked !== "horizontal") return;
    drag.lastDx = dx;

    if (drag.rafId !== null) return;
    drag.rafId = requestAnimationFrame(() => {
      drag.rafId = null;
      const el = activeLayerRef.current;
      if (!el) return;
      const offset = computeSwipeOffset(navRef.current, drag.lastDx);
      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.transform = `translate3d(${offset}px, 0, 0)`;
    });
  }, []);

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== e.pointerId) return;
      drag.active = false;
      if (drag.rafId !== null) {
        cancelAnimationFrame(drag.rafId);
        drag.rafId = null;
      }

      const el = activeLayerRef.current;
      const wasHorizontal = drag.locked === "horizontal";
      const dx = drag.lastDx;
      const elapsedMs = performance.now() - drag.startTime;
      drag.locked = null;
      drag.lastDx = 0;

      if (!wasHorizontal) {
        if (el) {
          el.style.transition = "";
          el.style.willChange = "";
          el.style.transform = "";
        }
        return;
      }

      const commitDir = evaluateSwipeCommit({
        state: navRef.current,
        dx,
        elapsedMs,
      });

      if (commitDir) {
        if (el) {
          el.style.transition = "";
          el.style.willChange = "";
          el.style.transform = "";
        }
        move(commitDir);
      } else if (el) {
        if (effectiveReducedRef.current) {
          el.style.transition = "";
          el.style.willChange = "";
          el.style.transform = "translate3d(0, 0, 0)";
        } else {
          // Spring back smoothly in 200ms
          el.style.transition = "transform 200ms var(--ease-out)";
          el.style.transform = "translate3d(0, 0, 0)";
          if (springTimerRef.current !== null) clearTimeout(springTimerRef.current);
          springTimerRef.current = setTimeout(() => {
            springTimerRef.current = null;
            if (mountedRef.current && activeLayerRef.current === el) {
              el.style.transition = "";
              el.style.willChange = "";
              el.style.transform = "";
            }
          }, 210);
        }
      }
    },
    [move],
  );

  return {
    currentIndex: nav.currentIndex,
    totalPages: nav.totalPages,
    isTransitioning: nav.isTransitioning,
    outgoingIndex: nav.outgoingIndex,
    direction: nav.direction,
    canGoBack: nav.currentIndex > 0,
    canGoNext: nav.currentIndex < nav.totalPages - 1,
    goNext,
    goBack,
    jumpToPage,
    triggerPageCompleted,
    cancelPendingAutoAdvance,
    completeTransition,
    activeLayerRef,
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
    },
  };
}
