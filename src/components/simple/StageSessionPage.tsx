import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { toast } from "sonner";
import {
  loadCatalog,
  loadGrammarRules,
  loadOxfordLevels,
  loadStoryPart,
  loadWords350,
} from "@/lib/simple/data";
import { STAGE_STEPS_BASE, TOTAL_STAGE_STEPS, buildStagePlan } from "@/lib/simple/plan";
import type {
  CatalogItem,
  GrammarRule,
  OxfordWord,
  SkillAccuracy,
  SpeakingReport,
  StageSessionState,
  StageStepResume,
  StoryPart,
  Word350Entry,
} from "@/lib/simple/schemas";
import {
  shallowEqual,
  useSimpleStoreActions,
  useSimpleStoreSelector,
} from "@/lib/simple/store/useSimpleStore";
import { flushSimpleStoreNow, readSnapshotSync } from "@/lib/simple/store/local";
import {
  buildAndSaveDailyAggregate,
  flushActivityQueueSync,
  logActivity,
} from "@/lib/simple/activity/logger";
import { globalActivityTracker } from "@/lib/simple/activity/tracker";
import { inferAreaFromRouteAndStep } from "@/lib/simple/activity/clock";
import { getStudyDayKey } from "@/lib/simple/activity/day-boundary";
import { attachFreezeObserver, isFreezeLoggerArmed, logPerfEvent } from "@/lib/simple/perf-logger";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
import { useSessionTimerController, useSessionTimerStatus } from "@/lib/simple/session-timer";
import {
  enterFullscreenSafely,
  exitFullscreenSafely,
  requestScreenWakeLock,
  type WakeLockController,
} from "@/lib/simple/fullscreen";
import { findGrammarRule, getGrammarStageNode } from "@/lib/simple/grammar-path";
import { buildStageReport } from "@/lib/simple/report-aggregator";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { getGrammarRuleLesson } from "@/content/simple/grammar/rule-01-parts-of-speech";
import { GrammarRule1Lesson } from "@/components/simple/GrammarRule1Lesson";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { PickWordsTextSizeControl } from "@/components/simple/stage/PickWordsTextSizeControl";

const StageStep1Listen = lazy(() =>
  import("@/components/simple/stage/StageStep1Listen").then((m) => ({
    default: m.StageStep1Listen,
  })),
);
const StageStep2Subtitles = lazy(() =>
  import("@/components/simple/stage/StageStep2Subtitles").then((m) => ({
    default: m.StageStep2Subtitles,
  })),
);
const StageStep3PickWords = lazy(() =>
  import("@/components/simple/stage/StageStep3PickWords").then((m) => ({
    default: m.StageStep3PickWords,
  })),
);
const StageStep4PracticeWords = lazy(() =>
  import("@/components/simple/stage/StageStep4PracticeWords").then((m) => ({
    default: m.StageStep4PracticeWords,
  })),
);
const StageStep5Write = lazy(() =>
  import("@/components/simple/stage/StageStep5Write").then((m) => ({
    default: m.StageStep5Write,
  })),
);
const StageStep6Read = lazy(() =>
  import("@/components/simple/stage/StageStep6Read").then((m) => ({
    default: m.StageStep6Read,
  })),
);
const StageStep6Grammar = lazy(() =>
  import("@/components/simple/stage/StageStep6Grammar").then((m) => ({
    default: m.StageStep6Grammar,
  })),
);
const StageStep7FreeWriting = lazy(() =>
  import("@/components/simple/stage/StageStep7FreeWriting").then((m) => ({
    default: m.StageStep7FreeWriting,
  })),
);
const StageStep8FreeSpeaking = lazy(() =>
  import("@/components/simple/stage/StageStep8FreeSpeaking").then((m) => ({
    default: m.StageStep8FreeSpeaking,
  })),
);
const StageAnalysisCard = lazy(() =>
  import("@/components/simple/stage/StageAnalysisCard").then((m) => ({
    default: m.StageAnalysisCard,
  })),
);
const StageStep9FinalExam = lazy(() =>
  import("@/components/simple/stage/StageStep9FinalExam").then((m) => ({
    default: m.StageStep9FinalExam,
  })),
);

interface StageSessionPageProps {
  stageId: string;
  initialStep?: number;
}

const ARABIC_TOGGLE_STEPS = new Set([4, 5, 7]);

function resolveLegacySavedStep(saved: StageSessionState): number {
  const step = Math.min(TOTAL_STAGE_STEPS, Math.max(1, saved.currentStep));
  if (
    step === 5 &&
    saved.stepState?.writeSentenceIndex === undefined &&
    (saved.stepState?.step5Mode === "read" || saved.stepState?.step5Mode === "readAlong")
  ) {
    return 6;
  }
  return step;
}

function createFreshSessionState(stageId: string, step = 1): StageSessionState {
  const now = new Date().toISOString();
  return {
    stageId,
    currentStep: Math.min(TOTAL_STAGE_STEPS, Math.max(1, step)),
    startedAt: now,
    updatedAt: now,
    activeElapsedSec: 0,
    pickedWords: [],
    practicedWords: [],
    typingAccuracyPct: 100,
    typingWpm: 0,
    missedWords: [],
    missedSentences: [],
    grammarCorrectCount: 0,
    grammarTotalCount: 0,
    writingDrafts: [],
    speakingTranscript: "",
    speakingElapsedSec: 0,
    speakingReport: null,
    stepStats: [],
    examResultBySkill: null,
    completed: false,
    currentItemIndex: 1,
    currentItemTotal: 1,
    stepState: {},
  };
}

export function StageSessionPage({ stageId, initialStep }: StageSessionPageProps) {
  const navigate = useNavigate();
  const { settings, progress, myWords, reports, grammar } = useSimpleStoreSelector(
    (s) => ({
      settings: s.settings,
      progress: s.progress,
      myWords: s.myWords,
      reports: s.reports,
      grammar: s.grammar,
    }),
    shallowEqual,
  );
  const { updateSettings, updateProgress, updateGrammar, upsertWord, saveStageState, saveReport } =
    useSimpleStoreActions();

  const initialSaved = useMemo(() => readSnapshotSync().stageStates[stageId] ?? null, [stageId]);

  const [session, setSession] = useState<StageSessionState>(() =>
    initialSaved
      ? {
          ...initialSaved,
          currentStep: initialStep
            ? Math.min(TOTAL_STAGE_STEPS, Math.max(1, initialStep))
            : resolveLegacySavedStep(initialSaved),
        }
      : createFreshSessionState(stageId, initialStep ?? 1),
  );

  const [story, setStory] = useState<StoryPart | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [words350, setWords350] = useState<Word350Entry[]>([]);
  const [oxford, setOxford] = useState<OxfordWord[]>([]);
  const [grammarRules, setGrammarRules] = useState<GrammarRule[]>([]);
  const [showingStageAnalysis, setShowingStageAnalysis] = useState(false);
  const [stepBannerVisible, setStepBannerVisible] = useState(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [stepResetNonce, setStepResetNonce] = useState(0);
  const [sessionAudioSpeed, setSessionAudioSpeed] = useState<number>(() => settings.audioSpeed);
  const prevSettingsAudioSpeedRef = useRef(settings.audioSpeed);
  useEffect(() => {
    if (prevSettingsAudioSpeedRef.current !== settings.audioSpeed) {
      prevSettingsAudioSpeedRef.current = settings.audioSpeed;
      setSessionAudioSpeed(settings.audioSpeed);
    }
  }, [settings.audioSpeed]);
  const [isFullscreenActive, setIsFullscreenActive] = useState(false);
  const [completionInfo, setCompletionInfo] = useState<{
    sessionId: string;
    overallPct: number;
    nextPartId: string | null;
  } | null>(null);

  const footerStore = useMemo(() => createSessionFooterStore(), []);
  const workspaceContextValue = useMemo(
    () => ({ setFooterState: footerStore.setFooterState }),
    [footerStore],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const wakeLockRef = useRef<WakeLockController | null>(null);
  const stepStartElapsedRef = useRef<number>(session.activeElapsedSec);
  const stepBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastArrowAtRef = useRef(0);
  const mountedRef = useRef(true);
  const loadedWordsRef = useRef(false);
  const loadedGrammarRef = useRef(false);
  const loadedCatalogRef = useRef(false);

  const todayUtcKey = getStudyDayKey(Date.now(), settings.dayStartHour);
  const studyDayOrdinal = useMemo(() => {
    const loggedDays = Object.keys(progress.minutesByDay).length;
    return Math.max(1, loggedDays + (progress.lastStudyUtcDay === todayUtcKey ? 0 : 1));
  }, [progress.minutesByDay, progress.lastStudyUtcDay, todayUtcKey]);

  const plan = useMemo(
    () => buildStagePlan(settings.dailyGoalMinutes, studyDayOrdinal),
    [settings.dailyGoalMinutes, studyDayOrdinal],
  );
  const totalPlannedSec = plan.perStageMinutes * 60;
  const timerController = useSessionTimerController(
    totalPlannedSec,
    initialSaved?.activeElapsedSec ?? 0,
  );
  const timerStatus = useSessionTimerStatus(timerController);
  const lang = settings.uiLang;

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const persistSnapshotImmediately = useCallback(
    (overrideState?: StageSessionState) => {
      const target = overrideState ?? sessionRef.current;
      void saveStageState({
        ...target,
        activeElapsedSec: overrideState
          ? overrideState.activeElapsedSec
          : timerController.getActiveElapsedSec(),
        updatedAt: new Date().toISOString(),
      });
      flushActivityQueueSync();
      flushSimpleStoreNow();
    },
    [saveStageState, timerController],
  );

  const prevPausedRef = useRef<boolean | null>(null);
  const lastLoggedStepRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    logActivity({
      type: "session_start",
      area: inferAreaFromRouteAndStep("/learn/session", sessionRef.current.currentStep),
      stageId,
      step: sessionRef.current.currentStep,
    });
    const detachFreeze = isFreezeLoggerArmed() ? attachFreezeObserver() : null;
    return () => {
      mountedRef.current = false;
      detachFreeze?.();
      audioManager.stop();
      if (stepBannerTimerRef.current) {
        clearTimeout(stepBannerTimerRef.current);
      }
      persistSnapshotImmediately();
    };
  }, [persistSnapshotImmediately, stageId]);

  useEffect(() => {
    globalActivityTracker.setContext({
      stageId,
      step: session.currentStep,
      paused: timerStatus.paused,
    });
    if (lastLoggedStepRef.current !== session.currentStep) {
      lastLoggedStepRef.current = session.currentStep;
      logActivity({
        type: "step_start",
        area: inferAreaFromRouteAndStep("/learn/session", session.currentStep),
        stageId,
        step: session.currentStep,
      });
    }
  }, [stageId, session.currentStep, timerStatus.paused]);

  useEffect(() => {
    if (prevPausedRef.current === null) {
      prevPausedRef.current = timerStatus.paused;
      return;
    }
    if (prevPausedRef.current !== timerStatus.paused) {
      prevPausedRef.current = timerStatus.paused;
      logActivity({
        type: timerStatus.paused ? "session_pause" : "session_resume",
        area: inferAreaFromRouteAndStep("/learn/session", sessionRef.current.currentStep),
        stageId,
        step: sessionRef.current.currentStep,
        ...(timerStatus.pauseReason ? { reason: timerStatus.pauseReason } : {}),
      });
    }
    if (timerStatus.paused) {
      audioManager.stop();
      persistSnapshotImmediately();
    }
  }, [timerStatus.paused, timerStatus.pauseReason, stageId, persistSnapshotImmediately]);

  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const onHiddenOrUnload = () => {
      if (document.visibilityState === "hidden") {
        audioManager.stop();
        persistSnapshotImmediately();
      }
    };
    const onPageUnload = () => {
      audioManager.stop();
      persistSnapshotImmediately();
    };
    const onFsChange = () => {
      setIsFullscreenActive(Boolean(document.fullscreenElement));
    };
    document.addEventListener("visibilitychange", onHiddenOrUnload);
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("beforeunload", onPageUnload);
    window.addEventListener("pagehide", onPageUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHiddenOrUnload);
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("beforeunload", onPageUnload);
      window.removeEventListener("pagehide", onPageUnload);
    };
  }, [persistSnapshotImmediately]);

  useEffect(() => {
    if (initialStep && initialStep >= 1 && initialStep <= TOTAL_STAGE_STEPS) {
      audioManager.stop();
      setShowingStageAnalysis(false);
      setCompletionInfo(null);
      setSession((prev) =>
        prev.currentStep === initialStep ? prev : { ...prev, currentStep: initialStep },
      );
    }
  }, [initialStep]);

  // Always load the story immediately for this stage
  useEffect(() => {
    let active = true;
    void loadStoryPart(stageId).then((st) => {
      if (active) setStory(st);
    });
    return () => {
      active = false;
    };
  }, [stageId]);

  // Load large vocabulary datasets only when reaching Steps 3+
  useEffect(() => {
    if (session.currentStep < 3 || loadedWordsRef.current) return;
    loadedWordsRef.current = true;
    let active = true;
    void Promise.all([loadWords350(), loadOxfordLevels()]).then(([w350, ox]) => {
      if (!active) return;
      setWords350(w350);
      setOxford(ox);
    });
    return () => {
      active = false;
    };
  }, [session.currentStep]);

  // Load grammar dataset when reaching Steps 6, 7, or 10
  useEffect(() => {
    if (
      (session.currentStep !== 6 && session.currentStep !== 7 && session.currentStep !== 10) ||
      loadedGrammarRef.current
    ) {
      return;
    }
    loadedGrammarRef.current = true;
    let active = true;
    void loadGrammarRules().then((gr) => {
      if (active) setGrammarRules(gr);
    });
    return () => {
      active = false;
    };
  }, [session.currentStep]);

  // Load catalog only for Step 10 next-stage lookup / completion card
  useEffect(() => {
    if (
      (session.currentStep !== TOTAL_STAGE_STEPS && !completionInfo) ||
      loadedCatalogRef.current
    ) {
      return;
    }
    loadedCatalogRef.current = true;
    let active = true;
    void loadCatalog().then((cat) => {
      if (active) setCatalog(cat);
    });
    return () => {
      active = false;
    };
  }, [session.currentStep, completionInfo]);

  useEffect(() => {
    if (!settings.fullscreenSessions) return;
    let mounted = true;
    void enterFullscreenSafely(containerRef.current).then((mode) => {
      if (!mounted) return;
      if (mode === "native" || mode === "ios_overlay") {
        setIsFullscreenActive(true);
      }
    });
    void requestScreenWakeLock().then((ctrl) => {
      if (mounted) wakeLockRef.current = ctrl;
    });
    return () => {
      mounted = false;
      void exitFullscreenSafely();
      void wakeLockRef.current?.release();
    };
  }, [settings.fullscreenSessions]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const write = () => {
      void saveStageState({
        ...session,
        activeElapsedSec: timerController.getActiveElapsedSec(),
        updatedAt: new Date().toISOString(),
      });
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(write, { timeout: 600 });
      return () => window.cancelIdleCallback(id);
    }
    const tid = setTimeout(write, 0);
    return () => clearTimeout(tid);
  }, [session, saveStageState, timerController]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.history.pushState({ dhStageGuard: true }, "");
    const onPopState = () => {
      setConfirmBackOpen(true);
      window.history.pushState({ dhStageGuard: true }, "");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const currentStepDef = plan.steps.find((s) => s.step === session.currentStep) ??
    STAGE_STEPS_BASE.find((s) => s.step === session.currentStep) ??
    plan.steps[0] ?? {
      step: session.currentStep,
      key: "listen",
      titleEn: "Listen",
      titleAr: "استمع",
      defaultMinutes: 4,
      plannedMinutes: 4,
    };

  const advanceToStep = useCallback(
    (nextStep: number, accuracyForCurrent?: number) => {
      logPerfEvent("stage:advanceStep", `-> step ${nextStep}`);
      audioManager.stop();
      footerStore.setFooterState({});
      const nowElapsed = timerController.getActiveElapsedSec();
      const elapsedForStep = Math.max(1, nowElapsed - stepStartElapsedRef.current);
      stepStartElapsedRef.current = nowElapsed;

      const curStep = sessionRef.current.currentStep;
      logActivity({
        type: "step_end",
        area: inferAreaFromRouteAndStep("/learn/session", curStep),
        stageId,
        step: curStep,
        seconds: elapsedForStep,
        ...(accuracyForCurrent !== undefined ? { accuracyPct: accuracyForCurrent } : {}),
      });

      setSession((prev) => {
        const filteredStats = prev.stepStats.filter((st) => st.step !== prev.currentStep);
        const nextStats = [
          ...filteredStats,
          {
            step: prev.currentStep,
            name: currentStepDef.titleEn,
            elapsedSec: elapsedForStep,
            accuracyPct: accuracyForCurrent ?? prev.typingAccuracyPct,
            completed: true,
          },
        ];

        const stepNums = plan.steps.map((s) => s.step);
        const target =
          nextStep < prev.currentStep
            ? Math.max(1, nextStep)
            : (stepNums.find((num) => num >= nextStep) ?? Math.min(TOTAL_STAGE_STEPS, nextStep));

        return {
          ...prev,
          currentStep: target,
          currentItemIndex: 1,
          currentItemTotal: 1,
          stepStats: nextStats,
        };
      });

      setStepBannerVisible(true);
      if (stepBannerTimerRef.current) clearTimeout(stepBannerTimerRef.current);
      stepBannerTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setStepBannerVisible(false);
      }, 600);
    },
    [currentStepDef.titleEn, footerStore, plan.steps, stageId, timerController],
  );

  const goBackPreviousStep = useCallback(() => {
    const idx = plan.steps.findIndex((s) => s.step === session.currentStep);
    if (idx > 0) {
      const prevStep = plan.steps[idx - 1]!.step;
      advanceToStep(prevStep);
    } else if (session.currentStep > 1) {
      advanceToStep(session.currentStep - 1);
    }
  }, [plan.steps, session.currentStep, advanceToStep]);

  const updateResumeMeta = useCallback(
    (itemIndex: number, itemTotal: number, patch?: Partial<StageStepResume>) => {
      setSession((prev) => {
        const sameCounts =
          prev.currentItemIndex === itemIndex && prev.currentItemTotal === itemTotal;
        if (sameCounts && !patch) return prev;
        return {
          ...prev,
          currentItemIndex: itemIndex,
          currentItemTotal: itemTotal,
          ...(patch
            ? {
                stepState: {
                  ...prev.stepState,
                  ...patch,
                },
              }
            : {}),
        };
      });
    },
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const footerSnap = footerStore.getSnapshot();
      const modalOpen = confirmBackOpen || confirmRestartOpen || Boolean(footerSnap.modalOpen);
      const el = event.target instanceof HTMLElement ? event.target : null;
      const dir = evaluatePageArrowKey({
        key: event.key,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        targetTagName: el?.tagName ?? null,
        isTypistProxyInput: Boolean(el?.hasAttribute?.("data-dh-typist-proxy")),
        isDndGrabbed: Boolean(el?.closest?.('[data-dh-dnd-grabbed="true"]')),
        isContentEditable: Boolean(el?.isContentEditable),
        isInsideTextRole: Boolean(el?.closest?.('[role="textbox"]')),
        isInsideSliderRole: Boolean(el?.closest?.('[role="slider"]')),
        typingInProgress: Boolean(footerSnap.typingInProgress),
        modalOpen,
      });
      if (!dir) return;

      if (footerSnap.onStepArrowNav?.(dir)) {
        event.preventDefault();
        return;
      }

      const now = Date.now();
      if (now - lastArrowAtRef.current < 500) {
        event.preventDefault();
        return;
      }

      if (dir === "next" && footerSnap.onPrimary && !footerSnap.primaryDisabled) {
        event.preventDefault();
        lastArrowAtRef.current = now;
        footerSnap.onPrimary();
      } else if (dir === "prev" && footerSnap.onBack && !footerSnap.backDisabled) {
        event.preventDefault();
        lastArrowAtRef.current = now;
        footerSnap.onBack();
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [confirmBackOpen, confirmRestartOpen, footerStore]);

  const handleExitImmediately = useCallback(() => {
    audioManager.stop();
    logActivity({
      type: "session_exit",
      area: inferAreaFromRouteAndStep("/learn/session", sessionRef.current.currentStep),
      stageId,
      step: sessionRef.current.currentStep,
      seconds: timerController.getActiveElapsedSec(),
    });
    globalActivityTracker.flushNow();
    persistSnapshotImmediately();
    toast.success(pickUi(UI_STRINGS.session.savedNotice, lang));
    void exitFullscreenSafely();
    void navigate({ to: "/learn/level" });
  }, [persistSnapshotImmediately, lang, navigate, stageId, timerController]);

  const handleRestartThisStep = useCallback(() => {
    audioManager.stop();
    logActivity({
      type: "session_restart",
      area: inferAreaFromRouteAndStep("/learn/session", sessionRef.current.currentStep),
      stageId,
      step: sessionRef.current.currentStep,
      reason: "step",
    });
    setConfirmRestartOpen(false);
    setShowingStageAnalysis(false);
    const prev = sessionRef.current;
    const clearedStepState: StageStepResume = { ...prev.stepState };
    if (prev.currentStep === 1) delete clearedStepState.listenElapsedMs;
    if (prev.currentStep === 2) delete clearedStepState.subtitleIndex;
    if (prev.currentStep === 4) delete clearedStepState.wordPracticeIndex;
    if (prev.currentStep === 5) {
      delete clearedStepState.writeSentenceIndex;
      delete clearedStepState.completedWriteIndices;
      delete clearedStepState.typingValue;
    }
    if (prev.currentStep === 6) {
      delete clearedStepState.step5Mode;
      delete clearedStepState.step5PageIndex;
      delete clearedStepState.typingPromptIndex;
      delete clearedStepState.typingValue;
      delete clearedStepState.completedTypingIndices;
    }
    if (prev.currentStep === 7) {
      delete clearedStepState.grammarShowingIntro;
      delete clearedStepState.grammarItemIndex;
    }
    if (prev.currentStep === 10) {
      delete clearedStepState.examQuestionIndex;
      delete clearedStepState.examAnswers;
    }
    const next: StageSessionState = {
      ...prev,
      ...(prev.currentStep === 3 ? { pickedWords: [] } : {}),
      ...(prev.currentStep === 4 ? { practicedWords: [] } : {}),
      ...(prev.currentStep === 8 ? { writingDrafts: [] } : {}),
      ...(prev.currentStep === 9
        ? { speakingTranscript: "", speakingElapsedSec: 0, speakingReport: null }
        : {}),
      currentItemIndex: 1,
      stepState: clearedStepState,
    };
    setSession(next);
    persistSnapshotImmediately(next);
    setStepResetNonce((n) => n + 1);
  }, [persistSnapshotImmediately, stageId]);

  const handleRestartWholeStage = useCallback(() => {
    audioManager.stop();
    logActivity({
      type: "session_restart",
      area: "other",
      stageId,
      step: sessionRef.current.currentStep,
      reason: "whole_stage",
    });
    setConfirmRestartOpen(false);
    setShowingStageAnalysis(false);
    setCompletionInfo(null);
    stepStartElapsedRef.current = 0;
    timerController.reset(0);
    const fresh = createFreshSessionState(stageId, 1);
    setSession(fresh);
    persistSnapshotImmediately(fresh);
    setStepResetNonce((n) => n + 1);
  }, [stageId, timerController, persistSnapshotImmediately]);

  const toggleFullscreen = async () => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      await exitFullscreenSafely();
      setIsFullscreenActive(false);
    } else if (isFullscreenActive) {
      setIsFullscreenActive(false);
    } else {
      const mode = await enterFullscreenSafely(containerRef.current);
      if (mode === "native" || mode === "ios_overlay") {
        setIsFullscreenActive(true);
      }
    }
  };

  const handleRecordStep5Metrics = useCallback(
    (m: { accuracyPct: number; wpm: number; missedWords: string[]; missedSentences: string[] }) => {
      setSession((prev) => {
        if (
          prev.typingAccuracyPct === m.accuracyPct &&
          prev.typingWpm === m.wpm &&
          prev.missedWords.length === m.missedWords.length &&
          prev.missedSentences.length === m.missedSentences.length
        ) {
          return prev;
        }
        return {
          ...prev,
          typingAccuracyPct: m.accuracyPct,
          typingWpm: m.wpm,
          missedWords: m.missedWords,
          missedSentences: m.missedSentences,
        };
      });
    },
    [],
  );

  const nextPartId = useMemo(() => {
    if (catalog.length === 0) return null;
    const allParts = catalog.flatMap((c) => c.parts);
    const idx = allParts.indexOf(stageId);
    if (idx >= 0 && idx + 1 < allParts.length) {
      return allParts[idx + 1] ?? null;
    }
    return null;
  }, [catalog, stageId]);

  const handleFinishStageExam = async (
    result: { overallPct: number; bySkill: SkillAccuracy; speakingSkipped?: boolean },
    afterAction: "report" | "next" = "report",
  ) => {
    if (!story) return;
    audioManager.stop();
    const grammarNode = getGrammarStageNode(story.grammarStageId);
    const grammarRule = findGrammarRule(grammarRules, grammarNode.primaryRuleId);

    const sessionId = `${stageId}-${Date.now()}`;
    const totalActiveElapsedSec = timerController.getActiveElapsedSec();
    const completedSession: StageSessionState = {
      ...session,
      activeElapsedSec: totalActiveElapsedSec,
      examResultBySkill: result.bySkill,
      completed: true,
      updatedAt: new Date().toISOString(),
    };

    const startedMs = Date.parse(session.startedAt);
    const snap = readSnapshotSync();
    const newMistakesCount = snap.mistakes.filter((m) => {
      const matchesStage = m.stageId === stageId || m.stageId === `grammar-${story.grammarStageId}`;
      if (!matchesStage) return false;
      const updatedMs = Date.parse(m.updatedAt);
      return Number.isNaN(startedMs) || Number.isNaN(updatedMs) || updatedMs >= startedMs;
    }).length;

    const report = buildStageReport({
      sessionId,
      stageTitle: story.title,
      session: completedSession,
      grammarRule,
      examBySkill: result.bySkill,
      examOverallPct: result.overallPct,
      ...(result.speakingSkipped ? { speakingSkipped: true } : {}),
      previousReports: reports,
      newMistakesCount,
    });

    await saveStageState(completedSession);
    await saveReport(report);
    flushSimpleStoreNow();

    const todayKey = getStudyDayKey(Date.now(), settings.dayStartHour);
    const addedMinutes = Math.max(1, Math.round(totalActiveElapsedSec / 60));
    const prevMinutesToday = progress.minutesByDay[todayKey] ?? 0;
    const completedIds = progress.completedStageIds.includes(stageId)
      ? progress.completedStageIds
      : [...progress.completedStageIds, stageId];

    const isNewStudyDay = progress.lastStudyUtcDay !== todayKey;
    await updateProgress({
      completedStageIds: completedIds,
      currentStageNumber:
        progress.currentStageNumber + (progress.completedStageIds.includes(stageId) ? 0 : 1),
      lastStudyUtcDay: todayKey,
      streakDays: isNewStudyDay ? progress.streakDays + 1 : Math.max(1, progress.streakDays),
      minutesByDay: {
        ...progress.minutesByDay,
        [todayKey]: prevMinutesToday + addedMinutes,
      },
    });

    logActivity({
      type: "step_end",
      area: "exams",
      stageId,
      step: TOTAL_STAGE_STEPS,
      accuracyPct: result.overallPct,
    });
    logActivity({
      type: "session_end",
      area: "exams",
      stageId,
      step: TOTAL_STAGE_STEPS,
      seconds: totalActiveElapsedSec,
      overallPct: result.overallPct,
    });
    globalActivityTracker.flushNow();
    await buildAndSaveDailyAggregate({ grammarRules });

    await exitFullscreenSafely();

    if (afterAction === "next" && nextPartId) {
      setCompletionInfo({ sessionId, overallPct: result.overallPct, nextPartId });
      return;
    }

    void navigate({
      to: "/learn/report/$sessionId",
      params: { sessionId },
    });
  };

  const progressFraction = Math.min(1, Math.max(0.05, session.currentStep / TOTAL_STAGE_STEPS));
  const activeGrammarNode = story ? getGrammarStageNode(story.grammarStageId) : null;
  const activeGrammarRule =
    story && activeGrammarNode && grammarRules.length > 0
      ? findGrammarRule(grammarRules, activeGrammarNode.primaryRuleId)
      : null;
  const step7RuleLesson = activeGrammarNode
    ? getGrammarRuleLesson(activeGrammarNode.primaryRuleId)
    : null;
  const isStep7EmbeddedRuleLesson = session.currentStep === 7 && Boolean(step7RuleLesson);

  const stepBadge =
    lang === "ar"
      ? `${pickUi(UI_STRINGS.session.stepOf, "ar")} ${session.currentStep} ${pickUi(UI_STRINGS.session.of, "ar")} ${TOTAL_STAGE_STEPS}`
      : `Step ${session.currentStep} of ${TOTAL_STAGE_STEPS}`;
  const stepTitle = lang === "ar" ? currentStepDef.titleAr : currentStepDef.titleEn;

  return (
    <SessionWorkspaceProvider value={workspaceContextValue}>
      <StageRoot ref={containerRef} motion={settings.motion} stepKey={currentStepDef.key}>
        <StageHeader
          progressFraction={progressFraction}
          stepBadge={stepBadge}
          stepTitle={stepTitle}
          uiLang={lang}
          leadingRightControl={
            session.currentStep === 2 || session.currentStep === 3 || session.currentStep === 6 ? (
              <PickWordsTextSizeControl
                level={settings.textSizeLevel ?? 5}
                onChangeLevel={(nextLevel) => void updateSettings({ textSizeLevel: nextLevel })}
              />
            ) : undefined
          }
          {...(isStep7EmbeddedRuleLesson
            ? {
                langToggle: {
                  lang,
                  onChange: (nextLang) => {
                    if (nextLang === lang) return;
                    void updateSettings({ uiLang: nextLang });
                    flushSimpleStoreNow();
                  },
                },
              }
            : {})}
          showArabicToggle={
            ARABIC_TOGGLE_STEPS.has(session.currentStep) && !isStep7EmbeddedRuleLesson
          }
          showArabic={settings.showArabic}
          onToggleArabic={() =>
            void updateSettings({
              showArabic: !settings.showArabic,
              showVerifiedArabic: !settings.showArabic,
            })
          }
          paused={timerStatus.paused}
          pauseReason={timerStatus.pauseReason}
          onTogglePause={timerController.toggleManualPause}
          onResume={timerController.resume}
          onRestart={() => setConfirmRestartOpen(true)}
          isFullscreen={isFullscreenActive}
          onToggleFullscreen={() => void toggleFullscreen()}
          onExit={handleExitImmediately}
        />

        {stepBannerVisible && (
          <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center">
            <div
              dir={lang === "ar" ? "rtl" : "ltr"}
              className="dh-fade-up rounded-full border border-[#2fd37a] bg-[#1b1819] px-5 py-2 text-xs font-extrabold text-[#2fd37a] shadow-lg"
            >
              {lang === "ar"
                ? `${pickUi(UI_STRINGS.session.stepOf, "ar")} ${session.currentStep} ${pickUi(UI_STRINGS.session.of, "ar")} ${TOTAL_STAGE_STEPS} · ${currentStepDef.titleAr}`
                : `Step ${session.currentStep} of ${TOTAL_STAGE_STEPS} · ${currentStepDef.titleEn}`}
            </div>
          </div>
        )}

        <StageBody centerShort={Boolean(completionInfo || !story || isStep7EmbeddedRuleLesson)}>
          {completionInfo ? (
            <div className="dh-fade-up mx-auto w-full max-w-md space-y-6 rounded-[24px] border border-[#2fd37a]/40 bg-[#141112] p-8 text-center">
              <div className="dh-correct-anim mx-auto flex size-16 items-center justify-center rounded-full bg-[#2fd37a] text-[#072213]">
                <Check className="size-8 stroke-[3]" aria-hidden="true" />
              </div>
              <div className="space-y-2" dir={lang === "ar" ? "rtl" : "ltr"}>
                <p className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
                  {pickUi(UI_STRINGS.session.stageComplete, lang)} · {completionInfo.overallPct}%
                </p>
                <h2 className="text-2xl font-extrabold text-[#f4f1f0]">
                  {story?.title ?? stageId}
                </h2>
                <p className="text-sm text-[#a8a2a3]">
                  {pickUi(UI_STRINGS.session.nextStagePrompt, lang)}
                </p>
              </div>
              <div className="flex flex-col gap-3">
                {completionInfo.nextPartId && (
                  <button
                    type="button"
                    dir={lang === "ar" ? "rtl" : "ltr"}
                    onClick={() => {
                      const nextId = completionInfo.nextPartId!;
                      setCompletionInfo(null);
                      void navigate({
                        to: "/learn/session/$stageId",
                        params: { stageId: nextId },
                      });
                    }}
                    className="dh-simple-btn dh-simple-btn-primary w-full"
                  >
                    {pickUi(UI_STRINGS.session.startNextPart, lang)}
                  </button>
                )}
                <button
                  type="button"
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  onClick={() =>
                    void navigate({
                      to: "/learn/report/$sessionId",
                      params: { sessionId: completionInfo.sessionId },
                    })
                  }
                  className="dh-simple-btn dh-simple-btn-surface w-full"
                >
                  {pickUi(UI_STRINGS.session.viewReport, lang)}
                </button>
              </div>
            </div>
          ) : !story ? (
            <div className="dh-simple-card mx-auto w-full max-w-md p-6 text-center text-sm text-[#a8a2a3]">
              Loading stage {stageId}...
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="dh-simple-card mx-auto w-full max-w-md p-6 text-center text-sm text-[#a8a2a3]">
                  Preparing step {session.currentStep}...
                </div>
              }
            >
              {session.currentStep === 1 ? (
                <StageStep1Listen
                  key={`1-${stepResetNonce}`}
                  story={story}
                  audioSpeed={sessionAudioSpeed}
                  skipIntervalSec={settings.skipIntervalSec ?? 5}
                  uiLang={lang}
                  initialElapsedMs={session.stepState?.listenElapsedMs ?? 0}
                  sessionPaused={timerStatus.paused}
                  onChangeSpeed={setSessionAudioSpeed}
                  onProgressReport={(ms) => updateResumeMeta(1, 1, { listenElapsedMs: ms })}
                  onCompleteStep={() => advanceToStep(2, 100)}
                />
              ) : session.currentStep === 2 ? (
                <StageStep2Subtitles
                  key={`2-${stepResetNonce}`}
                  story={story}
                  audioSpeed={sessionAudioSpeed}
                  showArabic={settings.showArabic}
                  initialSentenceIndex={session.stepState?.subtitleIndex ?? 0}
                  sessionPaused={timerStatus.paused}
                  onChangeSpeed={setSessionAudioSpeed}
                  onProgressReport={(idx, total) =>
                    updateResumeMeta(idx, total, { subtitleIndex: Math.max(0, idx - 1) })
                  }
                  onBackStep={() => advanceToStep(1)}
                  onCompleteStep={() => advanceToStep(3, 100)}
                />
              ) : session.currentStep === 3 ? (
                <StageStep3PickWords
                  key={`3-${stepResetNonce}`}
                  story={story}
                  words350={words350}
                  oxford={oxford}
                  selectedWords={session.pickedWords}
                  onChangeSelectedWords={(next) =>
                    setSession((prev) => ({ ...prev, pickedWords: next }))
                  }
                  onProgressReport={(pickedCount, suggestedTotal) =>
                    updateResumeMeta(Math.max(1, pickedCount), Math.max(1, suggestedTotal))
                  }
                  onBackStep={() => advanceToStep(2)}
                  onPracticeWords={() => advanceToStep(4, 100)}
                />
              ) : session.currentStep === 4 ? (
                <StageStep4PracticeWords
                  key={`4-${stepResetNonce}`}
                  story={story}
                  pickedWords={session.pickedWords}
                  words350={words350}
                  oxford={oxford}
                  existingMyWords={myWords}
                  showArabic={settings.showArabic}
                  showDraftArabic={settings.showDraftArabic}
                  initialWordIndex={session.stepState?.wordPracticeIndex ?? 0}
                  sessionPaused={timerStatus.paused}
                  onSaveWord={upsertWord}
                  onMarkPracticed={(w) =>
                    setSession((prev) => ({
                      ...prev,
                      practicedWords: prev.practicedWords.includes(w)
                        ? prev.practicedWords
                        : [...prev.practicedWords, w],
                    }))
                  }
                  onProgressReport={(wordIdx, totalWords) =>
                    updateResumeMeta(wordIdx, totalWords, {
                      wordPracticeIndex: Math.max(0, wordIdx - 1),
                    })
                  }
                  onBackStep={() => advanceToStep(3)}
                  onCompleteStep={() => advanceToStep(5, 100)}
                />
              ) : session.currentStep === 5 ? (
                <StageStep5Write
                  key={`5-${stepResetNonce}`}
                  story={story}
                  words350={words350}
                  myWords={myWords}
                  audioSpeed={sessionAudioSpeed}
                  uiLang={lang}
                  initialSentenceIndex={session.stepState?.writeSentenceIndex ?? 0}
                  initialCompletedIndices={session.stepState?.completedWriteIndices ?? []}
                  sessionPaused={timerStatus.paused}
                  onRecordMetrics={handleRecordStep5Metrics}
                  onProgressReport={(idx, total, patch) => updateResumeMeta(idx, total, patch)}
                  onBackStep={() => advanceToStep(4)}
                  onCompleteStep={() => advanceToStep(6, session.typingAccuracyPct)}
                />
              ) : session.currentStep === 6 ? (
                <StageStep6Read
                  key={`6-${stepResetNonce}`}
                  story={story}
                  sessionPaused={timerStatus.paused}
                  onBackStep={() => advanceToStep(5)}
                  onCompleteStep={() => advanceToStep(7, 100)}
                />
              ) : session.currentStep === 7 && step7RuleLesson ? (
                <GrammarRule1Lesson
                  key="7-embedded"
                  variant="embedded"
                  lesson={step7RuleLesson}
                  sessionPaused={timerStatus.paused}
                  resetNonce={stepResetNonce}
                  getSessionElapsedSec={() => timerController.getActiveElapsedSec()}
                  onProgressReport={(idx, total) => updateResumeMeta(idx, total)}
                  onBackStep={() => advanceToStep(6)}
                  onCompleteStep={(accuracyPct) => {
                    const resolvedAcc = accuracyPct ?? 100;
                    const qTotal = step7RuleLesson.quickCheck.questions.length;
                    const qCorrect = Math.round((resolvedAcc / 100) * qTotal);
                    setSession((prev) => ({
                      ...prev,
                      grammarCorrectCount: qCorrect,
                      grammarTotalCount: qTotal,
                    }));
                    advanceToStep(8, resolvedAcc);
                  }}
                />
              ) : session.currentStep === 7 && grammarRules.length > 0 ? (
                <StageStep6Grammar
                  key={`7-${stepResetNonce}`}
                  grammarStageId={story.grammarStageId}
                  grammarRules={grammarRules}
                  grammarState={grammar}
                  showArabic={settings.showArabic}
                  showDraftArabic={settings.showDraftArabic}
                  stageIdOverride={story.id}
                  stepNumber={7}
                  sourcePrefix={`Stage ${story.partNumber} · Step 7`}
                  {...(session.stepState?.grammarShowingIntro !== undefined
                    ? { initialShowingIntro: session.stepState.grammarShowingIntro }
                    : {})}
                  initialItemIndex={session.stepState?.grammarItemIndex ?? 0}
                  onSaveGrammarProgress={updateGrammar}
                  onRecordCounts={(correct, total) =>
                    setSession((prev) => ({
                      ...prev,
                      grammarCorrectCount: correct,
                      grammarTotalCount: total,
                    }))
                  }
                  onProgressReport={(showingIntro, itemIdx, totalItems) =>
                    updateResumeMeta(itemIdx, totalItems, {
                      grammarShowingIntro: showingIntro,
                      grammarItemIndex: Math.max(0, itemIdx - 1),
                    })
                  }
                  onBackStep={() => advanceToStep(6)}
                  onCompleteStep={() => {
                    const gAcc =
                      session.grammarTotalCount > 0
                        ? Math.round(
                            (session.grammarCorrectCount / session.grammarTotalCount) * 100,
                          )
                        : 100;
                    advanceToStep(8, gAcc);
                  }}
                />
              ) : session.currentStep === 8 ? (
                <StageStep7FreeWriting
                  key={`8-${stepResetNonce}`}
                  story={story}
                  stepNumber={8}
                  targetWords={session.pickedWords}
                  initialDrafts={session.writingDrafts}
                  onSaveDrafts={(drafts) =>
                    setSession((prev) => ({
                      ...prev,
                      writingDrafts: drafts,
                      currentItemIndex: Math.max(
                        1,
                        drafts.filter((d) => d.trim().length > 0).length,
                      ),
                      currentItemTotal: Math.max(1, story.writingQuestions.length || 3),
                    }))
                  }
                  onBackStep={() => advanceToStep(7)}
                  onCompleteStep={() => advanceToStep(9, 100)}
                />
              ) : session.currentStep === 9 && !showingStageAnalysis ? (
                <StageStep8FreeSpeaking
                  key={`9-${stepResetNonce}`}
                  story={story}
                  stepNumber={9}
                  targetWords={session.pickedWords}
                  initialTranscript={session.speakingTranscript}
                  initialElapsedSec={session.speakingElapsedSec}
                  sessionPaused={timerStatus.paused}
                  onDraftProgress={(transcript, elapsedSec) =>
                    setSession((prev) => ({
                      ...prev,
                      speakingTranscript: transcript,
                      speakingElapsedSec: elapsedSec,
                    }))
                  }
                  onBackStep={() => advanceToStep(8)}
                  onFinishSpeaking={(transcript, elapsedSec) => {
                    setSession((prev) => ({
                      ...prev,
                      speakingTranscript: transcript,
                      speakingElapsedSec: elapsedSec,
                    }));
                    setShowingStageAnalysis(true);
                  }}
                />
              ) : session.currentStep === 9 && showingStageAnalysis ? (
                <StageAnalysisCard
                  key={`9a-${stepResetNonce}`}
                  stageTitle={story.title}
                  session={session}
                  transcript={session.speakingTranscript}
                  onSaveSpeakingReport={(rep: SpeakingReport) =>
                    setSession((prev) => ({ ...prev, speakingReport: rep }))
                  }
                  onSpeakAgain={() => {
                    setShowingStageAnalysis(false);
                    setSession((prev) => ({ ...prev, speakingReport: null }));
                  }}
                  onContinueToExam={() => {
                    setShowingStageAnalysis(false);
                    advanceToStep(10, 100);
                  }}
                />
              ) : session.currentStep === 10 && activeGrammarRule ? (
                <StageStep9FinalExam
                  key={`10-${stepResetNonce}`}
                  story={story}
                  stepNumber={10}
                  pickedWords={session.pickedWords}
                  words350={words350}
                  grammarRule={activeGrammarRule}
                  uiLang={lang}
                  showArabic={settings.showArabic}
                  showDraftArabic={settings.showDraftArabic}
                  hasNextPart={Boolean(nextPartId)}
                  initialQuestionIndex={session.stepState?.examQuestionIndex ?? 0}
                  initialAnswers={session.stepState?.examAnswers ?? {}}
                  onProgressReport={(idx, total, ans) =>
                    updateResumeMeta(idx, total, {
                      examQuestionIndex: Math.max(0, idx - 1),
                      examAnswers: ans,
                    })
                  }
                  onBackStep={() => advanceToStep(9)}
                  onFinishExam={(res, action) => void handleFinishStageExam(res, action)}
                />
              ) : (
                <div className="dh-simple-card mx-auto max-w-md p-6 text-center text-xs text-[#a8a2a3]">
                  Preparing step {session.currentStep}...
                </div>
              )}
            </Suspense>
          )}
        </StageBody>

        {!completionInfo && (
          <StageFooter
            footerStore={footerStore}
            timerController={timerController}
            fallbackStat={`${session.typingAccuracyPct}% ${pickUi(UI_STRINGS.session.accuracy, lang)}`}
            uiLang={lang}
            fallbackBackDisabled={session.currentStep <= 1}
            onFallbackBack={goBackPreviousStep}
            onFallbackPrimary={() => {
              if (session.currentStep < TOTAL_STAGE_STEPS) {
                advanceToStep(session.currentStep + 1);
              }
            }}
          />
        )}

        <SimpleConfirmDialog
          open={confirmRestartOpen}
          dir={lang === "ar" ? "rtl" : "ltr"}
          title={pickUi(UI_STRINGS.session.restartConfirmTitle, lang)}
          description={pickUi(UI_STRINGS.session.restartStepConfirmBody, lang)}
          onClose={() => setConfirmRestartOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.settings.cancel, lang),
              variant: "surface",
              onClick: () => setConfirmRestartOpen(false),
            },
            {
              label: pickUi(UI_STRINGS.session.restartStep, lang),
              variant: "primary",
              onClick: handleRestartThisStep,
            },
            {
              label: pickUi(UI_STRINGS.session.restartWholeStage, lang),
              variant: "danger",
              onClick: handleRestartWholeStage,
            },
          ]}
        />

        <SimpleConfirmDialog
          open={confirmBackOpen}
          dir={lang === "ar" ? "rtl" : "ltr"}
          title={pickUi(UI_STRINGS.session.exitConfirm, lang)}
          onClose={() => setConfirmBackOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.session.stayInStage, lang),
              variant: "surface",
              onClick: () => setConfirmBackOpen(false),
            },
            {
              label: pickUi(UI_STRINGS.session.leaveStage, lang),
              variant: "primary",
              onClick: () => {
                setConfirmBackOpen(false);
                handleExitImmediately();
              },
            },
          ]}
        />
      </StageRoot>
    </SessionWorkspaceProvider>
  );
}
