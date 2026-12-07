import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import {
  GRAMMAR_RULE_1_PARTS_OF_SPEECH,
  type GrammarRuleLessonDefinition,
} from "@/content/simple/grammar/rule-01-parts-of-speech";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";
import type {
  GrammarRuleLessonPage,
  GrammarRuleLessonProgress,
  GrammarRuleLessonStage,
} from "@/lib/simple/schemas";
import { formatMmSs } from "@/lib/simple/session-timer";
import { flushSimpleStoreNow } from "@/lib/simple/store/local";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import {
  SessionWorkspaceProvider,
  useRegisterSessionFooter,
  type SessionFooterState,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";

const STAGE_ORDER: readonly GrammarRuleLessonStage[] = [
  "discover",
  "categories",
  "practice",
  "quick_check",
];

function resolveFirstUnfinishedStage(
  progress: Pick<GrammarRuleLessonProgress, "completedStages">,
): GrammarRuleLessonStage {
  const done = new Set(progress.completedStages);
  for (const st of STAGE_ORDER) {
    if (!done.has(st)) return st;
  }
  return "discover";
}

function createEmptyRuleProgress(ruleId: number): GrammarRuleLessonProgress {
  return {
    ruleId,
    currentPage: "overview",
    completedStages: [],
    practiceCompletedIndices: [],
    quickCheckScore: null,
    quickCheckPassed: false,
    ruleCompleted: false,
    elapsedSec: 0,
  };
}

function resolveInitialPage(saved: GrammarRuleLessonProgress | undefined): GrammarRuleLessonPage {
  if (!saved) return "overview";
  if (saved.ruleCompleted) return "overview";
  if (saved.currentPage === "overview" && saved.completedStages.length === 0) {
    return "overview";
  }
  return resolveFirstUnfinishedStage(saved);
}

function getProgressFraction(page: GrammarRuleLessonPage): number {
  switch (page) {
    case "overview":
      return 1 / 16;
    case "discover":
      return 0.2;
    case "categories":
      return 0.4;
    case "practice":
      return 0.6;
    case "quick_check":
      return 0.8;
    case "complete":
      return 1;
  }
}

export interface GrammarRule1LessonProps {
  variant?: "standalone" | "embedded";
  lesson?: GrammarRuleLessonDefinition;
  sessionPaused?: boolean;
  resetNonce?: number;
  getSessionElapsedSec?: () => number;
  onBackStep?: () => void;
  onCompleteStep?: (accuracyPct?: number) => void;
  onProgressReport?: (itemIndex: number, itemTotal: number) => void;
  onExit?: () => void;
  onNextRule?: () => void;
}

interface StandaloneChromeProps {
  page: GrammarRuleLessonPage;
  headerTitle: string;
  lang: UiLang;
  paused: boolean;
  elapsedSec: number;
}

interface GrammarRule1CoreProps {
  variant: "standalone" | "embedded";
  lesson: GrammarRuleLessonDefinition;
  paused: boolean;
  resetNonce?: number | undefined;
  displayedElapsedSec: number;
  getDisplayedElapsedSec?: () => number;
  getPersistedElapsedSec: () => number;
  onChromeChange?: (chrome: { page: GrammarRuleLessonPage; headerTitle: string }) => void;
  onRegisterExit?: (fn: () => void) => void;
  onBackStep?: (() => void) | undefined;
  onCompleteStep?: ((accuracyPct?: number) => void) | undefined;
  onProgressReport?: ((itemIndex: number, itemTotal: number) => void) | undefined;
  onExit?: (() => void) | undefined;
  onNextRule?: (() => void) | undefined;
}

function GrammarRule1Core({
  variant,
  lesson,
  paused,
  resetNonce,
  displayedElapsedSec,
  getDisplayedElapsedSec,
  getPersistedElapsedSec,
  onChromeChange,
  onRegisterExit,
  onBackStep,
  onCompleteStep,
  onProgressReport,
  onExit,
  onNextRule,
}: GrammarRule1CoreProps) {
  const isEmbedded = variant === "embedded";
  const { settings, grammar, updateGrammar } = useSimpleStore();
  const lang: UiLang = settings.uiLang;
  const savedRecord = grammar.ruleLessons?.[String(lesson.ruleId)];

  const [initialState] = useState(() => {
    const base = savedRecord ?? createEmptyRuleProgress(lesson.ruleId);
    const startPage = resolveInitialPage(savedRecord);
    const practiceTotal = lesson.practice.items.length;
    const validPracticeDone = Array.from(
      new Set(base.practiceCompletedIndices.filter((i) => i >= 0 && i < practiceTotal)),
    );
    let firstPendingPracticeIdx = 0;
    for (let i = 0; i < practiceTotal; i += 1) {
      if (!validPracticeDone.includes(i)) {
        firstPendingPracticeIdx = i;
        break;
      }
    }
    return {
      base,
      startPage,
      validPracticeDone,
      firstPendingPracticeIdx,
    };
  });

  const [page, setPage] = useState<GrammarRuleLessonPage>(initialState.startPage);
  const [completedStages, setCompletedStages] = useState<GrammarRuleLessonStage[]>(
    initialState.base.completedStages,
  );
  const [practiceCompletedIndices, setPracticeCompletedIndices] = useState<number[]>(
    initialState.validPracticeDone,
  );
  const [practiceIdx, setPracticeIdx] = useState<number>(initialState.firstPendingPracticeIdx);
  const [selectedWordIndices, setSelectedWordIndices] = useState<Set<number>>(() => new Set());
  const [practiceCheckStatus, setPracticeCheckStatus] = useState<"idle" | "correct" | "wrong">(
    "idle",
  );
  const [practiceWrongReasonWord, setPracticeWrongReasonWord] = useState<string | null>(null);
  const [practiceHadWrongSelection, setPracticeHadWrongSelection] = useState(false);

  const [qcIdx, setQcIdx] = useState<number>(0);
  const [qcSelectedOption, setQcSelectedOption] = useState<string | null>(null);
  const [qcStatus, setQcStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [qcAnswersCorrect, setQcAnswersCorrect] = useState<Record<number, boolean>>({});
  const [qcSummaryScore, setQcSummaryScore] = useState<number | null>(null);

  const [quickCheckPassed, setQuickCheckPassed] = useState<boolean>(
    initialState.base.quickCheckPassed,
  );
  const [quickCheckScore, setQuickCheckScore] = useState<number | null>(
    initialState.base.quickCheckScore,
  );
  const [ruleCompleted, setRuleCompleted] = useState<boolean>(initialState.base.ruleCompleted);
  const [completeElapsedSnapshot, setCompleteElapsedSnapshot] = useState<number | null>(null);

  const hydratedFromStoreRef = useRef(false);
  const hasInteractedRef = useRef(false);
  const initialElapsedRef = useRef(initialState.base.elapsedSec);
  const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

  useIsomorphicLayoutEffect(() => {
    if (hydratedFromStoreRef.current || hasInteractedRef.current) return;
    if (!savedRecord) return;
    hydratedFromStoreRef.current = true;
    const practiceTotal = lesson.practice.items.length;
    const validPracticeDone = Array.from(
      new Set(savedRecord.practiceCompletedIndices.filter((i) => i >= 0 && i < practiceTotal)),
    );
    let firstPendingPracticeIdx = 0;
    for (let i = 0; i < practiceTotal; i += 1) {
      if (!validPracticeDone.includes(i)) {
        firstPendingPracticeIdx = i;
        break;
      }
    }
    initialElapsedRef.current = savedRecord.elapsedSec;
    setPage(resolveInitialPage(savedRecord));
    setCompletedStages(savedRecord.completedStages);
    setPracticeCompletedIndices(validPracticeDone);
    setPracticeIdx(firstPendingPracticeIdx);
    setQuickCheckPassed(savedRecord.quickCheckPassed);
    setQuickCheckScore(savedRecord.quickCheckScore);
    setRuleCompleted(savedRecord.ruleCompleted);
  }, [savedRecord, lesson.practice.items.length]);

  const persistRef = useRef({
    page,
    completedStages,
    practiceCompletedIndices,
    quickCheckScore,
    quickCheckPassed,
    ruleCompleted,
  });
  persistRef.current = {
    page,
    completedStages,
    practiceCompletedIndices,
    quickCheckScore,
    quickCheckPassed,
    ruleCompleted,
  };

  const grammarRuleLessonsRef = useRef(grammar.ruleLessons);
  grammarRuleLessonsRef.current = grammar.ruleLessons;

  const getPersistedElapsedSecRef = useRef(getPersistedElapsedSec);
  getPersistedElapsedSecRef.current = getPersistedElapsedSec;

  const getDisplayedElapsedSecRef = useRef(() =>
    getDisplayedElapsedSec ? getDisplayedElapsedSec() : displayedElapsedSec,
  );
  getDisplayedElapsedSecRef.current = () =>
    getDisplayedElapsedSec ? getDisplayedElapsedSec() : displayedElapsedSec;

  const saveRuleProgress = useCallback(
    (overrides?: Partial<GrammarRuleLessonProgress>, immediateFlush = false) => {
      const cur = persistRef.current;
      const nextPracticeDone = overrides?.practiceCompletedIndices ?? cur.practiceCompletedIndices;
      const nextQcPassed = overrides?.quickCheckPassed ?? cur.quickCheckPassed;
      const allPracticeDone = nextPracticeDone.length >= lesson.practice.items.length;
      const nextRuleCompleted =
        overrides?.ruleCompleted ?? (cur.ruleCompleted || (allPracticeDone && nextQcPassed));

      const nextRecord: GrammarRuleLessonProgress = {
        ruleId: lesson.ruleId,
        currentPage: overrides?.currentPage ?? cur.page,
        completedStages: overrides?.completedStages ?? cur.completedStages,
        practiceCompletedIndices: nextPracticeDone,
        quickCheckScore:
          overrides?.quickCheckScore !== undefined
            ? overrides.quickCheckScore
            : cur.quickCheckScore,
        quickCheckPassed: nextQcPassed,
        ruleCompleted: nextRuleCompleted,
        elapsedSec: overrides?.elapsedSec ?? getPersistedElapsedSecRef.current(),
        updatedAt: new Date().toISOString(),
      };

      void updateGrammar({
        ruleLessons: {
          ...(grammarRuleLessonsRef.current ?? {}),
          [String(lesson.ruleId)]: nextRecord,
        },
      });
      if (immediateFlush) {
        flushSimpleStoreNow();
      }
    },
    [lesson.practice.items.length, lesson.ruleId, updateGrammar],
  );

  // Flush saved progress on unmount
  useEffect(() => {
    return () => {
      if (
        hasInteractedRef.current ||
        getPersistedElapsedSecRef.current() > initialElapsedRef.current
      ) {
        saveRuleProgress(undefined, true);
      } else {
        flushSimpleStoreNow();
      }
    };
  }, [saveRuleProgress]);

  const markStageCompleted = useCallback(
    (stage: GrammarRuleLessonStage, currentList: readonly GrammarRuleLessonStage[]) => {
      return currentList.includes(stage) ? [...currentList] : [...currentList, stage];
    },
    [],
  );

  const goToPage = useCallback(
    (nextPage: GrammarRuleLessonPage, overrides?: Partial<GrammarRuleLessonProgress>) => {
      hasInteractedRef.current = true;
      if (nextPage === "complete") {
        setCompleteElapsedSnapshot(
          isEmbedded ? getDisplayedElapsedSecRef.current() : getPersistedElapsedSecRef.current(),
        );
      } else {
        setCompleteElapsedSnapshot(null);
      }
      setPage(nextPage);
      saveRuleProgress({ currentPage: nextPage, ...overrides }, true);
    },
    [isEmbedded, saveRuleProgress],
  );

  const handleExit = useCallback(() => {
    if (
      hasInteractedRef.current ||
      getPersistedElapsedSecRef.current() > initialElapsedRef.current
    ) {
      saveRuleProgress(undefined, true);
    } else {
      flushSimpleStoreNow();
    }
    onExit?.();
  }, [onExit, saveRuleProgress]);

  useEffect(() => {
    onRegisterExit?.(handleExit);
  }, [onRegisterExit, handleExit]);

  const initialResetNonceRef = useRef(resetNonce);
  useEffect(() => {
    if (resetNonce === undefined || resetNonce === initialResetNonceRef.current) return;
    initialResetNonceRef.current = resetNonce;

    const cur = persistRef.current;
    const preservedCompleted =
      cur.ruleCompleted ||
      Boolean(grammarRuleLessonsRef.current?.[String(lesson.ruleId)]?.ruleCompleted);
    const nextQcScore = preservedCompleted ? cur.quickCheckScore : null;
    const nextQcPassed = preservedCompleted;

    hasInteractedRef.current = false;
    setCompleteElapsedSnapshot(null);
    setPage("overview");
    setCompletedStages([]);
    setPracticeCompletedIndices([]);
    setPracticeIdx(0);
    setSelectedWordIndices(new Set());
    setPracticeCheckStatus("idle");
    setPracticeWrongReasonWord(null);
    setPracticeHadWrongSelection(false);
    setQcIdx(0);
    setQcSelectedOption(null);
    setQcStatus("idle");
    setQcAnswersCorrect({});
    setQcSummaryScore(null);
    setQuickCheckScore(nextQcScore);
    setQuickCheckPassed(nextQcPassed);
    setRuleCompleted(preservedCompleted);

    saveRuleProgress(
      {
        currentPage: "overview",
        completedStages: [],
        practiceCompletedIndices: [],
        quickCheckScore: nextQcScore,
        quickCheckPassed: nextQcPassed,
        ruleCompleted: preservedCompleted,
      },
      true,
    );
  }, [resetNonce, lesson.ruleId, saveRuleProgress]);

  /* ---------------- Practice Handlers ---------------- */
  const currentPracticeItem = lesson.practice.items[practiceIdx] ?? lesson.practice.items[0]!;

  const togglePracticeWord = (wordIdx: number) => {
    if (paused || practiceCheckStatus === "correct") return;
    hasInteractedRef.current = true;
    if (practiceCheckStatus === "wrong") {
      setPracticeCheckStatus("idle");
      setPracticeWrongReasonWord(null);
      setPracticeHadWrongSelection(false);
    }
    setSelectedWordIndices((prev) => {
      const next = new Set(prev);
      if (next.has(wordIdx)) {
        next.delete(wordIdx);
      } else {
        next.add(wordIdx);
      }
      return next;
    });
  };

  const handlePracticeCheck = () => {
    hasInteractedRef.current = true;
    const nounSet = new Set(currentPracticeItem.nounIndices);
    const selectedArr = Array.from(selectedWordIndices).sort((a, b) => a - b);

    const wrongIndices = selectedArr.filter((i) => !nounSet.has(i));
    const exactMatch =
      wrongIndices.length === 0 && selectedArr.length === currentPracticeItem.nounIndices.length;

    if (exactMatch) {
      setPracticeCheckStatus("correct");
      setPracticeWrongReasonWord(null);
      setPracticeHadWrongSelection(false);

      const nextPracticeDone = practiceCompletedIndices.includes(practiceIdx)
        ? practiceCompletedIndices
        : [...practiceCompletedIndices, practiceIdx];
      setPracticeCompletedIndices(nextPracticeDone);

      const allItemsDone = nextPracticeDone.length >= lesson.practice.items.length;
      const nextCompletedStages = allItemsDone
        ? markStageCompleted("practice", completedStages)
        : completedStages;
      if (allItemsDone) {
        setCompletedStages(nextCompletedStages);
      }

      saveRuleProgress(
        {
          practiceCompletedIndices: nextPracticeDone,
          completedStages: nextCompletedStages,
        },
        true,
      );
      return;
    }

    setPracticeCheckStatus("wrong");
    if (wrongIndices.length > 0) {
      const firstWrongToken = currentPracticeItem.tokens[wrongIndices[0]!];
      setPracticeWrongReasonWord(firstWrongToken?.clean ?? null);
      setPracticeHadWrongSelection(true);
    } else {
      setPracticeWrongReasonWord(null);
      setPracticeHadWrongSelection(false);
    }
  };

  const handlePracticeTryAgain = () => {
    hasInteractedRef.current = true;
    const nounSet = new Set(currentPracticeItem.nounIndices);
    setSelectedWordIndices((prev) => {
      const kept = new Set<number>();
      prev.forEach((idx) => {
        if (nounSet.has(idx)) kept.add(idx);
      });
      return kept;
    });
    setPracticeCheckStatus("idle");
    setPracticeWrongReasonWord(null);
    setPracticeHadWrongSelection(false);
  };

  const handlePracticeNext = () => {
    hasInteractedRef.current = true;
    if (practiceIdx < lesson.practice.items.length - 1) {
      setPracticeIdx((i) => i + 1);
      setSelectedWordIndices(new Set());
      setPracticeCheckStatus("idle");
      setPracticeWrongReasonWord(null);
      setPracticeHadWrongSelection(false);
    } else {
      const allItemsDone = practiceCompletedIndices.length >= lesson.practice.items.length;
      const nextStages = allItemsDone
        ? markStageCompleted("practice", completedStages)
        : completedStages;
      if (allItemsDone) {
        setCompletedStages(nextStages);
      }
      setQcIdx(0);
      setQcSelectedOption(null);
      setQcStatus("idle");
      setQcAnswersCorrect({});
      setQcSummaryScore(null);
      goToPage("quick_check", { completedStages: nextStages });
    }
  };

  /* ---------------- Quick Check Handlers ---------------- */
  const currentQcQuestion = lesson.quickCheck.questions[qcIdx] ?? lesson.quickCheck.questions[0]!;

  const handleQcCheck = () => {
    if (!qcSelectedOption || paused) return;
    hasInteractedRef.current = true;
    const isCorrect =
      qcSelectedOption.trim().toLowerCase() ===
      currentQcQuestion.correctAnswer.trim().toLowerCase();
    setQcStatus(isCorrect ? "correct" : "wrong");
    setQcAnswersCorrect((prev) => ({
      ...prev,
      [qcIdx]: isCorrect,
    }));
  };

  const handleQcNext = () => {
    hasInteractedRef.current = true;
    if (qcIdx < lesson.quickCheck.questions.length - 1) {
      setQcIdx((i) => i + 1);
      setQcSelectedOption(null);
      setQcStatus("idle");
      return;
    }

    const score = lesson.quickCheck.questions.reduce(
      (sum, _, idx) => sum + (qcAnswersCorrect[idx] ? 1 : 0),
      0,
    );
    const passed = score >= lesson.quickCheckPassCount;
    setQuickCheckScore(score);
    setQuickCheckPassed(passed);

    if (passed) {
      const allPracticeDone = practiceCompletedIndices.length >= lesson.practice.items.length;
      const nextStages = markStageCompleted("quick_check", completedStages);
      setCompletedStages(nextStages);

      if (allPracticeDone) {
        setRuleCompleted(true);
        goToPage("complete", {
          completedStages: nextStages,
          practiceCompletedIndices,
          quickCheckScore: score,
          quickCheckPassed: true,
          ruleCompleted: true,
        });
      } else {
        setRuleCompleted(false);
        const firstPending = lesson.practice.items.findIndex(
          (_, idx) => !practiceCompletedIndices.includes(idx),
        );
        setPracticeIdx(firstPending >= 0 ? firstPending : 0);
        setSelectedWordIndices(new Set());
        setPracticeCheckStatus("idle");
        setPracticeWrongReasonWord(null);
        setPracticeHadWrongSelection(false);
        goToPage("practice", {
          completedStages: nextStages,
          practiceCompletedIndices,
          quickCheckScore: score,
          quickCheckPassed: true,
          ruleCompleted: false,
        });
      }
    } else {
      setQcSummaryScore(score);
      saveRuleProgress(
        {
          quickCheckScore: score,
          quickCheckPassed: false,
        },
        true,
      );
    }
  };

  const handleQcRetryAll = () => {
    hasInteractedRef.current = true;
    setQcIdx(0);
    setQcSelectedOption(null);
    setQcStatus("idle");
    setQcAnswersCorrect({});
    setQcSummaryScore(null);
  };

  /* ---------------- Chrome & Progress Sync ---------------- */
  const activeStageMeta = useMemo(() => {
    if (page === "discover") return lesson.stages[0]!;
    if (page === "categories") return lesson.stages[1]!;
    if (page === "practice") return lesson.stages[2]!;
    if (page === "quick_check") return lesson.stages[3]!;
    return null;
  }, [lesson.stages, page]);

  const headerTitle = activeStageMeta
    ? pickUi(activeStageMeta.headerLabel, lang)
    : pickUi(lesson.title, lang);

  useEffect(() => {
    onChromeChange?.({ page, headerTitle });
  }, [onChromeChange, page, headerTitle]);

  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;
  useEffect(() => {
    const pageOrder: GrammarRuleLessonPage[] = [
      "overview",
      "discover",
      "categories",
      "practice",
      "quick_check",
      "complete",
    ];
    const idx = Math.max(0, pageOrder.indexOf(page));
    onProgressReportRef.current?.(idx + 1, pageOrder.length);
  }, [page]);

  /* ---------------- Footer Synchronization ---------------- */
  const footerActionsRef = useRef({
    onOverviewBack: () => {},
    onStartFromOverview: () => {},
    onDiscoverBack: () => {},
    onDiscoverNext: () => {},
    onCategoriesBack: () => {},
    onCategoriesNext: () => {},
    onPracticeBack: () => {},
    onPracticePrimary: () => {},
    onQcBack: () => {},
    onQcPrimary: () => {},
    onQcRetryAll: () => {},
    onCompleteBack: () => {},
    onCompletePrimary: () => {},
  });

  footerActionsRef.current = {
    onOverviewBack: () => {
      if (isEmbedded) {
        onBackStep?.();
      } else {
        handleExit();
      }
    },
    onStartFromOverview: () => {
      hasInteractedRef.current = true;
      const targetStage = ruleCompleted
        ? "discover"
        : resolveFirstUnfinishedStage({ completedStages });
      if (targetStage === "practice") {
        setSelectedWordIndices(new Set());
        setPracticeCheckStatus("idle");
        setPracticeWrongReasonWord(null);
        setPracticeHadWrongSelection(false);
      } else if (targetStage === "quick_check") {
        setQcIdx(0);
        setQcSelectedOption(null);
        setQcStatus("idle");
        setQcAnswersCorrect({});
        setQcSummaryScore(null);
      }
      goToPage(targetStage);
    },
    onDiscoverBack: () => goToPage("overview"),
    onDiscoverNext: () => {
      const nextStages = markStageCompleted("discover", completedStages);
      setCompletedStages(nextStages);
      goToPage("categories", { completedStages: nextStages });
    },
    onCategoriesBack: () => goToPage("discover"),
    onCategoriesNext: () => {
      const nextStages = markStageCompleted("categories", completedStages);
      setCompletedStages(nextStages);
      setSelectedWordIndices(new Set());
      setPracticeCheckStatus("idle");
      setPracticeWrongReasonWord(null);
      setPracticeHadWrongSelection(false);
      goToPage("practice", { completedStages: nextStages });
    },
    onPracticeBack: () => {
      hasInteractedRef.current = true;
      if (practiceIdx > 0) {
        setPracticeIdx((i) => i - 1);
        setSelectedWordIndices(new Set());
        setPracticeCheckStatus("idle");
        setPracticeWrongReasonWord(null);
        setPracticeHadWrongSelection(false);
      } else {
        goToPage("categories");
      }
    },
    onPracticePrimary: () => {
      if (practiceCheckStatus === "correct") {
        handlePracticeNext();
      } else if (practiceCheckStatus === "wrong") {
        handlePracticeTryAgain();
      } else {
        handlePracticeCheck();
      }
    },
    onQcBack: () => {
      hasInteractedRef.current = true;
      if (qcIdx > 0) {
        setQcIdx((i) => i - 1);
        setQcSelectedOption(null);
        setQcStatus("idle");
      } else {
        goToPage("practice");
      }
    },
    onQcPrimary: () => {
      if (qcStatus === "idle") {
        handleQcCheck();
      } else {
        handleQcNext();
      }
    },
    onQcRetryAll: () => {
      hasInteractedRef.current = true;
      handleQcRetryAll();
    },
    onCompleteBack: () => goToPage("overview"),
    onCompletePrimary: () => {
      if (isEmbedded) {
        const pct =
          quickCheckScore !== null
            ? Math.round((quickCheckScore / lesson.quickCheck.questions.length) * 100)
            : 100;
        onCompleteStep?.(pct);
      } else {
        onNextRule?.();
      }
    },
  };

  const hasPracticeSelection = selectedWordIndices.size > 0;
  const hasQcSummary = qcSummaryScore !== null;
  const hasQcSelection = qcSelectedOption !== null;

  const resolvedBackLabel = isEmbedded
    ? pickUi(UI_STRINGS.session.back, lang)
    : lesson.controls.back;

  const footerPayload: SessionFooterState = useMemo(() => {
    if (page === "overview") {
      return {
        backLabel: resolvedBackLabel,
        backDisabled: isEmbedded ? paused || !onBackStep : false,
        onBack: () => footerActionsRef.current.onOverviewBack(),
        primaryLabel: pickUi(lesson.controls.start, lang),
        primaryDisabled: paused,
        onPrimary: () => footerActionsRef.current.onStartFromOverview(),
        hideCenterStat: true,
        hideArrowHint: true,
      };
    }

    if (page === "discover") {
      return {
        backLabel: resolvedBackLabel,
        backDisabled: isEmbedded && paused,
        onBack: () => footerActionsRef.current.onDiscoverBack(),
        primaryLabel: pickUi(lesson.controls.next, lang),
        primaryDisabled: paused,
        onPrimary: () => footerActionsRef.current.onDiscoverNext(),
        hideCenterStat: true,
        hideArrowHint: true,
      };
    }

    if (page === "categories") {
      return {
        backLabel: resolvedBackLabel,
        backDisabled: isEmbedded && paused,
        onBack: () => footerActionsRef.current.onCategoriesBack(),
        primaryLabel: pickUi(lesson.controls.next, lang),
        primaryDisabled: paused,
        onPrimary: () => footerActionsRef.current.onCategoriesNext(),
        hideCenterStat: true,
        hideArrowHint: true,
      };
    }

    if (page === "practice") {
      const primaryLabel =
        practiceCheckStatus === "correct"
          ? pickUi(lesson.controls.next, lang)
          : practiceCheckStatus === "wrong"
            ? pickUi(lesson.controls.tryAgain, lang)
            : pickUi(lesson.controls.check, lang);
      const primaryDisabled = paused || (practiceCheckStatus === "idle" && !hasPracticeSelection);

      return {
        backLabel: resolvedBackLabel,
        backDisabled: isEmbedded && paused,
        onBack: () => footerActionsRef.current.onPracticeBack(),
        primaryLabel,
        primaryDisabled,
        onPrimary: () => footerActionsRef.current.onPracticePrimary(),
        hideCenterStat: true,
        hideArrowHint: true,
      };
    }

    if (page === "quick_check") {
      if (hasQcSummary) {
        return {
          backLabel: resolvedBackLabel,
          backDisabled: isEmbedded && paused,
          onBack: () => footerActionsRef.current.onQcRetryAll(),
          primaryLabel: pickUi(lesson.controls.tryAgain, lang),
          primaryDisabled: paused,
          onPrimary: () => footerActionsRef.current.onQcRetryAll(),
          hideCenterStat: true,
          hideArrowHint: true,
        };
      }

      const primaryLabel =
        qcStatus === "idle"
          ? pickUi(lesson.controls.check, lang)
          : pickUi(lesson.controls.next, lang);
      const primaryDisabled = paused || (qcStatus === "idle" && !hasQcSelection);

      return {
        backLabel: resolvedBackLabel,
        backDisabled: isEmbedded && paused,
        onBack: () => footerActionsRef.current.onQcBack(),
        primaryLabel,
        primaryDisabled,
        onPrimary: () => footerActionsRef.current.onQcPrimary(),
        hideCenterStat: true,
        hideArrowHint: true,
      };
    }

    return {
      backLabel: resolvedBackLabel,
      backDisabled: isEmbedded && paused,
      onBack: () => footerActionsRef.current.onCompleteBack(),
      primaryLabel: isEmbedded
        ? pickUi(lesson.controls.next, lang)
        : pickUi(lesson.controls.nextRule, lang),
      primaryDisabled: paused,
      onPrimary: () => footerActionsRef.current.onCompletePrimary(),
      hideCenterStat: true,
      hideArrowHint: true,
    };
  }, [
    page,
    resolvedBackLabel,
    isEmbedded,
    onBackStep,
    lesson,
    lang,
    paused,
    practiceCheckStatus,
    hasPracticeSelection,
    hasQcSummary,
    qcStatus,
    hasQcSelection,
  ]);

  useRegisterSessionFooter(footerPayload, [footerPayload]);

  const activeOverviewStage: GrammarRuleLessonStage = ruleCompleted
    ? "discover"
    : resolveFirstUnfinishedStage({ completedStages });

  const completeElapsedToShow = isEmbedded
    ? (completeElapsedSnapshot ?? displayedElapsedSec)
    : displayedElapsedSec;

  return (
    <div
      data-testid="grammar-rule1-body"
      data-variant={variant}
      data-page={page}
      data-lang={lang}
      className="relative flex w-full flex-col items-center justify-center"
    >
      {/* 1. OVERVIEW */}
      {page === "overview" && (
        <section
          key={`overview-${lang}`}
          data-testid="grammar-page-overview"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className={`dh-fade-up flex w-full max-w-[920px] flex-col items-center text-center ${
            lang === "ar" ? "dh-ar" : ""
          }`}
        >
          <h1 className="text-[clamp(30px,4vw,44px)] font-extrabold tracking-tight text-[#f4f1f0]">
            {pickUi(lesson.title, lang)}
          </h1>

          <p dir="ltr" className="mt-1.5 text-sm font-medium text-[#a8a2a3]">
            {pickUi(lesson.levelBadge, lang)}
          </p>

          <p className="mt-5 max-w-[640px] text-[clamp(16px,1.5vw,20px)] leading-[1.65] text-[#e5e0e1]">
            {pickUi(lesson.overviewDescription, lang)}
          </p>

          <div
            dir={lang === "ar" ? "rtl" : "ltr"}
            className="mt-8 grid w-full grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
          >
            {lesson.stages.map((st) => {
              const isStageCompleted = completedStages.includes(st.stage);
              const isActiveStage = st.stage === activeOverviewStage;
              return (
                <button
                  key={st.stage}
                  type="button"
                  disabled={paused}
                  data-testid={`overview-stage-card-${st.stage}`}
                  onClick={() => {
                    if (paused) return;
                    if (st.stage === "practice") {
                      setSelectedWordIndices(new Set());
                      setPracticeCheckStatus("idle");
                      setPracticeWrongReasonWord(null);
                      setPracticeHadWrongSelection(false);
                    } else if (st.stage === "quick_check") {
                      setQcIdx(0);
                      setQcSelectedOption(null);
                      setQcStatus("idle");
                      setQcAnswersCorrect({});
                      setQcSummaryScore(null);
                    }
                    goToPage(st.stage);
                  }}
                  className={`flex min-h-[146px] flex-col justify-between rounded-[18px] border p-5 transition-colors ${
                    lang === "ar" ? "items-start text-right" : "items-start text-left"
                  } ${
                    isActiveStage
                      ? "border-[#2fd37a]/45 bg-[#0e2016] hover:border-[#2fd37a]/70"
                      : isStageCompleted
                        ? "border-[#2fd37a]/30 bg-[#151315] hover:border-[#2fd37a]/55"
                        : "border-[#262224] bg-[#151315] hover:border-[#3c3638]"
                  }`}
                >
                  <span className="inline-flex size-7 items-center justify-center rounded-full bg-[#0f2a1c] text-xs font-extrabold text-[#34d880]">
                    {isStageCompleted ? (
                      <Check className="size-3.5 stroke-[3]" aria-hidden="true" />
                    ) : (
                      st.number
                    )}
                  </span>

                  <div className="mt-5 space-y-1.5">
                    <p className="text-base font-extrabold leading-snug text-[#f4f1f0]">
                      {pickUi(st.cardTitle, lang)}
                    </p>
                    <p
                      dir="ltr"
                      className={`text-xs font-medium text-[#a8a2a3] ${
                        lang === "ar" ? "text-right" : "text-left"
                      }`}
                    >
                      {st.durationMin} min
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. DISCOVER */}
      {page === "discover" && (
        <section
          key="discover"
          data-testid="grammar-page-discover"
          className="dh-fade-up flex w-full max-w-[920px] flex-col items-center text-center"
        >
          <div
            dir="ltr"
            className="flex flex-wrap items-end justify-center gap-x-3.5 gap-y-4 font-extrabold leading-[1.15] text-[clamp(30px,4vw,52px)]"
          >
            {lesson.discover.tokens.map((tok, idx) =>
              tok.isNoun ? (
                <div key={idx} className="inline-flex flex-col items-center">
                  <span className="mb-2 inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold text-[#34d880] sm:text-sm">
                    {lang === "ar" ? (
                      <>
                        <span dir="rtl" className="dh-ar">
                          {lesson.discover.nounTag.arPrefix}
                        </span>
                        <span dir="ltr"> · {lesson.discover.nounTag.arEnglishSuffix}</span>
                      </>
                    ) : (
                      <span>{lesson.discover.nounTag.en}</span>
                    )}
                  </span>
                  <span
                    data-testid="discover-noun-box"
                    className="rounded-[14px] border-[1.5px] border-[#34d880] bg-[#0f2a1c] px-4 py-1.5 text-[#f4f1f0]"
                  >
                    {tok.text}
                  </span>
                </div>
              ) : (
                <span key={idx} className="pb-1.5 text-[#8a8385]">
                  {tok.text}
                </span>
              ),
            )}
          </div>

          <p
            dir={lang === "ar" ? "rtl" : "ltr"}
            className={`mt-8 max-w-[660px] text-[clamp(16px,1.5vw,20px)] leading-[1.65] text-[#e5e0e1] ${
              lang === "ar" ? "dh-ar" : ""
            }`}
          >
            {pickUi(lesson.discover.explanation, lang)}
          </p>
        </section>
      )}

      {/* 3. WHAT IS A NOUN? (NOUN CATEGORIES) */}
      {page === "categories" && (
        <section
          key="categories"
          data-testid="grammar-page-categories"
          className="dh-fade-up flex w-full max-w-[960px] flex-col items-center text-center"
        >
          <div className="space-y-2.5">
            <p
              dir="ltr"
              className="text-[clamp(18px,1.8vw,24px)] font-bold leading-snug text-[#f4f1f0]"
            >
              {lesson.categories.definitionEn}
            </p>
            {lang === "ar" && (
              <p
                dir="rtl"
                data-testid="categories-ar-definition"
                className="dh-ar text-[clamp(17px,1.6vw,22px)] font-medium leading-relaxed text-[#d6d0d1]"
              >
                {lesson.categories.definitionAr}
              </p>
            )}
          </div>

          <div
            dir={lang === "ar" ? "rtl" : "ltr"}
            className="mt-8 grid w-full grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5"
          >
            {lesson.categories.items.map((cat) => (
              <div
                key={cat.id}
                data-testid={`noun-category-${cat.id}`}
                className="flex min-h-[126px] flex-col items-center justify-center gap-1.5 rounded-[18px] border border-[#262224] bg-[#151315] px-4 py-5 text-center"
              >
                <span dir="ltr" className="text-lg font-extrabold text-[#f4f1f0]">
                  {cat.title.en}
                </span>
                {lang === "ar" && (
                  <span dir="rtl" className="dh-ar text-lg font-extrabold text-[#34d880]">
                    {cat.title.ar}
                  </span>
                )}
                <span dir="ltr" className="mt-0.5 text-xs font-medium text-[#a8a2a3]">
                  {cat.examplesEn}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. PRACTICE: FIND THE NOUN */}
      {page === "practice" && (
        <section
          key={`practice-${practiceIdx}`}
          data-testid="grammar-page-practice"
          className="dh-fade-up flex w-full max-w-[880px] flex-col items-center text-center"
        >
          <div
            className="mb-6 flex items-center justify-center gap-2"
            aria-label={`Question ${practiceIdx + 1} of ${lesson.practice.items.length}`}
          >
            {lesson.practice.items.map((item, idx) => {
              const active = idx <= practiceIdx || practiceCompletedIndices.includes(idx);
              return (
                <span
                  key={item.id}
                  data-testid={`practice-dash-${idx}`}
                  data-active={active ? "true" : "false"}
                  className={`h-1 w-9 rounded-full transition-colors ${
                    active ? "bg-[#2fd37a]" : "bg-[#2b2728]"
                  }`}
                />
              );
            })}
          </div>

          <p
            dir={lang === "ar" ? "rtl" : "ltr"}
            className={`mb-7 text-[clamp(16px,1.5vw,20px)] font-medium text-[#e5e0e1] ${
              lang === "ar" ? "dh-ar" : ""
            }`}
          >
            {pickUi(lesson.practice.instruction, lang)}
          </p>

          <div
            dir="ltr"
            data-testid="practice-sentence"
            className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3"
          >
            {currentPracticeItem.tokens.map((tok, idx) => {
              const isSelected = selectedWordIndices.has(idx);
              const isWrongSelected = practiceCheckStatus === "wrong" && isSelected && !tok.isNoun;
              const isGreenSelected = isSelected && !isWrongSelected;

              const stateClass = isWrongSelected
                ? "dh-wrong-shake border-[#ff5d5d] bg-[#2a1214] text-[#f4f1f0]"
                : isGreenSelected
                  ? "border-[#34d880] bg-[#0f2a1c] text-[#f4f1f0]"
                  : "border-transparent bg-transparent text-[#8a8385] hover:text-[#c7c0c1]";

              return (
                <button
                  key={`${currentPracticeItem.id}-${idx}`}
                  type="button"
                  disabled={paused}
                  aria-pressed={isSelected}
                  data-testid={`practice-word-${idx}`}
                  data-word={tok.clean}
                  data-word-state={
                    isWrongSelected ? "wrong" : isGreenSelected ? "selected" : "idle"
                  }
                  onClick={() => togglePracticeWord(idx)}
                  className={`rounded-[14px] border-[1.5px] px-4 py-1.5 text-[clamp(26px,3.4vw,44px)] font-extrabold leading-[1.2] transition-colors ${stateClass}`}
                >
                  {tok.display}
                </button>
              );
            })}
          </div>

          {practiceCheckStatus !== "idle" && (
            <div data-testid="practice-feedback" className="mt-7 flex flex-col items-center gap-3">
              <div
                dir={lang === "ar" ? "rtl" : "ltr"}
                className={`rounded-[14px] border px-6 py-3 text-base font-bold sm:text-lg ${
                  lang === "ar" ? "dh-ar" : ""
                } ${
                  practiceCheckStatus === "correct"
                    ? "dh-correct-anim border-[#2fd37a]/45 bg-[#0f2a1c] text-[#34d880]"
                    : "dh-wrong-shake border-[#ff5d5d]/45 bg-[#2a1214] text-[#ff5d5d]"
                }`}
              >
                {practiceCheckStatus === "correct"
                  ? pickUi(lesson.practice.correctFeedback, lang)
                  : pickUi(lesson.practice.wrongFeedback, lang)}
              </div>

              {practiceCheckStatus === "correct" &&
                practiceIdx === lesson.practice.items.length - 1 &&
                practiceCompletedIndices.length >= lesson.practice.items.length && (
                  <p
                    dir={lang === "ar" ? "rtl" : "ltr"}
                    data-testid="grammar-lesson-complete-msg"
                    className={`text-sm font-semibold text-[#a8a2a3] ${
                      lang === "ar" ? "dh-ar" : ""
                    }`}
                  >
                    {pickUi(lesson.practice.lessonCompleteFeedback, lang)}
                  </p>
                )}

              {practiceCheckStatus === "wrong" && (
                <p
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  data-testid="practice-wrong-reason"
                  className={`max-w-[660px] text-sm leading-relaxed text-[#d6d0d1] sm:text-base ${
                    lang === "ar" ? "dh-ar" : ""
                  }`}
                >
                  {practiceHadWrongSelection && practiceWrongReasonWord
                    ? lesson.practice.formatWrongWordReason(practiceWrongReasonWord, lang)
                    : pickUi(lesson.practice.missingNounReason, lang)}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* 5. QUICK CHECK */}
      {page === "quick_check" && (
        <section
          key={`quick-check-${qcSummaryScore !== null ? "summary" : qcIdx}`}
          data-testid="grammar-page-quick-check"
          className="dh-fade-up flex w-full max-w-[780px] flex-col items-center text-center"
        >
          <div
            className="mb-6 flex items-center justify-center gap-2"
            aria-label={`Quick check ${qcIdx + 1} of ${lesson.quickCheck.questions.length}`}
          >
            {lesson.quickCheck.questions.map((q, idx) => {
              const active = qcSummaryScore !== null || idx <= qcIdx;
              return (
                <span
                  key={q.id}
                  data-testid={`quick-check-dash-${idx}`}
                  data-active={active ? "true" : "false"}
                  className={`h-1 w-9 rounded-full transition-colors ${
                    active ? "bg-[#2fd37a]" : "bg-[#2b2728]"
                  }`}
                />
              );
            })}
          </div>

          {qcSummaryScore !== null ? (
            <div
              data-testid="quick-check-retry-summary"
              dir={lang === "ar" ? "rtl" : "ltr"}
              className={`flex flex-col items-center gap-4 ${lang === "ar" ? "dh-ar" : ""}`}
            >
              <p dir="ltr" className="dh-simple-tabular text-4xl font-extrabold text-[#f4f1f0]">
                {qcSummaryScore} / {lesson.quickCheck.questions.length}
              </p>
              <div className="rounded-[14px] border border-[#ff5d5d]/45 bg-[#2a1214] px-6 py-3 text-base font-bold text-[#ff5d5d] sm:text-lg">
                {pickUi(lesson.practice.wrongFeedback, lang)}
              </div>
              <p className="max-w-[560px] text-sm text-[#d6d0d1] sm:text-base">
                {lesson.quickCheck.formatNotPassedSummary(
                  qcSummaryScore,
                  lesson.quickCheck.questions.length,
                  lang,
                )}
              </p>
            </div>
          ) : (
            <>
              <p
                dir={lang === "ar" ? "rtl" : "ltr"}
                className={`mb-3 text-sm font-medium text-[#a8a2a3] ${
                  lang === "ar" ? "dh-ar" : ""
                }`}
              >
                {pickUi(lesson.quickCheck.instruction, lang)}
              </p>

              <h2
                dir={lang === "ar" ? "rtl" : "ltr"}
                className={`mb-7 text-[clamp(22px,2.4vw,32px)] font-extrabold leading-snug text-[#f4f1f0] ${
                  lang === "ar" ? "dh-ar" : ""
                }`}
              >
                {pickUi(currentQcQuestion.prompt, lang)}
              </h2>

              <div
                dir="ltr"
                data-testid="quick-check-options"
                className="grid w-full max-w-[560px] grid-cols-2 gap-3"
              >
                {currentQcQuestion.options.map((opt) => {
                  const isPicked = qcSelectedOption === opt;
                  const showWrong = qcStatus === "wrong" && isPicked;
                  const showCorrect = qcStatus === "correct" && isPicked;
                  const showSelected = qcStatus === "idle" && isPicked;

                  const chipClass = showWrong
                    ? "dh-wrong-shake border-[#ff5d5d] bg-[#2a1214] text-[#f4f1f0]"
                    : showCorrect || showSelected
                      ? "border-[#34d880] bg-[#0f2a1c] text-[#f4f1f0]"
                      : "border-[#262224] bg-[#151315] text-[#f4f1f0] hover:border-[#3c3638]";

                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={paused || qcStatus !== "idle"}
                      aria-pressed={isPicked}
                      data-testid={`qc-option-${opt}`}
                      data-qc-state={
                        showWrong
                          ? "wrong"
                          : showCorrect
                            ? "correct"
                            : showSelected
                              ? "selected"
                              : "idle"
                      }
                      onClick={() => {
                        if (paused) return;
                        hasInteractedRef.current = true;
                        setQcSelectedOption(opt);
                      }}
                      className={`rounded-[14px] border-[1.5px] px-5 py-4 text-lg font-extrabold transition-colors sm:text-xl ${chipClass}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {qcStatus !== "idle" && (
                <div
                  data-testid="quick-check-feedback"
                  className="mt-7 flex flex-col items-center gap-3"
                >
                  <div
                    dir={lang === "ar" ? "rtl" : "ltr"}
                    className={`rounded-[14px] border px-6 py-3 text-base font-bold sm:text-lg ${
                      lang === "ar" ? "dh-ar" : ""
                    } ${
                      qcStatus === "correct"
                        ? "dh-correct-anim border-[#2fd37a]/45 bg-[#0f2a1c] text-[#34d880]"
                        : "dh-wrong-shake border-[#ff5d5d]/45 bg-[#2a1214] text-[#ff5d5d]"
                    }`}
                  >
                    {qcStatus === "correct"
                      ? pickUi(lesson.practice.correctFeedback, lang)
                      : pickUi(lesson.practice.wrongFeedback, lang)}
                  </div>

                  {qcStatus === "wrong" && (
                    <p
                      dir={lang === "ar" ? "rtl" : "ltr"}
                      data-testid="quick-check-wrong-reason"
                      className={`max-w-[640px] text-sm leading-relaxed text-[#d6d0d1] sm:text-base ${
                        lang === "ar" ? "dh-ar" : ""
                      }`}
                    >
                      {pickUi(lesson.quickCheck.wrongReason, lang)}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* 6. COMPLETE */}
      {page === "complete" && (
        <section
          key="complete"
          data-testid="grammar-page-complete"
          className="dh-fade-up flex w-full max-w-[720px] flex-col items-center text-center"
        >
          <div className="dh-correct-anim flex size-24 items-center justify-center rounded-full bg-[#2fd37a] text-[#072213] ring-[12px] ring-[#0f2a1c]">
            <Check className="size-10 stroke-[3.2]" aria-hidden="true" />
          </div>

          <h1
            dir={lang === "ar" ? "rtl" : "ltr"}
            className={`mt-8 text-[clamp(24px,3vw,34px)] font-extrabold leading-snug text-[#f4f1f0] ${
              lang === "ar" ? "dh-ar" : ""
            }`}
          >
            {pickUi(lesson.complete.headline, lang)}
          </h1>

          <p
            dir="ltr"
            data-testid="grammar-complete-elapsed"
            className="dh-simple-tabular mt-3 text-lg font-medium text-[#a8a2a3] sm:text-xl"
          >
            {formatMmSs(completeElapsedToShow)}
          </p>
        </section>
      )}
    </div>
  );
}

function GrammarRule1Standalone({
  lesson,
  onExit,
  onNextRule,
}: {
  lesson: GrammarRuleLessonDefinition;
  onExit?: (() => void) | undefined;
  onNextRule?: (() => void) | undefined;
}) {
  const { settings, grammar, updateSettings } = useSimpleStore();
  const lang: UiLang = settings.uiLang;
  const savedRecord = grammar.ruleLessons?.[String(lesson.ruleId)];
  const totalBudgetSec = lesson.totalBudgetMinutes * 60;

  const [paused, setPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.min(totalBudgetSec, Math.max(0, savedRecord?.elapsedSec ?? 0)),
  );
  const [chrome, setChrome] = useState<Pick<StandaloneChromeProps, "page" | "headerTitle">>(() => ({
    page: resolveInitialPage(savedRecord),
    headerTitle: pickUi(lesson.title, lang),
  }));

  const hydratedElapsedRef = useRef(false);
  const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
  useIsomorphicLayoutEffect(() => {
    if (hydratedElapsedRef.current || !savedRecord) return;
    hydratedElapsedRef.current = true;
    setElapsedSec(Math.min(totalBudgetSec, Math.max(0, savedRecord.elapsedSec)));
  }, [savedRecord, totalBudgetSec]);

  const elapsedSecRef = useRef(elapsedSec);
  elapsedSecRef.current = elapsedSec;
  const getPersistedElapsedSec = useCallback(() => elapsedSecRef.current, []);

  // Standalone 1s countdown timer (stops when paused, on complete, or hidden; zero leaks on unmount)
  useEffect(() => {
    if (paused || chrome.page === "complete") return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setElapsedSec((prev) => Math.min(totalBudgetSec, prev + 1));
    }, 1000);
    return () => clearInterval(id);
  }, [paused, chrome.page, totalBudgetSec]);

  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const exitActionRef = useRef<(() => void) | null>(null);

  const handleToggleLanguage = useCallback(
    (nextLang: UiLang) => {
      if (nextLang === lang) return;
      void updateSettings({ uiLang: nextLang });
      flushSimpleStoreNow();
    },
    [lang, updateSettings],
  );

  const remainingSec = Math.max(0, totalBudgetSec - elapsedSec);

  return (
    <SessionWorkspaceProvider value={workspaceContextValue}>
      <StageRoot motion={settings.motion} stepKey={`grammar-rule-${lesson.ruleId}-${chrome.page}`}>
        <StageHeader
          progressFraction={getProgressFraction(chrome.page)}
          stepBadge={lesson.headerBadgeEn}
          stepTitle={chrome.headerTitle}
          uiLang={lang}
          headerLtr
          hideControlIcons
          langToggle={{
            lang,
            onChange: handleToggleLanguage,
          }}
          paused={paused}
          onTogglePause={() => setPaused((p) => !p)}
          onExit={() => (exitActionRef.current ? exitActionRef.current() : onExit?.())}
          exitLabel={lesson.controls.exit}
        />

        <StageBody centerShort>
          {paused && (
            <div
              data-testid="grammar-rule1-paused-overlay"
              role="dialog"
              aria-modal="true"
              aria-label={pickUi(lesson.controls.pausedOverlayTitle, lang)}
              className="fixed inset-x-0 bottom-[76px] top-[64px] z-40 flex items-center justify-center bg-[#0f0d0e]/90 px-4"
            >
              <div
                dir={lang === "ar" ? "rtl" : "ltr"}
                className={`dh-fade-up flex w-full max-w-sm flex-col items-center gap-5 rounded-[22px] border border-[#262224] bg-[#151315] p-8 text-center ${
                  lang === "ar" ? "dh-ar" : ""
                }`}
              >
                <h2 className="text-2xl font-extrabold text-[#f4f1f0]">
                  {pickUi(lesson.controls.pausedOverlayTitle, lang)}
                </h2>
                <button
                  type="button"
                  dir="ltr"
                  onClick={() => setPaused(false)}
                  className="dh-simple-btn dh-simple-btn-primary px-8"
                >
                  {lesson.controls.resume}
                </button>
              </div>
            </div>
          )}

          <GrammarRule1Core
            variant="standalone"
            lesson={lesson}
            paused={paused}
            displayedElapsedSec={elapsedSec}
            getPersistedElapsedSec={getPersistedElapsedSec}
            onChromeChange={setChrome}
            onRegisterExit={(fn) => {
              exitActionRef.current = fn;
            }}
            onExit={onExit}
            onNextRule={onNextRule}
          />
        </StageBody>

        <StageFooter
          footerState={footerState}
          remainingSec={remainingSec}
          uiLang={lang}
          footerLtr
          hideButtonChevrons
        />
      </StageRoot>
    </SessionWorkspaceProvider>
  );
}

export function GrammarRule1Lesson({
  variant = "standalone",
  lesson = GRAMMAR_RULE_1_PARTS_OF_SPEECH,
  sessionPaused = false,
  resetNonce,
  getSessionElapsedSec,
  onBackStep,
  onCompleteStep,
  onProgressReport,
  onExit,
  onNextRule,
}: GrammarRule1LessonProps) {
  const { grammar } = useSimpleStore();
  const savedElapsedSec = grammar.ruleLessons?.[String(lesson.ruleId)]?.elapsedSec ?? 0;
  const savedElapsedRef = useRef(savedElapsedSec);
  savedElapsedRef.current = savedElapsedSec;

  const getPersistedElapsedSec = useCallback(() => savedElapsedRef.current, []);

  if (variant === "embedded") {
    return (
      <GrammarRule1Core
        variant="embedded"
        lesson={lesson}
        paused={sessionPaused}
        resetNonce={resetNonce}
        displayedElapsedSec={getSessionElapsedSec ? getSessionElapsedSec() : savedElapsedSec}
        {...(getSessionElapsedSec ? { getDisplayedElapsedSec: getSessionElapsedSec } : {})}
        getPersistedElapsedSec={getPersistedElapsedSec}
        onBackStep={onBackStep}
        onCompleteStep={onCompleteStep}
        onProgressReport={onProgressReport}
      />
    );
  }

  return <GrammarRule1Standalone lesson={lesson} onExit={onExit} onNextRule={onNextRule} />;
}
