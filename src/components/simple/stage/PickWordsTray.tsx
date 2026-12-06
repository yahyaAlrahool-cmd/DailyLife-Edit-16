import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { computeTargetChipIndex, type ChipLayoutRect } from "@/lib/simple/pick-words-layout";
import { REDUCED_MOTION_FADE_MS } from "@/lib/simple/motion";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const DRAG_MOVE_THRESHOLD_PX = 6;
const TOUCH_HOLD_MS = 250;
const GHOST_FLIGHT_MS = 220;
const HIGHLIGHT_FADE_MS = 110;
const OFFSCREEN_FADE_MS = 120;
const DROP_SETTLE_MS = 180;
const DROP_GLOW_MS = 600;
const FLIP_GLIDE_MS = 160;
const TRAY_EXIT_MS = 200;
const FLIGHT_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const AUTO_SCROLL_MAX_PX_PER_FRAME = 4;
const AUTO_SCROLL_EDGE_PX = 16;
const DRAG_HYSTERESIS_PX = 6;

export interface PickWordsLiveRegionHandle {
  announce: (message: string) => void;
}

export const PickWordsLiveRegion = memo(
  forwardRef<PickWordsLiveRegionHandle>(function PickWordsLiveRegion(_props, ref) {
    const [message, setMessage] = useState("");
    useImperativeHandle(
      ref,
      () => ({
        announce: (next: string) => setMessage(next),
      }),
      [],
    );
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="pick-words-live-region"
        className="sr-only"
      >
        {message}
      </div>
    );
  }),
);

export interface PickWordsTrayHandle {
  prepareWordAdd: (input: { tapId: number; word: string; startRect: DOMRect | null }) => void;
  prepareWordRemove: (input: {
    tapId: number;
    word: string;
    targetRect: DOMRect | null;
    onStartFadeOut?: () => void;
    onLand?: () => void;
  }) => boolean;
  clearAllFlights: () => void;
}

interface PickWordsTrayProps {
  selectedWords: readonly string[];
  reducedMotion: boolean;
  columnWidthPx: number;
  onRemoveWord: (word: string) => void;
  onReorderWords: (nextWords: string[]) => void;
  onAnnounce: (message: string) => void;
  onAnimBusyChange: (busy: boolean) => void;
  onFindVisibleWordRect?: (wordClean: string) => DOMRect | null;
  onStartDeferredUnhighlight?: (wordClean: string, tapId: number) => void;
  onStartHighlightFade?: (wordClean: string, tapId: number) => void;
  onEndDeferredUnhighlight?: (wordClean: string, tapId?: number) => void;
}

interface PendingFlightInput {
  tapId: number;
  word: string;
  wordLower: string;
  startRect: DOMRect;
}

interface PendingReverseFlightInput {
  tapId: number;
  word: string;
  wordLower: string;
  chipRect: DOMRect;
  targetRect: DOMRect;
  onStartFadeOut?: (() => void) | undefined;
  onLand?: (() => void) | undefined;
}

interface DomGhostEntry {
  tapId: number;
  dir: "add" | "remove";
  wordLower: string;
  el: HTMLSpanElement;
  anim: Animation | null;
  fadeTimer: ReturnType<typeof setTimeout> | null;
  endTimer: ReturnType<typeof setTimeout> | null;
  onLand?: (() => void) | undefined;
}

interface DomExitChipEntry {
  key: string;
  wordLower: string;
  el: HTMLSpanElement;
  anim: Animation | null;
  endTimer: ReturnType<typeof setTimeout> | null;
}

interface PendingChipPress {
  word: string;
  wordLower: string;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  chipWidth: number;
  chipHeight: number;
  startOrder: string[];
  originIndex: number;
  holdTimer: ReturnType<typeof setTimeout> | null;
  movedTooFarBeforeHold: boolean;
}

interface MutableDragEngine {
  word: string;
  wordLower: string;
  startOrder: string[];
  liveOrder: string[];
  targetIndex: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  settling: boolean;
}

interface DragUiState {
  word: string;
  wordLower: string;
  liveOrder: string[];
  width: number;
  height: number;
  settling: boolean;
  settleX: number;
  settleY: number;
}

function isRectVisibleInViewport(rect: DOMRect | null): rect is DOMRect {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  if (typeof window === "undefined") return true;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  return rect.bottom >= 0 && rect.top <= vh && rect.right >= 0 && rect.left <= vw;
}

function toChipRect(rect: DOMRect): ChipLayoutRect {
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
  };
}

export const PickWordsTray = memo(
  forwardRef<PickWordsTrayHandle, PickWordsTrayProps>(function PickWordsTray(
    {
      selectedWords,
      reducedMotion,
      columnWidthPx,
      onRemoveWord,
      onReorderWords,
      onAnnounce,
      onAnimBusyChange,
      onFindVisibleWordRect,
      onStartDeferredUnhighlight,
      onStartHighlightFade,
      onEndDeferredUnhighlight,
    },
    ref,
  ) {
    const trayRef = useRef<HTMLDivElement | null>(null);
    const chipsContainerRef = useRef<HTMLDivElement | null>(null);
    const exitingLayerRef = useRef<HTMLDivElement | null>(null);
    const ghostLayerRef = useRef<HTMLDivElement | null>(null);
    const cloneElRef = useRef<HTMLSpanElement | null>(null);

    // Track all timers & animation frames for zero-leak guarantee on unmount
    const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
    const rafsRef = useRef<Set<number>>(new Set());

    const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        timersRef.current.delete(id);
        fn();
      }, ms);
      timersRef.current.add(id);
      return id;
    }, []);

    const cancelTimeout = useCallback((id: ReturnType<typeof setTimeout> | null) => {
      if (id === null) return;
      clearTimeout(id);
      timersRef.current.delete(id);
    }, []);

    const scheduleRaf = useCallback((fn: () => void) => {
      if (typeof requestAnimationFrame !== "function") {
        fn();
        return null;
      }
      const id = requestAnimationFrame(() => {
        rafsRef.current.delete(id);
        fn();
      });
      rafsRef.current.add(id);
      return id;
    }, []);

    useEffect(() => {
      const timers = timersRef.current;
      const rafs = rafsRef.current;
      return () => {
        for (const id of timers) clearTimeout(id);
        timers.clear();
        if (typeof cancelAnimationFrame === "function") {
          for (const id of rafs) cancelAnimationFrame(id);
        }
        rafs.clear();
      };
    }, []);

    // Tray mount / fade state
    const [trayMounted, setTrayMounted] = useState(() => selectedWords.length > 0);
    const [trayPhase, setTrayPhase] = useState<"entering" | "entered" | "exiting">(() =>
      selectedWords.length > 0 ? "entered" : "entering",
    );
    const trayPhaseRef = useRef(trayPhase);
    trayPhaseRef.current = trayPhase;
    const prevSelectedCountRef = useRef(selectedWords.length);
    const trayExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [trayOverflowing, setTrayOverflowing] = useState(false);

    // Direct-DOM ghost pill & exiting chip tracking (zero per-frame JS, zero React state per flight)
    const pendingFlightsRef = useRef<Map<number, PendingFlightInput>>(new Map());
    const pendingReverseFlightsRef = useRef<Map<number, PendingReverseFlightInput>>(new Map());
    const activeGhostsRef = useRef<Map<number, DomGhostEntry>>(new Map());
    const activeExitsRef = useRef<Map<string, DomExitChipEntry>>(new Map());
    const startedTapIdsRef = useRef<Set<number>>(new Set());
    const internalRemoveTapSeqRef = useRef(0);
    const pendingScrollToNewChipRef = useRef(false);
    const [hiddenWords, setHiddenWords] = useState<ReadonlySet<string>>(() => new Set());

    // Reduced-motion single 150ms fade-in state
    const pendingFadeInRef = useRef<Map<number, string>>(new Map());
    const [enteringWords, setEnteringWords] = useState<Record<string, "start" | "active">>({});

    // Sibling FLIP & focus restoration refs
    const pendingChipFlipRectsRef = useRef<Map<string, DOMRect> | null>(null);
    const pendingFocusChipRef = useRef<{ word?: string; index?: number } | null>(null);
    const flipCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const movingChipElsRef = useRef<HTMLElement[]>([]);
    const movingChipAnimsRef = useRef<Animation[]>([]);
    const lastReportedBusyRef = useRef(false);
    const onAnimBusyChangeRef = useRef(onAnimBusyChange);
    onAnimBusyChangeRef.current = onAnimBusyChange;

    // Interactive smooth drag state (pointermove writes clone transform via rAF, ZERO setState/layout read per move)
    const [dragUi, setDragUi] = useState<DragUiState | null>(null);
    const activeDragRef = useRef<MutableDragEngine | null>(null);
    const dragRafIdRef = useRef<number | null>(null);
    const pendingPressRef = useRef<PendingChipPress | null>(null);
    const pointerCleanupRef = useRef<(() => void) | null>(null);
    const suppressClickWordRef = useRef<string | null>(null);
    const latestPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const cachedContainerRectRef = useRef<ChipLayoutRect | null>(null);
    const cachedChipRectsRef = useRef<ChipLayoutRect[]>([]);

    // Drop glow (~600ms, opacity only on ::after)
    const [glowingWord, setGlowingWord] = useState<string | null>(null);
    const glowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const selectedWordsRef = useRef(selectedWords);
    selectedWordsRef.current = selectedWords;
    const reducedMotionRef = useRef(reducedMotion);
    reducedMotionRef.current = reducedMotion;

    const triggerDropGlow = useCallback(
      (word: string) => {
        cancelTimeout(glowTimerRef.current);
        setGlowingWord(word.toLowerCase());
        glowTimerRef.current = scheduleTimeout(() => {
          glowTimerRef.current = null;
          setGlowingWord(null);
        }, DROP_GLOW_MS);
      },
      [cancelTimeout, scheduleTimeout],
    );

    const computeAnimBusy = useCallback(() => {
      return (
        Boolean(activeDragRef.current) ||
        activeGhostsRef.current.size > 0 ||
        pendingFlightsRef.current.size > 0 ||
        pendingReverseFlightsRef.current.size > 0 ||
        activeExitsRef.current.size > 0 ||
        movingChipElsRef.current.length > 0
      );
    }, []);

    const syncAnimBusy = useCallback(
      (forceBusy?: boolean) => {
        const nextBusy = forceBusy ?? computeAnimBusy();
        if (lastReportedBusyRef.current !== nextBusy) {
          lastReportedBusyRef.current = nextBusy;
          onAnimBusyChangeRef.current(nextBusy);
        }
      },
      [computeAnimBusy],
    );

    const cancelSiblingFlipAnimations = useCallback(() => {
      cancelTimeout(flipCleanupTimerRef.current);
      flipCleanupTimerRef.current = null;
      for (const anim of movingChipAnimsRef.current) {
        try {
          anim.cancel();
        } catch {
          // ignore
        }
      }
      movingChipAnimsRef.current = [];
      for (const el of movingChipElsRef.current) {
        if (typeof el.getAnimations === "function") {
          for (const anim of el.getAnimations()) anim.cancel();
        }
        el.style.transition = "";
        el.style.transform = "";
        delete el.dataset["chipMoving"];
      }
      movingChipElsRef.current = [];
    }, [cancelTimeout]);

    const snapshotChipRects = useCallback((): Map<string, DOMRect> => {
      const map = new Map<string, DOMRect>();
      const containerEl = chipsContainerRef.current;
      if (!containerEl) return map;
      const chips = containerEl.querySelectorAll<HTMLElement>("[data-chip-word]");
      for (const chipEl of chips) {
        const cw = chipEl.dataset["chipWord"]?.toLowerCase();
        if (!cw) continue;
        map.set(cw, chipEl.getBoundingClientRect());
      }
      return map;
    }, []);

    const removeDomExitEntry = useCallback(
      (key: string) => {
        const entry = activeExitsRef.current.get(key);
        if (!entry) return;
        activeExitsRef.current.delete(key);
        cancelTimeout(entry.endTimer);
        if (entry.anim) {
          entry.anim.onfinish = null;
          try {
            entry.anim.cancel();
          } catch {
            // ignore
          }
        }
        entry.el.style.willChange = "auto";
        entry.el.remove();
        syncAnimBusy();
      },
      [cancelTimeout, syncAnimBusy],
    );

    const spawnExitingChipClone = useCallback(
      (
        wordLower: string,
        displayText: string,
        preMeasured?: { rectMap: Map<string, DOMRect>; trayBox: DOMRect },
      ) => {
        const containerEl = chipsContainerRef.current;
        const trayEl = trayRef.current;
        const exitLayer = exitingLayerRef.current;
        if (!containerEl || !trayEl || !exitLayer) return;

        const trayBox = preMeasured?.trayBox ?? trayEl.getBoundingClientRect();
        const rectMap = preMeasured?.rectMap ?? snapshotChipRects();
        const cr = rectMap.get(wordLower);
        if (cr && cr.width > 0) {
          const exitKey = `${wordLower}-${++internalRemoveTapSeqRef.current}`;
          const fadeMs = reducedMotionRef.current ? REDUCED_MOTION_FADE_MS : OFFSCREEN_FADE_MS;
          const el = document.createElement("span");
          el.dataset["chipState"] = "removing";
          el.className = "dh-pick-chip absolute";
          el.textContent = displayText;
          el.style.left = `${cr.left - trayBox.left}px`;
          el.style.top = `${cr.top - trayBox.top}px`;
          el.style.width = `${cr.width}px`;
          el.style.height = `${cr.height}px`;
          el.style.willChange = "opacity";
          exitLayer.appendChild(el);

          let anim: Animation | null = null;
          if (typeof el.animate === "function") {
            anim = el.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: fadeMs,
              easing: "ease-out",
              fill: "both",
            });
            anim.onfinish = () => removeDomExitEntry(exitKey);
          } else {
            el.style.opacity = "1";
            el.style.transition = `opacity ${fadeMs}ms ease-out`;
            scheduleRaf(() => {
              el.style.opacity = "0";
            });
          }

          const endTimer = scheduleTimeout(() => {
            removeDomExitEntry(exitKey);
          }, fadeMs);

          activeExitsRef.current.set(exitKey, {
            key: exitKey,
            wordLower,
            el,
            anim,
            endTimer,
          });
          syncAnimBusy(true);
        }
        if (!reducedMotionRef.current) {
          pendingChipFlipRectsRef.current = rectMap;
        }
      },
      [removeDomExitEntry, scheduleRaf, scheduleTimeout, snapshotChipRects, syncAnimBusy],
    );

    const disposeDomGhost = useCallback(
      (tapId: number, triggerLand = false) => {
        const entry = activeGhostsRef.current.get(tapId);
        if (!entry) return;
        activeGhostsRef.current.delete(tapId);
        cancelTimeout(entry.fadeTimer);
        cancelTimeout(entry.endTimer);
        if (entry.anim) {
          entry.anim.onfinish = null;
          try {
            entry.anim.cancel();
          } catch {
            // ignore
          }
        }
        entry.el.style.willChange = "auto";
        entry.el.remove();
        if (triggerLand) {
          entry.onLand?.();
        }
        syncAnimBusy();
      },
      [cancelTimeout, syncAnimBusy],
    );

    const cancelFlightForWord = useCallback(
      (wordLower: string) => {
        for (const [tapId, p] of pendingFlightsRef.current) {
          if (p.wordLower === wordLower) {
            pendingFlightsRef.current.delete(tapId);
          }
        }
        for (const [tapId, p] of pendingReverseFlightsRef.current) {
          if (p.wordLower === wordLower) {
            pendingReverseFlightsRef.current.delete(tapId);
          }
        }
        for (const [tapId, w] of pendingFadeInRef.current) {
          if (w === wordLower) {
            pendingFadeInRef.current.delete(tapId);
          }
        }
        const ghostIdsToCancel: number[] = [];
        for (const [tapId, entry] of activeGhostsRef.current) {
          if (entry.wordLower === wordLower) {
            ghostIdsToCancel.push(tapId);
          }
        }
        for (const tapId of ghostIdsToCancel) {
          disposeDomGhost(tapId, false);
        }
        const exitKeysToCancel: string[] = [];
        for (const [key, entry] of activeExitsRef.current) {
          if (entry.wordLower === wordLower) {
            exitKeysToCancel.push(key);
          }
        }
        for (const key of exitKeysToCancel) {
          removeDomExitEntry(key);
        }
        setHiddenWords((prev) => {
          if (!prev.has(wordLower)) return prev;
          const next = new Set(prev);
          next.delete(wordLower);
          return next;
        });
        setEnteringWords((prev) => {
          if (!(wordLower in prev)) return prev;
          const next = { ...prev };
          delete next[wordLower];
          return next;
        });
      },
      [disposeDomGhost, removeDomExitEntry],
    );

    const clearAllFlights = useCallback(() => {
      pendingFlightsRef.current.clear();
      pendingReverseFlightsRef.current.clear();
      pendingFadeInRef.current.clear();
      for (const tapId of Array.from(activeGhostsRef.current.keys())) {
        disposeDomGhost(tapId, false);
      }
      for (const key of Array.from(activeExitsRef.current.keys())) {
        removeDomExitEntry(key);
      }
      cancelSiblingFlipAnimations();
      setHiddenWords(new Set());
      setEnteringWords({});
      syncAnimBusy(false);
    }, [cancelSiblingFlipAnimations, disposeDomGhost, removeDomExitEntry, syncAnimBusy]);

    useEffect(() => {
      const activeGhosts = activeGhostsRef.current;
      const activeExits = activeExitsRef.current;
      return () => {
        for (const entry of activeGhosts.values()) {
          if (entry.fadeTimer !== null) clearTimeout(entry.fadeTimer);
          if (entry.endTimer !== null) clearTimeout(entry.endTimer);
          if (entry.anim) {
            entry.anim.onfinish = null;
            try {
              entry.anim.cancel();
            } catch {
              // ignore
            }
          }
          entry.el.style.willChange = "auto";
          entry.el.remove();
        }
        activeGhosts.clear();
        for (const entry of activeExits.values()) {
          if (entry.endTimer !== null) clearTimeout(entry.endTimer);
          if (entry.anim) {
            entry.anim.onfinish = null;
            try {
              entry.anim.cancel();
            } catch {
              // ignore
            }
          }
          entry.el.style.willChange = "auto";
          entry.el.remove();
        }
        activeExits.clear();
      };
    }, []);

    const initiateWordRemove = useCallback(
      (input: {
        tapId: number;
        word: string;
        targetRect: DOMRect | null;
        onStartFadeOut?: (() => void) | undefined;
        onLand?: (() => void) | undefined;
      }): boolean => {
        const wordLower = input.word.toLowerCase();
        const containerEl = chipsContainerRef.current;
        const trayEl = trayRef.current;

        const rectMap = new Map<string, DOMRect>();
        let chipWordText = wordLower;
        let chipRect: DOMRect | null = null;
        let containerRect: DOMRect | null = null;
        let trayBox: DOMRect | null = null;

        if (containerEl && trayEl) {
          trayBox = trayEl.getBoundingClientRect();
          containerRect = containerEl.getBoundingClientRect();
          const chips = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-chip-word]"));
          for (const c of chips) {
            const cw = c.dataset["chipWord"]?.toLowerCase();
            if (!cw) continue;
            const cr = c.getBoundingClientRect();
            rectMap.set(cw, cr);
            if (cw === wordLower) {
              chipWordText = c.dataset["chipWord"] ?? wordLower;
              chipRect = cr;
            }
          }
        }

        cancelFlightForWord(wordLower);

        const chipInsideContainer =
          !containerRect ||
          containerRect.width <= 0 ||
          containerRect.height <= 0 ||
          (chipRect !== null &&
            chipRect.bottom >= containerRect.top &&
            chipRect.top <= containerRect.bottom);

        const canFlyReverse =
          !reducedMotionRef.current &&
          isRectVisibleInViewport(chipRect) &&
          chipInsideContainer &&
          isRectVisibleInViewport(input.targetRect);

        if (canFlyReverse && chipRect && input.targetRect) {
          pendingReverseFlightsRef.current.set(input.tapId, {
            tapId: input.tapId,
            word: chipWordText,
            wordLower,
            chipRect,
            targetRect: input.targetRect,
            onStartFadeOut: input.onStartFadeOut,
            onLand: input.onLand,
          });
          pendingChipFlipRectsRef.current = rectMap;
          syncAnimBusy(true);
          return true;
        }

        if (trayBox) {
          spawnExitingChipClone(wordLower, chipWordText, { rectMap, trayBox });
        } else if (!reducedMotionRef.current && rectMap.size > 0) {
          pendingChipFlipRectsRef.current = rectMap;
        }
        return false;
      },
      [cancelFlightForWord, spawnExitingChipClone, syncAnimBusy],
    );

    // Imperative bridge so parent can prime add/remove in the EXACT same React commit as selectedWords update
    useImperativeHandle(
      ref,
      () => ({
        prepareWordAdd: ({ tapId, word, startRect }) => {
          const wordLower = word.toLowerCase();
          cancelFlightForWord(wordLower);
          pendingScrollToNewChipRef.current = true;
          cancelTimeout(trayExitTimerRef.current);
          trayExitTimerRef.current = null;

          if (!trayMounted || selectedWordsRef.current.length === 0) {
            setTrayMounted(true);
            setTrayPhase("entering");
          }

          if (reducedMotionRef.current) {
            pendingFadeInRef.current.set(tapId, wordLower);
            setEnteringWords((prev) => ({ ...prev, [wordLower]: "start" }));
            return;
          }

          if (isRectVisibleInViewport(startRect)) {
            pendingFlightsRef.current.set(tapId, {
              tapId,
              word,
              wordLower,
              startRect,
            });
            setHiddenWords((prev) => {
              const next = new Set(prev);
              next.add(wordLower);
              return next;
            });
            syncAnimBusy(true);
          }
        },
        prepareWordRemove: initiateWordRemove,
        clearAllFlights,
      }),
      [
        cancelFlightForWord,
        cancelTimeout,
        clearAllFlights,
        initiateWordRemove,
        syncAnimBusy,
        trayMounted,
      ],
    );

    // Sync tray visibility when selectedWords reaches 0 or receives words externally
    useEffect(() => {
      const prevCount = prevSelectedCountRef.current;
      prevSelectedCountRef.current = selectedWords.length;

      cancelTimeout(trayExitTimerRef.current);
      trayExitTimerRef.current = null;

      if (selectedWords.length > 0) {
        if (!trayMounted) setTrayMounted(true);
        if (prevCount === 0 && trayPhaseRef.current !== "entered") {
          setTrayPhase("entering");
          scheduleRaf(() => setTrayPhase("entered"));
        } else if (trayPhaseRef.current === "exiting") {
          setTrayPhase("entered");
        } else if (trayPhaseRef.current === "entering" && prevCount === 0) {
          scheduleRaf(() => setTrayPhase("entered"));
        }
      } else if (trayMounted) {
        setTrayPhase("exiting");
        trayExitTimerRef.current = scheduleTimeout(
          () => {
            trayExitTimerRef.current = null;
            setTrayMounted(false);
          },
          reducedMotionRef.current ? REDUCED_MOTION_FADE_MS : TRAY_EXIT_MS,
        );
      }
    }, [selectedWords.length, trayMounted, cancelTimeout, scheduleRaf, scheduleTimeout]);

    useEffect(() => {
      syncAnimBusy();
    }, [dragUi, syncAnimBusy]);

    const displayedWords = dragUi ? dragUi.liveOrder : selectedWords;

    // Detect >2-row overflow; scroll to bottom ONLY on new word add
    useIsomorphicLayoutEffect(() => {
      const chipsEl = chipsContainerRef.current;
      const shouldScrollNew = pendingScrollToNewChipRef.current;
      pendingScrollToNewChipRef.current = false;

      if (!chipsEl) {
        setTrayOverflowing(false);
        return;
      }
      const isOverflowing = chipsEl.scrollHeight > chipsEl.clientHeight + 2;
      setTrayOverflowing(isOverflowing);
      if (isOverflowing && shouldScrollNew) {
        chipsEl.scrollTop = chipsEl.scrollHeight;
      }
    }, [displayedWords, trayMounted, columnWidthPx]);

    // Launch pending ghost flights / reduced-motion fades / batched FLIP glides / focus restoration
    useIsomorphicLayoutEffect(() => {
      const containerEl = chipsContainerRef.current;

      // 1. Reduced-motion single 150ms fade-in
      if (pendingFadeInRef.current.size > 0) {
        const toAnimate: Array<{ tapId: number; wordLower: string }> = [];
        for (const [tapId, wordLower] of pendingFadeInRef.current) {
          pendingFadeInRef.current.delete(tapId);
          if (startedTapIdsRef.current.has(tapId)) continue;
          startedTapIdsRef.current.add(tapId);
          toAnimate.push({ tapId, wordLower });
        }
        if (toAnimate.length > 0) {
          scheduleRaf(() => {
            setEnteringWords((prev) => {
              const next = { ...prev };
              for (const item of toAnimate) {
                if (item.wordLower in next) next[item.wordLower] = "active";
              }
              return next;
            });
          });
          scheduleTimeout(() => {
            setEnteringWords((prev) => {
              let changed = false;
              const next = { ...prev };
              for (const item of toAnimate) {
                if (item.wordLower in next) {
                  delete next[item.wordLower];
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          }, REDUCED_MOTION_FADE_MS);
        }
      }

      // 2. Normal-motion direct-DOM WAAPI add flights (one per tap, StrictMode guarded, zero per-frame JS)
      const ghostLayerEl = ghostLayerRef.current;
      if (
        pendingFlightsRef.current.size > 0 &&
        containerEl &&
        ghostLayerEl &&
        !reducedMotionRef.current
      ) {
        const pendingEntries = Array.from(pendingFlightsRef.current.values());
        pendingFlightsRef.current.clear();

        const chips = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-chip-word]"));
        const chipMap = new Map<string, HTMLElement>();
        for (const el of chips) {
          const cw = el.dataset["chipWord"]?.toLowerCase();
          if (cw) chipMap.set(cw, el);
        }

        const trayVerticalShift = trayPhaseRef.current === "entering" ? 12 : 0;

        for (const pending of pendingEntries) {
          if (startedTapIdsRef.current.has(pending.tapId)) continue;
          startedTapIdsRef.current.add(pending.tapId);

          const targetChip = chipMap.get(pending.wordLower);
          const endRect = targetChip ? targetChip.getBoundingClientRect() : null;
          if (!targetChip || !endRect || endRect.width <= 0 || pending.startRect.width <= 0) {
            setHiddenWords((prev) => {
              if (!prev.has(pending.wordLower)) return prev;
              const next = new Set(prev);
              next.delete(pending.wordLower);
              return next;
            });
            continue;
          }

          const startLeft =
            pending.startRect.left + pending.startRect.width / 2 - endRect.width / 2;
          const startTop =
            pending.startRect.top + pending.startRect.height / 2 - endRect.height / 2;
          const targetLeft = endRect.left;
          const targetTop = endRect.top - trayVerticalShift;

          const ghostEl = document.createElement("span");
          ghostEl.setAttribute("aria-hidden", "true");
          ghostEl.dataset["testid"] = "pick-words-ghost-pill";
          ghostEl.dataset["ghostWord"] = pending.wordLower;
          ghostEl.dataset["flightDir"] = "add";
          ghostEl.className = "dh-pick-chip dh-pick-ghost-pill";
          ghostEl.textContent = pending.word;
          ghostEl.style.width = `${endRect.width}px`;
          ghostEl.style.height = `${endRect.height}px`;
          ghostEl.style.willChange = "transform, opacity";
          ghostEl.style.boxShadow = "none";
          ghostEl.style.filter = "none";
          ghostLayerEl.appendChild(ghostEl);

          const finishAdd = () => {
            if (!activeGhostsRef.current.has(pending.tapId)) return;
            disposeDomGhost(pending.tapId, false);
            setHiddenWords((prev) => {
              if (!prev.has(pending.wordLower)) return prev;
              const next = new Set(prev);
              next.delete(pending.wordLower);
              return next;
            });
          };

          let anim: Animation | null = null;
          if (typeof ghostEl.animate === "function") {
            anim = ghostEl.animate(
              [
                {
                  offset: 0,
                  transform: `translate3d(${startLeft}px, ${startTop}px, 0) scale(0.92)`,
                  opacity: 1,
                },
                {
                  offset: 1,
                  transform: `translate3d(${targetLeft}px, ${targetTop}px, 0) scale(1)`,
                  opacity: 1,
                },
              ],
              {
                duration: GHOST_FLIGHT_MS,
                easing: FLIGHT_EASING,
                fill: "both",
              },
            );
            anim.onfinish = finishAdd;
          } else {
            ghostEl.style.transform = `translate3d(${targetLeft}px, ${targetTop}px, 0)`;
          }

          const endTimer = scheduleTimeout(finishAdd, GHOST_FLIGHT_MS);
          activeGhostsRef.current.set(pending.tapId, {
            tapId: pending.tapId,
            dir: "add",
            wordLower: pending.wordLower,
            el: ghostEl,
            anim,
            fadeTimer: null,
            endTimer,
          });
        }
        syncAnimBusy();
      }

      // 2b. Normal-motion direct-DOM WAAPI remove flights (mirror: chip rect -> word center)
      if (pendingReverseFlightsRef.current.size > 0 && ghostLayerEl && !reducedMotionRef.current) {
        const reverseEntries = Array.from(pendingReverseFlightsRef.current.values());
        pendingReverseFlightsRef.current.clear();

        for (const pending of reverseEntries) {
          if (startedTapIdsRef.current.has(pending.tapId)) continue;
          startedTapIdsRef.current.add(pending.tapId);

          const startLeft = pending.chipRect.left;
          const startTop = pending.chipRect.top;
          const targetLeft =
            pending.targetRect.left + pending.targetRect.width / 2 - pending.chipRect.width / 2;
          const targetTop =
            pending.targetRect.top + pending.targetRect.height / 2 - pending.chipRect.height / 2;

          const ghostEl = document.createElement("span");
          ghostEl.setAttribute("aria-hidden", "true");
          ghostEl.dataset["testid"] = "pick-words-ghost-pill";
          ghostEl.dataset["ghostWord"] = pending.wordLower;
          ghostEl.dataset["flightDir"] = "remove";
          ghostEl.className = "dh-pick-chip dh-pick-ghost-pill";
          ghostEl.textContent = pending.word;
          ghostEl.style.width = `${pending.chipRect.width}px`;
          ghostEl.style.height = `${pending.chipRect.height}px`;
          ghostEl.style.willChange = "transform, opacity";
          ghostEl.style.boxShadow = "none";
          ghostEl.style.filter = "none";
          ghostLayerEl.appendChild(ghostEl);

          const finishRemove = () => {
            if (!activeGhostsRef.current.has(pending.tapId)) return;
            disposeDomGhost(pending.tapId, true);
          };

          let anim: Animation | null = null;
          if (typeof ghostEl.animate === "function") {
            anim = ghostEl.animate(
              [
                {
                  offset: 0,
                  transform: `translate3d(${startLeft}px, ${startTop}px, 0) scale(1)`,
                  opacity: 1,
                },
                {
                  offset: 0.65,
                  opacity: 1,
                },
                {
                  offset: 1,
                  transform: `translate3d(${targetLeft}px, ${targetTop}px, 0) scale(0.92)`,
                  opacity: 0,
                },
              ],
              {
                duration: GHOST_FLIGHT_MS,
                easing: FLIGHT_EASING,
                fill: "both",
              },
            );
            anim.onfinish = finishRemove;
          } else {
            ghostEl.style.transform = `translate3d(${targetLeft}px, ${targetTop}px, 0) scale(0.92)`;
          }

          const fadeTimer = scheduleTimeout(() => {
            const entry = activeGhostsRef.current.get(pending.tapId);
            if (!entry) return;
            entry.fadeTimer = null;
            pending.onStartFadeOut?.();
          }, GHOST_FLIGHT_MS - HIGHLIGHT_FADE_MS);

          const endTimer = scheduleTimeout(finishRemove, GHOST_FLIGHT_MS);
          activeGhostsRef.current.set(pending.tapId, {
            tapId: pending.tapId,
            dir: "remove",
            wordLower: pending.wordLower,
            el: ghostEl,
            anim,
            fadeTimer,
            endTimer,
            onLand: pending.onLand,
          });
        }
        syncAnimBusy();
      } else if (pendingReverseFlightsRef.current.size > 0) {
        const reverseEntries = Array.from(pendingReverseFlightsRef.current.values());
        pendingReverseFlightsRef.current.clear();
        for (const pending of reverseEntries) {
          pending.onLand?.();
        }
      }

      // 3. Single batched FLIP glide (cancel running glides before measuring -> single read batch -> single write batch)
      const prevRects = pendingChipFlipRectsRef.current;
      pendingChipFlipRectsRef.current = null;
      if (prevRects && containerEl && !reducedMotionRef.current) {
        cancelSiblingFlipAnimations();
        const currentChips = Array.from(
          containerEl.querySelectorAll<HTMLElement>("[data-chip-word]"),
        );

        // Read pass (strictly zero writes before reading all rects)
        const measured = currentChips.map((el) => ({
          el,
          w: el.dataset["chipWord"]?.toLowerCase() ?? "",
          rect: el.getBoundingClientRect(),
        }));

        // Refresh cached chip rects cleanly if currently dragging (zero extra layout reads!)
        if (activeDragRef.current) {
          cachedChipRectsRef.current = measured.map((m) => toChipRect(m.rect));
        }

        const moved: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
        for (const item of measured) {
          if (!item.w) continue;
          const prev = prevRects.get(item.w);
          if (!prev) continue;
          const dx = prev.left - item.rect.left;
          const dy = prev.top - item.rect.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            moved.push({ el: item.el, dx, dy });
          }
        }

        if (moved.length > 0) {
          movingChipElsRef.current = moved.map((m) => m.el);
          const anims: Animation[] = [];
          const hasWaapi = typeof moved[0]!.el.animate === "function";

          if (hasWaapi) {
            for (const { el, dx, dy } of moved) {
              el.dataset["chipMoving"] = "true";
              anims.push(
                el.animate(
                  [
                    { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                    { transform: "translate3d(0, 0, 0)" },
                  ],
                  { duration: FLIP_GLIDE_MS, easing: FLIGHT_EASING },
                ),
              );
            }
            movingChipAnimsRef.current = anims;
            syncAnimBusy(true);
            flipCleanupTimerRef.current = scheduleTimeout(() => {
              flipCleanupTimerRef.current = null;
              cancelSiblingFlipAnimations();
              syncAnimBusy();
            }, FLIP_GLIDE_MS + 16);
          } else {
            // Write pass 1: snap to old position immediately
            for (const { el, dx, dy } of moved) {
              el.dataset["chipMoving"] = "true";
              el.style.transition = "none";
              el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
            }

            syncAnimBusy(true);
            scheduleRaf(() => {
              // Write pass 2: glide to destination via transform only
              for (const { el } of moved) {
                el.style.transition = `transform ${FLIP_GLIDE_MS}ms ${FLIGHT_EASING}`;
                el.style.transform = "translate3d(0, 0, 0)";
              }
              flipCleanupTimerRef.current = scheduleTimeout(() => {
                flipCleanupTimerRef.current = null;
                cancelSiblingFlipAnimations();
                syncAnimBusy();
              }, FLIP_GLIDE_MS + 16);
            });
          }
        }
      }

      // 4. Focus restoration after keyboard remove or Shift+Arrow reorder
      const focusTarget = pendingFocusChipRef.current;
      pendingFocusChipRef.current = null;
      if (focusTarget && containerEl) {
        const chips = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-chip-word]"));
        let el: HTMLElement | undefined;
        if (focusTarget.word) {
          const targetLower = focusTarget.word.toLowerCase();
          el = chips.find((c) => c.dataset["chipWord"]?.toLowerCase() === targetLower);
        } else if (typeof focusTarget.index === "number" && chips.length > 0) {
          const clampedIdx = Math.max(0, Math.min(chips.length - 1, focusTarget.index));
          el = chips[clampedIdx];
        }
        if (el) {
          el.focus({ preventScroll: true });
          if (typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        }
      }
    }, [
      displayedWords,
      trayMounted,
      cancelSiblingFlipAnimations,
      disposeDomGhost,
      scheduleRaf,
      scheduleTimeout,
      syncAnimBusy,
    ]);

    // Position drag clone cleanly in layout effect when dragUi mounts or starts settling
    useIsomorphicLayoutEffect(() => {
      const cloneEl = cloneElRef.current;
      if (!cloneEl || !dragUi) return;
      if (dragUi.settling) {
        cloneEl.style.transform = `translate3d(${dragUi.settleX}px, ${dragUi.settleY}px, 0) scale(1)`;
      } else {
        const cur = activeDragRef.current;
        if (cur) {
          const left = latestPointerRef.current.x - cur.offsetX;
          const top = latestPointerRef.current.y - cur.offsetY;
          cloneEl.style.transform = `translate3d(${left}px, ${top}px, 0)${reducedMotionRef.current ? "" : " scale(1.06)"}`;
        }
      }
    }, [dragUi]);

    const stopDragRafLoop = useCallback(() => {
      if (dragRafIdRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(dragRafIdRef.current);
      }
      dragRafIdRef.current = null;
    }, []);

    const commitSlotChange = useCallback(
      (nextIdx: number) => {
        const cur = activeDragRef.current;
        if (!cur || cur.settling || nextIdx === cur.targetIndex) return;
        if (!reducedMotionRef.current) {
          pendingChipFlipRectsRef.current = snapshotChipRects();
        }
        const withoutWord = cur.liveOrder.filter((_, idx) => idx !== cur.targetIndex);
        withoutWord.splice(nextIdx, 0, cur.word);
        cur.liveOrder = withoutWord;
        cur.targetIndex = nextIdx;
        setDragUi((prev) => (prev ? { ...prev, liveOrder: withoutWord } : prev));
      },
      [snapshotChipRects],
    );

    const stepDragFrame = useCallback(() => {
      const cur = activeDragRef.current;
      if (!cur || cur.settling) {
        dragRafIdRef.current = null;
        return;
      }

      const { x, y } = latestPointerRef.current;

      // 1. Direct DOM transform update on floating clone (zero React setState, zero layout reads!)
      const cloneEl = cloneElRef.current;
      if (cloneEl) {
        cloneEl.style.transform = `translate3d(${x - cur.offsetX}px, ${y - cur.offsetY}px, 0)${reducedMotionRef.current ? "" : " scale(1.06)"}`;
      }

      // 2. Edge auto-scroll inside the SAME rAF loop using cached container rect & pure math cache shift
      const containerEl = chipsContainerRef.current;
      const boxRect = cachedContainerRectRef.current;
      if (containerEl && boxRect && containerEl.scrollHeight > containerEl.clientHeight + 2) {
        const prevScrollTop = containerEl.scrollTop;
        let nextScrollTop = prevScrollTop;
        if (y < boxRect.top + AUTO_SCROLL_EDGE_PX && prevScrollTop > 0) {
          nextScrollTop = Math.max(0, prevScrollTop - AUTO_SCROLL_MAX_PX_PER_FRAME);
        } else if (
          y > boxRect.bottom - AUTO_SCROLL_EDGE_PX &&
          prevScrollTop + containerEl.clientHeight < containerEl.scrollHeight
        ) {
          nextScrollTop = Math.min(
            containerEl.scrollHeight - containerEl.clientHeight,
            prevScrollTop + AUTO_SCROLL_MAX_PX_PER_FRAME,
          );
        }
        const deltaScroll = nextScrollTop - prevScrollTop;
        if (deltaScroll !== 0) {
          containerEl.scrollTop = nextScrollTop;
          for (const rect of cachedChipRectsRef.current) {
            rect.top -= deltaScroll;
            rect.bottom -= deltaScroll;
          }
        }
      }

      // 3. Pure-math row-aware hysteresis slot check against cached rects
      const cachedRects = cachedChipRectsRef.current;
      if (cachedRects.length === cur.liveOrder.length) {
        const nextIdx = computeTargetChipIndex(cachedRects, x, y, cur.targetIndex, {
          hysteresisPx: DRAG_HYSTERESIS_PX,
        });
        if (nextIdx !== cur.targetIndex) {
          commitSlotChange(nextIdx);
        }
      }

      if (typeof requestAnimationFrame === "function") {
        dragRafIdRef.current = requestAnimationFrame(stepDragFrame);
      } else {
        dragRafIdRef.current = null;
      }
    }, [commitSlotChange]);

    const startDragRafLoop = useCallback(() => {
      if (dragRafIdRef.current !== null || typeof requestAnimationFrame !== "function") return;
      dragRafIdRef.current = requestAnimationFrame(stepDragFrame);
    }, [stepDragFrame]);

    const detachPointerListeners = useCallback(() => {
      pointerCleanupRef.current?.();
      pointerCleanupRef.current = null;
    }, []);

    const liftPendingPress = useCallback(
      (press: PendingChipPress, clientX: number, clientY: number) => {
        cancelTimeout(press.holdTimer);
        press.holdTimer = null;
        suppressClickWordRef.current = press.wordLower;
        latestPointerRef.current = { x: clientX, y: clientY };

        // Read container rect & all chip rects ONCE at drag start
        const containerEl = chipsContainerRef.current;
        if (containerEl) {
          cachedContainerRectRef.current = toChipRect(containerEl.getBoundingClientRect());
          const chips = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-chip-word]"));
          cachedChipRectsRef.current = chips.map((el) => toChipRect(el.getBoundingClientRect()));
        } else {
          cachedContainerRectRef.current = null;
          cachedChipRectsRef.current = [];
        }

        const startOrder = [...press.startOrder];
        const initialTargetIdx =
          cachedChipRectsRef.current.length === startOrder.length
            ? computeTargetChipIndex(
                cachedChipRectsRef.current,
                clientX,
                clientY,
                press.originIndex,
              )
            : press.originIndex;

        const liveOrder = [...startOrder];
        if (initialTargetIdx !== press.originIndex) {
          const [moved] = liveOrder.splice(press.originIndex, 1);
          liveOrder.splice(initialTargetIdx, 0, moved!);
        }

        activeDragRef.current = {
          word: press.word,
          wordLower: press.wordLower,
          startOrder,
          liveOrder,
          targetIndex: initialTargetIdx,
          offsetX: press.offsetX,
          offsetY: press.offsetY,
          width: press.chipWidth,
          height: press.chipHeight,
          settling: false,
        };
        pendingPressRef.current = null;

        setDragUi({
          word: press.word,
          wordLower: press.wordLower,
          liveOrder,
          width: press.chipWidth,
          height: press.chipHeight,
          settling: false,
          settleX: clientX - press.offsetX,
          settleY: clientY - press.offsetY,
        });

        startDragRafLoop();
      },
      [cancelTimeout, startDragRafLoop],
    );

    const cancelActiveDrag = useCallback(() => {
      detachPointerListeners();
      stopDragRafLoop();

      const press = pendingPressRef.current;
      if (press) {
        cancelTimeout(press.holdTimer);
        pendingPressRef.current = null;
      }

      const cur = activeDragRef.current;
      if (cur) {
        if (!reducedMotionRef.current && cur.liveOrder.some((w, i) => w !== cur.startOrder[i])) {
          pendingChipFlipRectsRef.current = snapshotChipRects();
        }
        activeDragRef.current = null;
        cachedChipRectsRef.current = [];
        cachedContainerRectRef.current = null;
        setDragUi(null);
      }
      suppressClickWordRef.current = null;
    }, [cancelTimeout, detachPointerListeners, snapshotChipRects, stopDragRafLoop]);

    // Ensure unmount leaves zero pending drag listeners or rAFs
    useEffect(() => {
      return () => {
        pointerCleanupRef.current?.();
        pointerCleanupRef.current = null;
        if (dragRafIdRef.current !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(dragRafIdRef.current);
          dragRafIdRef.current = null;
        }
        if (pendingPressRef.current?.holdTimer) {
          clearTimeout(pendingPressRef.current.holdTimer);
        }
        pendingPressRef.current = null;
        activeDragRef.current = null;
      };
    }, []);

    const dragCallbacksRef = useRef({
      cancelActiveDrag,
      cancelTimeout,
      commitSlotChange,
      detachPointerListeners,
      liftPendingPress,
      onAnnounce,
      onReorderWords,
      scheduleTimeout,
      stopDragRafLoop,
      triggerDropGlow,
    });
    dragCallbacksRef.current = {
      cancelActiveDrag,
      cancelTimeout,
      commitSlotChange,
      detachPointerListeners,
      liftPendingPress,
      onAnnounce,
      onReorderWords,
      scheduleTimeout,
      stopDragRafLoop,
      triggerDropGlow,
    };

    const attachPointerListeners = useCallback(() => {
      if (typeof window === "undefined") return;
      pointerCleanupRef.current?.();

      const onWindowPointerMove = (event: PointerEvent | MouseEvent) => {
        const cb = dragCallbacksRef.current;
        const coalesced =
          "getCoalescedEvents" in event && typeof event.getCoalescedEvents === "function"
            ? event.getCoalescedEvents()
            : null;
        const sample = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : event;
        const clientX = sample.clientX;
        const clientY = sample.clientY;
        latestPointerRef.current = { x: clientX, y: clientY };

        const curDrag = activeDragRef.current;
        if (curDrag && !curDrag.settling) {
          // Pure ref update; actual clone transform & cached slot checks run in the single rAF loop
          return;
        }

        const press = pendingPressRef.current;
        if (!press) return;
        if (
          event.type === "mousemove" &&
          (press.pointerType === "touch" || press.pointerType === "pen")
        ) {
          return;
        }
        const pointerId = "pointerId" in event ? (event.pointerId ?? 0) : 0;
        if (pointerId !== press.pointerId) return;

        const dist = Math.hypot(clientX - press.startX, clientY - press.startY);
        if (press.pointerType === "touch" || press.pointerType === "pen") {
          if (dist > DRAG_MOVE_THRESHOLD_PX) {
            cb.cancelTimeout(press.holdTimer);
            press.holdTimer = null;
            press.movedTooFarBeforeHold = true;
          }
        } else if (dist > DRAG_MOVE_THRESHOLD_PX) {
          cb.liftPendingPress(press, clientX, clientY);
        }
      };

      const onWindowPointerUp = () => {
        const cb = dragCallbacksRef.current;
        cb.detachPointerListeners();
        cb.stopDragRafLoop();

        const press = pendingPressRef.current;
        if (press) {
          cb.cancelTimeout(press.holdTimer);
          press.holdTimer = null;
          if (press.movedTooFarBeforeHold) {
            suppressClickWordRef.current = press.wordLower;
            cb.scheduleTimeout(() => {
              if (suppressClickWordRef.current === press.wordLower) {
                suppressClickWordRef.current = null;
              }
            }, 0);
          }
          pendingPressRef.current = null;
          return;
        }

        const cur = activeDragRef.current;
        if (!cur || cur.settling) return;

        // Flush latest pointer against cached rects in case pointerup arrived before next rAF
        if (cachedChipRectsRef.current.length === cur.liveOrder.length) {
          const finalTargetIdx = computeTargetChipIndex(
            cachedChipRectsRef.current,
            latestPointerRef.current.x,
            latestPointerRef.current.y,
            cur.targetIndex,
            { hysteresisPx: DRAG_HYSTERESIS_PX },
          );
          if (finalTargetIdx !== cur.targetIndex) {
            cb.commitSlotChange(finalTargetIdx);
          }
        }

        suppressClickWordRef.current = cur.wordLower;
        cb.scheduleTimeout(() => {
          if (suppressClickWordRef.current === cur.wordLower) {
            suppressClickWordRef.current = null;
          }
        }, 0);

        const finalOrder = [...cur.liveOrder];
        const orderChanged = finalOrder.some((w, i) => w !== cur.startOrder[i]);
        const finalWord = cur.word;
        const finalWordLower = cur.wordLower;
        const finalPos = cur.targetIndex + 1;
        const totalCount = finalOrder.length;

        const targetSlotRect =
          cachedChipRectsRef.current[cur.targetIndex] ??
          (() => {
            const placeholderEl = chipsContainerRef.current?.querySelector<HTMLElement>(
              `[data-chip-placeholder="true"]`,
            );
            return placeholderEl ? toChipRect(placeholderEl.getBoundingClientRect()) : null;
          })();

        // Commit new order ONCE
        if (orderChanged) {
          cb.onReorderWords(finalOrder);
          cb.onAnnounce(`${finalWord} moved to position ${finalPos} of ${totalCount}`);
        }

        cachedChipRectsRef.current = [];
        cachedContainerRectRef.current = null;

        if (
          !reducedMotionRef.current &&
          targetSlotRect &&
          targetSlotRect.right > targetSlotRect.left
        ) {
          cur.settling = true;
          const settleX = targetSlotRect.left;
          const settleY = targetSlotRect.top;
          setDragUi((prev) =>
            prev
              ? {
                  ...prev,
                  liveOrder: finalOrder,
                  settling: true,
                  settleX,
                  settleY,
                }
              : null,
          );

          cb.scheduleTimeout(() => {
            // Remove clone & reveal real chip (+ post-drop glow) in the EXACT same commit
            activeDragRef.current = null;
            setDragUi(null);
            cb.triggerDropGlow(finalWordLower);
          }, DROP_SETTLE_MS);
        } else {
          activeDragRef.current = null;
          setDragUi(null);
          if (orderChanged) {
            cb.triggerDropGlow(finalWordLower);
          }
        }
      };

      const onWindowPointerCancel = () => {
        dragCallbacksRef.current.cancelActiveDrag();
      };

      const onWindowKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && (activeDragRef.current || pendingPressRef.current)) {
          event.preventDefault();
          event.stopPropagation();
          dragCallbacksRef.current.cancelActiveDrag();
        }
      };

      window.addEventListener("pointermove", onWindowPointerMove as EventListener);
      window.addEventListener("mousemove", onWindowPointerMove);
      window.addEventListener("pointerup", onWindowPointerUp);
      window.addEventListener("mouseup", onWindowPointerUp);
      window.addEventListener("pointercancel", onWindowPointerCancel);
      window.addEventListener("keydown", onWindowKeyDown, true);

      pointerCleanupRef.current = () => {
        window.removeEventListener("pointermove", onWindowPointerMove as EventListener);
        window.removeEventListener("mousemove", onWindowPointerMove);
        window.removeEventListener("pointerup", onWindowPointerUp);
        window.removeEventListener("mouseup", onWindowPointerUp);
        window.removeEventListener("pointercancel", onWindowPointerCancel);
        window.removeEventListener("keydown", onWindowKeyDown, true);
      };
    }, []);

    const handleChipPointerDown = useCallback(
      (event: ReactPointerEvent<HTMLButtonElement>, word: string, index: number) => {
        const pointerType = event.pointerType || "mouse";
        if (pointerType === "mouse" && event.button !== undefined && event.button !== 0) return;

        const rect = event.currentTarget.getBoundingClientRect();
        const startX = event.clientX;
        const startY = event.clientY;
        latestPointerRef.current = { x: startX, y: startY };

        const press: PendingChipPress = {
          word,
          wordLower: word.toLowerCase(),
          pointerId: event.pointerId ?? 0,
          pointerType,
          startX,
          startY,
          offsetX: rect.width > 0 ? startX - rect.left : 0,
          offsetY: rect.height > 0 ? startY - rect.top : 0,
          chipWidth: rect.width,
          chipHeight: rect.height,
          startOrder: [...selectedWordsRef.current],
          originIndex: index,
          holdTimer: null,
          movedTooFarBeforeHold: false,
        };

        if (pointerType === "touch" || pointerType === "pen") {
          press.holdTimer = scheduleTimeout(() => {
            press.holdTimer = null;
            if (pendingPressRef.current === press && !press.movedTooFarBeforeHold) {
              liftPendingPress(press, latestPointerRef.current.x, latestPointerRef.current.y);
            }
          }, TOUCH_HOLD_MS);
        }

        pendingPressRef.current = press;
        attachPointerListeners();
      },
      [attachPointerListeners, liftPendingPress, scheduleTimeout],
    );

    const removeWordFromTray = useCallback(
      (word: string, options?: { focusIndexAfter?: number }) => {
        const lower = word.toLowerCase();
        const tapId = -++internalRemoveTapSeqRef.current;
        const targetRect = onFindVisibleWordRect?.(lower) ?? null;
        const startedReverse = initiateWordRemove({
          tapId,
          word: lower,
          targetRect,
          onStartFadeOut: () => onStartHighlightFade?.(lower, tapId),
          onLand: () => onEndDeferredUnhighlight?.(lower, tapId),
        });
        if (startedReverse) {
          onStartDeferredUnhighlight?.(lower, tapId);
        } else {
          onEndDeferredUnhighlight?.(lower);
        }
        if (typeof options?.focusIndexAfter === "number") {
          pendingFocusChipRef.current = { index: options.focusIndexAfter };
        }
        onAnnounce(`${lower} removed`);
        onRemoveWord(lower);
      },
      [
        initiateWordRemove,
        onAnnounce,
        onEndDeferredUnhighlight,
        onFindVisibleWordRect,
        onRemoveWord,
        onStartDeferredUnhighlight,
        onStartHighlightFade,
      ],
    );

    const handleChipClick = useCallback(
      (word: string) => {
        const lower = word.toLowerCase();
        if (suppressClickWordRef.current === lower) {
          suppressClickWordRef.current = null;
          return;
        }
        if (activeDragRef.current) return;
        removeWordFromTray(lower);
      },
      [removeWordFromTray],
    );

    const handleChipKeyDown = useCallback(
      (event: ReactKeyboardEvent<HTMLButtonElement>, word: string, index: number) => {
        const words = selectedWordsRef.current;
        if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowLeft" ? -1 : 1;
          const targetIdx = index + delta;
          if (targetIdx < 0 || targetIdx >= words.length) return;

          if (!reducedMotionRef.current) {
            pendingChipFlipRectsRef.current = snapshotChipRects();
          }
          const nextOrder = [...words];
          const [movedWord] = nextOrder.splice(index, 1);
          nextOrder.splice(targetIdx, 0, movedWord!);
          pendingFocusChipRef.current = { word };
          onReorderWords(nextOrder);
          onAnnounce(`${word} moved to position ${targetIdx + 1} of ${nextOrder.length}`);
          return;
        }

        if (
          event.key === "Delete" ||
          event.key === "Backspace" ||
          event.key === "Enter" ||
          event.key === " "
        ) {
          event.preventDefault();
          event.stopPropagation();
          removeWordFromTray(word, { focusIndexAfter: index });
        }
      },
      [onAnnounce, onReorderWords, removeWordFromTray, snapshotChipRects],
    );

    const dragActive = Boolean(dragUi);
    const isDraggingLive = Boolean(dragUi && !dragUi.settling);

    return (
      <>
        {/* Fixed 2-row tray reserve — prevents text from jumping when selecting/unselecting */}
        <div className="dh-pick-tray-reserve relative">
          {trayMounted && (
            <div
              ref={trayRef}
              data-testid="pick-words-tray"
              data-state={trayPhase}
              data-drag-active={dragActive ? "true" : undefined}
              className="dh-pick-tray relative"
            >
              <div
                ref={chipsContainerRef}
                data-overflowing={trayOverflowing ? "true" : "false"}
                data-dragging={isDraggingLive ? "true" : "false"}
                className="dh-pick-tray-chips relative"
              >
                {displayedWords.map((w, idx) => {
                  const lower = w.toLowerCase();
                  const isPlaceholder = dragUi?.wordLower === lower;
                  const isHidden =
                    hiddenWords.has(lower) || Boolean(dragUi?.settling && isPlaceholder);
                  const enteringState = enteringWords[lower];
                  const isGlowing = glowingWord === lower && !dragUi;
                  return (
                    <button
                      key={w}
                      type="button"
                      tabIndex={0}
                      data-chip-word={w}
                      data-chip-hidden={isHidden ? "true" : undefined}
                      data-chip-entering={enteringState}
                      data-chip-placeholder={
                        isPlaceholder && !dragUi?.settling ? "true" : undefined
                      }
                      data-chip-glow={isGlowing ? "true" : undefined}
                      aria-label={`Remove ${w}. Drag to reorder.`}
                      onPointerDown={(e) => handleChipPointerDown(e, w, idx)}
                      onClick={() => handleChipClick(w)}
                      onKeyDown={(e) => handleChipKeyDown(e, w, idx)}
                      className="dh-pick-chip"
                    >
                      <span>{w}</span>
                    </button>
                  );
                })}
              </div>

              <div
                ref={exitingLayerRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              />
            </div>
          )}
        </div>

        {/* Fixed-position lifted clone while dragging/settling */}
        {dragUi && (
          <span
            ref={cloneElRef}
            aria-hidden="true"
            data-testid="pick-words-drag-clone"
            data-settling={dragUi.settling ? "true" : "false"}
            className="dh-pick-chip dh-pick-drag-clone"
            style={
              dragUi.width > 0
                ? {
                    width: `${dragUi.width}px`,
                    height: `${dragUi.height}px`,
                  }
                : undefined
            }
          >
            {dragUi.word}
          </span>
        )}

        {/* Direct-DOM ghost flight layer (WAAPI driven, zero React state per flight) */}
        <div
          ref={ghostLayerRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[70]"
        />
      </>
    );
  }),
);
