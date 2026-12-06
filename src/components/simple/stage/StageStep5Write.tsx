import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import type { MyWordRecord, StageStepResume, StoryPart, Word350Entry } from "@/lib/simple/schemas";
import { computeTypingMetrics } from "@/lib/simple/typing-matcher";
import { createTypistStateFromBuffer } from "@/lib/simple/inline-typist";
import { createPhraseSpeaker, type PhraseSpeaker } from "@/lib/simple/phrase-speaker";
import { REDUCED_MOTION_FADE_MS, resolveIsReducedMotion } from "@/lib/simple/motion";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";
import {
  findFirstNonCompletedWriteIndex,
  parseWritePhrase,
  resolveWriteArabicSelection,
} from "@/lib/simple/write-helpers";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StoryCoverCard } from "@/components/simple/stage/StoryCoverCard";
import {
  InlineTextTypist,
  createTypistMetricsBus,
  type TypistMetricsSnapshot,
} from "@/components/simple/stage/InlineTextTypist";

const WRITE_TRANSITION_DURATION_MS = 450;
const LONG_PRESS_MS = 400;
const TOUCH_MOVE_CANCEL_PX = 8;
const SWIPE_THRESHOLD_PX = 40;
const WHEEL_THRESHOLD_PX = 40;
const WHEEL_COOLDOWN_MS = 550;
const WHEEL_RESET_IDLE_MS = 240;
const DOUBLE_TAP_WINDOW_MS = 280;
const DOUBLE_TAP_TOLERANCE_PX = 24;

type TransitionDirection = "forward" | "backward";

interface WriteTransitionState {
  id: number;
  direction: TransitionDirection;
  outgoingIndex: number;
  outgoingText: string;
  outgoingMatchedLen: number;
  outgoingWrongTail: string;
  outgoingCompleted: boolean;
  incomingIndex: number;
}

interface TranslationCardState {
  text: string;
  phraseIndex: number;
}

interface TapRecord {
  time: number;
  x: number;
  y: number;
  wordIdx: number;
}

interface ActivePointerGesture {
  mode: "mouse" | "touch";
  pointerId: number;
  startX: number;
  startY: number;
  inPhrase: boolean;
  startWordIdx: number | null;
  longPressFired: boolean;
  movedOver8Px: boolean;
  isDragging: boolean;
  baseSelection: Set<number>;
}

function isModalOrPopoverOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"], [aria-modal="true"], [data-radix-popper-content-wrapper]',
    ),
  );
}

function isBlockingUpDownKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.hasAttribute("data-dh-typist-proxy")) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target.closest('[role="textbox"], [role="slider"]')) return true;
  return false;
}

export interface StageStep5WriteProps {
  story: StoryPart;
  audioSpeed?: number;
  uiLang?: UiLang;
  words350?: readonly Word350Entry[];
  myWords?: readonly MyWordRecord[];
  initialSentenceIndex?: number;
  initialCompletedIndices?: readonly number[];
  sessionPaused?: boolean;
  phraseSpeaker?: PhraseSpeaker;
  onRecordMetrics: (metrics: {
    accuracyPct: number;
    wpm: number;
    missedWords: string[];
    missedSentences: string[];
  }) => void;
  onProgressReport?: (
    itemIndex: number,
    itemTotal: number,
    patch?: Partial<StageStepResume>,
  ) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

export function StageStep5Write({
  story,
  audioSpeed = 1,
  uiLang = "en",
  words350 = [],
  myWords: propMyWords,
  initialSentenceIndex = 0,
  initialCompletedIndices = [],
  sessionPaused = false,
  phraseSpeaker: injectedSpeaker,
  onRecordMetrics,
  onProgressReport,
  onBackStep,
  onCompleteStep,
}: StageStep5WriteProps) {
  const storeMyWords = useSimpleStoreSelector((s) => s.myWords);
  const effectiveMyWords = propMyWords ?? storeMyWords;
  const motionSetting = useSimpleStoreSelector((s) => s.settings.motion);
  const { recordMistake } = useSimpleStoreActions();

  const sentences = useMemo(
    () =>
      story.sentences.length > 0
        ? story.sentences
        : [{ text: story.title, startMs: null, endMs: null, newWords: [], arabic: null }],
    [story.sentences, story.title],
  );

  const clampSentenceIndex = useCallback(
    (idx: number) => Math.max(0, Math.min(sentences.length - 1, idx)),
    [sentences.length],
  );

  const [initialSetup] = useState(() => {
    const validCompleted = Array.from(
      new Set(initialCompletedIndices.filter((i) => i >= 0 && i < sentences.length)),
    );
    const openIdx = findFirstNonCompletedWriteIndex(
      sentences.length,
      validCompleted,
      clampSentenceIndex(initialSentenceIndex),
    );
    const bufferMap = new Map<number, string>();
    const loggedSet = new Set<number>();
    for (const doneIdx of validCompleted) {
      const txt = sentences[doneIdx]?.text;
      if (txt) {
        bufferMap.set(doneIdx, txt);
        loggedSet.add(doneIdx);
      }
    }
    return { validCompleted, openIdx, bufferMap, loggedSet };
  });

  const [activeIndex, setActiveIndex] = useState<number>(initialSetup.openIdx);
  const [displayedIndex, setDisplayedIndex] = useState<number>(initialSetup.openIdx);
  const [transition, setTransition] = useState<WriteTransitionState | null>(null);
  const [isTypingMidPhrase, setIsTypingMidPhrase] = useState(false);
  const [completedIndices, setCompletedIndices] = useState<number[]>(initialSetup.validCompleted);
  const [selectedWordIndices, setSelectedWordIndices] = useState<Set<number>>(() => new Set());
  const [translationCard, setTranslationCard] = useState<TranslationCardState | null>(null);
  const [cardLayoutPos, setCardLayoutPos] = useState<{
    leftPx: number;
    topPx: number;
    positioned: boolean;
  }>({ leftPx: 0, topPx: 0, positioned: false });

  const [correctChars, setCorrectChars] = useState(0);
  const [totalKeystrokes, setTotalKeystrokes] = useState(0);
  const [typingElapsedMs, setTypingElapsedMs] = useState(0);
  const [missedWords, setMissedWords] = useState<string[]>([]);
  const [missedSentences, setMissedSentences] = useState<string[]>([]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const activePhraseRef = useRef<HTMLDivElement | null>(null);
  const arCardRef = useRef<HTMLDivElement | null>(null);

  const metricsBus = useMemo(() => createTypistMetricsBus(), []);
  const phraseBufferMapRef = useRef<Map<number, string>>(initialSetup.bufferMap);
  const loggedSentenceActivityRef = useRef<Set<number>>(initialSetup.loggedSet);
  const recordedWrongSentenceRef = useRef<Set<string>>(new Set());

  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionIdRef = useRef(0);
  const transitionRef = useRef<WriteTransitionState | null>(null);
  transitionRef.current = transition;

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const completedIndicesRef = useRef(completedIndices);
  completedIndicesRef.current = completedIndices;
  const selectedWordIndicesRef = useRef(selectedWordIndices);
  selectedWordIndicesRef.current = selectedWordIndices;
  const translationCardRef = useRef(translationCard);
  translationCardRef.current = translationCard;

  const pendingNavDeltaRef = useRef<-1 | 1 | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelCooldownActiveRef = useRef(false);
  const wheelAccumRef = useRef(0);
  const lastWheelAtRef = useRef(0);
  const lastTapRef = useRef<TapRecord | null>(null);
  const gestureRef = useRef<ActivePointerGesture | null>(null);
  const lastTouchPointerAtRef = useRef(0);
  const fallbackTouchRef = useRef<{
    startX: number;
    startY: number;
    startWordIdx: number | null;
    inPhrase: boolean;
    longPressFired: boolean;
    movedOver8Px: boolean;
    baseSelection: Set<number>;
  } | null>(null);

  const mountedRef = useRef(true);
  const audioSpeedRef = useRef(audioSpeed);
  audioSpeedRef.current = audioSpeed;
  const sessionPausedRef = useRef(sessionPaused);
  sessionPausedRef.current = sessionPaused;

  const ownedSpeakerRef = useRef<PhraseSpeaker | null>(null);
  const getSpeaker = useCallback((): PhraseSpeaker => {
    if (injectedSpeaker) return injectedSpeaker;
    if (!ownedSpeakerRef.current) {
      ownedSpeakerRef.current = createPhraseSpeaker();
    }
    return ownedSpeakerRef.current;
  }, [injectedSpeaker]);

  const speakerRef = useRef<PhraseSpeaker | null>(null);
  speakerRef.current = getSpeaker();

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const clearSingleClickTimer = useCallback(() => {
    if (singleClickTimerRef.current !== null) {
      clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
  }, []);

  const clearSelectionAndCard = useCallback(() => {
    clearSingleClickTimer();
    lastTapRef.current = null;
    setSelectedWordIndices((prev) => (prev.size === 0 ? prev : new Set()));
    setTranslationCard(null);
  }, [clearSingleClickTimer]);

  const speakSentenceAtIndex = useCallback(
    (idx: number) => {
      if (sessionPausedRef.current) return;
      const item = sentences[idx];
      if (!item) return;
      getSpeaker().speak({
        text: item.text,
        startMs: item.startMs,
        endMs: item.endMs,
        audioUrl: story.audioUrl,
        rate: audioSpeedRef.current,
      });
    },
    [getSpeaker, sentences, story.audioUrl],
  );

  // Initial mount phrase audio & strict unmount cleanup
  useEffect(() => {
    mountedRef.current = true;
    const spk = getSpeaker();
    speakerRef.current = spk;
    if (!sessionPausedRef.current) {
      speakSentenceAtIndex(activeIndexRef.current);
    }
    return () => {
      mountedRef.current = false;
      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
      if (longPressTimerRef.current !== null) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (singleClickTimerRef.current !== null) {
        clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      if (wheelCooldownTimerRef.current !== null) {
        clearTimeout(wheelCooldownTimerRef.current);
        wheelCooldownTimerRef.current = null;
      }
      spk.cancel();
      if (!injectedSpeaker && ownedSpeakerRef.current) {
        ownedSpeakerRef.current.destroy();
        ownedSpeakerRef.current = null;
      }
      flushActivityQueueSync();
    };
    // Run once on mount for the initial sentence
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getSpeaker, injectedSpeaker]);

  // Cancel active speaker whenever session pauses
  useEffect(() => {
    if (sessionPaused) {
      speakerRef.current?.cancel();
    }
  }, [sessionPaused]);

  const { accuracyPct, wpm } = useMemo(
    () =>
      computeTypingMetrics({
        correctChars,
        totalKeystrokes,
        elapsedMs: typingElapsedMs,
      }),
    [correctChars, totalKeystrokes, typingElapsedMs],
  );

  const onRecordMetricsRef = useRef(onRecordMetrics);
  onRecordMetricsRef.current = onRecordMetrics;
  useEffect(() => {
    onRecordMetricsRef.current({
      accuracyPct,
      wpm,
      missedWords,
      missedSentences,
    });
  }, [accuracyPct, wpm, missedWords, missedSentences]);

  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;
  useEffect(() => {
    onProgressReportRef.current?.(displayedIndex + 1, sentences.length, {
      writeSentenceIndex: displayedIndex,
      completedWriteIndices: completedIndices,
    });
  }, [displayedIndex, sentences.length, completedIndices]);

  const isReducedMotionActive = useCallback(() => {
    return resolveIsReducedMotion({
      motion: motionSetting,
      element: rootRef.current,
    });
  }, [motionSetting]);

  const startSentenceTransition = useCallback(
    (fromIndex: number, toIndex: number) => {
      const safeTo = clampSentenceIndex(toIndex);
      if (safeTo === fromIndex) return;

      clearLongPressTimer();
      clearSelectionAndCard();
      speakerRef.current?.cancel();

      const snap = metricsBus.getSnapshot();
      phraseBufferMapRef.current.set(fromIndex, snap.buffer);

      const outgoingSentence = sentences[fromIndex]?.text ?? "";
      const restored = createTypistStateFromBuffer(outgoingSentence, snap.buffer, {
        lenientPunctuation: true,
      });
      const outgoingCompleted =
        restored.isComplete || completedIndicesRef.current.includes(fromIndex);

      const nextTransitionId = transitionIdRef.current + 1;
      transitionIdRef.current = nextTransitionId;
      const direction: TransitionDirection = safeTo > fromIndex ? "forward" : "backward";

      setIsTypingMidPhrase(false);
      setActiveIndex(safeTo);
      setTransition({
        id: nextTransitionId,
        direction,
        outgoingIndex: fromIndex,
        outgoingText: outgoingSentence,
        outgoingMatchedLen: outgoingCompleted
          ? Array.from(outgoingSentence).length
          : restored.matchedLength,
        outgoingWrongTail: restored.wrongTail,
        outgoingCompleted,
        incomingIndex: safeTo,
      });

      // Speak incoming phrase once right as entry transition starts
      speakSentenceAtIndex(safeTo);

      const durationMs = isReducedMotionActive()
        ? REDUCED_MOTION_FADE_MS
        : WRITE_TRANSITION_DURATION_MS;

      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current);
      }
      transitionTimerRef.current = setTimeout(() => {
        transitionTimerRef.current = null;
        if (!mountedRef.current || transitionIdRef.current !== nextTransitionId) return;
        setDisplayedIndex(safeTo);
        setTransition(null);

        const pendingDelta = pendingNavDeltaRef.current;
        pendingNavDeltaRef.current = null;
        if (pendingDelta !== null) {
          const nextIdx = clampSentenceIndex(safeTo + pendingDelta);
          if (nextIdx !== safeTo) {
            startSentenceTransition(safeTo, nextIdx);
          }
        }
      }, durationMs);
    },
    [
      clampSentenceIndex,
      clearLongPressTimer,
      clearSelectionAndCard,
      isReducedMotionActive,
      metricsBus,
      sentences,
      speakSentenceAtIndex,
    ],
  );

  const navigatePhrase = useCallback(
    (delta: -1 | 1) => {
      if (sessionPausedRef.current) return;
      if (transitionRef.current) {
        // Queue at most 1 pending request to execute right after transition settles
        pendingNavDeltaRef.current = delta;
        return;
      }
      const from = activeIndexRef.current;
      const to = clampSentenceIndex(from + delta);
      if (to === from) return;
      startSentenceTransition(from, to);
    },
    [clampSentenceIndex, startSentenceTransition],
  );

  const handleFirstWrongChar = useCallback(
    ({
      matchedLength,
      wrongChar,
      target,
    }: {
      matchedLength: number;
      wrongChar: string;
      target: string;
    }) => {
      const tokenIdx = target.slice(0, matchedLength).split(/\s+/).length - 1;
      const errWord = target
        .split(/\s+/)
        [tokenIdx]?.toLowerCase()
        .replace(/[^a-z']/g, "");
      if (errWord) {
        setMissedWords((prev) => (prev.includes(errWord) ? prev : [...prev, errWord]));
      }
      setMissedSentences((prev) => (prev.includes(target) ? prev : [...prev, target]));

      const key = target.trim().toLowerCase();
      if (!recordedWrongSentenceRef.current.has(key)) {
        recordedWrongSentenceRef.current.add(key);
        const shownAnswer = errWord ? `${errWord} (mistyped '${wrongChar}')` : wrongChar;
        void recordMistake({
          kind: "typing",
          prompt: `Type: "${target}"`,
          userAnswer: shownAnswer,
          correctAnswer: target,
          whyWrong: `Check the spelling of "${errWord || target}" letter by letter.`,
          whyRight: "Match every letter of the sentence.",
          why: `Check the spelling of "${errWord || target}" letter by letter.`,
          tip: "Listen to the sentence and match each letter.",
          ruleId: null,
          wordId: null,
          word: errWord || null,
          stageId: story.id,
          sourceLabel: `Stage ${story.partNumber} · Step 5 · Write`,
          itemSnapshot: {
            exerciseType: "typing",
            prompt: `Type: "${target}"`,
            options: [],
            correctAnswer: target,
            sentence: target,
            audioText: target,
            ...(errWord ? { word: errWord } : {}),
          },
        });
      }
    },
    [recordMistake, story.id, story.partNumber],
  );

  const currentSentence = sentences[activeIndex] ?? sentences[0]!;
  const currentParsedWords = useMemo(
    () => parseWritePhrase(currentSentence.text).words,
    [currentSentence.text],
  );

  const handlePhraseComplete = useCallback(
    (stats: TypistMetricsSnapshot) => {
      const idx = activeIndexRef.current;
      phraseBufferMapRef.current.set(idx, currentSentence.text);
      setIsTypingMidPhrase(false);
      setCompletedIndices((prev) => (prev.includes(idx) ? prev : [...prev, idx]));

      if (!loggedSentenceActivityRef.current.has(idx)) {
        loggedSentenceActivityRef.current.add(idx);
        const phraseMetrics = computeTypingMetrics({
          correctChars: stats.correctKeystrokes,
          totalKeystrokes: stats.totalKeystrokes,
          elapsedMs: stats.elapsedMs,
        });
        logActivity({
          type: "typing_phrase",
          area: "typing",
          stageId: story.id,
          step: 5,
          accuracyPct: phraseMetrics.accuracyPct,
          wpm: phraseMetrics.wpm,
          errors: stats.errorCount,
          sentence: currentSentence.text,
          timeMs: stats.elapsedMs,
        });
        setCorrectChars((c) => c + stats.correctKeystrokes);
        setTotalKeystrokes((k) => k + stats.totalKeystrokes);
        setTypingElapsedMs((ms) => ms + stats.elapsedMs);
      }
    },
    [currentSentence.text, story.id],
  );

  const handleEnterWhenComplete = useCallback(() => {
    if (transitionRef.current || sessionPausedRef.current) return;
    const idx = activeIndexRef.current;
    if (idx < sentences.length - 1) {
      navigatePhrase(1);
      return;
    }
    // On final phrase: only finish step if all phrases in the stage are completed
    const doneSet = new Set(completedIndicesRef.current);
    doneSet.add(idx);
    if (doneSet.size >= sentences.length) {
      speakerRef.current?.cancel();
      onCompleteStep();
    }
  }, [navigatePhrase, onCompleteStep, sentences.length]);

  const handleFooterBack = useCallback(() => {
    speakerRef.current?.cancel();
    onBackStep?.();
  }, [onBackStep]);

  const handleFooterNext = useCallback(() => {
    speakerRef.current?.cancel();
    onCompleteStep();
  }, [onCompleteStep]);

  const sentenceLabel = pickUi(UI_STRINGS.listen.sentenceLabel, uiLang);
  const ofLabel = pickUi(UI_STRINGS.listen.ofLabel, uiLang);
  const centerStatText = `${sentenceLabel} ${displayedIndex + 1} ${ofLabel} ${sentences.length}`;

  // CHANGE 2: Footer Back/Next are stage-only, Next always enabled
  useRegisterSessionFooter(
    {
      backLabel: pickUi(UI_STRINGS.session.back, uiLang),
      backDisabled: !onBackStep,
      onBack: handleFooterBack,
      primaryLabel: pickUi(UI_STRINGS.session.next, uiLang),
      primaryDisabled: false,
      onPrimary: handleFooterNext,
      typingInProgress: isTypingMidPhrase || Boolean(transition),
      centerStat: centerStatText,
      hideArrowHint: true,
    },
    [
      centerStatText,
      handleFooterBack,
      handleFooterNext,
      isTypingMidPhrase,
      onBackStep,
      transition,
      uiLang,
    ],
  );

  // Keyboard ArrowUp / ArrowDown navigation + Escape to clear selection/translation
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (selectedWordIndicesRef.current.size > 0 || translationCardRef.current !== null) {
          event.preventDefault();
          clearSelectionAndCard();
        }
        return;
      }

      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (sessionPausedRef.current || isModalOrPopoverOpen()) return;
      if (isBlockingUpDownKeyTarget(event.target)) return;

      event.preventDefault();
      navigatePhrase(event.key === "ArrowDown" ? 1 : -1);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelectionAndCard, navigatePhrase]);

  // Document pointerdown outside phrase clears selection & closes card (except inside card itself)
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onDocPointerDown = (event: PointerEvent) => {
      if (selectedWordIndicesRef.current.size === 0 && translationCardRef.current === null) {
        return;
      }
      const target = event.target as Node | null;
      if (target && arCardRef.current?.contains(target)) {
        return;
      }
      if (target && activePhraseRef.current?.contains(target)) {
        return;
      }
      clearSelectionAndCard();
    };

    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [clearSelectionAndCard]);

  // Mouse wheel navigation over the Write stage area (accumulates deltaY, 1 phrase/gesture)
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      if (sessionPausedRef.current || isModalOrPopoverOpen()) return;
      event.preventDefault();
      if (wheelCooldownActiveRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      if (Math.abs(event.deltaY) < 0.5) return;

      const now = Date.now();
      if (
        now - lastWheelAtRef.current > WHEEL_RESET_IDLE_MS ||
        wheelAccumRef.current * event.deltaY < 0
      ) {
        wheelAccumRef.current = 0;
      }
      lastWheelAtRef.current = now;
      wheelAccumRef.current += event.deltaY;

      if (Math.abs(wheelAccumRef.current) >= WHEEL_THRESHOLD_PX) {
        const delta: -1 | 1 = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        wheelCooldownActiveRef.current = true;
        if (wheelCooldownTimerRef.current !== null) {
          clearTimeout(wheelCooldownTimerRef.current);
        }
        wheelCooldownTimerRef.current = setTimeout(() => {
          wheelCooldownTimerRef.current = null;
          wheelCooldownActiveRef.current = false;
        }, WHEEL_COOLDOWN_MS);
        navigatePhrase(delta);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [navigatePhrase]);

  const findWordIndexAtPoint = useCallback(
    (clientX: number, clientY: number, fallbackTarget?: EventTarget | null): number | null => {
      if (
        typeof document !== "undefined" &&
        typeof document.elementFromPoint === "function" &&
        (clientX !== 0 || clientY !== 0)
      ) {
        const hit = document.elementFromPoint(clientX, clientY);
        const wordEl = hit?.closest?.("[data-write-word-idx]");
        if (wordEl && activePhraseRef.current?.contains(wordEl)) {
          const idx = Number(wordEl.getAttribute("data-write-word-idx"));
          if (Number.isFinite(idx)) return idx;
        }
        // Fallback rect check across words in active phrase
        if (activePhraseRef.current) {
          const allWords = activePhraseRef.current.querySelectorAll("[data-write-word-idx]");
          for (const node of allWords) {
            const rect = node.getBoundingClientRect();
            if (
              rect.width > 0 &&
              rect.height > 0 &&
              clientX >= rect.left - 2 &&
              clientX <= rect.right + 2 &&
              clientY >= rect.top - 4 &&
              clientY <= rect.bottom + 4
            ) {
              const idx = Number(node.getAttribute("data-write-word-idx"));
              if (Number.isFinite(idx)) return idx;
            }
          }
        }
      }
      if (fallbackTarget instanceof Element) {
        const wordEl = fallbackTarget.closest("[data-write-word-idx]");
        if (wordEl && activePhraseRef.current?.contains(wordEl)) {
          const idx = Number(wordEl.getAttribute("data-write-word-idx"));
          if (Number.isFinite(idx)) return idx;
        }
      }
      return null;
    },
    [],
  );

  const openArabicTranslation = useCallback(
    (indicesSet: ReadonlySet<number>) => {
      const text = resolveWriteArabicSelection({
        selectedWordIndices: indicesSet,
        words: currentParsedWords,
        sentenceText: currentSentence.text,
        sentenceArabic: currentSentence.arabic ?? null,
        words350,
        myWords: effectiveMyWords,
      });
      if (!text) {
        setTranslationCard(null);
        return;
      }
      setCardLayoutPos({ leftPx: 0, topPx: 0, positioned: false });
      setTranslationCard({
        text,
        phraseIndex: activeIndexRef.current,
      });
    },
    [currentParsedWords, currentSentence.arabic, currentSentence.text, effectiveMyWords, words350],
  );

  const applyRangeSelection = useCallback(
    (base: ReadonlySet<number>, startWordIdx: number, endWordIdx: number) => {
      const next = new Set(base);
      const lo = Math.min(startWordIdx, endWordIdx);
      const hi = Math.max(startWordIdx, endWordIdx);
      for (let i = lo; i <= hi; i += 1) {
        next.add(i);
      }
      setSelectedWordIndices(next);
    },
    [],
  );

  const handleTapOrClickInPhrase = useCallback(
    (wordIdx: number | null, clientX: number, clientY: number) => {
      const now = Date.now();
      const prevTap = lastTapRef.current;

      if (
        wordIdx !== null &&
        prevTap !== null &&
        prevTap.wordIdx === wordIdx &&
        now - prevTap.time <= DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(clientX - prevTap.x, clientY - prevTap.y) <= DOUBLE_TAP_TOLERANCE_PX
      ) {
        clearSingleClickTimer();
        lastTapRef.current = null;
        const alreadySelected = selectedWordIndicesRef.current.has(wordIdx);
        if (alreadySelected) {
          openArabicTranslation(selectedWordIndicesRef.current);
        } else {
          setTranslationCard(null);
          setSelectedWordIndices((prev) => {
            const next = new Set(prev);
            next.add(wordIdx);
            return next;
          });
        }
        return;
      }

      lastTapRef.current = wordIdx !== null ? { time: now, x: clientX, y: clientY, wordIdx } : null;

      if (selectedWordIndicesRef.current.size > 0 || translationCardRef.current !== null) {
        clearSingleClickTimer();
        singleClickTimerRef.current = setTimeout(() => {
          singleClickTimerRef.current = null;
          if (mountedRef.current) {
            clearSelectionAndCard();
          }
        }, DOUBLE_TAP_WINDOW_MS);
      }
    },
    [clearSelectionAndCard, clearSingleClickTimer, openArabicTranslation],
  );

  const handleRootPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (sessionPausedRef.current) return;
      if (e.target instanceof Node && arCardRef.current?.contains(e.target)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;

      const isTouch = e.pointerType === "touch";
      if (isTouch) {
        lastTouchPointerAtRef.current = Date.now();
      }

      const cx = Number.isFinite(e.clientX) ? e.clientX : 0;
      const cy = Number.isFinite(e.clientY) ? e.clientY : 0;

      const inPhrase = Boolean(
        e.target instanceof Node && activePhraseRef.current?.contains(e.target),
      );
      const wordIdx = inPhrase ? findWordIndexAtPoint(cx, cy, e.target) : null;

      clearLongPressTimer();
      const gesture: ActivePointerGesture = {
        mode: isTouch ? "touch" : "mouse",
        pointerId: e.pointerId,
        startX: cx,
        startY: cy,
        inPhrase,
        startWordIdx: wordIdx,
        longPressFired: false,
        movedOver8Px: false,
        isDragging: false,
        baseSelection: new Set(selectedWordIndicesRef.current),
      };
      gestureRef.current = gesture;

      if (isTouch && inPhrase && wordIdx !== null) {
        longPressTimerRef.current = setTimeout(() => {
          longPressTimerRef.current = null;
          if (!mountedRef.current || gestureRef.current !== gesture) return;
          gesture.longPressFired = true;
          clearSingleClickTimer();
          lastTapRef.current = null;
          setTranslationCard(null);
          applyRangeSelection(gesture.baseSelection, wordIdx, wordIdx);
        }, LONG_PRESS_MS);
      }
    },
    [applyRangeSelection, clearLongPressTimer, clearSingleClickTimer, findWordIndexAtPoint],
  );

  const handleRootPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;

      const cx = Number.isFinite(e.clientX) ? e.clientX : 0;
      const cy = Number.isFinite(e.clientY) ? e.clientY : 0;
      const dx = cx - g.startX;
      const dy = cy - g.startY;

      if (g.mode === "touch") {
        if (!g.longPressFired) {
          if (Math.abs(dy) > TOUCH_MOVE_CANCEL_PX || Math.hypot(dx, dy) > TOUCH_MOVE_CANCEL_PX) {
            g.movedOver8Px = true;
            clearLongPressTimer();
          }
          return;
        }
        if (g.startWordIdx !== null) {
          const hoverWord = findWordIndexAtPoint(cx, cy, e.target);
          if (hoverWord !== null) {
            applyRangeSelection(g.baseSelection, g.startWordIdx, hoverWord);
          }
        }
        return;
      }

      if (g.inPhrase && g.startWordIdx !== null && (g.isDragging || Math.hypot(dx, dy) > 4)) {
        g.isDragging = true;
        clearSingleClickTimer();
        lastTapRef.current = null;
        setTranslationCard(null);
        const hoverWord = findWordIndexAtPoint(cx, cy, e.target);
        if (hoverWord !== null) {
          applyRangeSelection(g.baseSelection, g.startWordIdx, hoverWord);
        }
      }
    },
    [applyRangeSelection, clearLongPressTimer, clearSingleClickTimer, findWordIndexAtPoint],
  );

  const handleRootPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      clearLongPressTimer();
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      gestureRef.current = null;

      const cx = Number.isFinite(e.clientX) ? e.clientX : 0;
      const cy = Number.isFinite(e.clientY) ? e.clientY : 0;

      if (g.mode === "touch") {
        if (g.longPressFired) {
          return;
        }
        const dy = g.startY - cy;
        const dx = g.startX - cx;
        if (Math.abs(dy) >= SWIPE_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
          navigatePhrase(dy > 0 ? 1 : -1);
          return;
        }
        if (!g.movedOver8Px && g.inPhrase) {
          handleTapOrClickInPhrase(g.startWordIdx, cx, cy);
        }
        return;
      }

      if (g.isDragging) {
        return;
      }
      if (g.inPhrase) {
        handleTapOrClickInPhrase(g.startWordIdx, cx, cy);
      }
    },
    [clearLongPressTimer, handleTapOrClickInPhrase, navigatePhrase],
  );

  const handleRootPointerCancel = useCallback(() => {
    clearLongPressTimer();
    gestureRef.current = null;
  }, [clearLongPressTimer]);

  // Fallback Touch handlers (when tests dispatch synthetic TouchEvent without PointerEvent)
  const handleRootTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (Date.now() - lastTouchPointerAtRef.current < 80) return;
      if (sessionPausedRef.current) return;
      const t = e.touches[0];
      if (!t) return;
      if (e.target instanceof Node && arCardRef.current?.contains(e.target)) return;

      const inPhrase = Boolean(
        e.target instanceof Node && activePhraseRef.current?.contains(e.target),
      );
      const wordIdx = inPhrase ? findWordIndexAtPoint(t.clientX, t.clientY, e.target) : null;
      const touchState = {
        startX: t.clientX,
        startY: t.clientY,
        startWordIdx: wordIdx,
        inPhrase,
        longPressFired: false,
        movedOver8Px: false,
        baseSelection: new Set(selectedWordIndicesRef.current),
      };
      fallbackTouchRef.current = touchState;

      if (inPhrase && wordIdx !== null) {
        clearLongPressTimer();
        longPressTimerRef.current = setTimeout(() => {
          longPressTimerRef.current = null;
          if (!mountedRef.current || fallbackTouchRef.current !== touchState) return;
          touchState.longPressFired = true;
          clearSingleClickTimer();
          lastTapRef.current = null;
          setTranslationCard(null);
          applyRangeSelection(touchState.baseSelection, wordIdx, wordIdx);
        }, LONG_PRESS_MS);
      }
    },
    [applyRangeSelection, clearLongPressTimer, clearSingleClickTimer, findWordIndexAtPoint],
  );

  const handleRootTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (Date.now() - lastTouchPointerAtRef.current < 80) return;
      const g = fallbackTouchRef.current;
      const t = e.touches[0];
      if (!g || !t) return;

      const dx = t.clientX - g.startX;
      const dy = t.clientY - g.startY;
      if (!g.longPressFired) {
        if (Math.abs(dy) > TOUCH_MOVE_CANCEL_PX || Math.hypot(dx, dy) > TOUCH_MOVE_CANCEL_PX) {
          g.movedOver8Px = true;
          clearLongPressTimer();
        }
        return;
      }
      if (g.startWordIdx !== null) {
        const hoverWord = findWordIndexAtPoint(t.clientX, t.clientY);
        if (hoverWord !== null) {
          applyRangeSelection(g.baseSelection, g.startWordIdx, hoverWord);
        }
      }
    },
    [applyRangeSelection, clearLongPressTimer, findWordIndexAtPoint],
  );

  const handleRootTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (Date.now() - lastTouchPointerAtRef.current < 80) return;
      clearLongPressTimer();
      const g = fallbackTouchRef.current;
      fallbackTouchRef.current = null;
      if (!g) return;
      if (g.longPressFired) return;

      const t = e.changedTouches[0];
      if (!t) return;
      const dy = g.startY - t.clientY;
      const dx = g.startX - t.clientX;
      if (Math.abs(dy) >= SWIPE_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
        navigatePhrase(dy > 0 ? 1 : -1);
        return;
      }
      if (!g.movedOver8Px && g.inPhrase) {
        handleTapOrClickInPhrase(g.startWordIdx, t.clientX, t.clientY);
      }
    },
    [clearLongPressTimer, handleTapOrClickInPhrase, navigatePhrase],
  );

  // Position Arabic translation card centered above selection (clamped & flipped below if tight)
  useLayoutEffect(() => {
    if (!translationCard || !activePhraseRef.current || !arCardRef.current) return;

    const selectedNodes = Array.from(
      activePhraseRef.current.querySelectorAll('[data-write-word-idx][data-selected="true"]'),
    );
    if (selectedNodes.length === 0) return;

    let minLeft = Infinity;
    let maxRight = -Infinity;
    let minTop = Infinity;
    let maxBottom = -Infinity;
    for (const node of selectedNodes) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.left < minLeft) minLeft = r.left;
      if (r.right > maxRight) maxRight = r.right;
      if (r.top < minTop) minTop = r.top;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }

    if (!Number.isFinite(minLeft)) {
      setCardLayoutPos({ leftPx: 0, topPx: 0, positioned: false });
      return;
    }

    const cardRect = arCardRef.current.getBoundingClientRect();
    const cardW = cardRect.width > 0 ? cardRect.width : 240;
    const cardH = cardRect.height > 0 ? cardRect.height : 48;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;

    const rawCenter = (minLeft + maxRight) / 2;
    const minCenter = Math.min(vw / 2, cardW / 2 + 12);
    const maxCenter = Math.max(vw / 2, vw - cardW / 2 - 12);
    const clampedCenter = Math.max(minCenter, Math.min(maxCenter, rawCenter));
    const leftPx = clampedCenter - cardW / 2;

    const aboveTop = minTop - cardH - 10;
    const topPx =
      aboveTop >= 64 ? aboveTop : Math.max(12, Math.min(vh - cardH - 12, maxBottom + 10));

    setCardLayoutPos({ leftPx, topPx, positioned: true });
  }, [translationCard, selectedWordIndices, activeIndex]);

  const isTransitioning = Boolean(transition);
  const typistActive = !sessionPaused && !isTransitioning;
  const typistKey = `write-sentence-${activeIndex}`;
  const initialBufferForActive = phraseBufferMapRef.current.get(activeIndex) ?? "";
  const writeTextClassName =
    "text-[clamp(22px,5vw,30px)] lg:text-[32px] font-extrabold leading-[1.55] lg:leading-[53px] tracking-[-0.01em]";

  return (
    <div
      ref={rootRef}
      data-testid="step5-write-root"
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={handleRootPointerUp}
      onPointerCancel={handleRootPointerCancel}
      onTouchStart={handleRootTouchStart}
      onTouchMove={handleRootTouchMove}
      onTouchEnd={handleRootTouchEnd}
      style={{ touchAction: "none" }}
      className="mx-auto flex h-full min-h-0 w-full flex-col justify-center overflow-hidden lg:px-4 min-[1400px]:px-[58px]"
    >
      <div className="grid min-h-0 w-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] items-center gap-5 lg:grid-cols-[244px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-7">
        <div
          data-testid="write-cover-slot"
          className="flex w-full shrink-0 justify-center lg:w-[244px]"
        >
          <StoryCoverCard story={story} uiLang={uiLang} variant="write" />
        </div>

        <div
          ref={clipRef}
          data-testid="write-phrase-clip"
          className="relative flex min-h-[220px] w-full flex-1 flex-col items-center justify-start overflow-hidden lg:h-[460px] lg:flex-none lg:-mb-[70px]"
        >
          {transition && (
            <div
              key={`outgoing-${transition.id}`}
              aria-hidden="true"
              data-testid="write-outgoing-phrase"
              className={`${
                transition.direction === "backward" ? "dh-write-outgoing-back" : "dh-write-outgoing"
              } dh-write-animating pointer-events-none absolute inset-x-0 top-0 flex h-full w-full items-center justify-center px-2 lg:h-[390px]`}
            >
              <div
                dir="ltr"
                className={`w-full max-w-[850px] select-none whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-center ${writeTextClassName}`}
              >
                <span className="text-[#2fd37a]">
                  {transition.outgoingCompleted
                    ? transition.outgoingText
                    : transition.outgoingText.slice(0, transition.outgoingMatchedLen)}
                </span>
                {!transition.outgoingCompleted && transition.outgoingWrongTail.length > 0 && (
                  <span className="rounded-sm bg-[#ff5d5d]/15 text-[#ff5d5d] underline decoration-[#ff5d5d] decoration-2 underline-offset-4">
                    {transition.outgoingWrongTail}
                  </span>
                )}
                {!transition.outgoingCompleted && (
                  <span className="text-[#5b5255]">
                    {transition.outgoingText.slice(transition.outgoingMatchedLen)}
                  </span>
                )}
              </div>
            </div>
          )}

          <div
            ref={activePhraseRef}
            key={typistKey}
            data-testid="write-active-phrase"
            className={`relative flex h-full w-full items-center justify-center px-2 lg:h-[390px] ${
              isTransitioning
                ? `${
                    transition?.direction === "backward"
                      ? "dh-write-incoming-back"
                      : "dh-write-incoming"
                  } dh-write-animating`
                : ""
            }`.trim()}
          >
            <div className="w-full max-w-[850px]">
              <InlineTextTypist
                targetText={currentSentence.text}
                initialBuffer={initialBufferForActive}
                active={typistActive}
                align="center"
                dir="ltr"
                stableLayout={true}
                selectedWordIndices={selectedWordIndices}
                pendingClassName="text-[#5b5255]"
                textClassName={writeTextClassName}
                ariaLabel="Write sentence"
                resetKey={typistKey}
                metricsBus={metricsBus}
                hideCaretWhenComplete={true}
                manualAdvanceOnEnter={true}
                showTouchHint={false}
                onDirtyChange={setIsTypingMidPhrase}
                onFirstWrongChar={handleFirstWrongChar}
                onComplete={handlePhraseComplete}
                onEnterWhenComplete={handleEnterWhenComplete}
              />
            </div>
          </div>
        </div>
      </div>

      {translationCard && translationCard.phraseIndex === activeIndex && (
        <div
          ref={arCardRef}
          data-testid="write-translation-card"
          dir="rtl"
          className="dh-write-ar-card dh-ar fixed z-40 max-w-[min(90vw,420px)] rounded-[18px] border border-[#262224] bg-[#151315] px-4 py-2.5 text-center text-base font-medium leading-relaxed text-[#f4f1f0] shadow-lg"
          style={
            cardLayoutPos.positioned
              ? {
                  left: `${cardLayoutPos.leftPx}px`,
                  top: `${cardLayoutPos.topPx}px`,
                  fontFamily: "var(--dh-font-ar)",
                }
              : {
                  left: "50%",
                  top: "24%",
                  transform: "translateX(-50%)",
                  fontFamily: "var(--dh-font-ar)",
                }
          }
        >
          {translationCard.text}
        </div>
      )}
    </div>
  );
}
