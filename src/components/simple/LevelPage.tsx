import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Flame, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { SimpleDevControls } from "@/components/simple/SimpleDevControls";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import { LevelPlacementCard } from "@/components/simple/LevelPlacementCard";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { loadCatalog, loadStoryPart } from "@/lib/simple/data";
import { buildStagePlan, describeStageResume, formatGoalLabel } from "@/lib/simple/plan";
import type { CatalogItem, StoryPart } from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";

const LEVEL_ORDER = ["A1", "A2", "B1", "B2"] as const;

export function LevelPage() {
  const { settings, progress, myWords, stageStates, saveStageState } = useSimpleStore();
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [activePart, setActivePart] = useState<StoryPart | null>(null);
  const [confirmStartOverOpen, setConfirmStartOverOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void loadCatalog().then((list) => {
      if (active) setCatalog(list);
    });
    void loadStoryPart(progress.activeStageId).then((part) => {
      if (active) setActivePart(part);
    });
    return () => {
      active = false;
    };
  }, [progress.activeStageId]);

  const lang = settings.uiLang;
  const plan = buildStagePlan(settings.dailyGoalMinutes, Math.max(1, progress.currentStageNumber));
  const currentLevelIdx = LEVEL_ORDER.indexOf(progress.currentLevel);
  const nextLevel = LEVEL_ORDER[Math.min(LEVEL_ORDER.length - 1, currentLevelIdx + 1)] ?? "B2";

  const completedInLevel = progress.completedStageIds.length % 4;
  const levelPct =
    progress.completedStageIds.length >= 16
      ? 100
      : Math.min(95, Math.max(8, Math.round((completedInLevel / 4) * 100) || 12));

  const activeSession = stageStates[progress.activeStageId];
  const resumeSummary = describeStageResume(activeSession, activePart, lang);
  const isResume = Boolean(resumeSummary);

  const stageTitle = activePart?.title ?? "My First Day — Part 1";
  const previousParts = catalog
    .filter((item) => item.type !== "other")
    .flatMap((item) => item.parts)
    .filter((pid) => progress.completedStageIds.includes(pid));

  function handleStartStage(stageId: string, step?: number) {
    void navigate({
      to: "/learn/session/$stageId",
      params: { stageId },
      ...(step ? { search: { step } } : {}),
    });
  }

  function handleStartOverConfirmed() {
    const now = new Date().toISOString();
    void saveStageState({
      stageId: progress.activeStageId,
      currentStep: 1,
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
    });
    setConfirmStartOverOpen(false);
    toast.success(pickUi(UI_STRINGS.session.savedNotice, lang));
    handleStartStage(progress.activeStageId, 1);
  }

  return (
    <div className="space-y-8">
      {/* Level Banner + Progress to Next Level */}
      <section className="dh-simple-card p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#2fd37a]" dir={lang === "ar" ? "rtl" : "ltr"}>
              {pickUi(UI_STRINGS.level.currentLevel, lang)}
            </p>
            <div className="flex items-baseline gap-4">
              <span className="text-5xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-6xl">
                {progress.currentLevel}
              </span>
              <span className="dh-simple-tabular text-sm font-medium text-[#a8a2a3]">
                {levelPct}% {pickUi(UI_STRINGS.level.toNextLevel, lang)} ({nextLevel})
              </span>
            </div>
          </div>

          <div className="dh-simple-tabular flex flex-wrap items-center gap-4 text-sm text-[#a8a2a3]">
            <span className="inline-flex items-center gap-1.5">
              <Flame className="size-4 text-[#2fd37a]" aria-hidden="true" />
              <strong className="text-[#f4f1f0]">{progress.streakDays}</strong>{" "}
              {pickUi(UI_STRINGS.nav.days, lang)}
            </span>
            <span>
              <strong className="text-[#f4f1f0]">{myWords.length}</strong>{" "}
              {pickUi(UI_STRINGS.nav.words, lang)}
            </span>
            <span>
              <strong className="text-[#f4f1f0]">
                {formatGoalLabel(settings.dailyGoalMinutes)}
              </strong>{" "}
              goal
            </span>
          </div>
        </div>

        <div
          className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-[#0f0d0e]"
          role="progressbar"
          aria-valuenow={levelPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progress to next level"
        >
          <div
            className="dh-progress-fill h-full w-full rounded-full bg-[#2fd37a]"
            style={{ transform: `scaleX(${levelPct / 100})` }}
          />
        </div>
      </section>

      {/* ONE cell for Current Stage (direct Start / Resume entry) */}
      <section className="space-y-3" aria-labelledby="current-stage-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1
            id="current-stage-heading"
            className="text-xl font-extrabold text-[#f4f1f0]"
            dir={lang === "ar" ? "rtl" : "ltr"}
          >
            {pickUi(UI_STRINGS.level.currentStage, lang)}
          </h1>
          <span className="dh-simple-tabular text-sm text-[#a8a2a3]">
            {plan.stagesToday} {pickUi(UI_STRINGS.level.stagesToday, lang)} · ~
            {plan.perStageMinutes} min/stage
          </span>
        </div>

        <div className="dh-simple-card flex flex-col justify-between gap-5 border-[#2fd37a]/50 p-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#2fd37a]">
              <span>
                {pickUi(UI_STRINGS.home.stageLabel, lang)} {progress.currentStageNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activePart?.level ?? progress.currentLevel}</span>
              {plan.isCompact && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#ffb454]">
                    {pickUi(UI_STRINGS.level.compactMode, lang)}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-extrabold text-[#f4f1f0]">{stageTitle}</h2>
            <p className="text-sm text-[#a8a2a3]" dir={lang === "ar" ? "rtl" : "ltr"}>
              {resumeSummary
                ? `${pickUi(UI_STRINGS.level.resumeStage, lang)}: ${resumeSummary.headline}`
                : `${plan.steps.length} steps · ${activePart?.sentences.length ?? 13} sentences · ${plan.perStageMinutes} min`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleStartStage(progress.activeStageId, isResume ? activeSession?.currentStep : 1)
              }
              className="dh-simple-btn dh-simple-btn-primary px-7 text-base"
            >
              <Play className="size-4" aria-hidden="true" />
              <span>
                {isResume
                  ? pickUi(UI_STRINGS.level.resumeStage, lang)
                  : pickUi(UI_STRINGS.level.startStage, lang)}
              </span>
            </button>
            {isResume && (
              <button
                type="button"
                onClick={() => setConfirmStartOverOpen(true)}
                dir={lang === "ar" ? "rtl" : "ltr"}
                className="dh-simple-btn dh-simple-btn-surface text-xs"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{pickUi(UI_STRINGS.level.startOverStage, lang)}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      <LevelPlacementCard catalog={catalog} lang={lang} />

      {/* Today's Plan (steps with minutes) matching Stage 9 steps screenshot */}
      <section className="space-y-3" aria-labelledby="today-plan-heading">
        <h2
          id="today-plan-heading"
          className="text-xl font-extrabold text-[#f4f1f0]"
          dir={lang === "ar" ? "rtl" : "ltr"}
        >
          {pickUi(UI_STRINGS.level.todayPlan, lang)}
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {plan.steps.map((s) => (
            <div key={s.step} className="dh-simple-card flex flex-col justify-between gap-3 p-4">
              <div className="dh-simple-tabular inline-flex size-8 items-center justify-center rounded-[10px] bg-[#2fd37a] text-sm font-bold text-[#072213]">
                {s.step}
              </div>
              <div>
                <p className="text-sm font-bold text-[#f4f1f0]">
                  {lang === "ar" ? s.titleAr : s.titleEn}
                </p>
                <p className="dh-simple-tabular mt-1 text-xs text-[#a8a2a3]">
                  {s.plannedMinutes} min
                </p>
              </div>
            </div>
          ))}

          <div className="dh-simple-card flex flex-col justify-between gap-2 border-[#2fd37a]/60 p-4">
            <p className="text-sm font-bold text-[#f4f1f0]">Report</p>
            <p className="text-xs leading-relaxed text-[#a8a2a3]">
              Strengths, weak points, next steps. Words saved to My Words.
            </p>
          </div>
        </div>
      </section>

      {/* Small row of previous stages to revisit */}
      {previousParts.length > 0 && (
        <section className="space-y-3" aria-labelledby="prev-stages-heading">
          <h2
            id="prev-stages-heading"
            className="text-sm font-semibold text-[#a8a2a3]"
            dir={lang === "ar" ? "rtl" : "ltr"}
          >
            {pickUi(UI_STRINGS.level.previousStages, lang)}
          </h2>
          <div className="flex flex-wrap gap-2.5">
            {previousParts.map((pid) => (
              <Link
                key={pid}
                to="/learn/session/$stageId"
                params={{ stageId: pid }}
                className="dh-simple-btn dh-simple-btn-surface text-xs"
              >
                <RotateCcw className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
                <span>{pid}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <SimpleDevControls stageId={progress.activeStageId} />

      <SimpleConfirmDialog
        open={confirmStartOverOpen}
        title={pickUi(UI_STRINGS.level.startOverStage, lang)}
        description={pickUi(UI_STRINGS.session.restartSimpleConfirmBody, lang)}
        dir={lang === "ar" ? "rtl" : "ltr"}
        onClose={() => setConfirmStartOverOpen(false)}
        actions={[
          {
            label: pickUi(UI_STRINGS.settings.cancel, lang),
            onClick: () => setConfirmStartOverOpen(false),
            variant: "surface",
          },
          {
            label: pickUi(UI_STRINGS.level.startOverStage, lang),
            onClick: handleStartOverConfirmed,
            variant: "danger",
          },
        ]}
      />
    </div>
  );
}
