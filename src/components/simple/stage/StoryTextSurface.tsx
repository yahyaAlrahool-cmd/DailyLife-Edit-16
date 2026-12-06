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
  type CSSProperties,
  type ReactNode,
  type UIEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PickWordsLayout } from "@/lib/simple/schemas";
import {
  DEFAULT_PICK_COLUMN_WIDTH_PX,
  clampTextSizeLevel,
  findPageIndexForSentenceIndex,
  findPageIndexForWordOrdinal,
  measureParagraphLastLineAlignment,
  splitParagraphsIntoPages,
  textSizeLevelToPx,
  type PickPageSlice,
  type PickPageSpec,
  type PickParagraph,
} from "@/lib/simple/pick-words-layout";
import { useEffectiveReducedMotion } from "@/lib/simple/motion";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const MANUAL_SCROLL_PAUSE_MS = 3000;
const HALO_CROSS_FADE_MS = 120;
const REDUCED_HALO_CROSS_FADE_MS = 150;

interface HaloRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface HaloLayerState {
  sentenceIdx: number;
  rects: HaloRect[];
  visible: boolean;
}

interface ExitingHaloState {
  key: string;
  rects: HaloRect[];
  visible: boolean;
}

function isRectVisibleInViewport(rect: DOMRect | null | undefined): rect is DOMRect {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  if (typeof window === "undefined") return true;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  return rect.bottom >= 0 && rect.top <= vh && rect.right >= 0 && rect.left <= vw;
}

function getInitialFallbackColumnWidth(): number {
  if (typeof window === "undefined") return DEFAULT_PICK_COLUMN_WIDTH_PX;
  const sidePad = window.innerWidth >= 1024 ? 80 : window.innerWidth >= 640 ? 64 : 40;
  return Math.max(280, Math.min(1520, window.innerWidth - sidePad));
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

const StoryMeasureLayer = memo(function StoryMeasureLayer({
  measureRootRef,
  paragraphs,
  fontStyle,
  wordPadding,
}: {
  measureRootRef: React.RefObject<HTMLDivElement | null>;
  paragraphs: readonly PickParagraph[];
  fontStyle: CSSProperties;
  wordPadding: boolean;
}) {
  return (
    <div
      ref={measureRootRef}
      aria-hidden="true"
      className="dh-pick-column pointer-events-none invisible absolute left-0 right-0 top-0 -z-10"
      style={fontStyle}
    >
      {paragraphs.map((para, pIdx) => {
        if (wordPadding) {
          return (
            <p
              key={para.id}
              data-measure-para={pIdx}
              className="dh-pick-paragraph"
              style={fontStyle}
            >
              {para.tokens.map((tok, tIdx) =>
                !tok.isWord ? (
                  <span key={tIdx}>{tok.raw}</span>
                ) : (
                  <span key={tIdx}>
                    {tok.leading}
                    <span
                      data-measure-word={tok.wordOrdinal ?? undefined}
                      data-tok-idx={tIdx}
                      className="dh-pick-word-measure"
                    >
                      {tok.word}
                    </span>
                    {tok.trailing}
                  </span>
                ),
              )}
            </p>
          );
        }

        const groups: Array<{ sentenceIndex: number | null; startIdx: number; endIdx: number }> =
          [];
        for (let tIdx = 0; tIdx < para.tokens.length; tIdx++) {
          const sIdx = para.tokens[tIdx]!.sentenceIndex;
          const last = groups[groups.length - 1];
          if (last && last.sentenceIndex === sIdx) {
            last.endIdx = tIdx + 1;
          } else {
            groups.push({ sentenceIndex: sIdx, startIdx: tIdx, endIdx: tIdx + 1 });
          }
        }

        return (
          <p key={para.id} data-measure-para={pIdx} className="dh-pick-paragraph" style={fontStyle}>
            {groups.map((grp, gIdx) => {
              const inner = para.tokens.slice(grp.startIdx, grp.endIdx).map((tok, offset) => {
                const tIdx = grp.startIdx + offset;
                if (!tok.isWord) {
                  return <span key={tIdx}>{tok.raw}</span>;
                }
                return (
                  <span key={tIdx}>
                    {tok.leading}
                    <span data-measure-word={tok.wordOrdinal ?? undefined} data-tok-idx={tIdx}>
                      {tok.word}
                    </span>
                    {tok.trailing}
                  </span>
                );
              });

              if (grp.sentenceIndex === null) {
                return <span key={gIdx}>{inner}</span>;
              }
              return (
                <span key={gIdx} className="dh-sub-sentence-measure">
                  {inner}
                </span>
              );
            })}
          </p>
        );
      })}
    </div>
  );
});

export interface StoryTextSurfaceHandle {
  handleStepArrowNav: (dir: "prev" | "next") => boolean;
  findFirstVisibleWordRect: (wordClean: string) => DOMRect | null;
  getVisibleElementRect: (el: HTMLElement) => DOMRect | null;
  setLayoutPausedSync: (paused: boolean) => void;
  syncLayoutAfterPause: () => void;
}

interface StoryTextSurfaceProps {
  paragraphs: readonly PickParagraph[];
  layoutMode: PickWordsLayout;
  textSizeLevel: number;
  onChangeTextSizeLevel: (nextLevel: number) => void;
  surfaceTestId: string;
  rootTestId?: string;
  measureWordPadding?: boolean;
  layoutPaused?: boolean;
  activeSentenceIndex?: number;
  topSlot?: ReactNode;
  bottomSlot?: ReactNode;
  onPageChange?: () => void;
  onColumnWidthChange?: (widthPx: number) => void;
  renderSlice: (
    slice: PickPageSlice,
    sliceIdx: number,
    className: string,
    fontStyle: CSSProperties,
  ) => ReactNode;
  renderParagraph: (
    para: PickParagraph,
    paraIdx: number,
    className: string,
    fontStyle: CSSProperties,
  ) => ReactNode;
}

export const StoryTextSurface = forwardRef<StoryTextSurfaceHandle, StoryTextSurfaceProps>(
  function StoryTextSurface(
    {
      paragraphs,
      layoutMode,
      textSizeLevel,
      onChangeTextSizeLevel,
      surfaceTestId,
      rootTestId,
      measureWordPadding = true,
      layoutPaused = false,
      activeSentenceIndex,
      topSlot,
      bottomSlot,
      onPageChange,
      onColumnWidthChange,
      renderSlice,
      renderParagraph,
    },
    ref,
  ) {
    const effectiveSizeLevel = clampTextSizeLevel(textSizeLevel);
    const fontSizePx = textSizeLevelToPx(effectiveSizeLevel);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const columnRef = useRef<HTMLDivElement | null>(null);
    const textZoneRef = useRef<HTMLDivElement | null>(null);
    const measureRootRef = useRef<HTMLDivElement | null>(null);
    const scrollZoneRef = useRef<HTMLDivElement | null>(null);
    const pageContentRef = useRef<HTMLDivElement | null>(null);
    const scrollContentRef = useRef<HTMLDivElement | null>(null);
    const reducedMotion = useEffectiveReducedMotion(undefined, rootRef);

    const syncPausedRef = useRef(false);
    const layoutPausedRef = useRef(layoutPaused || syncPausedRef.current);
    layoutPausedRef.current = layoutPaused || syncPausedRef.current;
    const pendingMeasureWhilePausedRef = useRef(false);
    const updateSizeFnRef = useRef<() => void>(() => {});
    const syncLastLinesFnRef = useRef<() => void>(() => {});
    const onPageChangeRef = useRef(onPageChange);
    onPageChangeRef.current = onPageChange;

    // Step 2 120ms opacity-only green halo cross-fade overlay (when client rects exist)
    const [activeHalo, setActiveHalo] = useState<HaloLayerState | null>(null);
    const [exitingHalos, setExitingHalos] = useState<ExitingHaloState[]>([]);
    const prevActiveHaloRef = useRef<HaloLayerState | null>(null);
    const prevHaloLayoutRef = useRef<{ layoutMode: PickWordsLayout; pageIdx: number } | null>(null);
    const haloSeqRef = useRef(0);
    const haloTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
    const haloRafsRef = useRef<Set<number>>(new Set());

    const [zoneSize, setZoneSize] = useState<{ width: number; height: number }>(() => ({
      width: getInitialFallbackColumnWidth(),
      height: 480,
    }));

    const onColumnWidthChangeRef = useRef(onColumnWidthChange);
    onColumnWidthChangeRef.current = onColumnWidthChange;
    useEffect(() => {
      onColumnWidthChangeRef.current?.(zoneSize.width);
    }, [zoneSize.width]);

    // Pages mode state
    const [pages, setPages] = useState<PickPageSpec[]>(() =>
      splitParagraphsIntoPages({
        measureRoot: null,
        paragraphs,
        availableHeightPx: 480,
        columnWidthPx: getInitialFallbackColumnWidth(),
        fontSizePx,
      }),
    );
    const [pageIndex, setPageIndex] = useState(0);
    const [pageTurnAnim, setPageTurnAnim] = useState<{ key: number; dir: "next" | "prev" } | null>(
      null,
    );
    const anchorWordOrdinalRef = useRef<number | null>(null);
    const prevActiveSentenceRef = useRef<number | undefined>(activeSentenceIndex);

    // Continuous scroll rail & follow state
    const scrollRailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [scrollRailVisible, setScrollRailVisible] = useState(false);
    const [scrollRailState, setScrollRailState] = useState<{
      canScroll: boolean;
      thumbHeightPx: number;
      thumbOffsetPx: number;
    }>({ canScroll: false, thumbHeightPx: 36, thumbOffsetPx: 0 });
    const firstVisibleScrollWordRef = useRef<{ ordinal: number; offsetTop: number } | null>(null);
    const prevFontSizeForScrollRef = useRef(fontSizePx);
    const prevScrollZoneDimsRef = useRef<{ width: number; height: number } | null>(null);
    const manualScrollPauseUntilRef = useRef(0);
    const ignoreProgrammaticScrollUntilRef = useRef(0);

    // Swipe tracking (Pages mode)
    const swipeStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
    const [isSwiping, setIsSwiping] = useState(false);

    useEffect(() => {
      const haloTimers = haloTimersRef.current;
      const haloRafs = haloRafsRef.current;
      return () => {
        if (scrollRailTimerRef.current !== null) {
          clearTimeout(scrollRailTimerRef.current);
          scrollRailTimerRef.current = null;
        }
        for (const id of haloTimers) clearTimeout(id);
        haloTimers.clear();
        if (typeof cancelAnimationFrame === "function") {
          for (const id of haloRafs) cancelAnimationFrame(id);
        }
        haloRafs.clear();
      };
    }, []);

    // Observe column & text zone dimensions cleanly
    useIsomorphicLayoutEffect(() => {
      const colEl = columnRef.current;
      const zoneEl = textZoneRef.current;
      if (!colEl && !zoneEl) return;

      const updateSize = () => {
        if (layoutPausedRef.current) {
          pendingMeasureWhilePausedRef.current = true;
          return;
        }
        const nextWidth =
          colEl?.clientWidth || zoneEl?.clientWidth || getInitialFallbackColumnWidth();
        const nextHeight = zoneEl?.clientHeight || 480;
        setZoneSize((prev) =>
          prev.width === nextWidth && prev.height === nextHeight
            ? prev
            : { width: nextWidth, height: nextHeight },
        );
      };

      updateSizeFnRef.current = updateSize;
      updateSize();

      if (typeof window !== "undefined") {
        window.addEventListener("resize", updateSize);
      }

      if (typeof ResizeObserver !== "function") {
        return () => {
          if (typeof window !== "undefined") {
            window.removeEventListener("resize", updateSize);
          }
        };
      }

      const observer = new ResizeObserver(() => {
        updateSize();
      });
      if (colEl) observer.observe(colEl);
      if (zoneEl && zoneEl !== colEl) observer.observe(zoneEl);
      return () => {
        observer.disconnect();
        if (typeof window !== "undefined") {
          window.removeEventListener("resize", updateSize);
        }
      };
    }, [layoutMode]);

    // Recompute pages in Pages mode on paragraphs, font size, or zone dimensions change
    useIsomorphicLayoutEffect(() => {
      if (layoutMode !== "pages") return;

      const nextPages = splitParagraphsIntoPages({
        measureRoot: measureRootRef.current,
        paragraphs,
        availableHeightPx: zoneSize.height,
        columnWidthPx: zoneSize.width,
        fontSizePx,
      });
      setPages(nextPages);

      setPageIndex((prevIdx) => {
        if (activeSentenceIndex !== undefined) {
          return findPageIndexForSentenceIndex(nextPages, paragraphs, activeSentenceIndex);
        }
        const anchor = anchorWordOrdinalRef.current;
        if (anchor !== null) {
          return findPageIndexForWordOrdinal(nextPages, anchor);
        }
        return Math.min(prevIdx, Math.max(0, nextPages.length - 1));
      });
    }, [layoutMode, paragraphs, fontSizePx, zoneSize.width, zoneSize.height]);

    const safePageIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
    const activePage = pages[safePageIndex] ?? pages[0];

    useEffect(() => {
      if (layoutMode !== "pages") return;
      anchorWordOrdinalRef.current = activePage?.firstWordOrdinal ?? null;
    }, [layoutMode, activePage]);

    const goToPage = useCallback(
      (nextIdx: number) => {
        const clamped = Math.max(0, Math.min(pages.length - 1, nextIdx));
        if (clamped === safePageIndex) return;
        const dir: "next" | "prev" = clamped > safePageIndex ? "next" : "prev";
        anchorWordOrdinalRef.current = pages[clamped]?.firstWordOrdinal ?? null;
        setPageIndex(clamped);
        setPageTurnAnim((prev) => ({ key: (prev?.key ?? 0) + 1, dir }));
        onPageChangeRef.current?.();
      },
      [pages, safePageIndex],
    );

    // Step 2 Pages follow: turn automatically only when activeSentenceIndex transitions
    useEffect(() => {
      if (activeSentenceIndex === undefined) return;
      const prevSentence = prevActiveSentenceRef.current;
      prevActiveSentenceRef.current = activeSentenceIndex;
      if (layoutMode !== "pages" || prevSentence === activeSentenceIndex) return;

      const targetPage = findPageIndexForSentenceIndex(pages, paragraphs, activeSentenceIndex);
      if (targetPage !== safePageIndex) {
        goToPage(targetPage);
      }
    }, [layoutMode, activeSentenceIndex, pages, paragraphs, safePageIndex, goToPage]);

    // Apply 72% last-line justification rule after render
    useIsomorphicLayoutEffect(() => {
      const syncLastLines = () => {
        if (layoutPausedRef.current) {
          pendingMeasureWhilePausedRef.current = true;
          return;
        }
        const surface = layoutMode === "pages" ? textZoneRef.current : scrollZoneRef.current;
        if (!surface) return;
        const colWidth = columnRef.current?.clientWidth || surface.clientWidth || zoneSize.width;
        const pEls = surface.querySelectorAll<HTMLElement>("[data-pick-para]");
        for (const pEl of pEls) {
          measureParagraphLastLineAlignment(pEl, colWidth);
        }
      };
      syncLastLinesFnRef.current = syncLastLines;
      syncLastLines();
    }, [layoutMode, activePage, paragraphs, fontSizePx, zoneSize.width]);

    // Step 2 halo measurement & 120ms opacity-only cross-fade
    useIsomorphicLayoutEffect(() => {
      if (activeSentenceIndex === undefined) {
        if (prevActiveHaloRef.current !== null) {
          prevActiveHaloRef.current = null;
          setActiveHalo(null);
        }
        return;
      }

      const contentEl = layoutMode === "pages" ? pageContentRef.current : scrollContentRef.current;
      if (!contentEl) return;

      const contentRect = contentEl.getBoundingClientRect();
      const sentenceEls = contentEl.querySelectorAll<HTMLElement>(
        `[data-sub-sentence="${activeSentenceIndex}"]`,
      );
      const nextRects: HaloRect[] = [];
      for (const el of sentenceEls) {
        if (typeof el.getClientRects !== "function") continue;
        const clientRects = el.getClientRects();
        for (let i = 0; i < clientRects.length; i++) {
          const r = clientRects[i]!;
          if (r.width > 0 && r.height > 0) {
            nextRects.push({
              left: r.left - contentRect.left,
              top: r.top - contentRect.top,
              width: r.width,
              height: r.height,
            });
          }
        }
      }

      const prevHalo = prevActiveHaloRef.current;
      const prevCtx = prevHaloLayoutRef.current;
      const sameSurfaceContext =
        prevCtx !== null && prevCtx.layoutMode === layoutMode && prevCtx.pageIdx === safePageIndex;
      prevHaloLayoutRef.current = { layoutMode, pageIdx: safePageIndex };

      if (nextRects.length === 0) {
        prevActiveHaloRef.current = null;
        setActiveHalo(null);
        return;
      }

      if (prevHalo && prevHalo.sentenceIdx === activeSentenceIndex && sameSurfaceContext) {
        const updated: HaloLayerState = {
          sentenceIdx: activeSentenceIndex,
          rects: nextRects,
          visible: true,
        };
        prevActiveHaloRef.current = updated;
        setActiveHalo(updated);
        return;
      }

      const shouldFade = Boolean(prevHalo && sameSurfaceContext);
      if (shouldFade && prevHalo) {
        const exitKey = `halo-exit-${++haloSeqRef.current}`;
        setExitingHalos((prev) => [
          ...prev,
          { key: exitKey, rects: prevHalo.rects, visible: true },
        ]);
        const fadeMs = reducedMotion ? REDUCED_HALO_CROSS_FADE_MS : HALO_CROSS_FADE_MS;

        if (typeof requestAnimationFrame === "function") {
          const rafId = requestAnimationFrame(() => {
            haloRafsRef.current.delete(rafId);
            setExitingHalos((prev) =>
              prev.map((item) => (item.key === exitKey ? { ...item, visible: false } : item)),
            );
          });
          haloRafsRef.current.add(rafId);
        }

        const tid = setTimeout(() => {
          haloTimersRef.current.delete(tid);
          setExitingHalos((prev) => prev.filter((item) => item.key !== exitKey));
        }, fadeMs);
        haloTimersRef.current.add(tid);
      }

      const enteredState: HaloLayerState = {
        sentenceIdx: activeSentenceIndex,
        rects: nextRects,
        visible: !shouldFade,
      };
      prevActiveHaloRef.current = enteredState;
      setActiveHalo(enteredState);

      if (shouldFade) {
        const targetSentence = activeSentenceIndex;
        if (typeof requestAnimationFrame === "function") {
          const rafId = requestAnimationFrame(() => {
            haloRafsRef.current.delete(rafId);
            setActiveHalo((curr) =>
              curr && curr.sentenceIdx === targetSentence ? { ...curr, visible: true } : curr,
            );
          });
          haloRafsRef.current.add(rafId);
        } else {
          setActiveHalo({ ...enteredState, visible: true });
        }
      }
    }, [
      activeSentenceIndex,
      layoutMode,
      safePageIndex,
      fontSizePx,
      zoneSize.width,
      zoneSize.height,
      paragraphs,
      reducedMotion,
    ]);

    // Scroll rail metrics updater (Continuous scroll mode)
    const syncScrollMetrics = useCallback(() => {
      if (layoutPausedRef.current) {
        pendingMeasureWhilePausedRef.current = true;
        return;
      }
      const el = scrollZoneRef.current;
      if (!el) return;

      const { scrollTop, scrollHeight, clientHeight } = el;
      const canScroll = scrollHeight > clientHeight + 2;

      if (!canScroll) {
        setScrollRailState({ canScroll: false, thumbHeightPx: 36, thumbOffsetPx: 0 });
        setScrollRailVisible(false);
      } else {
        const trackHeight = Math.max(40, clientHeight - 42);
        const thumbHeightPx = Math.max(28, Math.round((clientHeight / scrollHeight) * trackHeight));
        const maxScroll = Math.max(1, scrollHeight - clientHeight);
        const maxThumbOffset = Math.max(0, trackHeight - thumbHeightPx);
        const thumbOffsetPx = Math.round((scrollTop / maxScroll) * maxThumbOffset);
        setScrollRailState({ canScroll: true, thumbHeightPx, thumbOffsetPx });
      }

      const containerTop = el.getBoundingClientRect().top;
      const wordButtons = el.querySelectorAll<HTMLElement>("[data-w]");
      for (const btn of wordButtons) {
        const r = btn.getBoundingClientRect();
        if (r.height > 0 && r.bottom > containerTop + 4) {
          const ord = Number(btn.dataset["w"]);
          if (Number.isFinite(ord)) {
            firstVisibleScrollWordRef.current = {
              ordinal: ord,
              offsetTop: r.top - containerTop,
            };
          }
          break;
        }
      }
    }, []);

    // Keep Step 3 scroll anchor or Step 2 active sentence in view on font size / resize
    useIsomorphicLayoutEffect(() => {
      if (layoutMode !== "scroll") return;
      const el = scrollZoneRef.current;
      if (!el) return;

      const fontChanged = prevFontSizeForScrollRef.current !== fontSizePx;
      const prevDims = prevScrollZoneDimsRef.current;
      const dimsChanged =
        prevDims !== null &&
        (prevDims.width !== zoneSize.width || prevDims.height !== zoneSize.height);
      prevScrollZoneDimsRef.current = { width: zoneSize.width, height: zoneSize.height };

      if (fontChanged || (dimsChanged && activeSentenceIndex !== undefined)) {
        if (activeSentenceIndex !== undefined) {
          const activeEl = el.querySelector<HTMLElement>(
            `[data-sub-sentence="${activeSentenceIndex}"]`,
          );
          if (activeEl && el.scrollHeight > el.clientHeight + 2) {
            const cRect = el.getBoundingClientRect();
            const tRect = activeEl.getBoundingClientRect();
            const desiredTop =
              el.scrollTop + (tRect.top - cRect.top) + tRect.height / 2 - el.clientHeight * 0.42;
            const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
            const clamped = Math.max(0, Math.min(maxScroll, desiredTop));
            ignoreProgrammaticScrollUntilRef.current = nowMs() + 50;
            const prevBehavior = el.style.scrollBehavior;
            el.style.scrollBehavior = "auto";
            el.scrollTop = clamped;
            el.style.scrollBehavior = prevBehavior;
          }
        } else if (fontChanged && firstVisibleScrollWordRef.current) {
          const target = el.querySelector<HTMLElement>(
            `[data-w="${firstVisibleScrollWordRef.current.ordinal}"]`,
          );
          if (target) {
            const containerRect = el.getBoundingClientRect();
            const targetRect = target.getBoundingClientRect();
            const delta =
              targetRect.top - containerRect.top - firstVisibleScrollWordRef.current.offsetTop;
            if (Math.abs(delta) > 1) {
              const prevBehavior = el.style.scrollBehavior;
              el.style.scrollBehavior = "auto";
              el.scrollTop = Math.max(0, el.scrollTop + delta);
              el.style.scrollBehavior = prevBehavior;
            }
          }
        }
      }
      prevFontSizeForScrollRef.current = fontSizePx;
      syncScrollMetrics();
    }, [
      layoutMode,
      fontSizePx,
      zoneSize.height,
      zoneSize.width,
      activeSentenceIndex,
      syncScrollMetrics,
    ]);

    // Step 2 Continuous scroll follow: smooth middle-band tracking, respects 3s manual scroll pause
    useEffect(() => {
      if (layoutMode !== "scroll" || activeSentenceIndex === undefined) return;
      if (nowMs() < manualScrollPauseUntilRef.current) return;

      const el = scrollZoneRef.current;
      if (!el || el.clientHeight <= 0 || el.scrollHeight <= el.clientHeight + 2) return;

      const activeEl = el.querySelector<HTMLElement>(
        `[data-sub-sentence="${activeSentenceIndex}"]`,
      );
      if (!activeEl) return;

      const cRect = el.getBoundingClientRect();
      const tRect = activeEl.getBoundingClientRect();
      if (tRect.height <= 0 || cRect.height <= 0) return;

      const bandTop = cRect.top + el.clientHeight * 0.25;
      const bandBottom = cRect.top + el.clientHeight * 0.65;
      if (tRect.top >= bandTop && tRect.bottom <= bandBottom) {
        return;
      }

      const desiredTop =
        el.scrollTop + (tRect.top - cRect.top) + tRect.height / 2 - el.clientHeight * 0.42;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const clampedTop = Math.max(0, Math.min(maxScroll, desiredTop));

      ignoreProgrammaticScrollUntilRef.current = nowMs() + (reducedMotion ? 50 : 600);
      if (typeof el.scrollTo === "function") {
        el.scrollTo({
          top: clampedTop,
          behavior: reducedMotion ? "auto" : "smooth",
        });
      } else {
        el.scrollTop = clampedTop;
      }
    }, [layoutMode, activeSentenceIndex, reducedMotion]);

    const markManualScroll = useCallback(() => {
      manualScrollPauseUntilRef.current = nowMs() + MANUAL_SCROLL_PAUSE_MS;
    }, []);

    const handleContinuousScroll = useCallback(
      (_event?: UIEvent<HTMLDivElement>) => {
        if (layoutPausedRef.current) return;
        if (nowMs() > ignoreProgrammaticScrollUntilRef.current) {
          manualScrollPauseUntilRef.current = nowMs() + MANUAL_SCROLL_PAUSE_MS;
        }
        syncScrollMetrics();
        setScrollRailVisible(true);
        if (scrollRailTimerRef.current !== null) {
          clearTimeout(scrollRailTimerRef.current);
        }
        scrollRailTimerRef.current = setTimeout(() => {
          scrollRailTimerRef.current = null;
          setScrollRailVisible(false);
        }, 1200);
      },
      [syncScrollMetrics],
    );

    // PageUp/PageDown + Ctrl++/Ctrl+-/Ctrl+wheel shortcuts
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
            onChangeTextSizeLevel(effectiveSizeLevel + 1);
            return;
          }
          if (
            event.key === "-" ||
            event.key === "_" ||
            event.code === "Minus" ||
            event.code === "NumpadSubtract"
          ) {
            event.preventDefault();
            onChangeTextSizeLevel(effectiveSizeLevel - 1);
            return;
          }
        }

        if (layoutMode === "pages" && pages.length > 1) {
          if (event.key === "PageDown") {
            event.preventDefault();
            goToPage(safePageIndex + 1);
          } else if (event.key === "PageUp") {
            event.preventDefault();
            goToPage(safePageIndex - 1);
          }
        }
      };

      const onWheel = (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          if (event.deltaY < 0) {
            onChangeTextSizeLevel(effectiveSizeLevel + 1);
          } else if (event.deltaY > 0) {
            onChangeTextSizeLevel(effectiveSizeLevel - 1);
          }
        }
      };

      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("wheel", onWheel, { passive: false });
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("wheel", onWheel);
      };
    }, [
      layoutMode,
      effectiveSizeLevel,
      goToPage,
      pages.length,
      safePageIndex,
      onChangeTextSizeLevel,
    ]);

    const handleStepArrowNav = useCallback(
      (dir: "prev" | "next"): boolean => {
        if (layoutMode === "pages" && pages.length > 1) {
          if (dir === "prev") {
            if (safePageIndex > 0) goToPage(safePageIndex - 1);
            return true;
          }
          if (dir === "next") {
            if (safePageIndex < pages.length - 1) goToPage(safePageIndex + 1);
            return true;
          }
        }
        return false;
      },
      [layoutMode, pages.length, safePageIndex, goToPage],
    );

    const getVisibleElementRect = useCallback((el: HTMLElement): DOMRect | null => {
      const rect = el.getBoundingClientRect();
      if (!isRectVisibleInViewport(rect)) return null;
      const zoneEl = textZoneRef.current;
      if (zoneEl) {
        const zoneRect = zoneEl.getBoundingClientRect();
        if (zoneRect.width > 0 && zoneRect.height > 0) {
          const insideZone =
            rect.bottom >= zoneRect.top &&
            rect.top <= zoneRect.bottom &&
            rect.right >= zoneRect.left &&
            rect.left <= zoneRect.right;
          if (!insideZone) return null;
        }
      }
      return rect;
    }, []);

    const findFirstVisibleWordRect = useCallback(
      (wordClean: string): DOMRect | null => {
        const zoneEl = textZoneRef.current;
        if (!zoneEl) return null;
        const clean = wordClean.toLowerCase();
        const buttons = zoneEl.querySelectorAll<HTMLElement>("[data-word-clean]");
        for (const btn of buttons) {
          if (btn.dataset["wordClean"]?.toLowerCase() !== clean) continue;
          const rect = getVisibleElementRect(btn);
          if (rect) return rect;
        }
        return null;
      },
      [getVisibleElementRect],
    );

    useImperativeHandle(
      ref,
      () => ({
        handleStepArrowNav,
        findFirstVisibleWordRect,
        getVisibleElementRect,
        setLayoutPausedSync: (paused: boolean) => {
          syncPausedRef.current = paused;
          layoutPausedRef.current = layoutPaused || paused;
          if (!layoutPausedRef.current && pendingMeasureWhilePausedRef.current) {
            pendingMeasureWhilePausedRef.current = false;
            updateSizeFnRef.current();
            syncLastLinesFnRef.current();
          }
        },
        syncLayoutAfterPause: () => {
          if (!layoutPausedRef.current && pendingMeasureWhilePausedRef.current) {
            pendingMeasureWhilePausedRef.current = false;
            updateSizeFnRef.current();
            syncLastLinesFnRef.current();
          }
        },
      }),
      [handleStepArrowNav, findFirstVisibleWordRect, getVisibleElementRect, layoutPaused],
    );

    const fontStyle: CSSProperties = useMemo(() => ({ fontSize: `${fontSizePx}px` }), [fontSizePx]);
    const haloOverlayActive = Boolean(activeHalo && activeHalo.rects.length > 0);
    const haloOverlayNode =
      activeSentenceIndex !== undefined && (haloOverlayActive || exitingHalos.length > 0) ? (
        <div
          aria-hidden="true"
          data-testid="subtitles-halo-layer"
          className="pointer-events-none absolute inset-0 z-0"
        >
          {exitingHalos.map((exitGroup) =>
            exitGroup.rects.map((r, idx) => (
              <span
                key={`${exitGroup.key}-${idx}`}
                className="dh-sub-halo-box"
                style={{
                  left: `${r.left}px`,
                  top: `${r.top}px`,
                  width: `${r.width}px`,
                  height: `${r.height}px`,
                  opacity: exitGroup.visible ? 1 : 0,
                }}
              />
            )),
          )}
          {activeHalo?.rects.map((r, idx) => (
            <span
              key={`active-${activeHalo.sentenceIdx}-${idx}`}
              className="dh-sub-halo-box"
              style={{
                left: `${r.left}px`,
                top: `${r.top}px`,
                width: `${r.width}px`,
                height: `${r.height}px`,
                opacity: activeHalo.visible ? 1 : 0,
              }}
            />
          ))}
        </div>
      ) : null;
    const showPager = layoutMode === "pages" && pages.length > 1;
    const pageAnimClass =
      pageTurnAnim?.dir === "prev"
        ? "dh-pick-page-anim-prev"
        : pageTurnAnim?.dir === "next"
          ? "dh-pick-page-anim-next"
          : "";

    return (
      <div
        ref={rootRef}
        data-testid={rootTestId}
        data-layout-mode={layoutMode}
        data-text-size-level={effectiveSizeLevel}
        className="relative flex h-full min-h-0 w-full flex-col overflow-visible"
      >
        {layoutMode === "pages" && (
          <StoryMeasureLayer
            measureRootRef={measureRootRef}
            paragraphs={paragraphs}
            fontStyle={fontStyle}
            wordPadding={measureWordPadding}
          />
        )}

        <div ref={columnRef} className="dh-pick-column relative flex h-full min-h-0 flex-col">
          {topSlot}

          {layoutMode === "pages" ? (
            <>
              <div
                ref={textZoneRef}
                data-testid={surfaceTestId}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === "mouse") return;
                  swipeStartRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    pointerId: e.pointerId ?? 0,
                  };
                }}
                onPointerMove={(e) => {
                  const start = swipeStartRef.current;
                  if (!start || start.pointerId !== (e.pointerId ?? 0)) return;
                  const dx = e.clientX - start.x;
                  const dy = e.clientY - start.y;
                  if (!isSwiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
                    setIsSwiping(true);
                  }
                }}
                onPointerUp={(e) => {
                  const start = swipeStartRef.current;
                  swipeStartRef.current = null;
                  setIsSwiping(false);
                  if (!start || start.pointerId !== (e.pointerId ?? 0) || pages.length <= 1) return;
                  const dx = e.clientX - start.x;
                  const dy = e.clientY - start.y;
                  if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
                    if (dx < 0) goToPage(safePageIndex + 1);
                    else goToPage(safePageIndex - 1);
                  }
                }}
                onPointerCancel={() => {
                  swipeStartRef.current = null;
                  setIsSwiping(false);
                }}
                className={`relative flex-1 min-h-0 overflow-hidden pt-2 ${
                  isSwiping ? "select-none" : ""
                }`}
              >
                <div
                  ref={pageContentRef}
                  key={
                    pageTurnAnim
                      ? `page-${safePageIndex}-${pageTurnAnim.key}`
                      : `page-${safePageIndex}`
                  }
                  data-halo-overlay={haloOverlayActive ? "true" : undefined}
                  className={`relative ${pageAnimClass}`}
                >
                  {haloOverlayNode}
                  <div className="relative z-[1]">
                    {activePage?.slices.map((slice, sIdx) =>
                      renderSlice(
                        slice,
                        sIdx,
                        `dh-pick-paragraph ${sIdx > 0 ? "!mt-[1em]" : "!mt-0"}`,
                        fontStyle,
                      ),
                    )}
                  </div>
                </div>
              </div>

              {showPager && (
                <div className="flex h-[44px] shrink-0 items-center justify-center pt-1">
                  <div
                    data-testid="pick-words-pager"
                    className="inline-flex items-center gap-2 rounded-full border border-[#2b2728] bg-[#141112] px-2 py-1"
                  >
                    <button
                      type="button"
                      disabled={safePageIndex <= 0}
                      onClick={() => goToPage(safePageIndex - 1)}
                      aria-label="Previous page"
                      data-testid="pick-words-page-prev"
                      className="inline-flex size-[26px] items-center justify-center rounded-full text-[#a8a2a3] transition-colors hover:bg-[#231f21] hover:text-[#f4f1f0] disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <ChevronLeft className="size-3.5" aria-hidden="true" />
                    </button>

                    <span
                      data-testid="pick-words-page-indicator"
                      className="dh-simple-tabular min-w-[36px] text-center text-xs font-semibold text-[#a8a2a3]"
                    >
                      <strong className="font-bold text-[#f4f1f0]">{safePageIndex + 1}</strong> /{" "}
                      {pages.length}
                    </span>

                    <button
                      type="button"
                      disabled={safePageIndex >= pages.length - 1}
                      onClick={() => goToPage(safePageIndex + 1)}
                      aria-label="Next page"
                      data-testid="pick-words-page-next"
                      className="inline-flex size-[26px] items-center justify-center rounded-full text-[#a8a2a3] transition-colors hover:bg-[#231f21] hover:text-[#f4f1f0] disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="relative flex-1 min-h-0">
              <div
                ref={(node) => {
                  scrollZoneRef.current = node;
                  textZoneRef.current = node;
                }}
                data-testid={surfaceTestId}
                onScroll={handleContinuousScroll}
                onWheel={markManualScroll}
                onTouchStart={markManualScroll}
                className="dh-pick-scroll-zone h-full min-h-0"
              >
                <div
                  ref={scrollContentRef}
                  data-halo-overlay={haloOverlayActive ? "true" : undefined}
                  className="relative"
                >
                  {haloOverlayNode}
                  <div className="relative z-[1]">
                    {paragraphs.map((para, pIdx) =>
                      renderParagraph(para, pIdx, "dh-pick-paragraph", fontStyle),
                    )}
                  </div>
                </div>
              </div>

              {scrollRailState.canScroll && (
                <div
                  aria-hidden="true"
                  data-visible={scrollRailVisible ? "true" : "false"}
                  data-testid="pick-words-scroll-rail"
                  className="dh-pick-scroll-rail"
                >
                  <div
                    className="dh-pick-scroll-thumb"
                    style={{
                      height: `${scrollRailState.thumbHeightPx}px`,
                      transform: `translate3d(0, ${scrollRailState.thumbOffsetPx}px, 0)`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {bottomSlot}
        </div>
      </div>
    );
  },
);
