import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  MyWordRecord,
  OxfordWord,
  StageStepResume,
  StoryPage,
  StoryPart,
  Word350Entry,
} from "@/lib/simple/schemas";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  useSubtitleElapsed,
  useSubtitlePlayer,
  type SubtitlePlayerController,
} from "@/lib/simple/subtitle-player";
import { resolveDisplayArabic } from "@/lib/simple/arabic";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import { tokenizeSentenceWords } from "@/lib/simple/suggested-words";
import { groupSegmentsIntoParagraphs } from "@/lib/simple/paragraph-merge";
import { computeTypingMetrics } from "@/lib/simple/typing-matcher";
import {
  buildWordQuizQuestion,
  createMyWordRecord,
  rateMyWordWithFsrs,
} from "@/lib/simple/word-bank";
import { getGrammarStageNode } from "@/lib/simple/grammar-path";
import { useSimpleStoreActions } from "@/lib/simple/store/useSimpleStore";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { globalActivityTracker } from "@/lib/simple/activity/tracker";
import {
  resolvePracticeFeedback,
  type PracticeFeedbackResolution,
} from "@/lib/simple/practice-feedback";
import { explainWrongAnswer } from "@/lib/simple/explain/registry";
import { formatMmSs } from "@/lib/simple/session-timer";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";
import { FitText, type FitParagraph } from "@/components/simple/stage/FitText";
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { HelperDock } from "@/components/simple/stage/HelperDock";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";
import {
  InlineTextTypist,
  LiveTypistAccuracyPill,
  createTypistMetricsBus,
  type TypistMetricsSnapshot,
} from "@/components/simple/stage/InlineTextTypist";
import { WordDetailDrawer } from "@/components/simple/WordDetailDrawer";
import type { WordDetailSubject } from "@/components/simple/WordPractice";

type Step5Mode = "reading_pages" | "typing_phrases" | "read_along" | "summary";

function mapResumeModeToInternal(m?: StageStepResume["step5Mode"]): Step5Mode {
  if (m === "type") return "typing_phrases";
  if (m === "readAlong") return "read_along";
  return "reading_pages";
}

function mapInternalModeToResume(m: Step5Mode): StageStepResume["step5Mode"] {
  if (m === "typing_phrases") return "type";
  if (m === "read_along" || m === "summary") return "readAlong";
  return "read";
}

interface StageStep5ReadAndTypeProps {
  story: StoryPart;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  myWords: readonly MyWordRecord[];
  pickedWords: string[];
  audioSpeed: 0.75 | 1 | 1.25;
  showArabic: boolean;
  showDraftArabic?: boolean;
  stageMode?: "legacy" | "read";
  stepNumber?: number;
  initialResume?: StageStepResume;
  sessionPaused?: boolean;
  onChangeSpeed: (speed: 0.75 | 1 | 1.25) => void;
  onUpsertWord: (word: MyWordRecord) => Promise<unknown>;
  onRecordMetrics: (metrics: {
    accuracyPct: number;
    wpm: number;
    missedWords: string[];
    missedSentences: string[];
  }) => void;
  onProgressReport?: (
    patch: Partial<StageStepResume> & { itemIndex: number; itemTotal: number },
  ) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

export function StageStep5ReadAndType({
  story,
  words350,
  oxford,
  myWords,
  pickedWords,
  audioSpeed,
  showArabic,
  showDraftArabic = true,
  stageMode = "legacy",
  stepNumber,
  initialResume,
  sessionPaused = false,
  onChangeSpeed,
  onUpsertWord,
  onRecordMetrics,
  onProgressReport,
  onBackStep,
  onCompleteStep,
}: StageStep5ReadAndTypeProps) {
  const effectiveStepNumber = stepNumber ?? (stageMode === "read" ? 6 : 5);
  const isReadOnlyStage = stageMode === "read";
  const pages: StoryPage[] = useMemo(() => {
    if (story.pages.length > 0) return story.pages;
    return [
      {
        pageNumber: 1,
        text: story.sentences.map((s) => s.text).join(" "),
        imageUrl: null,
        phrases: story.sentences.slice(0, 6).map((s) => s.text),
      },
    ];
  }, [story.pages, story.sentences]);

  const initialPageIdx = Math.max(
    0,
    Math.min(Math.max(0, pages.length - 1), initialResume?.step5PageIndex ?? 0),
  );

  const [mode, setMode] = useState<Step5Mode>(() => {
    const mapped = mapResumeModeToInternal(initialResume?.step5Mode);
    return isReadOnlyStage && mapped === "typing_phrases" ? "reading_pages" : mapped;
  });
  const [activePageIndex, setActivePageIndex] = useState(initialPageIdx);
  const [selectedTapWord, setSelectedTapWord] = useState<string | null>(null);
  const [detailSubject, setDetailSubject] = useState<WordDetailSubject | null>(null);
  const [showPagesModal, setShowPagesModal] = useState(false);
  const [pagesModalPage, setPagesModalPage] = useState(0);

  const [typingSource, setTypingSource] = useState<"phrases" | "sentences">(
    initialResume?.typingSource ?? "phrases",
  );
  const [promptIdx, setPromptIdx] = useState(initialResume?.typingPromptIndex ?? 0);
  const [typistResetNonce, setTypistResetNonce] = useState(0);
  const [isTypingMidPhrase, setIsTypingMidPhrase] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showFullStoryModal, setShowFullStoryModal] = useState(false);
  const [storyModalPage, setStoryModalPage] = useState(0);
  const [autoReplay10s, setAutoReplay10s] = useState(true);
  const [lenientPunctuation, setLenientPunctuation] = useState(true);

  const { recordMistake } = useSimpleStoreActions();
  const [activeQuizWord, setActiveQuizWord] = useState<{
    word: string;
    sentence: string;
  } | null>(null);
  const [quizAnswer, setQuizAnswer] = useState<{
    chosenIdx: number;
    isCorrect: boolean;
    userAnswer: string;
    feedback: PracticeFeedbackResolution;
  } | null>(null);

  const [correctChars, setCorrectChars] = useState(0);
  const [totalKeystrokes, setTotalKeystrokes] = useState(0);
  const [typingElapsedMs, setTypingElapsedMs] = useState(0);
  const [missedWords, setMissedWords] = useState<string[]>([]);
  const [missedSentences, setMissedSentences] = useState<string[]>([]);
  const [completedIndices, setCompletedIndices] = useState<number[]>(
    initialResume?.completedTypingIndices ?? [],
  );

  const resumeBufferRef = useRef(initialResume?.typingValue ?? "");
  const metricsBus = useMemo(() => createTypistMetricsBus(), []);
  const stuckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quizzedWordsRef = useRef<Set<string>>(new Set());
  const recordedTypingPromptsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const visitedPagesRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      audioManager.stop();
      if (stuckTimerRef.current) clearTimeout(stuckTimerRef.current);
      globalActivityTracker.setContext({ areaOverride: null });
      flushActivityQueueSync();
    };
  }, []);

  useEffect(() => {
    globalActivityTracker.setContext({
      areaOverride: mode === "typing_phrases" ? "typing" : "reading",
    });
  }, [mode]);

  const activePage = pages[activePageIndex] ?? pages[0]!;

  useEffect(() => {
    if (mode === "reading_pages" && !visitedPagesRef.current.has(activePage.pageNumber)) {
      visitedPagesRef.current.add(activePage.pageNumber);
      logActivity({
        type: "reading_page",
        area: "reading",
        stageId: story.id,
        step: effectiveStepNumber,
        pageNumber: activePage.pageNumber,
      });
    }
  }, [mode, activePage.pageNumber, story.id, effectiveStepNumber]);

  useEffect(() => {
    const nextPage = pages[activePageIndex + 1];
    const resolved = resolveMediaUrl(nextPage?.imageUrl);
    if (!resolved || typeof Image === "undefined") return;
    const img = new Image();
    img.src = resolved;
    if (typeof img.decode === "function") {
      void img.decode().catch(() => {});
    }
  }, [pages, activePageIndex]);

  const typingPrompts = useMemo(() => {
    if (typingSource === "sentences") {
      return story.sentences.map((s) => s.text);
    }
    const pagePhrases = activePage.phrases;
    if (pagePhrases.length >= 6) return pagePhrases.slice(0, 8);
    const merged = pages.flatMap((p) => p.phrases);
    if (merged.length > 0) return merged.slice(0, 8);
    return story.sentences.slice(0, 6).map((s) => s.text);
  }, [typingSource, activePage.phrases, pages, story.sentences]);

  const safePromptIdx = Math.max(0, Math.min(Math.max(0, typingPrompts.length - 1), promptIdx));
  const currentPrompt = typingPrompts[safePromptIdx] ?? typingPrompts[0] ?? "";
  const coverImageUrl = resolveMediaUrl(story.coverUrl) ?? resolveMediaUrl(activePage.imageUrl);

  const newWordsSet = useMemo(() => {
    const s = new Set<string>(pickedWords.map((w) => w.toLowerCase()));
    for (const sent of story.sentences) {
      for (const w of sent.newWords) s.add(w.toLowerCase());
    }
    return s;
  }, [pickedWords, story.sentences]);

  const { accuracyPct, wpm } = useMemo(
    () =>
      computeTypingMetrics({
        correctChars,
        totalKeystrokes,
        elapsedMs: typingElapsedMs,
      }),
    [correctChars, totalKeystrokes, typingElapsedMs],
  );

  useEffect(() => {
    onRecordMetrics({
      accuracyPct,
      wpm,
      missedWords,
      missedSentences,
    });
  }, [accuracyPct, wpm, missedWords, missedSentences, onRecordMetrics]);

  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;

  useEffect(() => {
    const itemIndex = mode === "typing_phrases" ? safePromptIdx + 1 : activePageIndex + 1;
    const itemTotal = mode === "typing_phrases" ? typingPrompts.length : pages.length;
    onProgressReportRef.current?.({
      step5Mode: mapInternalModeToResume(mode),
      step5PageIndex: activePageIndex,
      typingSource,
      typingPromptIndex: safePromptIdx,
      typingValue: resumeBufferRef.current,
      completedTypingIndices: completedIndices,
      itemIndex,
      itemTotal,
    });
  }, [
    mode,
    activePageIndex,
    typingSource,
    safePromptIdx,
    typingPrompts.length,
    pages.length,
    completedIndices,
  ]);

  useEffect(() => {
    if (sessionPaused) {
      audioManager.stop();
    }
  }, [sessionPaused]);

  const scheduleStuckReplay = useCallback(() => {
    if (stuckTimerRef.current) {
      clearTimeout(stuckTimerRef.current);
      stuckTimerRef.current = null;
    }
    if (mode !== "typing_phrases" || !autoReplay10s || activeQuizWord || sessionPaused) return;
    stuckTimerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        audioManager.speakText(currentPrompt, audioSpeed);
      }
    }, 10_000);
  }, [mode, autoReplay10s, activeQuizWord, sessionPaused, currentPrompt, audioSpeed]);

  useEffect(() => {
    scheduleStuckReplay();
    return () => {
      if (stuckTimerRef.current) {
        clearTimeout(stuckTimerRef.current);
        stuckTimerRef.current = null;
      }
    };
  }, [scheduleStuckReplay]);

  useEffect(() => {
    if (mode !== "typing_phrases") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        e.preventDefault();
        audioManager.speakText(currentPrompt, audioSpeed);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, currentPrompt, audioSpeed]);

  const inspectedInfo = useMemo(() => {
    if (!selectedTapWord) return null;
    const clean = selectedTapWord.toLowerCase();
    const w350 = words350.find((w) => w.word.toLowerCase() === clean);
    const ox = oxford.find((o) => o.word.toLowerCase() === clean);
    const mine = myWords.find((m) => m.word.toLowerCase() === clean);
    const arResolved = resolveDisplayArabic(showArabic, clean, w350?.arMeaning ?? mine?.meaningAr, {
      showDraftArabic,
      kind: "word",
    });
    return {
      word: clean,
      pos: w350?.pos ?? ox?.pos ?? mine?.pos ?? "word",
      ar: arResolved,
      example: w350?.exampleEn ?? mine?.examples[0] ?? null,
    };
  }, [selectedTapWord, words350, oxford, myWords, showArabic, showDraftArabic]);

  const quizCandidates = useMemo(
    () =>
      Array.from(
        new Set<string>([
          ...pickedWords.map((w) => w.toLowerCase()),
          ...story.sentences.flatMap((s) => s.newWords.map((w) => w.toLowerCase())),
        ]),
      ),
    [pickedWords, story.sentences],
  );

  const findContextSentenceForWord = useCallback(
    (word: string): string => {
      const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      return (
        story.sentences.find((s) => re.test(s.text))?.text ??
        story.sentences[0]?.text ??
        story.title
      );
    },
    [story.sentences, story.title],
  );

  const openReadWordQuiz = useCallback(
    (preferredWord?: string) => {
      const targetWord =
        preferredWord?.toLowerCase() ??
        quizCandidates.find((w) => !quizzedWordsRef.current.has(w)) ??
        quizCandidates[0];
      if (!targetWord) return;
      audioManager.stop();
      quizzedWordsRef.current.add(targetWord);
      setActiveQuizWord({
        word: targetWord,
        sentence: findContextSentenceForWord(targetWord),
      });
      setQuizAnswer(null);
    },
    [findContextSentenceForWord, quizCandidates],
  );

  const closeOrAdvanceReadQuiz = useCallback(() => {
    const nextCandidate = quizCandidates.find((w) => !quizzedWordsRef.current.has(w));
    if (nextCandidate) {
      quizzedWordsRef.current.add(nextCandidate);
      setActiveQuizWord({
        word: nextCandidate,
        sentence: findContextSentenceForWord(nextCandidate),
      });
      setQuizAnswer(null);
      return;
    }
    setActiveQuizWord(null);
    setQuizAnswer(null);
  }, [findContextSentenceForWord, quizCandidates]);

  const quizQuestion = useMemo(() => {
    if (!activeQuizWord) return null;
    return buildWordQuizQuestion({
      targetWord: activeQuizWord.word,
      sentence: activeQuizWord.sentence,
      words350,
      oxford,
      myWords,
    });
  }, [activeQuizWord, words350, oxford, myWords]);

  const goToNextPromptOrSummary = () => {
    setActiveQuizWord(null);
    setQuizAnswer(null);
    resumeBufferRef.current = "";
    setIsTypingMidPhrase(false);
    setShowHint(false);
    if (safePromptIdx < typingPrompts.length - 1) {
      setPromptIdx(safePromptIdx + 1);
    } else {
      setSelectedTapWord(null);
      setMode("read_along");
    }
  };

  const advanceTypingPrompt = (completedText: string) => {
    setCompletedIndices((prev) => (prev.includes(safePromptIdx) ? prev : [...prev, safePromptIdx]));

    const matchedQuizWord = quizCandidates.find(
      (w) =>
        !quizzedWordsRef.current.has(w) &&
        new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(completedText),
    );

    if (matchedQuizWord && !activeQuizWord) {
      quizzedWordsRef.current.add(matchedQuizWord);
      setActiveQuizWord({ word: matchedQuizWord, sentence: completedText });
      setQuizAnswer(null);
      return;
    }

    goToNextPromptOrSummary();
  };

  const handleTypistFirstWrong = useCallback(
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

      const promptKey = target.trim().toLowerCase();
      if (!recordedTypingPromptsRef.current.has(promptKey)) {
        recordedTypingPromptsRef.current.add(promptKey);
        const shownAnswer = errWord ? `${errWord} (mistyped '${wrongChar}')` : wrongChar;
        void recordMistake({
          kind: "typing",
          prompt: `Type: "${target}"`,
          userAnswer: shownAnswer,
          correctAnswer: target,
          whyWrong: `Check the spelling of "${errWord || target}" letter by letter.`,
          whyRight: "Press Tab to listen again and match every letter.",
          why: `Check the spelling of "${errWord || target}" letter by letter.`,
          tip: "Replay audio with Tab before typing.",
          ruleId: null,
          wordId: null,
          word: errWord || null,
          stageId: story.id,
          sourceLabel: `Stage ${story.partNumber} · Step 5 · Typing`,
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

  const handleTypistComplete = (stats: TypistMetricsSnapshot) => {
    const phraseMetrics = computeTypingMetrics({
      correctChars: stats.correctKeystrokes,
      totalKeystrokes: stats.totalKeystrokes,
      elapsedMs: stats.elapsedMs,
    });
    logActivity({
      type: "typing_phrase",
      area: "typing",
      stageId: story.id,
      step: effectiveStepNumber,
      accuracyPct: phraseMetrics.accuracyPct,
      wpm: phraseMetrics.wpm,
      errors: stats.errorCount,
      sentence: currentPrompt,
      timeMs: stats.elapsedMs,
    });
    setCorrectChars((c) => c + stats.correctKeystrokes);
    setTotalKeystrokes((k) => k + stats.totalKeystrokes);
    setTypingElapsedMs((ms) => ms + stats.elapsedMs);
    resumeBufferRef.current = "";
    advanceTypingPrompt(currentPrompt);
  };

  const persistQuizRating = (
    wordStr: string,
    sentence: string,
    rating: "Good" | "Hard" | "Again",
  ) => {
    const clean = wordStr.toLowerCase();
    const existing = myWords.find((m) => m.word.toLowerCase() === clean);
    if (existing) {
      void onUpsertWord(rateMyWordWithFsrs(existing, rating));
      return;
    }
    const w350 = words350.find((w) => w.word.toLowerCase() === clean);
    const ox = oxford.find((o) => o.word.toLowerCase() === clean);
    const created = createMyWordRecord({
      word: clean,
      pos: w350?.pos ?? ox?.pos ?? "word",
      meaningAr: w350?.arMeaning ?? null,
      examples: [sentence],
      source: {
        stageId: story.id,
        part: story.partNumber,
        stepName: "Word quiz",
        sentenceText: sentence,
      },
    });
    void onUpsertWord(rateMyWordWithFsrs(created, rating));
  };

  const handleQuizChoice = (optIdx: number) => {
    if (!quizQuestion || quizAnswer || !activeQuizWord) return;
    const isCorrect = optIdx === quizQuestion.correctIndex;
    const userAnswer = quizQuestion.options[optIdx] ?? "";
    const correctAnswer = quizQuestion.options[quizQuestion.correctIndex] ?? quizQuestion.word;
    const explainer = isCorrect
      ? null
      : explainWrongAnswer({
          ruleId: null,
          prompt: quizQuestion.prompt,
          userAnswer,
          correctAnswer,
          itemType: "word_quiz",
          context: {
            sentence: activeQuizWord.sentence,
            words350,
            oxford,
            myWords,
          },
        });
    const feedback = resolvePracticeFeedback({
      source: "word_quiz",
      itemId: `step5-${story.id}-${quizQuestion.word}`,
      prompt: quizQuestion.prompt,
      isCorrect,
      userAnswer,
      correctAnswer,
      moduleWhyRight: quizQuestion.explanation,
      moduleWhyWrong: quizQuestion.whyWrong,
      explainer,
      isFirstAttempt: true,
    });

    setQuizAnswer({
      chosenIdx: optIdx,
      isCorrect,
      userAnswer,
      feedback,
    });

    logActivity({
      type: "item_answered",
      area: "vocabulary",
      stageId: story.id,
      step: effectiveStepNumber,
      correct: isCorrect,
      itemType: "word_quiz",
      skill: "words",
      wordId: quizQuestion.wordId,
      word: quizQuestion.word,
      prompt: quizQuestion.prompt,
      sentence: activeQuizWord.sentence,
    });
    logActivity({
      type: "word_practiced",
      area: "vocabulary",
      stageId: story.id,
      step: effectiveStepNumber,
      wordId: quizQuestion.wordId,
      word: quizQuestion.word,
    });

    persistQuizRating(quizQuestion.word, activeQuizWord.sentence, isCorrect ? "Good" : "Again");

    if (!isCorrect) {
      void recordMistake({
        kind: "word",
        prompt: quizQuestion.prompt,
        userAnswer,
        correctAnswer,
        whyWrong: feedback.hasModuleWhyWrong ? (feedback.why ?? feedback.whyWrong) : null,
        whyRight: feedback.tip ?? (feedback.hasModuleWhyRight ? feedback.whyRight : null),
        why: feedback.why ?? (feedback.hasModuleWhyWrong ? feedback.whyWrong : null),
        tip: feedback.tip ?? null,
        patternTag: feedback.patternTag ?? null,
        arWhy: feedback.arWhy ?? null,
        ruleId: null,
        wordId: quizQuestion.wordId,
        word: quizQuestion.word,
        stageId: story.id,
        sourceLabel: `Stage ${story.partNumber} · Step ${effectiveStepNumber} · Quick word quiz (${quizQuestion.word})`,
        itemSnapshot: {
          exerciseType: "word_quiz",
          prompt: quizQuestion.prompt,
          options: quizQuestion.options,
          correctAnswer,
          sentence: activeQuizWord.sentence,
          word: quizQuestion.word,
        },
      });
    }
  };

  const maskedHint = useMemo(() => {
    const words = currentPrompt.split(" ");
    const currentBuf = showHint ? metricsBus.getSnapshot().buffer : "";
    const typedWords = currentBuf.trim() ? currentBuf.trim().split(/\s+/) : [];
    const targetWord = words[Math.max(0, typedWords.length - 1)] ?? words[0] ?? "";
    if (targetWord.length <= 1) return targetWord;
    return `${targetWord[0]} ${"_ ".repeat(Math.min(6, targetWord.length - 1)).trim()}`;
  }, [currentPrompt, showHint, metricsBus]);

  const enterTypingMode = () => {
    audioManager.stop();
    setTypingSource("phrases");
    setPromptIdx(0);
    resumeBufferRef.current = "";
    setTypistResetNonce((n) => n + 1);
    setIsTypingMidPhrase(false);
    setMode("typing_phrases");
  };

  const jumpReadingPage = (nextIdx: number) => {
    audioManager.stop();
    const clamped = Math.max(0, Math.min(pages.length - 1, nextIdx));
    setActivePageIndex(clamped);
    setSelectedTapWord(null);
  };

  useRegisterSessionFooter(
    mode === "reading_pages"
      ? {
          backLabel: "Back",
          backDisabled: activePageIndex <= 0 && !onBackStep,
          onBack: () => {
            audioManager.stop();
            if (activePageIndex > 0) {
              jumpReadingPage(activePageIndex - 1);
            } else {
              onBackStep?.();
            }
          },
          primaryLabel:
            activePageIndex < pages.length - 1
              ? "Next page"
              : isReadOnlyStage
                ? "Read along"
                : "Type phrases",
          onPrimary: () => {
            audioManager.stop();
            if (activePageIndex < pages.length - 1) {
              jumpReadingPage(activePageIndex + 1);
            } else if (isReadOnlyStage) {
              setSelectedTapWord(null);
              setMode("read_along");
            } else {
              enterTypingMode();
            }
          },
          pageIndex: activePageIndex,
          totalPages: pages.length,
          onJumpPage: jumpReadingPage,
          modalOpen: showPagesModal || Boolean(detailSubject) || Boolean(activeQuizWord),
          centerStat: `Page ${activePageIndex + 1} of ${pages.length}`,
        }
      : mode === "typing_phrases"
        ? {
            backLabel: "Back",
            onBack: () => {
              audioManager.stop();
              resumeBufferRef.current = "";
              setIsTypingMidPhrase(false);
              if (safePromptIdx > 0) {
                setPromptIdx(safePromptIdx - 1);
                setTypistResetNonce((n) => n + 1);
              } else {
                setMode("reading_pages");
              }
            },
            primaryLabel: "Skip to Read along",
            onPrimary: () => {
              audioManager.stop();
              setSelectedTapWord(null);
              setMode("read_along");
            },
            typingInProgress: isTypingMidPhrase,
            modalOpen: showFullStoryModal || showSettingsDrawer || Boolean(activeQuizWord),
            centerStat: `${safePromptIdx + 1} of ${typingPrompts.length}`,
          }
        : mode === "read_along"
          ? {
              backLabel: "Back",
              onBack: () => {
                audioManager.stop();
                setMode(isReadOnlyStage ? "reading_pages" : "typing_phrases");
              },
              primaryLabel: isReadOnlyStage ? "Finish reading" : "Finish reading & typing",
              onPrimary: () => {
                audioManager.stop();
                setMode("summary");
              },
              modalOpen: Boolean(activeQuizWord) || Boolean(detailSubject),
              centerStat: "Read along",
            }
          : {
              backLabel: "Back",
              onBack: () => setMode("read_along"),
              primaryLabel: "Next: Grammar",
              onPrimary: () => {
                audioManager.stop();
                onCompleteStep();
              },
              centerStat: isReadOnlyStage
                ? `${pages.length} pages read`
                : `${accuracyPct}% accuracy`,
            },
    [
      mode,
      activePageIndex,
      pages.length,
      safePromptIdx,
      typingPrompts.length,
      isTypingMidPhrase,
      isReadOnlyStage,
      showPagesModal,
      showFullStoryModal,
      showSettingsDrawer,
      activeQuizWord,
      detailSubject,
      accuracyPct,
      onBackStep,
      onCompleteStep,
    ],
  );

  /* ---------------- VIEW: 5A READING PAGES ---------------- */
  if (mode === "reading_pages") {
    const imgUrl = resolveMediaUrl(activePage.imageUrl);
    const tokens = tokenizeSentenceWords(activePage.text);
    const readParagraphs: FitParagraph[] = [
      {
        id: `read-page-${activePage.pageNumber}`,
        text: activePage.text,
        render: () => (
          <p className="font-bold text-[#f4f1f0]">
            {tokens.map((tok, i) =>
              !tok.isWord ? (
                <span key={i}>{tok.raw}</span>
              ) : (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setSelectedTapWord(tok.clean);
                    audioManager.speakText(tok.clean);
                  }}
                  className={`inline rounded-md px-0.5 transition-colors hover:bg-[#2fd37a]/15 ${
                    selectedTapWord === tok.clean
                      ? "bg-[#2fd37a]/15 text-[#2fd37a] underline decoration-[#2fd37a] decoration-2 underline-offset-4"
                      : ""
                  }`}
                >
                  {tok.raw}
                </button>
              ),
            )}
          </p>
        ),
      },
    ];

    const pagesPerModal = 6;
    const totalPageModals = Math.max(1, Math.ceil(pages.length / pagesPerModal));
    const safePagesModalPage = Math.min(totalPageModals - 1, Math.max(0, pagesModalPage));
    const visibleModalPages = pages.slice(
      safePagesModalPage * pagesPerModal,
      (safePagesModalPage + 1) * pagesPerModal,
    );

    const readingMain = (
      <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full border border-[#2b2728] bg-[#1b1819] px-3.5 py-1.5 text-xs font-semibold text-[#a8a2a3]">
            Reading · Page {activePageIndex + 1} of {pages.length}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => audioManager.speakText(activePage.text, audioSpeed)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-3.5 text-xs"
            >
              <Volume2 className="size-3.5" aria-hidden="true" />
              <span>Listen</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPagesModalPage(Math.floor(activePageIndex / pagesPerModal));
                setShowPagesModal(true);
              }}
              className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-3.5 text-xs"
            >
              <BookOpen className="size-3.5" aria-hidden="true" />
              <span>Pages</span>
            </button>
            {isReadOnlyStage && quizCandidates.length > 0 && (
              <button
                type="button"
                onClick={() => openReadWordQuiz(selectedTapWord ?? undefined)}
                className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-3.5 text-xs"
              >
                <span>Quick word quiz</span>
              </button>
            )}
            {!isReadOnlyStage && (
              <button
                type="button"
                onClick={enterTypingMode}
                className="dh-simple-btn dh-simple-btn-primary min-h-[44px] px-4 text-xs"
              >
                Type phrases ({Math.min(8, Math.max(6, activePage.phrases.length))})
              </button>
            )}
          </div>
        </div>

        <div
          data-testid="reading-page-text-surface"
          className="flex min-h-0 flex-1 flex-col overflow-hidden py-2"
        >
          <FitText
            minFontPx={24}
            maxFontPx={56}
            maxWidthCh={false}
            paragraphs={readParagraphs}
            textKey={`5a-${story.id}-${activePageIndex}`}
            lockSize={Boolean(selectedTapWord)}
          />
        </div>

        <TapWordBottomBar
          inspectedInfo={inspectedInfo}
          isSaved={
            inspectedInfo
              ? myWords.some((m) => m.word.toLowerCase() === inspectedInfo.word.toLowerCase())
              : false
          }
          onListen={(w) => audioManager.speakText(w, audioSpeed)}
          onOpenDetail={() => {
            if (!inspectedInfo) return;
            audioManager.stop();
            setDetailSubject({
              word: inspectedInfo.word,
              pos: inspectedInfo.pos,
              meaningAr: inspectedInfo.ar?.text ?? null,
              examples: inspectedInfo.example ? [inspectedInfo.example] : [activePage.text],
              source: {
                stageId: story.id,
                part: story.partNumber,
                stepName: "Reading",
                sentenceText: activePage.text,
              },
            });
          }}
          onAddToMyWords={() => {
            if (!inspectedInfo) return;
            const rec = createMyWordRecord({
              word: inspectedInfo.word,
              pos: inspectedInfo.pos,
              meaningAr: inspectedInfo.ar?.text ?? null,
              examples: inspectedInfo.example ? [inspectedInfo.example] : [activePage.text],
              source: {
                stageId: story.id,
                part: story.partNumber,
                stepName: "Reading",
                sentenceText: activePage.text,
              },
            });
            logActivity({
              type: "word_added",
              area: "vocabulary",
              stageId: story.id,
              step: effectiveStepNumber,
              wordId: rec.id,
              word: rec.word,
            });
            void onUpsertWord(rec);
          }}
          {...(isReadOnlyStage ? { onOpenQuiz: (w: string) => openReadWordQuiz(w) } : {})}
          emptyPrompt="Tap any word to hear it and see its meaning below."
        />
      </div>
    );

    const readingSide = imgUrl ? (
      <div className="aspect-[4/3] w-full overflow-hidden rounded-[22px] border border-[#2b2728] bg-[#1b1819] lg:aspect-auto lg:h-[clamp(260px,46vh,420px)]">
        <img
          src={imgUrl}
          alt={`Illustration for page ${activePage.pageNumber}`}
          width={640}
          height={480}
          loading="lazy"
          decoding="async"
          className="dh-img-fade h-full w-full object-cover"
        />
      </div>
    ) : (
      <div className="dh-simple-card flex flex-col justify-center space-y-2 p-6 text-sm text-[#a8a2a3]">
        <p className="text-base font-bold text-[#f4f1f0]">
          {story.title} · Page {activePage.pageNumber}
        </p>
        <p>
          {isReadOnlyStage
            ? "Read carefully, tap unfamiliar words, then listen and read along."
            : "Read carefully, tap unfamiliar words, then practice typing phrases."}
        </p>
      </div>
    );

    return (
      <>
        <StageColumns layout="aside" main={readingMain} side={readingSide} />

        {showPagesModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pages"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setShowPagesModal(false)}
          >
            <div
              className="dh-simple-card flex w-full max-w-2xl flex-col gap-4 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#f4f1f0]">Pages ({pages.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowPagesModal(false)}
                  aria-label="Close pages dialog"
                  className="rounded-lg p-1.5 text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {visibleModalPages.map((p) => {
                  const realIdx = pages.findIndex((x) => x.pageNumber === p.pageNumber);
                  const active = realIdx === activePageIndex;
                  return (
                    <button
                      key={p.pageNumber}
                      type="button"
                      onClick={() => {
                        jumpReadingPage(realIdx);
                        setShowPagesModal(false);
                      }}
                      className={`flex items-start gap-3 rounded-[14px] border p-3.5 text-left transition-colors ${
                        active
                          ? "border-[#2fd37a] bg-[#2fd37a]/10 text-[#f4f1f0]"
                          : "border-[#2b2728] bg-[#0f0d0e] text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
                      }`}
                    >
                      <span className="dh-simple-tabular shrink-0 rounded-md bg-[#231f21] px-2 py-0.5 text-xs font-bold text-[#2fd37a]">
                        P{p.pageNumber}
                      </span>
                      <span className="line-clamp-2 text-xs leading-relaxed">{p.text}</span>
                    </button>
                  );
                })}
              </div>

              {totalPageModals > 1 && (
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    disabled={safePagesModalPage <= 0}
                    onClick={() => setPagesModalPage((p) => Math.max(0, p - 1))}
                    className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <span className="text-xs text-[#a8a2a3]">
                    {safePagesModalPage + 1} / {totalPageModals}
                  </span>
                  <button
                    type="button"
                    disabled={safePagesModalPage >= totalPageModals - 1}
                    onClick={() => setPagesModalPage((p) => Math.min(totalPageModals - 1, p + 1))}
                    className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
                  >
                    <span>Next</span>
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <WordDetailDrawer
          subject={detailSubject}
          onClose={() => setDetailSubject(null)}
          words350={words350}
          oxford={oxford}
        />

        {isReadOnlyStage && activeQuizWord && quizQuestion && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick word quiz"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => {
              setActiveQuizWord(null);
              setQuizAnswer(null);
            }}
          >
            <div
              className="dh-simple-card dh-fade-up w-full max-w-2xl space-y-4 border-[#2fd37a]/50 p-6 text-left"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
                  Quick word quiz · {quizQuestion.word}
                </span>
                <button
                  type="button"
                  aria-label="Close word quiz"
                  onClick={() => {
                    setActiveQuizWord(null);
                    setQuizAnswer(null);
                  }}
                  className="text-xs text-[#a8a2a3] hover:text-[#f4f1f0]"
                >
                  Skip
                </button>
              </div>
              <p className="text-lg font-bold text-[#f4f1f0]">{quizQuestion.prompt}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {quizQuestion.options.map((opt, idx) => {
                  const isCorrectOpt = idx === quizQuestion.correctIndex;
                  const isPicked = quizAnswer?.chosenIdx === idx;
                  const highlightGreen = Boolean(quizAnswer) && isCorrectOpt;
                  const highlightRed = Boolean(quizAnswer) && isPicked && !isCorrectOpt;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(quizAnswer)}
                      onClick={() => handleQuizChoice(idx)}
                      className={`dh-option-row flex items-center justify-between rounded-[14px] border text-left font-bold transition-colors ${
                        highlightGreen
                          ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                          : highlightRed
                            ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                            : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0] hover:bg-[#231f21]"
                      }`}
                    >
                      <span>
                        {idx + 1}. {opt}
                      </span>
                      {highlightGreen && <Check className="size-4" aria-hidden="true" />}
                      {highlightRed && <X className="size-4" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>

              <PracticeFeedbackPanel
                status={quizAnswer ? (quizAnswer.isCorrect ? "correct" : "wrong") : "idle"}
                userAnswer={quizAnswer?.userAnswer ?? null}
                correctAnswer={quizQuestion.options[quizQuestion.correctIndex] ?? quizQuestion.word}
                whyRight={quizAnswer?.feedback.whyRight ?? null}
                whyWrong={quizAnswer?.feedback.whyWrong ?? null}
                why={quizAnswer?.feedback.why ?? null}
                tip={quizAnswer?.feedback.tip ?? null}
                patternTag={quizAnswer?.feedback.patternTag ?? null}
                arWhy={quizAnswer?.feedback.arWhy ?? null}
                {...(quizAnswer?.feedback.arWhySource
                  ? { arWhySource: quizAnswer.feedback.arWhySource }
                  : {})}
                showArabic={showArabic}
                showDraftArabic={showDraftArabic}
                reviewLink={
                  quizQuestion.wordId
                    ? {
                        to: "/words/my/$wordId",
                        params: { wordId: quizQuestion.wordId },
                        label: "Review the rule",
                      }
                    : {
                        to: "/grammar/rule/$id",
                        params: {
                          id: String(getGrammarStageNode(story.grammarStageId).primaryRuleId),
                        },
                        label: "Review the rule",
                      }
                }
                nextLabel="Next"
                onNext={quizAnswer ? closeOrAdvanceReadQuiz : null}
                showNextButton={Boolean(quizAnswer)}
                idlePrompt="Choose an option to check immediately."
              />
            </div>
          </div>
        )}
      </>
    );
  }

  /* ---------------- VIEW: 5C READ ALONG ---------------- */
  if (mode === "read_along") {
    return (
      <>
        <Step5ReadAlongView
          story={story}
          audioSpeed={audioSpeed}
          sessionPaused={sessionPaused}
          coverImageUrl={coverImageUrl}
          missedSentences={missedSentences}
          newWordsSet={newWordsSet}
          selectedTapWord={selectedTapWord}
          onSelectTapWord={setSelectedTapWord}
          inspectedInfo={inspectedInfo}
          myWords={myWords}
          onOpenDetail={(subject) => {
            audioManager.stop();
            setDetailSubject(subject);
          }}
          onUpsertWord={onUpsertWord}
          stepNumber={effectiveStepNumber}
          {...(isReadOnlyStage && quizCandidates.length > 0
            ? { onOpenQuiz: (word?: string) => openReadWordQuiz(word) }
            : {})}
        />
        <WordDetailDrawer
          subject={detailSubject}
          onClose={() => setDetailSubject(null)}
          words350={words350}
          oxford={oxford}
        />

        {isReadOnlyStage && activeQuizWord && quizQuestion && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick word quiz"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => {
              setActiveQuizWord(null);
              setQuizAnswer(null);
            }}
          >
            <div
              className="dh-simple-card dh-fade-up w-full max-w-2xl space-y-4 border-[#2fd37a]/50 p-6 text-left"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
                  Quick word quiz · {quizQuestion.word}
                </span>
                <button
                  type="button"
                  aria-label="Close word quiz"
                  onClick={() => {
                    setActiveQuizWord(null);
                    setQuizAnswer(null);
                  }}
                  className="text-xs text-[#a8a2a3] hover:text-[#f4f1f0]"
                >
                  Skip
                </button>
              </div>
              <p className="text-lg font-bold text-[#f4f1f0]">{quizQuestion.prompt}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {quizQuestion.options.map((opt, idx) => {
                  const isCorrectOpt = idx === quizQuestion.correctIndex;
                  const isPicked = quizAnswer?.chosenIdx === idx;
                  const highlightGreen = Boolean(quizAnswer) && isCorrectOpt;
                  const highlightRed = Boolean(quizAnswer) && isPicked && !isCorrectOpt;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(quizAnswer)}
                      onClick={() => handleQuizChoice(idx)}
                      className={`dh-option-row flex items-center justify-between rounded-[14px] border text-left font-bold transition-colors ${
                        highlightGreen
                          ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                          : highlightRed
                            ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                            : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0] hover:bg-[#231f21]"
                      }`}
                    >
                      <span>
                        {idx + 1}. {opt}
                      </span>
                      {highlightGreen && <Check className="size-4" aria-hidden="true" />}
                      {highlightRed && <X className="size-4" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>

              <PracticeFeedbackPanel
                status={quizAnswer ? (quizAnswer.isCorrect ? "correct" : "wrong") : "idle"}
                userAnswer={quizAnswer?.userAnswer ?? null}
                correctAnswer={quizQuestion.options[quizQuestion.correctIndex] ?? quizQuestion.word}
                whyRight={quizAnswer?.feedback.whyRight ?? null}
                whyWrong={quizAnswer?.feedback.whyWrong ?? null}
                why={quizAnswer?.feedback.why ?? null}
                tip={quizAnswer?.feedback.tip ?? null}
                patternTag={quizAnswer?.feedback.patternTag ?? null}
                arWhy={quizAnswer?.feedback.arWhy ?? null}
                {...(quizAnswer?.feedback.arWhySource
                  ? { arWhySource: quizAnswer.feedback.arWhySource }
                  : {})}
                showArabic={showArabic}
                showDraftArabic={showDraftArabic}
                reviewLink={
                  quizQuestion.wordId
                    ? {
                        to: "/words/my/$wordId",
                        params: { wordId: quizQuestion.wordId },
                        label: "Review the rule",
                      }
                    : {
                        to: "/grammar/rule/$id",
                        params: {
                          id: String(getGrammarStageNode(story.grammarStageId).primaryRuleId),
                        },
                        label: "Review the rule",
                      }
                }
                nextLabel="Next"
                onNext={quizAnswer ? closeOrAdvanceReadQuiz : null}
                showNextButton={Boolean(quizAnswer)}
                idlePrompt="Choose an option to check immediately."
              />
            </div>
          </div>
        )}
      </>
    );
  }

  /* ---------------- VIEW: 5D SUMMARY ---------------- */
  if (mode === "summary") {
    return (
      <div className="dh-fade-up mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col justify-center gap-5 pb-[6vh]">
        <div className="shrink-0">
          <p className="text-xs font-semibold text-[#2fd37a]">
            {isReadOnlyStage ? "Reading block done" : "Reading & typing block done"}
          </p>
          <h2 className="mt-1 text-3xl font-extrabold text-[#f4f1f0] sm:text-4xl">
            Nice work, {story.title}
          </h2>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="dh-simple-card p-4 sm:p-5">
            <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a] sm:text-4xl">
              {accuracyPct}%
            </p>
            <p className="mt-1 text-xs text-[#a8a2a3]">typing accuracy</p>
          </div>
          <div className="dh-simple-card p-4 sm:p-5">
            <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a] sm:text-4xl">
              {wpm}
            </p>
            <p className="mt-1 text-xs text-[#a8a2a3]">words per minute</p>
          </div>
          <div className="dh-simple-card p-4 sm:p-5">
            <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a] sm:text-4xl">
              {completedIndices.length}/{typingPrompts.length}
            </p>
            <p className="mt-1 text-xs text-[#a8a2a3]">phrases completed</p>
          </div>
          <div className="dh-simple-card p-4 sm:p-5">
            <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a] sm:text-4xl">
              {formatMmSs(typingElapsedMs / 1000)}
            </p>
            <p className="mt-1 text-xs text-[#a8a2a3]">active time</p>
          </div>
        </div>

        <div className="grid shrink-0 items-start gap-4 md:grid-cols-2">
          <div className="dh-simple-card space-y-2 p-5">
            <h3 className="text-base font-bold text-[#f4f1f0]">Words to review</h3>
            {missedWords.length === 0 ? (
              <p className="text-sm text-[#a8a2a3]">Clean accuracy — zero missed words.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {missedWords.map((w) => (
                  <span
                    key={w}
                    className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-3 py-1 text-xs font-semibold text-[#f4f1f0]"
                  >
                    {w}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dh-simple-card space-y-2 p-5">
            <h3 className="text-base font-bold text-[#f4f1f0]">Sentence to retry</h3>
            <p className="text-sm text-[#a8a2a3]">
              {missedSentences[0] ?? "No missed sentences in this block."}
            </p>
          </div>
        </div>

        {!isReadOnlyStage && missedSentences.length > 0 && (
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setPromptIdx(0);
                resumeBufferRef.current = "";
                setTypistResetNonce((n) => n + 1);
                setIsTypingMidPhrase(false);
                setMode("typing_phrases");
              }}
              className="dh-simple-btn dh-simple-btn-surface"
            >
              Retry missed
            </button>
          </div>
        )}
      </div>
    );
  }

  /* ---------------- VIEW: 5B TYPING PHRASES / SENTENCES + WORD QUIZ ---------------- */
  const sentencesPerModal = 8;
  const totalStoryModals = Math.max(1, Math.ceil(story.sentences.length / sentencesPerModal));
  const safeStoryModalPage = Math.min(totalStoryModals - 1, Math.max(0, storyModalPage));
  const visibleStorySentences = story.sentences.slice(
    safeStoryModalPage * sentencesPerModal,
    (safeStoryModalPage + 1) * sentencesPerModal,
  );

  return (
    <>
      <div className="mx-auto flex h-full min-h-0 w-full flex-col gap-3 overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-[#2b2728] bg-[#1b1819] px-3.5 py-1.5 text-xs font-semibold text-[#a8a2a3]">
              Phrase {safePromptIdx + 1} of {typingPrompts.length} from this page
            </span>
            <button
              type="button"
              onClick={() => {
                setTypingSource((s) => (s === "phrases" ? "sentences" : "phrases"));
                setPromptIdx(0);
                resumeBufferRef.current = "";
                setTypistResetNonce((n) => n + 1);
                setIsTypingMidPhrase(false);
              }}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              Mode: {typingSource === "phrases" ? "Key phrases" : "Full sentences"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => audioManager.speakText(currentPrompt, audioSpeed)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
              aria-label="Replay audio (Tab)"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Replay</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("reading_pages")}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              Show page
            </button>
            <button
              type="button"
              onClick={() => {
                setStoryModalPage(0);
                setShowFullStoryModal(true);
              }}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              Full story
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsDrawer((v) => !v)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        <div
          className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-5 pb-[6vh] text-center ${
            showSettingsDrawer ? "lg:pr-[368px]" : ""
          }`}
        >
          {activeQuizWord && quizQuestion ? (
            <div className="dh-simple-card dh-fade-up w-full max-w-2xl space-y-4 border-[#2fd37a]/50 p-6 text-left">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
                  Quick word quiz · {quizQuestion.word}
                </span>
                <button
                  type="button"
                  onClick={goToNextPromptOrSummary}
                  className="text-xs text-[#a8a2a3] hover:text-[#f4f1f0]"
                >
                  Skip
                </button>
              </div>
              <p className="text-lg font-bold text-[#f4f1f0]">{quizQuestion.prompt}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {quizQuestion.options.map((opt, idx) => {
                  const isCorrectOpt = idx === quizQuestion.correctIndex;
                  const isPicked = quizAnswer?.chosenIdx === idx;
                  const highlightGreen = Boolean(quizAnswer) && isCorrectOpt;
                  const highlightRed = Boolean(quizAnswer) && isPicked && !isCorrectOpt;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(quizAnswer)}
                      onClick={() => handleQuizChoice(idx)}
                      className={`dh-option-row flex items-center justify-between rounded-[14px] border text-left font-bold transition-colors ${
                        highlightGreen
                          ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                          : highlightRed
                            ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                            : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0] hover:bg-[#231f21]"
                      }`}
                    >
                      <span>
                        {idx + 1}. {opt}
                      </span>
                      {highlightGreen && <Check className="size-4" aria-hidden="true" />}
                      {highlightRed && <X className="size-4" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>

              <PracticeFeedbackPanel
                status={quizAnswer ? (quizAnswer.isCorrect ? "correct" : "wrong") : "idle"}
                userAnswer={quizAnswer?.userAnswer ?? null}
                correctAnswer={quizQuestion.options[quizQuestion.correctIndex] ?? quizQuestion.word}
                whyRight={quizAnswer?.feedback.whyRight ?? null}
                whyWrong={quizAnswer?.feedback.whyWrong ?? null}
                why={quizAnswer?.feedback.why ?? null}
                tip={quizAnswer?.feedback.tip ?? null}
                patternTag={quizAnswer?.feedback.patternTag ?? null}
                arWhy={quizAnswer?.feedback.arWhy ?? null}
                {...(quizAnswer?.feedback.arWhySource
                  ? { arWhySource: quizAnswer.feedback.arWhySource }
                  : {})}
                showArabic={showArabic}
                showDraftArabic={showDraftArabic}
                reviewLink={
                  quizQuestion.wordId
                    ? {
                        to: "/words/my/$wordId",
                        params: { wordId: quizQuestion.wordId },
                        label: "Review the rule",
                      }
                    : {
                        to: "/grammar/rule/$id",
                        params: {
                          id: String(getGrammarStageNode(story.grammarStageId).primaryRuleId),
                        },
                        label: "Review the rule",
                      }
                }
                nextLabel="Next"
                onNext={quizAnswer ? goToNextPromptOrSummary : null}
                showNextButton={Boolean(quizAnswer)}
                idlePrompt="Choose an option to check immediately."
              />
            </div>
          ) : (
            <div className="flex w-full flex-col items-center gap-3">
              <InlineTextTypist
                targetText={currentPrompt}
                initialBuffer={resumeBufferRef.current}
                lenientPunctuation={lenientPunctuation}
                active={mode === "typing_phrases" && !sessionPaused}
                modalOpen={Boolean(activeQuizWord) || showFullStoryModal}
                autoAdvanceDelayMs={500}
                align="center"
                ariaLabel="Type directly on the sentence"
                textClassName="text-[clamp(30px,4.2vw,72px)] font-extrabold leading-[1.2] tracking-tight"
                resetKey={`${typingSource}-${safePromptIdx}-${typistResetNonce}`}
                metricsBus={metricsBus}
                onDirtyChange={setIsTypingMidPhrase}
                onFirstWrongChar={handleTypistFirstWrong}
                onActivity={scheduleStuckReplay}
                onComplete={handleTypistComplete}
              />
            </div>
          )}

          <HelperDock
            title="Listening settings"
            stepKey="step-5b"
            open={showSettingsDrawer}
            onOpenChange={setShowSettingsDrawer}
          >
            <div className="space-y-3 text-left">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#a8a2a3]">Speed</p>
                <div className="flex gap-2">
                  {([0.75, 1, 1.25] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-active={audioSpeed === r}
                      onClick={() => onChangeSpeed(r)}
                      className="dh-simple-pill min-h-[36px] px-3 text-xs"
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#a8a2a3]">
                  Auto replay when stuck
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    data-active={!autoReplay10s}
                    onClick={() => setAutoReplay10s(false)}
                    className="dh-simple-pill min-h-[36px] px-3 text-xs"
                  >
                    Off
                  </button>
                  <button
                    type="button"
                    data-active={autoReplay10s}
                    onClick={() => setAutoReplay10s(true)}
                    className="dh-simple-pill min-h-[36px] px-3 text-xs"
                  >
                    10 s
                  </button>
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#a8a2a3]">Case and punctuation</p>
                <button
                  type="button"
                  data-active={lenientPunctuation}
                  onClick={() => setLenientPunctuation((v) => !v)}
                  className="dh-simple-pill min-h-[36px] px-4 text-xs"
                >
                  {lenientPunctuation ? "Lenient" : "Strict"}
                </button>
              </div>
            </div>
          </HelperDock>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs"
            >
              <HelpCircle className="size-3.5" aria-hidden="true" />
              <span>{showHint ? `Hint: ${maskedHint}` : "Hint"}</span>
            </button>
            <span className="text-xs text-[#a8a2a3]">
              Start typing on the text · Tab replays audio · Backspace fixes mistakes.
            </span>
          </div>

          <LiveTypistAccuracyPill
            bus={metricsBus}
            baseCorrectChars={correctChars}
            baseTotalKeystrokes={totalKeystrokes}
            baseElapsedMs={typingElapsedMs}
            labelPrefix={`${safePromptIdx + 1} of ${typingPrompts.length}`}
          />
        </div>
      </div>

      {showFullStoryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full story sentences"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowFullStoryModal(false)}
        >
          <div
            className="dh-simple-card flex w-full max-w-2xl flex-col gap-4 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#f4f1f0]">Full story</h3>
              <button
                type="button"
                onClick={() => setShowFullStoryModal(false)}
                aria-label="Close full story"
                className="rounded-lg p-1.5 text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-2">
              {visibleStorySentences.map((s) => {
                const idx = story.sentences.findIndex((x) => x.text === s.text);
                const done = completedIndices.includes(idx);
                const active = typingSource === "sentences" && idx === safePromptIdx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setTypingSource("sentences");
                      setPromptIdx(idx);
                      resumeBufferRef.current = "";
                      setTypistResetNonce((n) => n + 1);
                      setIsTypingMidPhrase(false);
                      setShowFullStoryModal(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-[12px] border px-3.5 py-2.5 text-left text-sm transition-colors ${
                      active
                        ? "border-[#2fd37a] bg-[#2fd37a]/10 text-[#f4f1f0]"
                        : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0] hover:bg-[#231f21]"
                    }`}
                  >
                    <span
                      className={`size-2.5 shrink-0 rounded-full ${
                        done ? "bg-[#2fd37a]" : "bg-[#5d5658]"
                      }`}
                    />
                    <span>{s.text}</span>
                  </button>
                );
              })}
            </div>

            {totalStoryModals > 1 && (
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  disabled={safeStoryModalPage <= 0}
                  onClick={() => setStoryModalPage((p) => Math.max(0, p - 1))}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span>Prev</span>
                </button>
                <span className="text-xs text-[#a8a2a3]">
                  {safeStoryModalPage + 1} / {totalStoryModals}
                </span>
                <button
                  type="button"
                  disabled={safeStoryModalPage >= totalStoryModals - 1}
                  onClick={() => setStoryModalPage((p) => Math.min(totalStoryModals - 1, p + 1))}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
                >
                  <span>Next</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

interface InspectedTapWordInfo {
  word: string;
  pos: string;
  ar: { text: string; source: "verified" | "draft" } | null;
  example: string | null;
}

function TapWordBottomBar({
  inspectedInfo,
  isSaved,
  onListen,
  onOpenDetail,
  onAddToMyWords,
  onOpenQuiz,
  emptyPrompt,
}: {
  inspectedInfo: InspectedTapWordInfo | null;
  isSaved: boolean;
  onListen: (word: string) => void;
  onOpenDetail: () => void;
  onAddToMyWords: () => void;
  onOpenQuiz?: (word: string) => void;
  emptyPrompt: string;
}) {
  return (
    <div
      data-testid="tap-word-bottom-bar"
      className="dh-simple-card flex h-[64px] shrink-0 items-center justify-between gap-3 overflow-hidden px-4"
    >
      {inspectedInfo ? (
        <>
          <div className="flex min-w-0 items-center gap-3 overflow-hidden">
            <span className="truncate text-sm font-bold text-[#2fd37a]">{inspectedInfo.word}</span>
            <span className="shrink-0 text-xs text-[#a8a2a3]">{inspectedInfo.pos}</span>
            {inspectedInfo.ar && (
              <ArabicText
                text={inspectedInfo.ar.text}
                source={inspectedInfo.ar.source}
                fontSizePx={18}
                muted={true}
              />
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onListen(inspectedInfo.word)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
            >
              <Volume2 className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
              <span>Listen</span>
            </button>
            <button
              type="button"
              onClick={onOpenDetail}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
            >
              <BookOpen className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
              <span>Details</span>
            </button>
            {onOpenQuiz && (
              <button
                type="button"
                onClick={() => onOpenQuiz(inspectedInfo.word)}
                className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
              >
                <span>Quiz</span>
              </button>
            )}
            <button
              type="button"
              onClick={onAddToMyWords}
              className={`dh-simple-btn min-h-[40px] px-3 text-xs ${
                isSaved
                  ? "border border-[#2fd37a]/40 bg-[#2fd37a]/15 text-[#2fd37a]"
                  : "dh-simple-btn-primary"
              }`}
            >
              {isSaved ? (
                <>
                  <Check className="size-3.5" aria-hidden="true" />
                  <span>Saved in My Words</span>
                </>
              ) : (
                <span>Add to My Words</span>
              )}
            </button>
          </div>
        </>
      ) : (
        <p className="truncate text-xs text-[#a8a2a3]">{emptyPrompt}</p>
      )}
    </div>
  );
}

interface Step5ReadAlongViewProps {
  story: StoryPart;
  audioSpeed: 0.75 | 1 | 1.25;
  sessionPaused: boolean;
  coverImageUrl: string | null;
  missedSentences: readonly string[];
  newWordsSet: ReadonlySet<string>;
  selectedTapWord: string | null;
  onSelectTapWord: (word: string) => void;
  inspectedInfo: InspectedTapWordInfo | null;
  myWords: readonly MyWordRecord[];
  onOpenDetail: (subject: WordDetailSubject) => void;
  onUpsertWord: (word: MyWordRecord) => Promise<unknown>;
  stepNumber: number;
  onOpenQuiz?: (word?: string) => void;
}

function ReadAlongElapsedBadge({ controller }: { controller: SubtitlePlayerController }) {
  const { elapsedMs, totalDurationSec } = useSubtitleElapsed(controller);
  return (
    <span className="dh-simple-tabular rounded-full border border-[#2b2728] bg-[#1b1819] px-3 py-1.5 text-xs font-semibold text-[#a8a2a3]">
      {formatMmSs(elapsedMs / 1000)} / {formatMmSs(totalDurationSec)}
    </span>
  );
}

function Step5ReadAlongView({
  story,
  audioSpeed,
  sessionPaused,
  coverImageUrl,
  missedSentences,
  newWordsSet,
  selectedTapWord,
  onSelectTapWord,
  inspectedInfo,
  myWords,
  onOpenDetail,
  onUpsertWord,
  stepNumber,
  onOpenQuiz,
}: Step5ReadAlongViewProps) {
  const player = useSubtitlePlayer({
    sentences: story.sentences,
    audioUrl: story.audioUrl,
    explicitDurationSec: story.durationSec ?? null,
    rate: audioSpeed,
    paused: sessionPaused,
    trackElapsed: false,
    onAudioUnavailable: () => toast.info("Audio unavailable"),
  });

  const isPlaying = player.status === "playing";
  const { activeIndex: playerActiveIndex, playSingleSentence: playPlayerSentence } = player;
  const paragraphGroups = useMemo(
    () => groupSegmentsIntoParagraphs(story.sentences.map((s, sIdx) => ({ sentence: s, sIdx }))),
    [story.sentences],
  );

  const readAlongParagraphs: FitParagraph[] = useMemo(
    () =>
      paragraphGroups.map((group, pIdx) => ({
        id: `read-along-${story.id}-${pIdx}`,
        text: group.map((item) => item.sentence.text).join(" "),
        render: () => (
          <p className="font-bold text-[#f4f1f0]">
            {group.map(({ sentence: s, sIdx }) => {
              const missed = missedSentences.includes(s.text);
              const isActive = isPlaying && sIdx === playerActiveIndex;
              const tokens = tokenizeSentenceWords(s.text);
              return (
                <span
                  key={sIdx}
                  className={`mr-1.5 inline rounded-lg px-0.5 py-0.5 ${
                    isActive
                      ? "dh-subtitle-active text-[#f4f1f0]"
                      : missed
                        ? "underline decoration-[#ff5d5d] decoration-2 underline-offset-4"
                        : ""
                  }`}
                >
                  {tokens.map((tok, tIdx) => {
                    if (!tok.isWord) {
                      return <span key={tIdx}>{tok.raw}</span>;
                    }
                    const isNewWord = newWordsSet.has(tok.clean);
                    return (
                      <button
                        key={tIdx}
                        type="button"
                        onClick={() => {
                          onSelectTapWord(tok.clean);
                          playPlayerSentence(sIdx);
                        }}
                        className={`inline rounded px-0.5 transition-colors hover:bg-[#231f21] ${
                          selectedTapWord === tok.clean
                            ? "bg-[#2fd37a]/20 text-[#2fd37a] underline decoration-[#2fd37a] decoration-2 underline-offset-4"
                            : isNewWord
                              ? "underline decoration-[#2fd37a]/70 decoration-2 underline-offset-4"
                              : ""
                        }`}
                      >
                        {tok.raw}
                      </button>
                    );
                  })}
                </span>
              );
            })}
          </p>
        ),
      })),
    [
      paragraphGroups,
      story.id,
      missedSentences,
      newWordsSet,
      selectedTapWord,
      isPlaying,
      playerActiveIndex,
      playPlayerSentence,
      onSelectTapWord,
    ],
  );

  const isSelectedSaved = inspectedInfo
    ? myWords.some((m) => m.word.toLowerCase() === inspectedInfo.word.toLowerCase())
    : false;

  const matchedSentenceForTap = inspectedInfo
    ? story.sentences.find((s) =>
        new RegExp(`\\b${inspectedInfo.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(
          s.text,
        ),
      )?.text
    : undefined;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {coverImageUrl && (
            <img
              src={coverImageUrl}
              alt={story.title}
              width={40}
              height={40}
              loading="lazy"
              decoding="async"
              className="size-10 shrink-0 rounded-[10px] border border-[#2b2728] object-cover"
            />
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-[#2b2728] bg-[#1b1819] px-3 py-1 text-xs font-semibold text-[#2fd37a]">
              Step C · Read along
            </span>
            <span className="truncate text-sm font-bold text-[#f4f1f0]">
              {story.title} · {story.level} Part {story.partNumber}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ReadAlongElapsedBadge controller={player.controller} />
          {onOpenQuiz && (
            <button
              type="button"
              onClick={() => onOpenQuiz(selectedTapWord ?? undefined)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-4 text-xs"
            >
              <span>Quick word quiz</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => player.togglePlayPause()}
            aria-pressed={isPlaying}
            className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-4 text-xs"
          >
            {isPlaying ? (
              <Pause className="size-3.5" aria-hidden="true" />
            ) : (
              <Play className="size-3.5" aria-hidden="true" />
            )}
            <span>{isPlaying ? "Pause" : "Play all"}</span>
          </button>
        </div>
      </div>

      {player.warning && (
        <p
          role="status"
          className="shrink-0 rounded-xl border border-[#ffb454]/40 bg-[#ffb454]/10 px-3 py-1.5 text-xs text-[#ffb454]"
        >
          {player.warning}
        </p>
      )}

      <div
        data-testid="read-along-text-surface"
        className="flex min-h-0 flex-1 flex-col overflow-hidden py-2"
      >
        <FitText
          minFontPx={24}
          maxFontPx={56}
          maxWidthCh={false}
          centerVertically={false}
          leadingClassName="leading-[1.68]"
          paragraphs={readAlongParagraphs}
          textKey={`5c-${story.id}-${missedSentences.length}`}
          lockSize={Boolean(selectedTapWord)}
        />
      </div>

      <TapWordBottomBar
        inspectedInfo={inspectedInfo}
        isSaved={isSelectedSaved}
        onListen={(w) => audioManager.speakText(w, audioSpeed)}
        onOpenDetail={() => {
          if (!inspectedInfo) return;
          const contextSentence = matchedSentenceForTap ?? story.sentences[0]?.text ?? story.title;
          onOpenDetail({
            word: inspectedInfo.word,
            pos: inspectedInfo.pos,
            meaningAr: inspectedInfo.ar?.text ?? null,
            examples: inspectedInfo.example ? [inspectedInfo.example] : [contextSentence],
            source: {
              stageId: story.id,
              part: story.partNumber,
              stepName: "Read along",
              sentenceText: contextSentence,
            },
          });
        }}
        onAddToMyWords={() => {
          if (!inspectedInfo) return;
          const contextSentence = matchedSentenceForTap ?? story.sentences[0]?.text ?? story.title;
          const rec = createMyWordRecord({
            word: inspectedInfo.word,
            pos: inspectedInfo.pos,
            meaningAr: inspectedInfo.ar?.text ?? null,
            examples: inspectedInfo.example ? [inspectedInfo.example] : [contextSentence],
            source: {
              stageId: story.id,
              part: story.partNumber,
              stepName: "Read along",
              sentenceText: contextSentence,
            },
          });
          logActivity({
            type: "word_added",
            area: "vocabulary",
            stageId: story.id,
            step: stepNumber,
            wordId: rec.id,
            word: rec.word,
          });
          void onUpsertWord(rec);
        }}
        {...(onOpenQuiz ? { onOpenQuiz: (w: string) => onOpenQuiz(w) } : {})}
        emptyPrompt="Tap any word to hear the sentence and see its meaning below. Green underline marks new words."
      />
    </div>
  );
}
