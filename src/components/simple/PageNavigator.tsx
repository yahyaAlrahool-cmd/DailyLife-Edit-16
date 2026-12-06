import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { MotionSetting } from "@/lib/simple/schemas";
import { useEffectiveReducedMotion } from "@/lib/simple/motion";
import { usePageNavigator } from "@/lib/simple/usePageNavigator";
import type { NavDirection } from "@/lib/simple/navigator-state";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";

export interface PageNavigatorExternalState {
  currentIndex: number;
  totalPages: number;
  canGoBack: boolean;
  canGoNext: boolean;
  goBack: () => void;
  goNext: () => void;
  jumpToPage: (index: number) => void;
}

export interface PageNavigatorProps {
  totalPages: number;
  initialIndex?: number;
  syncToIndex?: number;
  preloadImageUrls?: ReadonlyArray<string | null>;
  uiLang?: UiLang;
  autoAdvanceEnabled?: boolean;
  motion?: MotionSetting;
  reduceMotion?: boolean;
  showDevMetrics?: boolean;
  nextLabel?: string;
  backLabel?: string;
  hideFooterBar?: boolean;
  handleArrowKeys?: boolean;
  typingInProgress?: boolean;
  modalOpen?: boolean;
  onEdgeBack?: () => void;
  onCompleteStageRequest?: () => void;
  onPageChange?: (index: number, direction: NavDirection) => void;
  onNavStateChange?: (state: PageNavigatorExternalState) => void;
  renderPage: (
    pageIndex: number,
    controls: {
      markCompleted: () => void;
      cancelAutoAdvance: () => void;
      goNext: () => void;
      goBack: () => void;
    },
  ) => ReactNode;
}

export function PageNavigator({
  totalPages,
  initialIndex = 0,
  syncToIndex,
  preloadImageUrls,
  uiLang = "en",
  autoAdvanceEnabled = true,
  motion,
  reduceMotion,
  showDevMetrics = false,
  nextLabel,
  backLabel,
  hideFooterBar = false,
  handleArrowKeys = true,
  typingInProgress = false,
  modalOpen = false,
  onEdgeBack,
  onCompleteStageRequest,
  onPageChange,
  onNavStateChange,
  renderPage,
}: PageNavigatorProps) {
  const storeReduced = useEffectiveReducedMotion(motion);
  const effectiveReduced = reduceMotion !== undefined ? reduceMotion : storeReduced;

  const nav = usePageNavigator({
    totalPages,
    initialIndex,
    ...(syncToIndex !== undefined ? { syncToIndex } : {}),
    ...(preloadImageUrls ? { preloadImageUrls } : {}),
    autoAdvanceEnabled,
    ...(motion !== undefined ? { motion } : {}),
    reduceMotion: effectiveReduced,
    handleArrowKeys,
    typingInProgress,
    modalOpen,
    ...(onEdgeBack ? { onEdgeBack } : {}),
    ...(onCompleteStageRequest ? { onEdgeNext: onCompleteStageRequest } : {}),
    ...(onPageChange ? { onPageChange } : {}),
  });

  const incomingRef = useRef<HTMLDivElement | null>(null);
  const outgoingRef = useRef<HTMLDivElement | null>(null);
  const renderCountRef = useRef(0);
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  renderCountRef.current += 1;

  const setIncomingRef = (node: HTMLDivElement | null) => {
    incomingRef.current = node;
    nav.activeLayerRef.current = node;
  };

  const setOutgoingRef = (node: HTMLDivElement | null) => {
    outgoingRef.current = node;
    if (node) {
      node.inert = true;
    }
  };

  useEffect(() => {
    if (!onNavStateChange) return;
    onNavStateChange({
      currentIndex: nav.currentIndex,
      totalPages: nav.totalPages,
      canGoBack: nav.canGoBack,
      canGoNext: nav.canGoNext,
      goBack: nav.goBack,
      goNext: nav.goNext,
      jumpToPage: nav.jumpToPage,
    });
  }, [
    onNavStateChange,
    nav.currentIndex,
    nav.totalPages,
    nav.canGoBack,
    nav.canGoNext,
    nav.goBack,
    nav.goNext,
    nav.jumpToPage,
  ]);

  useLayoutEffect(() => {
    const incoming = incomingRef.current;
    const outgoing = outgoingRef.current;
    if (!nav.isTransitioning || !incoming) return;

    const enterStart = nav.direction === "next" ? "24%" : "-24%";
    const exitEnd = nav.direction === "next" ? "-24%" : "24%";

    if (effectiveReduced) {
      incoming.style.transition = "none";
      incoming.style.transform = "translate3d(0, 0, 0)";
      incoming.style.opacity = "0";

      if (outgoing) {
        outgoing.style.transition = "none";
        outgoing.style.transform = "translate3d(0, 0, 0)";
        outgoing.style.opacity = "1";
      }

      const raf = requestAnimationFrame(() => {
        incoming.style.transition = "opacity 150ms ease";
        incoming.style.opacity = "1";

        if (outgoing) {
          outgoing.style.transition = "opacity 150ms ease";
          outgoing.style.opacity = "0";
        }
      });

      return () => cancelAnimationFrame(raf);
    }

    incoming.style.transition = "none";
    incoming.style.transform = `translate3d(${enterStart}, 0, 0)`;
    incoming.style.opacity = "0";

    if (outgoing) {
      outgoing.style.transition = "none";
      outgoing.style.transform = "translate3d(0, 0, 0)";
      outgoing.style.opacity = "1";
    }

    const raf = requestAnimationFrame(() => {
      incoming.style.transition = "transform 220ms var(--ease-out), opacity 220ms ease-out";
      incoming.style.transform = "translate3d(0, 0, 0)";
      incoming.style.opacity = "1";

      if (outgoing) {
        outgoing.style.transition = "transform 220ms var(--ease-out), opacity 220ms ease-out";
        outgoing.style.transform = `translate3d(${exitEnd}, 0, 0)`;
        outgoing.style.opacity = "0";
      }
    });

    return () => cancelAnimationFrame(raf);
  }, [nav.isTransitioning, nav.currentIndex, nav.direction, effectiveReduced, nav]);

  useEffect(() => {
    if (!nav.isTransitioning && incomingRef.current) {
      incomingRef.current.focus({ preventScroll: true });
    }
  }, [nav.isTransitioning, nav.currentIndex]);

  useEffect(() => {
    if (!showDevMetrics || !import.meta.env.DEV) return;
    let frames = 0;
    let last = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      frames += 1;
      if (now - last >= 500) {
        const fps = Math.round((frames * 1000) / (now - last));
        if (fpsRef.current) {
          fpsRef.current.textContent = `${fps} fps · renders: ${renderCountRef.current}`;
        }
        frames = 0;
        last = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [showDevMetrics]);

  const controls = {
    markCompleted: nav.triggerPageCompleted,
    cancelAutoAdvance: nav.cancelPendingAutoAdvance,
    goNext: nav.goNext,
    goBack: nav.goBack,
  };

  const resolvedBack = backLabel ?? pickUi(UI_STRINGS.session.back, uiLang);
  const resolvedNext = nextLabel ?? pickUi(UI_STRINGS.session.next, uiLang);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showDevMetrics && import.meta.env.DEV && (
        <div
          aria-hidden="true"
          className="mb-2 inline-flex w-fit items-center gap-2 rounded-full border border-[#2b2728] bg-[#1b1819] px-3 py-1 font-mono text-[11px] text-[#2fd37a] tabular-nums"
        >
          <span ref={fpsRef}>60 fps · renders: {renderCountRef.current}</span>
        </div>
      )}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        Page {nav.currentIndex + 1} of {nav.totalPages}
      </div>

      <div
        dir="ltr"
        className="relative min-h-[260px] flex-1 overflow-hidden"
        style={{ touchAction: "pan-y" }}
        {...nav.pointerHandlers}
      >
        {nav.outgoingIndex !== null && nav.outgoingIndex !== nav.currentIndex && (
          <div
            key={`out-${nav.outgoingIndex}`}
            ref={setOutgoingRef}
            aria-hidden="true"
            className="dh-page-layer dh-animating pointer-events-none"
          >
            {renderPage(nav.outgoingIndex, controls)}
          </div>
        )}

        <div
          key={`in-${nav.currentIndex}`}
          ref={setIncomingRef}
          tabIndex={-1}
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              (e.propertyName === "transform" || e.propertyName === "opacity")
            ) {
              nav.completeTransition();
            }
          }}
          className={`dh-page-layer outline-none ${nav.isTransitioning ? "dh-animating" : ""}`}
        >
          {renderPage(nav.currentIndex, controls)}
        </div>
      </div>

      {!hideFooterBar && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#2b2728] pt-3">
          <button
            type="button"
            onClick={nav.canGoBack ? nav.goBack : onEdgeBack}
            disabled={!nav.canGoBack && !onEdgeBack}
            className="dh-simple-btn dh-simple-btn-surface"
            aria-label={resolvedBack}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>{resolvedBack}</span>
          </button>

          <div className="flex items-center gap-3">
            <span className="dh-arrow-hint text-xs font-medium text-[#5d5658]">
              {pickUi(UI_STRINGS.session.arrowHint, uiLang)}
            </span>
            <div
              className="flex max-w-[180px] items-center justify-center gap-1.5 overflow-hidden"
              aria-label={`Page ${nav.currentIndex + 1} of ${nav.totalPages}`}
            >
              {Array.from({ length: Math.min(nav.totalPages, 12) }, (_, idx) => {
                const mappedIdx =
                  nav.totalPages <= 12 ? idx : Math.round((idx / 11) * (nav.totalPages - 1));
                const active =
                  nav.totalPages <= 12
                    ? idx === nav.currentIndex
                    : Math.abs(mappedIdx - nav.currentIndex) <= 0;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => nav.jumpToPage(mappedIdx)}
                    aria-label={`Go to page ${mappedIdx + 1}`}
                    className={`h-2 rounded-full transition-transform ${
                      active ? "w-5 bg-[#2fd37a]" : "w-2 bg-[#5d5658]"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {nav.canGoNext ? (
            <button
              type="button"
              onClick={nav.goNext}
              className="dh-simple-btn dh-simple-btn-primary"
              aria-label={resolvedNext}
            >
              <span>{resolvedNext}</span>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onCompleteStageRequest?.()}
              className="dh-simple-btn dh-simple-btn-primary"
              aria-label={resolvedNext}
            >
              <span>{resolvedNext}</span>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
