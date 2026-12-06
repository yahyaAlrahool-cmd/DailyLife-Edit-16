import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { OxfordWord, PickWordsLayout, StoryPart, Word350Entry } from "@/lib/simple/schemas";
import { findSuggestedWords } from "@/lib/simple/suggested-words";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { useEffectiveReducedMotion } from "@/lib/simple/motion";
import {
  TEXT_SIZE_DEFAULT_LEVEL,
  buildStoryParagraphs,
  clampTextSizeLevel,
  type PickPageSlice,
  type PickParagraph,
} from "@/lib/simple/pick-words-layout";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import {
  PickWordsLiveRegion,
  PickWordsTray,
  type PickWordsLiveRegionHandle,
  type PickWordsTrayHandle,
} from "@/components/simple/stage/PickWordsTray";
import {
  StoryTextSurface,
  type StoryTextSurfaceHandle,
} from "@/components/simple/stage/StoryTextSurface";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface WordVisualSnapshot {
  readonly selected: boolean;
  readonly fading: boolean;
  readonly suggested: boolean;
}

const SNAP_NONE: WordVisualSnapshot = Object.freeze({
  selected: false,
  fading: false,
  suggested: false,
});
const SNAP_SUGGESTED: WordVisualSnapshot = Object.freeze({
  selected: false,
  fading: false,
  suggested: true,
});
const SNAP_SELECTED: WordVisualSnapshot = Object.freeze({
  selected: true,
  fading: false,
  suggested: false,
});
const SNAP_FADING: WordVisualSnapshot = Object.freeze({
  selected: true,
  fading: true,
  suggested: false,
});

interface StageStep3PickWordsProps {
  story: StoryPart;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  selectedWords: string[];
  onChangeSelectedWords: (nextWords: string[]) => void;
  onProgressReport?: (pickedCount: number, suggestedTotal: number) => void;
  onBackStep?: () => void;
  onPracticeWords: () => void;
  textSizeLevel?: number;
  onChangeTextSizeLevel?: (nextLevel: number) => void;
  layoutMode?: PickWordsLayout;
  /** Optional instrumentation callback fired when a text paragraph component renders (for perf tests). */
  onTextParagraphRender?: () => void;
}

interface PickWordButtonProps {
  clean: string;
  word: string;
  wordOrdinal: number | null;
  onToggleWord: (cleanWord: string, sourceEl: HTMLElement) => void;
  subscribeWord: (cleanWord: string, listener: () => void) => () => void;
  getWordSnapshot: (cleanWord: string) => WordVisualSnapshot;
}

const PickWordButton = memo(function PickWordButton({
  clean,
  word,
  wordOrdinal,
  onToggleWord,
  subscribeWord,
  getWordSnapshot,
}: PickWordButtonProps) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeWord(clean, listener),
    [subscribeWord, clean],
  );
  const getSnap = useCallback(() => getWordSnapshot(clean), [getWordSnapshot, clean]);
  const snap = useSyncExternalStore(subscribe, getSnap, getSnap);

  return (
    <button
      type="button"
      onClick={(e) => onToggleWord(clean, e.currentTarget)}
      aria-pressed={snap.selected}
      data-w={wordOrdinal ?? undefined}
      data-word-clean={clean}
      data-selected={snap.selected ? "true" : "false"}
      data-highlight-fading={snap.fading ? "true" : undefined}
      data-suggested={snap.suggested ? "true" : "false"}
      className="dh-pick-word focus-visible:outline-2 focus-visible:outline-[#2fd37a]"
    >
      {word}
    </button>
  );
});

interface PickWordsParagraphProps {
  para: PickParagraph;
  paraIdx: number;
  startTokenIdx: number;
  endTokenIdx: number;
  className: string;
  fontStyle: CSSProperties;
  onToggleWord: (cleanWord: string, sourceEl: HTMLElement) => void;
  subscribeWord: (cleanWord: string, listener: () => void) => () => void;
  getWordSnapshot: (cleanWord: string) => WordVisualSnapshot;
  onRenderNotify?: (() => void) | undefined;
}

const PickWordsParagraph = memo(function PickWordsParagraph({
  para,
  paraIdx,
  startTokenIdx,
  endTokenIdx,
  className,
  fontStyle,
  onToggleWord,
  subscribeWord,
  getWordSnapshot,
  onRenderNotify,
}: PickWordsParagraphProps) {
  onRenderNotify?.();

  return (
    <p data-pick-para={paraIdx} className={className} style={fontStyle}>
      {para.tokens.slice(startTokenIdx, endTokenIdx).map((tok, offset) => {
        const tIdx = startTokenIdx + offset;
        if (!tok.isWord) {
          return <span key={tIdx}>{tok.raw}</span>;
        }
        return (
          <span key={tIdx}>
            {tok.leading}
            <PickWordButton
              clean={tok.clean}
              word={tok.word}
              wordOrdinal={tok.wordOrdinal}
              onToggleWord={onToggleWord}
              subscribeWord={subscribeWord}
              getWordSnapshot={getWordSnapshot}
            />
            {tok.trailing}
          </span>
        );
      })}
    </p>
  );
});

export function StageStep3PickWords({
  story,
  words350,
  oxford,
  selectedWords,
  onChangeSelectedWords,
  onProgressReport,
  onBackStep,
  onPracticeWords,
  textSizeLevel: propTextSizeLevel,
  onChangeTextSizeLevel,
  layoutMode: propLayoutMode,
  onTextParagraphRender,
}: StageStep3PickWordsProps) {
  const storeTextSizeLevel = useSimpleStoreSelector(
    (s) => s.settings.textSizeLevel ?? TEXT_SIZE_DEFAULT_LEVEL,
  );
  const storeLayoutMode = useSimpleStoreSelector((s) => s.settings.pickWordsLayout ?? "pages");
  const { updateSettings } = useSimpleStoreActions();

  const effectiveSizeLevel = clampTextSizeLevel(propTextSizeLevel ?? storeTextSizeLevel);
  const effectiveLayoutMode: PickWordsLayout = propLayoutMode ?? storeLayoutMode;

  const setTextSizeLevel = useCallback(
    (nextLevel: number) => {
      const clamped = clampTextSizeLevel(nextLevel);
      if (onChangeTextSizeLevel) {
        onChangeTextSizeLevel(clamped);
      } else {
        void updateSettings({ textSizeLevel: clamped });
      }
    },
    [onChangeTextSizeLevel, updateSettings],
  );

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<StoryTextSurfaceHandle | null>(null);
  const trayHandleRef = useRef<PickWordsTrayHandle | null>(null);
  const liveRegionRef = useRef<PickWordsLiveRegionHandle | null>(null);
  const reducedMotion = useEffectiveReducedMotion(undefined, wrapperRef);
  const [columnWidthPx, setColumnWidthPx] = useState(1200);

  const paragraphs = useMemo(() => buildStoryParagraphs(story), [story]);
  const fullStoryText = useMemo(
    () => story.sentences.map((s) => s.text).join(" "),
    [story.sentences],
  );

  // Preserve Set identity when chips are only reordered (zero text re-render on drop reorder)
  const selectedMembershipKey = useMemo(() => {
    if (selectedWords.length === 0) return "";
    return Array.from(new Set(selectedWords.map((w) => w.toLowerCase())))
      .sort()
      .join("\u0000");
  }, [selectedWords]);

  const selectedSet = useMemo(
    () => new Set(selectedMembershipKey ? selectedMembershipKey.split("\u0000") : []),
    [selectedMembershipKey],
  );

  const suggested = useMemo(
    () =>
      findSuggestedWords({
        text: fullStoryText,
        words350,
        oxford,
        alreadyKnownWords: selectedSet,
      }),
    [fullStoryText, words350, oxford, selectedSet],
  );

  const suggestedSet = useMemo(() => new Set(suggested.map((s) => s.normalized)), [suggested]);

  // Ref-backed per-word external store so only the affected word button(s) re-render on add/remove/fade
  const deferredUnhighlightMapRef = useRef<Map<string, number>>(new Map());
  const highlightFadingMapRef = useRef<Map<string, number>>(new Map());
  const deferredTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const latestSelectedSetRef = useRef<ReadonlySet<string>>(selectedSet);
  latestSelectedSetRef.current = selectedSet;
  const latestSuggestedSetRef = useRef<ReadonlySet<string>>(suggestedSet);
  latestSuggestedSetRef.current = suggestedSet;
  const listenersByWordRef = useRef<Map<string, Set<() => void>>>(new Map());
  const notifiedSnapshotRef = useRef<Map<string, WordVisualSnapshot>>(new Map());

  const getWordSnapshot = useCallback((wordClean: string): WordVisualSnapshot => {
    const clean = wordClean.toLowerCase();
    const isPicked =
      latestSelectedSetRef.current.has(clean) || deferredUnhighlightMapRef.current.has(clean);
    if (isPicked) {
      return highlightFadingMapRef.current.has(clean) ? SNAP_FADING : SNAP_SELECTED;
    }
    return latestSuggestedSetRef.current.has(clean) ? SNAP_SUGGESTED : SNAP_NONE;
  }, []);

  const subscribeWord = useCallback(
    (wordClean: string, listener: () => void) => {
      const clean = wordClean.toLowerCase();
      let set = listenersByWordRef.current.get(clean);
      if (!set) {
        set = new Set();
        listenersByWordRef.current.set(clean, set);
      }
      set.add(listener);
      if (!notifiedSnapshotRef.current.has(clean)) {
        notifiedSnapshotRef.current.set(clean, getWordSnapshot(clean));
      }
      return () => {
        const currentSet = listenersByWordRef.current.get(clean);
        if (currentSet) {
          currentSet.delete(listener);
          if (currentSet.size === 0) {
            listenersByWordRef.current.delete(clean);
            notifiedSnapshotRef.current.delete(clean);
          }
        }
      };
    },
    [getWordSnapshot],
  );

  const notifyWordIfChanged = useCallback(
    (wordClean: string) => {
      const clean = wordClean.toLowerCase();
      const nextSnap = getWordSnapshot(clean);
      const prevSnap = notifiedSnapshotRef.current.get(clean);
      if (prevSnap !== nextSnap) {
        notifiedSnapshotRef.current.set(clean, nextSnap);
        const listeners = listenersByWordRef.current.get(clean);
        if (listeners) {
          for (const listener of Array.from(listeners)) {
            listener();
          }
        }
      }
    },
    [getWordSnapshot],
  );

  useIsomorphicLayoutEffect(() => {
    for (const clean of Array.from(listenersByWordRef.current.keys())) {
      notifyWordIfChanged(clean);
    }
  }, [selectedSet, suggestedSet, notifyWordIfChanged]);

  const endDeferredUnhighlight = useCallback(
    (wordClean: string, tapId?: number, options?: { deferNotify?: boolean }) => {
      const clean = wordClean.toLowerCase();
      const activeTapId = deferredUnhighlightMapRef.current.get(clean);
      if (tapId !== undefined && activeTapId !== undefined && activeTapId !== tapId) {
        return;
      }
      const prevTimer = deferredTimersRef.current.get(clean);
      if (prevTimer !== undefined) {
        clearTimeout(prevTimer);
        deferredTimersRef.current.delete(clean);
      }
      const removedDeferred = deferredUnhighlightMapRef.current.delete(clean);
      const removedFading = highlightFadingMapRef.current.delete(clean);
      if ((removedDeferred || removedFading) && !options?.deferNotify) {
        notifyWordIfChanged(clean);
      }
    },
    [notifyWordIfChanged],
  );

  const startDeferredUnhighlight = useCallback(
    (wordClean: string, tapId: number) => {
      const clean = wordClean.toLowerCase();
      const prevTimer = deferredTimersRef.current.get(clean);
      if (prevTimer !== undefined) {
        clearTimeout(prevTimer);
        deferredTimersRef.current.delete(clean);
      }
      highlightFadingMapRef.current.delete(clean);
      deferredUnhighlightMapRef.current.set(clean, tapId);
      notifyWordIfChanged(clean);
      // Failsafe cleanup if unmount or interrupted animation ever skips landing callback
      const failsafe = setTimeout(() => {
        deferredTimersRef.current.delete(clean);
        if (deferredUnhighlightMapRef.current.get(clean) === tapId) {
          deferredUnhighlightMapRef.current.delete(clean);
          highlightFadingMapRef.current.delete(clean);
          notifyWordIfChanged(clean);
        }
      }, 350);
      deferredTimersRef.current.set(clean, failsafe);
    },
    [notifyWordIfChanged],
  );

  const startHighlightFade = useCallback(
    (wordClean: string, tapId: number) => {
      const clean = wordClean.toLowerCase();
      if (deferredUnhighlightMapRef.current.get(clean) !== tapId) {
        return;
      }
      highlightFadingMapRef.current.set(clean, tapId);
      notifyWordIfChanged(clean);
    },
    [notifyWordIfChanged],
  );

  const clearAllDeferredUnhighlights = useCallback(() => {
    for (const timer of deferredTimersRef.current.values()) {
      clearTimeout(timer);
    }
    deferredTimersRef.current.clear();
    if (deferredUnhighlightMapRef.current.size > 0 || highlightFadingMapRef.current.size > 0) {
      deferredUnhighlightMapRef.current.clear();
      highlightFadingMapRef.current.clear();
      for (const clean of Array.from(listenersByWordRef.current.keys())) {
        notifyWordIfChanged(clean);
      }
    }
  }, [notifyWordIfChanged]);

  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;

  useEffect(() => {
    onProgressReportRef.current?.(
      selectedWords.length,
      Math.max(1, selectedWords.length + suggested.length),
    );
  }, [selectedWords.length, suggested.length]);

  useEffect(() => {
    const deferredTimers = deferredTimersRef.current;
    return () => {
      for (const timer of deferredTimers.values()) {
        clearTimeout(timer);
      }
      deferredTimers.clear();
      audioManager.stop();
      flushActivityQueueSync();
    };
  }, []);

  // Ref-backed stable callbacks so paragraphs & PickWordsTray never trigger unnecessary renders
  const selectedWordsRef = useRef(selectedWords);
  selectedWordsRef.current = selectedWords;
  const selectedSetRef = useRef(selectedSet);
  selectedSetRef.current = selectedSet;
  const onChangeSelectedWordsRef = useRef(onChangeSelectedWords);
  onChangeSelectedWordsRef.current = onChangeSelectedWords;
  const storyIdRef = useRef(story.id);
  storyIdRef.current = story.id;
  const nextTapIdRef = useRef(0);
  const onTextParagraphRenderRef = useRef(onTextParagraphRender);
  onTextParagraphRenderRef.current = onTextParagraphRender;
  const handleTextParagraphRender = useCallback(() => {
    onTextParagraphRenderRef.current?.();
  }, []);

  const handleToggleWord = useCallback(
    (wordClean: string, sourceEl: HTMLElement) => {
      const clean = wordClean.toLowerCase();
      if (!clean) return;

      if (selectedSetRef.current.has(clean)) {
        const tapId = ++nextTapIdRef.current;
        const targetRect = surfaceRef.current?.getVisibleElementRect(sourceEl) ?? null;
        const startedReverse =
          trayHandleRef.current?.prepareWordRemove({
            tapId,
            word: clean,
            targetRect,
            onStartFadeOut: () => startHighlightFade(clean, tapId),
            onLand: () => endDeferredUnhighlight(clean, tapId),
          }) ?? false;
        if (startedReverse) {
          startDeferredUnhighlight(clean, tapId);
        } else {
          endDeferredUnhighlight(clean, undefined, { deferNotify: true });
        }
        liveRegionRef.current?.announce(`${clean} removed`);
        onChangeSelectedWordsRef.current(
          selectedWordsRef.current.filter((w) => w.toLowerCase() !== clean),
        );
      } else {
        // Re-selecting during an active return flight cancels return cleanly & keeps highlight
        endDeferredUnhighlight(clean, undefined, { deferNotify: true });
        const tapId = ++nextTapIdRef.current;
        const startRect = sourceEl.getBoundingClientRect();
        trayHandleRef.current?.prepareWordAdd({ tapId, word: clean, startRect });
        audioManager.speakText(clean);
        logActivity({
          type: "word_picked",
          area: "vocabulary",
          stageId: storyIdRef.current,
          step: 3,
          word: clean,
        });
        onChangeSelectedWordsRef.current([...selectedWordsRef.current, clean]);
      }
    },
    [endDeferredUnhighlight, startDeferredUnhighlight, startHighlightFade],
  );

  const handleRemoveFromTray = useCallback((wordClean: string) => {
    const clean = wordClean.toLowerCase();
    if (!selectedSetRef.current.has(clean)) return;
    onChangeSelectedWordsRef.current(
      selectedWordsRef.current.filter((w) => w.toLowerCase() !== clean),
    );
  }, []);

  const handleReorderWords = useCallback((nextWords: string[]) => {
    onChangeSelectedWordsRef.current(nextWords);
  }, []);

  const handleAnnounce = useCallback((message: string) => {
    liveRegionRef.current?.announce(message);
  }, []);

  const handleAnimBusyChange = useCallback((busy: boolean) => {
    surfaceRef.current?.setLayoutPausedSync(busy);
  }, []);

  const handleFindVisibleWordRect = useCallback(
    (wordClean: string) => surfaceRef.current?.findFirstVisibleWordRect(wordClean) ?? null,
    [],
  );

  const handlePageChange = useCallback(() => {
    clearAllDeferredUnhighlights();
    trayHandleRef.current?.clearAllFlights();
  }, [clearAllDeferredUnhighlights]);

  const handleStepArrowNav = useCallback(
    (dir: "prev" | "next") => surfaceRef.current?.handleStepArrowNav(dir) ?? false,
    [],
  );

  useRegisterSessionFooter(
    {
      backLabel: "Back",
      onBack: onBackStep ?? null,
      backDisabled: !onBackStep,
      primaryLabel: `Practice these words (${selectedWords.length})`,
      primaryDisabled: selectedWords.length === 0,
      onPrimary: () => {
        audioManager.stop();
        onPracticeWords();
      },
      centerStat: `${selectedWords.length} selected`,
      onStepArrowNav: handleStepArrowNav,
    },
    [selectedWords.length, onBackStep, onPracticeWords, handleStepArrowNav],
  );

  const renderSlice = useCallback(
    (slice: PickPageSlice, _sliceIdx: number, className: string, fontStyle: CSSProperties) => {
      const para = paragraphs[slice.paraIdx];
      if (!para) return null;
      return (
        <PickWordsParagraph
          key={`${slice.paraIdx}-${slice.startTokenIdx}`}
          para={para}
          paraIdx={slice.paraIdx}
          startTokenIdx={slice.startTokenIdx}
          endTokenIdx={slice.endTokenIdx}
          className={className}
          fontStyle={fontStyle}
          onToggleWord={handleToggleWord}
          subscribeWord={subscribeWord}
          getWordSnapshot={getWordSnapshot}
          onRenderNotify={handleTextParagraphRender}
        />
      );
    },
    [paragraphs, handleToggleWord, subscribeWord, getWordSnapshot, handleTextParagraphRender],
  );

  const renderParagraph = useCallback(
    (para: PickParagraph, paraIdx: number, className: string, fontStyle: CSSProperties) => (
      <PickWordsParagraph
        key={para.id}
        para={para}
        paraIdx={paraIdx}
        startTokenIdx={0}
        endTokenIdx={para.tokens.length}
        className={className}
        fontStyle={fontStyle}
        onToggleWord={handleToggleWord}
        subscribeWord={subscribeWord}
        getWordSnapshot={getWordSnapshot}
        onRenderNotify={handleTextParagraphRender}
      />
    ),
    [handleToggleWord, subscribeWord, getWordSnapshot, handleTextParagraphRender],
  );

  return (
    <div ref={wrapperRef} className="relative flex h-full min-h-0 w-full flex-col overflow-visible">
      <PickWordsLiveRegion ref={liveRegionRef} />

      <StoryTextSurface
        ref={surfaceRef}
        paragraphs={paragraphs}
        layoutMode={effectiveLayoutMode}
        textSizeLevel={effectiveSizeLevel}
        onChangeTextSizeLevel={setTextSizeLevel}
        surfaceTestId="pick-words-text-surface"
        rootTestId="step3-pick-words-root"
        measureWordPadding={true}
        onPageChange={handlePageChange}
        onColumnWidthChange={setColumnWidthPx}
        renderSlice={renderSlice}
        renderParagraph={renderParagraph}
        bottomSlot={
          <PickWordsTray
            ref={trayHandleRef}
            selectedWords={selectedWords}
            reducedMotion={reducedMotion}
            columnWidthPx={columnWidthPx}
            onRemoveWord={handleRemoveFromTray}
            onReorderWords={handleReorderWords}
            onAnnounce={handleAnnounce}
            onAnimBusyChange={handleAnimBusyChange}
            onFindVisibleWordRect={handleFindVisibleWordRect}
            onStartDeferredUnhighlight={startDeferredUnhighlight}
            onStartHighlightFade={startHighlightFade}
            onEndDeferredUnhighlight={endDeferredUnhighlight}
          />
        }
      />
    </div>
  );
}
