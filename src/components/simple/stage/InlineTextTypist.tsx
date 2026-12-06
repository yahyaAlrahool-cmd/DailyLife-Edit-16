import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  applyTypistBackspace,
  applyTypistChar,
  applyTypistText,
  createTypistState,
  createTypistStateFromBuffer,
  formatWrongTailDisplay,
  serializeTypistBuffer,
  type InlineTypistState,
} from "@/lib/simple/inline-typist";
import { computeTypingMetrics } from "@/lib/simple/typing-matcher";
import { useKeyboardLanguage } from "@/lib/simple/useKeyboardLanguage";
import { parseWritePhrase, type WriteSegment } from "@/lib/simple/write-helpers";

const PROXY_SENTINEL = "\u200B";

export interface TypistMetricsSnapshot {
  correctKeystrokes: number;
  totalKeystrokes: number;
  errorCount: number;
  elapsedMs: number;
  buffer: string;
  isComplete: boolean;
}

export interface TypistMetricsBus {
  getSnapshot: () => TypistMetricsSnapshot;
  publish: (snapshot: TypistMetricsSnapshot) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createTypistMetricsBus(
  initial: Partial<TypistMetricsSnapshot> = {},
): TypistMetricsBus {
  let snapshot: TypistMetricsSnapshot = {
    correctKeystrokes: initial.correctKeystrokes ?? 0,
    totalKeystrokes: initial.totalKeystrokes ?? 0,
    errorCount: initial.errorCount ?? 0,
    elapsedMs: initial.elapsedMs ?? 0,
    buffer: initial.buffer ?? "",
    isComplete: initial.isComplete ?? false,
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    publish: (next) => {
      snapshot = next;
      for (const l of listeners) l();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const LiveTypistAccuracyPill = memo(function LiveTypistAccuracyPill({
  bus,
  baseCorrectChars,
  baseTotalKeystrokes,
  baseElapsedMs,
  labelPrefix,
}: {
  bus: TypistMetricsBus;
  baseCorrectChars: number;
  baseTotalKeystrokes: number;
  baseElapsedMs: number;
  labelPrefix: string;
}) {
  const snap = useSyncExternalStore(bus.subscribe, bus.getSnapshot, bus.getSnapshot);
  const { accuracyPct } = computeTypingMetrics({
    correctChars: baseCorrectChars + snap.correctKeystrokes,
    totalKeystrokes: baseTotalKeystrokes + snap.totalKeystrokes,
    elapsedMs: baseElapsedMs + snap.elapsedMs,
  });

  return (
    <span className="dh-simple-tabular rounded-full border border-[#2b2728] bg-[#1b1819] px-3.5 py-1.5 text-xs font-semibold text-[#f4f1f0]">
      {labelPrefix} · <span className="text-[#2fd37a]">{accuracyPct}%</span>
    </span>
  );
});

const TypistCharSpan = memo(function TypistCharSpan({
  ch,
  status,
  pendingClassName = "text-[#5d5658]",
  overrideTextColorClassName,
}: {
  ch: string;
  status: "matched" | "pending";
  pendingClassName?: string;
  overrideTextColorClassName?: string | undefined;
}) {
  const colorCls = overrideTextColorClassName
    ? overrideTextColorClassName
    : status === "matched"
      ? "text-[#2fd37a]"
      : pendingClassName;
  return <span className={colorCls}>{ch}</span>;
});

const NON_TYPING_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Tab",
  "Escape",
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Insert",
  "Delete",
  "Dead",
  "Process",
  "Unidentified",
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
]);

function isOtherEditableElement(el: Element | null, proxyInput: HTMLInputElement | null): boolean {
  if (!el) return false;
  if (proxyInput && el === proxyInput) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  if (el.closest?.('[role="textbox"]')) return true;
  return false;
}

export interface InlineTextTypistProps {
  targetText: string;
  initialBuffer?: string;
  lenientPunctuation?: boolean;
  active?: boolean;
  modalOpen?: boolean;
  autoAdvanceDelayMs?: number;
  align?: "center" | "left";
  textClassName?: string;
  pendingClassName?: string | undefined;
  overrideTextColorClassName?: string | undefined;
  ariaLabel?: string;
  resetKey?: string | number;
  focusSignal?: number;
  metricsBus?: TypistMetricsBus;
  hideCaretWhenComplete?: boolean;
  manualAdvanceOnEnter?: boolean;
  showTouchHint?: boolean;
  dir?: "ltr" | "rtl";
  stableLayout?: boolean;
  selectedWordIndices?: ReadonlySet<number>;
  onDirtyChange?: (inProgress: boolean) => void;
  onFirstWrongChar?: (info: { matchedLength: number; wrongChar: string; target: string }) => void;
  onWrongKeyDetail?: (info: { expectedChar: string; wrongChar: string; word: string }) => void;
  onActivity?: () => void;
  onComplete?: (stats: TypistMetricsSnapshot) => void;
  onEnterWhenComplete?: () => void;
}

export function InlineTextTypist({
  targetText,
  initialBuffer = "",
  lenientPunctuation = true,
  active = true,
  modalOpen = false,
  autoAdvanceDelayMs = 500,
  align = "center",
  textClassName = "text-[clamp(28px,4vw,66px)] font-extrabold leading-[1.22] tracking-tight",
  pendingClassName = "text-[#5d5658]",
  overrideTextColorClassName,
  ariaLabel = "Type directly on the text",
  resetKey,
  focusSignal = 0,
  metricsBus,
  hideCaretWhenComplete = false,
  manualAdvanceOnEnter = false,
  showTouchHint = true,
  dir = "ltr",
  stableLayout = false,
  selectedWordIndices,
  onDirtyChange,
  onFirstWrongChar,
  onWrongKeyDetail,
  onActivity,
  onComplete,
  onEnterWhenComplete,
}: InlineTextTypistProps) {
  const [state, setState] = useState<InlineTypistState>(() =>
    createTypistStateFromBuffer(targetText, initialBuffer, { lenientPunctuation }),
  );
  const [shakeActive, setShakeActive] = useState(false);
  const [proxyFocused, setProxyFocused] = useState(false);
  const { isEnglishLatin } = useKeyboardLanguage({ enabled: active && !modalOpen });

  const hiddenInputRef = useRef<HTMLInputElement | null>(null);
  const stableContainerRef = useRef<HTMLDivElement | null>(null);
  const measureBoxRef = useRef<HTMLDivElement | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);
  const wrongTailRef = useRef<HTMLSpanElement | null>(null);
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const stateRef = useRef<InlineTypistState>(state);
  stateRef.current = state;

  const [containerWidthPx, setContainerWidthPx] = useState(0);
  const [fontReadyNonce, setFontReadyNonce] = useState(0);
  const [stableLines, setStableLines] = useState<
    Array<{ segments: WriteSegment[]; trailingSpace: WriteSegment | null; widthPx: number }>
  >(() => [{ segments: parseWritePhrase(targetText).segments, trailingSpace: null, widthPx: 0 }]);
  const [caretPos, setCaretPos] = useState<{ x: number; y: number; height: number }>({
    x: 0,
    y: 0,
    height: 0,
  });

  const isComposingRef = useRef(false);
  const handledDeleteBeforeInputRef = useRef(false);
  const startTimeRef = useRef<number | null>(null);
  const completeScheduledRef = useRef(false);
  const completeFiredRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevDirtyRef = useRef(false);
  const mountedRef = useRef(true);

  const callbacksRef = useRef({
    onDirtyChange,
    onFirstWrongChar,
    onWrongKeyDetail,
    onActivity,
    onComplete,
    onEnterWhenComplete,
  });
  callbacksRef.current = {
    onDirtyChange,
    onFirstWrongChar,
    onWrongKeyDetail,
    onActivity,
    onComplete,
    onEnterWhenComplete,
  };

  const resetSentinelInput = useCallback(() => {
    const el = hiddenInputRef.current;
    if (!el) return;
    if (el.value !== PROXY_SENTINEL) {
      el.value = PROXY_SENTINEL;
    }
    try {
      el.setSelectionRange(1, 1);
    } catch {
      // Ignore in non-supporting environments
    }
  }, []);

  // Re-initialize cleanly when target or resetKey changes
  useEffect(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    startTimeRef.current = null;
    const fresh = createTypistStateFromBuffer(targetText, initialBuffer, { lenientPunctuation });
    completeScheduledRef.current = fresh.isComplete;
    completeFiredRef.current = fresh.isComplete;
    stateRef.current = fresh;
    setState(fresh);
    setShakeActive(false);

    const dirty = (fresh.matchedLength > 0 || fresh.wrongTail.length > 0) && !fresh.isComplete;
    if (prevDirtyRef.current !== dirty) {
      prevDirtyRef.current = dirty;
      callbacksRef.current.onDirtyChange?.(dirty);
    }

    metricsBus?.publish({
      correctKeystrokes: fresh.correctKeystrokes,
      totalKeystrokes: fresh.totalKeystrokes,
      errorCount: fresh.errorCount,
      elapsedMs: 0,
      buffer: serializeTypistBuffer(fresh),
      isComplete: fresh.isComplete,
    });
    resetSentinelInput();
  }, [targetText, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-evaluate leniency toggle in-place without losing buffer
  useEffect(() => {
    setState((prev) => {
      if (prev.lenient === lenientPunctuation) return prev;
      const buf = serializeTypistBuffer(prev);
      const next = createTypistStateFromBuffer(prev.target, buf, { lenientPunctuation });
      const merged: InlineTypistState = {
        ...next,
        totalKeystrokes: prev.totalKeystrokes,
        correctKeystrokes: prev.correctKeystrokes,
        errorCount: prev.errorCount,
        shakeNonce: prev.shakeNonce,
      };
      stateRef.current = merged;
      return merged;
    });
  }, [lenientPunctuation]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const focusProxyInput = useCallback(() => {
    if (!active || modalOpen) return;
    const el = hiddenInputRef.current;
    if (!el) return;
    resetSentinelInput();
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }, [active, modalOpen, resetSentinelInput]);

  useEffect(() => {
    if (active && !modalOpen) {
      focusProxyInput();
    }
  }, [active, modalOpen, targetText, resetKey, focusSignal, focusProxyInput]);

  const triggerWrongShake = useCallback(() => {
    setShakeActive(false);
    queueMicrotask(() => {
      if (mountedRef.current) {
        setShakeActive(true);
      }
    });
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        setShakeActive(false);
      }
      shakeTimerRef.current = null;
    }, 220);
  }, []);

  const commitState = useCallback(
    (next: InlineTypistState, prev: InlineTypistState) => {
      stateRef.current = next;
      setState(next);

      const elapsedMs =
        startTimeRef.current !== null ? Math.max(0, Date.now() - startTimeRef.current) : 0;

      metricsBus?.publish({
        correctKeystrokes: next.correctKeystrokes,
        totalKeystrokes: next.totalKeystrokes,
        errorCount: next.errorCount,
        elapsedMs,
        buffer: serializeTypistBuffer(next),
        isComplete: next.isComplete,
      });

      const nextDirty = (next.matchedLength > 0 || next.wrongTail.length > 0) && !next.isComplete;
      if (prevDirtyRef.current !== nextDirty) {
        prevDirtyRef.current = nextDirty;
        callbacksRef.current.onDirtyChange?.(nextDirty);
      }

      if (next.isComplete && !prev.isComplete && !completeScheduledRef.current) {
        completeScheduledRef.current = true;
        const snapshot: TypistMetricsSnapshot = {
          correctKeystrokes: next.correctKeystrokes,
          totalKeystrokes: next.totalKeystrokes,
          errorCount: next.errorCount,
          elapsedMs,
          buffer: serializeTypistBuffer(next),
          isComplete: true,
        };
        if (manualAdvanceOnEnter || autoAdvanceDelayMs <= 0) {
          completeFiredRef.current = true;
          callbacksRef.current.onComplete?.(snapshot);
        } else {
          if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
          advanceTimerRef.current = setTimeout(() => {
            advanceTimerRef.current = null;
            if (!completeFiredRef.current) {
              completeFiredRef.current = true;
              callbacksRef.current.onComplete?.(snapshot);
            }
          }, autoAdvanceDelayMs);
        }
      } else if (!next.isComplete && prev.isComplete) {
        completeScheduledRef.current = false;
        completeFiredRef.current = false;
        if (advanceTimerRef.current) {
          clearTimeout(advanceTimerRef.current);
          advanceTimerRef.current = null;
        }
      }
    },
    [autoAdvanceDelayMs, manualAdvanceOnEnter, metricsBus],
  );

  const handleSingleChar = useCallback(
    (ch: string) => {
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now();
      }
      callbacksRef.current.onActivity?.();
      const prev = stateRef.current;
      const res = applyTypistChar(prev, ch);
      if (res.event === "non_english") {
        return;
      }
      if (res.event === "first_wrong" || res.event === "continued_wrong") {
        const tokenIdx = prev.target.slice(0, prev.matchedLength).split(/\s+/).length - 1;
        const rawWord = prev.target.split(/\s+/)[tokenIdx] ?? prev.target;
        const cleanWord = rawWord.toLowerCase().replace(/[^a-z']/g, "") || rawWord;
        callbacksRef.current.onWrongKeyDetail?.({
          expectedChar: prev.target[prev.matchedLength] ?? "?",
          wrongChar: ch,
          word: cleanWord,
        });
      }
      if (res.event === "first_wrong") {
        triggerWrongShake();
        callbacksRef.current.onFirstWrongChar?.({
          matchedLength: prev.matchedLength,
          wrongChar: ch,
          target: prev.target,
        });
      }
      if (res.state !== prev) {
        commitState(res.state, prev);
      }
    },
    [commitState, triggerWrongShake],
  );

  const handleInsertedString = useCallback(
    (text: string) => {
      if (!text) return;
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now();
      }
      callbacksRef.current.onActivity?.();
      const prev = stateRef.current;
      const { state: next, sawFirstWrong } = applyTypistText(prev, text);
      if (sawFirstWrong || next.errorCount > prev.errorCount) {
        const tokenIdx = prev.target.slice(0, prev.matchedLength).split(/\s+/).length - 1;
        const rawWord = prev.target.split(/\s+/)[tokenIdx] ?? prev.target;
        const cleanWord = rawWord.toLowerCase().replace(/[^a-z']/g, "") || rawWord;
        callbacksRef.current.onWrongKeyDetail?.({
          expectedChar: prev.target[prev.matchedLength] ?? "?",
          wrongChar: next.wrongTail[0] ?? text[0] ?? "?",
          word: cleanWord,
        });
      }
      if (sawFirstWrong) {
        triggerWrongShake();
        callbacksRef.current.onFirstWrongChar?.({
          matchedLength: prev.matchedLength,
          wrongChar: next.wrongTail[0] ?? text[0] ?? "",
          target: prev.target,
        });
      }
      if (next !== prev) {
        commitState(next, prev);
      }
    },
    [commitState, triggerWrongShake],
  );

  const handleBackspace = useCallback(() => {
    callbacksRef.current.onActivity?.();
    const prev = stateRef.current;
    const next = applyTypistBackspace(prev);
    if (next !== prev) {
      commitState(next, prev);
    }
  }, [commitState]);

  const handleEnter = useCallback(() => {
    const curr = stateRef.current;
    if (!curr.isComplete) return;
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    const elapsedMs =
      startTimeRef.current !== null ? Math.max(0, Date.now() - startTimeRef.current) : 0;
    const snapshot: TypistMetricsSnapshot = {
      correctKeystrokes: curr.correctKeystrokes,
      totalKeystrokes: curr.totalKeystrokes,
      errorCount: curr.errorCount,
      elapsedMs,
      buffer: serializeTypistBuffer(curr),
      isComplete: true,
    };
    if (!completeFiredRef.current) {
      completeFiredRef.current = true;
      completeScheduledRef.current = true;
      callbacksRef.current.onComplete?.(snapshot);
    } else if (callbacksRef.current.onEnterWhenComplete) {
      callbacksRef.current.onEnterWhenComplete();
    } else {
      callbacksRef.current.onComplete?.(snapshot);
    }
  }, []);

  // Window-level desktop keydown listener (active immediately without needing a click)
  useEffect(() => {
    if (!active || modalOpen || typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.isComposing || NON_TYPING_KEYS.has(event.key)) return;

      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      if (isOtherEditableElement(activeEl, hiddenInputRef.current)) return;

      if (event.key === "Enter") {
        if (stateRef.current.isComplete) {
          event.preventDefault();
          handleEnter();
        }
        return;
      }

      if (event.key === "Backspace") {
        event.preventDefault();
        handleBackspace();
        return;
      }

      // Single printable key (includes English Space/letters/digits/punct OR Arabic/other keys)
      if (Array.from(event.key).length === 1) {
        event.preventDefault();
        handleSingleChar(event.key);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, modalOpen, handleBackspace, handleEnter, handleSingleChar]);

  useLayoutEffect(() => {
    resetSentinelInput();
  }, [state.matchedLength, state.wrongTail.length, resetSentinelInput]);

  const chars = useMemo(() => Array.from(state.target), [state.target]);
  const parsedPhrase = useMemo(
    () => (stableLayout ? parseWritePhrase(state.target) : null),
    [stableLayout, state.target],
  );
  const wrongDisplay = useMemo(() => formatWrongTailDisplay(state.wrongTail), [state.wrongTail]);

  // Observe container resize + fonts readiness only when stableLayout is enabled
  useEffect(() => {
    if (!stableLayout) return;
    const containerEl = stableContainerRef.current;
    if (!containerEl) return;

    const updateWidth = () => {
      const nextW = Math.round(
        containerEl.clientWidth || containerEl.getBoundingClientRect().width,
      );
      setContainerWidthPx((prev) => (prev === nextW ? prev : nextW));
    };
    updateWidth();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => updateWidth());
      ro.observe(containerEl);
    }

    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (mountedRef.current) {
          setFontReadyNonce((n) => n + 1);
        }
      });
    }

    return () => {
      ro?.disconnect();
    };
  }, [stableLayout, state.target]);

  // Compute line breaks and fixed line widths once from CLEAN phrase text
  useLayoutEffect(() => {
    if (!stableLayout || !parsedPhrase) return;

    const fallback = [
      { segments: parsedPhrase.segments, trailingSpace: null as WriteSegment | null, widthPx: 0 },
    ];
    const containerEl = stableContainerRef.current;
    const measureEl = measureBoxRef.current;
    if (!containerEl || !measureEl || typeof document === "undefined") {
      setStableLines(fallback);
      return;
    }

    const rawAvail =
      containerWidthPx > 0
        ? containerWidthPx
        : containerEl.clientWidth || containerEl.getBoundingClientRect().width;
    const availWidth = Math.min(850, rawAvail);
    if (availWidth <= 0) {
      setStableLines(fallback);
      return;
    }

    const buildSegNode = (seg: WriteSegment): HTMLSpanElement => {
      const wrap = document.createElement("span");
      if (seg.kind === "chunk") {
        wrap.style.whiteSpace = "nowrap";
        wrap.style.display = "inline";
      }
      for (const ch of Array.from(seg.text)) {
        const chSpan = document.createElement("span");
        chSpan.textContent = ch;
        wrap.appendChild(chSpan);
      }
      return wrap;
    };

    measureEl.textContent = "";
    measureEl.style.width = `${availWidth}px`;
    measureEl.style.whiteSpace = "normal";
    measureEl.style.wordBreak = "normal";
    measureEl.style.overflowWrap = "normal";

    const segEls: Array<{ seg: WriteSegment; el: HTMLSpanElement }> = [];
    for (const seg of parsedPhrase.segments) {
      const el = buildSegNode(seg);
      measureEl.appendChild(el);
      segEls.push({ seg, el });
    }

    const linesRaw: Array<{ segments: WriteSegment[]; trailingSpace: WriteSegment | null }> = [];
    let currentLineSegs: WriteSegment[] = [];
    let currentTop: number | null = null;

    for (let i = 0; i < segEls.length; i += 1) {
      const { seg, el } = segEls[i]!;
      if (seg.kind === "space") {
        currentLineSegs.push(seg);
        continue;
      }
      const rect = el.getBoundingClientRect();
      const top = rect.top;
      if (currentTop === null) {
        currentTop = top;
        currentLineSegs.push(seg);
      } else if (Math.abs(top - currentTop) <= 6) {
        currentLineSegs.push(seg);
      } else {
        let trailingSpace: WriteSegment | null = null;
        if (
          currentLineSegs.length > 0 &&
          currentLineSegs[currentLineSegs.length - 1]?.kind === "space"
        ) {
          trailingSpace = currentLineSegs.pop() ?? null;
        }
        linesRaw.push({ segments: currentLineSegs, trailingSpace });
        currentLineSegs = [seg];
        currentTop = top;
      }
    }
    if (currentLineSegs.length > 0) {
      let trailingSpace: WriteSegment | null = null;
      if (currentLineSegs[currentLineSegs.length - 1]?.kind === "space") {
        trailingSpace = currentLineSegs.pop() ?? null;
      }
      linesRaw.push({ segments: currentLineSegs, trailingSpace });
    }

    const measuredLines: Array<{
      segments: WriteSegment[];
      trailingSpace: WriteSegment | null;
      widthPx: number;
    }> = [];

    measureEl.style.width = "max-content";
    measureEl.style.whiteSpace = "nowrap";

    for (const ln of linesRaw) {
      measureEl.textContent = "";
      for (const seg of ln.segments) {
        measureEl.appendChild(buildSegNode(seg));
      }
      const w = measureEl.getBoundingClientRect().width;
      measuredLines.push({
        segments: ln.segments,
        trailingSpace: ln.trailingSpace,
        widthPx: w > 0 ? Math.ceil(w * 100) / 100 + 1 : 0,
      });
    }

    measureEl.textContent = "";
    setStableLines(measuredLines.length > 0 ? measuredLines : fallback);
  }, [stableLayout, parsedPhrase, containerWidthPx, textClassName, fontReadyNonce]);

  // Position the zero-width absolute caret via transform only (never reflowing inline text)
  useLayoutEffect(() => {
    if (!stableLayout) return;
    const containerEl = stableContainerRef.current;
    if (!containerEl) return;

    const containerRect = containerEl.getBoundingClientRect();
    let x = 0;
    let y = 0;
    let height = 0;

    if (wrongDisplay.totalWrongChars > 0 && wrongTailRef.current) {
      const wr = wrongTailRef.current.getBoundingClientRect();
      if (wr.height > 0) {
        x = wr.right - containerRect.left;
        y = wr.top - containerRect.top + wr.height * 0.06;
        height = wr.height * 0.88;
      }
    } else {
      const targetIdx = state.matchedLength;
      const nextCharEl = charRefs.current[targetIdx] ?? null;
      const prevCharEl = targetIdx > 0 ? (charRefs.current[targetIdx - 1] ?? null) : null;
      const nextRect = nextCharEl?.getBoundingClientRect() ?? null;

      if (nextRect && nextRect.height > 0 && chars[targetIdx] !== " ") {
        x = nextRect.left - containerRect.left;
        y = nextRect.top - containerRect.top + nextRect.height * 0.06;
        height = nextRect.height * 0.88;
      } else if (nextRect && nextRect.height > 0 && chars[targetIdx] === " ") {
        // Space at end of wrapped line may collapse rect.width; prefer prev char right edge
        const prevRect = prevCharEl?.getBoundingClientRect() ?? null;
        if (prevRect && prevRect.height > 0) {
          x = prevRect.right - containerRect.left;
          y = prevRect.top - containerRect.top + prevRect.height * 0.06;
          height = prevRect.height * 0.88;
        } else {
          x = nextRect.left - containerRect.left;
          y = nextRect.top - containerRect.top + nextRect.height * 0.06;
          height = nextRect.height * 0.88;
        }
      } else if (prevCharEl) {
        const prevRect = prevCharEl.getBoundingClientRect();
        if (prevRect.height > 0) {
          x = prevRect.right - containerRect.left;
          y = prevRect.top - containerRect.top + prevRect.height * 0.06;
          height = prevRect.height * 0.88;
        }
      }
    }

    setCaretPos((prev) =>
      Math.abs(prev.x - x) < 0.25 &&
      Math.abs(prev.y - y) < 0.25 &&
      Math.abs(prev.height - height) < 0.25
        ? prev
        : { x, y, height },
    );
  }, [
    stableLayout,
    stableLines,
    state.matchedLength,
    wrongDisplay.totalWrongChars,
    wrongDisplay.visibleText,
    chars,
    active,
    state.isComplete,
  ]);

  // Fallback helper for unused-import cleanliness if createTypistState is imported cleanly
  void createTypistState;

  const renderStableWrongTail = () =>
    wrongDisplay.totalWrongChars > 0 && !overrideTextColorClassName ? (
      <span
        ref={wrongTailRef}
        data-testid="typist-wrong-tail"
        className="rounded-sm bg-[#ff5d5d]/15 text-[#ff5d5d] underline decoration-[#ff5d5d] decoration-2 underline-offset-4"
      >
        {wrongDisplay.overflowCount > 0 && (
          <span
            data-testid="typist-wrong-overflow"
            className="mr-1.5 inline-block rounded-full border border-[#ff5d5d]/60 bg-[#ff5d5d]/20 px-2 py-0.5 align-middle text-xs font-extrabold text-[#ff5d5d]"
          >
            +{wrongDisplay.overflowCount}
          </span>
        )}
        <span>{wrongDisplay.visibleText}</span>
      </span>
    ) : null;

  const renderStableCharRange = (startIdx: number, text: string) => {
    const pieceChars = Array.from(text);
    return pieceChars.map((ch, relIdx) => {
      const idx = startIdx + relIdx;
      const colorCls = overrideTextColorClassName
        ? overrideTextColorClassName
        : idx < state.matchedLength
          ? "text-[#2fd37a]"
          : pendingClassName;
      return (
        <span key={idx} className="inline">
          {idx === state.matchedLength && renderStableWrongTail()}
          <span
            ref={(el) => {
              charRefs.current[idx] = el;
            }}
            className={colorCls}
          >
            {ch}
          </span>
        </span>
      );
    });
  };

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      onClick={focusProxyInput}
      className={`relative flex w-full cursor-text flex-col ${
        align === "center" ? "items-center text-center" : "items-start text-left"
      } gap-3`}
    >
      {/* Single visually hidden proxy input for phone/tablet virtual keyboards */}
      <input
        ref={hiddenInputRef}
        type="text"
        aria-hidden="true"
        tabIndex={-1}
        data-dh-typist-proxy="true"
        defaultValue={PROXY_SENTINEL}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        inputMode="text"
        enterKeyHint="next"
        style={{
          opacity: 0,
          width: "1px",
          height: "1px",
          position: "absolute",
          left: 0,
          top: 0,
          pointerEvents: "none",
        }}
        onFocus={() => {
          setProxyFocused(true);
          resetSentinelInput();
        }}
        onBlur={() => setProxyFocused(false)}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          const raw = e.currentTarget.value.replaceAll(PROXY_SENTINEL, "");
          resetSentinelInput();
          if (raw.length > 0) {
            handleInsertedString(raw);
          }
        }}
        onBeforeInput={(e) => {
          if (isComposingRef.current) return;
          const nativeEv = e.nativeEvent as InputEvent;
          if (nativeEv.inputType === "deleteContentBackward") {
            e.preventDefault();
            handledDeleteBeforeInputRef.current = true;
            handleBackspace();
            resetSentinelInput();
            queueMicrotask(() => {
              handledDeleteBeforeInputRef.current = false;
            });
          } else if (nativeEv.inputType === "insertLineBreak") {
            e.preventDefault();
            handleEnter();
          }
        }}
        onInput={(e) => {
          if (isComposingRef.current) return;
          const raw = e.currentTarget.value;
          const cleaned = raw.replaceAll(PROXY_SENTINEL, "");
          resetSentinelInput();

          if (!raw.includes(PROXY_SENTINEL) && cleaned.length === 0) {
            if (!handledDeleteBeforeInputRef.current) {
              handleBackspace();
            }
            return;
          }

          if (cleaned.length > 0) {
            handleInsertedString(cleaned);
          }
        }}
      />

      {stableLayout ? (
        <div
          ref={stableContainerRef}
          dir={dir}
          data-testid="typist-stable-text"
          style={{
            userSelect: "none",
            WebkitUserSelect: "none",
            WebkitTouchCallout: "none",
            fontKerning: "normal",
          }}
          className={`relative w-full max-w-full select-none ${textClassName} ${
            shakeActive ? "dh-wrong-shake" : ""
          }`}
        >
          {/* Offscreen clean measurer sharing identical font classes */}
          <div
            ref={measureBoxRef}
            aria-hidden="true"
            className={textClassName}
            style={{
              position: "fixed",
              left: "-9999px",
              top: "-9999px",
              visibility: "hidden",
              pointerEvents: "none",
              fontKerning: "normal",
            }}
          />

          {active && !(hideCaretWhenComplete && state.isComplete) && (
            <span
              ref={caretRef}
              aria-hidden="true"
              data-testid="typist-caret"
              data-keyboard-lang={isEnglishLatin ? "en" : "non-en"}
              className={`dh-write-caret-abs ${isEnglishLatin ? "bg-[#2fd37a]" : "bg-[#ff9f43]"}`}
              style={{
                transform: `translate3d(${caretPos.x}px, ${caretPos.y}px, 0)`,
                ...(caretPos.height > 0 ? { height: `${caretPos.height}px` } : {}),
              }}
            />
          )}

          {stableLines.map((line, lineIdx) => (
            <div
              key={lineIdx}
              data-testid="write-line"
              className={`relative mx-auto whitespace-nowrap ${
                line.widthPx > 0 ? "text-left" : align === "center" ? "text-center" : "text-left"
              }`}
              style={line.widthPx > 0 ? { width: `${line.widthPx}px` } : undefined}
            >
              {line.segments.map((seg, sIdx) => {
                if (seg.kind === "space") {
                  return (
                    <span key={`sp-${lineIdx}-${sIdx}`}>
                      {renderStableCharRange(seg.startCharIndex, seg.text)}
                    </span>
                  );
                }

                const leadLen = Array.from(seg.leadingPunct).length;
                const wordLen = Array.from(seg.wordPart).length;
                const wordStart = seg.startCharIndex + leadLen;
                const punctEndStart = wordStart + wordLen;
                const isSelected =
                  seg.wordIndex !== null && Boolean(selectedWordIndices?.has(seg.wordIndex));

                return (
                  <span key={`ch-${lineIdx}-${sIdx}`}>
                    {seg.leadingPunct
                      ? renderStableCharRange(seg.startCharIndex, seg.leadingPunct)
                      : null}
                    {seg.wordPart ? (
                      <span
                        data-write-word-idx={seg.wordIndex ?? undefined}
                        data-write-word={seg.cleanWord || undefined}
                        data-selected={isSelected ? "true" : "false"}
                        style={
                          isSelected
                            ? {
                                backgroundColor: "rgba(47, 211, 122, 0.22)",
                                boxShadow: "inset 0 -2px 0 #2fd37a",
                                borderRadius: "4px",
                              }
                            : undefined
                        }
                      >
                        {renderStableCharRange(wordStart, seg.wordPart)}
                      </span>
                    ) : null}
                    {seg.trailingPunct
                      ? renderStableCharRange(punctEndStart, seg.trailingPunct)
                      : null}
                  </span>
                );
              })}
              {line.trailingSpace
                ? renderStableCharRange(line.trailingSpace.startCharIndex, line.trailingSpace.text)
                : null}
            </div>
          ))}
        </div>
      ) : (
        /* Text rendered inline: green matched + red wrong tail + blinking caret + muted pending */
        <div
          dir={dir}
          className={`w-full max-w-full select-none whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${textClassName} ${
            shakeActive ? "dh-wrong-shake" : ""
          }`}
        >
          {chars.slice(0, state.matchedLength).map((ch, idx) => (
            <TypistCharSpan
              key={idx}
              ch={ch}
              status="matched"
              pendingClassName={pendingClassName}
              overrideTextColorClassName={overrideTextColorClassName}
            />
          ))}

          {wrongDisplay.totalWrongChars > 0 && !overrideTextColorClassName && (
            <span
              data-testid="typist-wrong-tail"
              className="max-w-full break-all [overflow-wrap:anywhere] rounded-sm bg-[#ff5d5d]/15 text-[#ff5d5d] underline decoration-[#ff5d5d] decoration-2 underline-offset-4"
            >
              {wrongDisplay.overflowCount > 0 && (
                <span
                  data-testid="typist-wrong-overflow"
                  className="mr-1.5 inline-block rounded-full border border-[#ff5d5d]/60 bg-[#ff5d5d]/20 px-2 py-0.5 align-middle text-xs font-extrabold text-[#ff5d5d]"
                >
                  +{wrongDisplay.overflowCount}
                </span>
              )}
              <span>{wrongDisplay.visibleText}</span>
            </span>
          )}

          {active && !(hideCaretWhenComplete && state.isComplete) && (
            <span
              aria-hidden="true"
              data-testid="typist-caret"
              data-keyboard-lang={isEnglishLatin ? "en" : "non-en"}
              className={`dh-caret-blink ${isEnglishLatin ? "bg-[#2fd37a]" : "bg-[#ff9f43]"}`}
            />
          )}

          {chars.slice(state.matchedLength).map((ch, relIdx) => {
            const idx = state.matchedLength + relIdx;
            return (
              <TypistCharSpan
                key={idx}
                ch={ch}
                status="pending"
                pendingClassName={pendingClassName}
                overrideTextColorClassName={overrideTextColorClassName}
              />
            );
          })}
        </div>
      )}

      {/* Touch-only keyboard hint, hidden automatically once focused or on desktop */}
      {showTouchHint && active && !proxyFocused && !state.isComplete && (
        <p className="dh-touch-only text-xs font-medium text-[#a8a2a3]">
          Tap the text to open the keyboard
        </p>
      )}
    </div>
  );
}
