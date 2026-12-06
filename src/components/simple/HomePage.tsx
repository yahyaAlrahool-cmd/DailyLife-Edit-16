import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { loadStoryPart } from "@/lib/simple/data";
import {
  DAILY_GOAL_PRESETS,
  clampDailyGoalMinutes,
  computeStagesToday,
  describeStageResume,
  formatGoalLabel,
  getGreetingTimeSlot,
} from "@/lib/simple/plan";
import type { StoryPart } from "@/lib/simple/schemas";
import {
  shallowEqual,
  useSimpleStoreActions,
  useSimpleStoreSelector,
} from "@/lib/simple/store/useSimpleStore";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import { TodaySummaryCard } from "@/components/simple/TodaySummaryCard";

export function HomePage() {
  const { settings, progress, activeSession } = useSimpleStoreSelector(
    (s) => ({
      settings: s.settings,
      progress: s.progress,
      activeSession: s.stageStates[s.progress.activeStageId],
    }),
    shallowEqual,
  );
  const { updateSettings, saveStageState } = useSimpleStoreActions();
  const navigate = useNavigate();
  const [customOpen, setCustomOpen] = useState(
    !DAILY_GOAL_PRESETS.includes(settings.dailyGoalMinutes as (typeof DAILY_GOAL_PRESETS)[number]),
  );
  const [customVal, setCustomVal] = useState(String(settings.dailyGoalMinutes));
  const [slot, setSlot] = useState<"morning" | "afternoon" | "evening">("morning");
  const [activePart, setActivePart] = useState<StoryPart | null>(null);
  const [confirmStartOverOpen, setConfirmStartOverOpen] = useState(false);

  useEffect(() => {
    setSlot(getGreetingTimeSlot(new Date().getHours()));
  }, []);

  useEffect(() => {
    let active = true;
    void loadStoryPart(progress.activeStageId).then((part) => {
      if (active) setActivePart(part);
    });
    return () => {
      active = false;
    };
  }, [progress.activeStageId]);

  const lang = settings.uiLang;
  const greeting =
    slot === "morning"
      ? pickUi(UI_STRINGS.home.greetingMorning, lang)
      : slot === "afternoon"
        ? pickUi(UI_STRINGS.home.greetingAfternoon, lang)
        : pickUi(UI_STRINGS.home.greetingEvening, lang);

  const stagesToday = computeStagesToday(settings.dailyGoalMinutes);
  const resumeSummary = describeStageResume(activeSession, activePart, lang);

  function selectGoal(minutes: number) {
    const clamped = clampDailyGoalMinutes(minutes);
    setCustomOpen(false);
    setCustomVal(String(clamped));
    void updateSettings({ dailyGoalMinutes: clamped });
  }

  function applyCustom() {
    const clamped = clampDailyGoalMinutes(Number(customVal));
    setCustomVal(String(clamped));
    void updateSettings({ dailyGoalMinutes: clamped });
  }

  function handleContinue() {
    void navigate({ to: "/learn/level" });
  }

  function handleResumeStage() {
    if (!resumeSummary) return;
    void navigate({
      to: "/learn/session/$stageId",
      params: { stageId: resumeSummary.stageId },
      search: { step: resumeSummary.stepNumber },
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
    void navigate({
      to: "/learn/session/$stageId",
      params: { stageId: progress.activeStageId },
      search: { step: 1 },
    });
  }

  return (
    <div className="flex min-h-[65dvh] flex-col justify-center py-4 lg:py-8">
      <div className="max-w-2xl space-y-6">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[#2fd37a]" dir={lang === "ar" ? "rtl" : "ltr"}>
            {greeting}
          </p>
          <h1
            className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-5xl"
            dir={lang === "ar" ? "rtl" : "ltr"}
          >
            {pickUi(UI_STRINGS.home.question, lang)}
          </h1>
        </div>

        {/* Daily goal chips 30m..6h + Custom */}
        <div className="space-y-3">
          <div
            className="flex flex-wrap items-center gap-2.5"
            role="group"
            aria-label="Daily time goal"
          >
            {DAILY_GOAL_PRESETS.map((mins) => {
              const active = !customOpen && settings.dailyGoalMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  data-active={active ? "true" : "false"}
                  aria-pressed={active}
                  onClick={() => selectGoal(mins)}
                  className="dh-simple-pill dh-simple-tabular"
                >
                  {formatGoalLabel(mins)}
                </button>
              );
            })}
            <button
              type="button"
              data-active={customOpen ? "true" : "false"}
              aria-pressed={customOpen}
              onClick={() => setCustomOpen((v) => !v)}
              className="dh-simple-pill"
            >
              {pickUi(UI_STRINGS.home.customMinutes, lang)}
            </button>
          </div>

          {customOpen && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="custom-goal-minutes" className="text-sm text-[#a8a2a3]">
                Minutes (30–360):
              </label>
              <input
                id="custom-goal-minutes"
                type="number"
                min={30}
                max={360}
                step={15}
                value={customVal}
                onChange={(e) => setCustomVal(e.target.value)}
                className="dh-simple-tabular h-11 w-24 rounded-[12px] border border-[#2b2728] bg-[#1b1819] px-3 font-semibold text-[#f4f1f0]"
              />
              <button
                type="button"
                onClick={applyCustom}
                className="dh-simple-btn dh-simple-btn-surface"
              >
                Apply
              </button>
            </div>
          )}

          <p className="text-sm text-[#a8a2a3]" dir={lang === "ar" ? "rtl" : "ltr"}>
            {pickUi(UI_STRINGS.home.goalRangeNote, lang)}
            {stagesToday > 1
              ? ` · ${stagesToday} ${pickUi(UI_STRINGS.level.stagesToday, lang)}`
              : ""}
          </p>
        </div>

        {/* Saved Resume Card when stage session is in progress */}
        {resumeSummary && (
          <section
            aria-label="Resume saved stage"
            className="dh-simple-card flex flex-col justify-between gap-4 border-[#2fd37a]/50 p-5 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 space-y-1">
              <p
                className="text-xs font-semibold text-[#2fd37a]"
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                {pickUi(UI_STRINGS.home.picksUpAt, lang)}
              </p>
              <p
                className="text-base font-extrabold text-[#f4f1f0]"
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                {pickUi(UI_STRINGS.level.resumeStage, lang)}: {resumeSummary.headline}
              </p>
              <p className="text-xs text-[#a8a2a3]">{resumeSummary.stageTitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResumeStage}
                className="dh-simple-btn dh-simple-btn-primary h-10 px-4 text-xs"
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                <Play className="size-3.5" aria-hidden="true" />
                <span>{pickUi(UI_STRINGS.level.resumeStage, lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmStartOverOpen(true)}
                className="dh-simple-btn dh-simple-btn-surface h-10 px-3.5 text-xs"
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{pickUi(UI_STRINGS.level.startOverStage, lang)}</span>
              </button>
            </div>
          </section>
        )}

        {/* Big Continue button + resume indicator */}
        <div className="flex flex-col items-start gap-4 pt-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={handleContinue}
            className="dh-simple-btn dh-simple-btn-primary w-full px-8 text-base sm:w-auto"
          >
            {pickUi(UI_STRINGS.home.continueBtn, lang)}
          </button>
          <p className="text-sm text-[#a8a2a3]" dir={lang === "ar" ? "rtl" : "ltr"}>
            {pickUi(UI_STRINGS.home.picksUpAt, lang)}{" "}
            <span className="font-semibold text-[#f4f1f0]">
              {pickUi(UI_STRINGS.home.stageLabel, lang)} {progress.currentStageNumber}
            </span>
          </p>
        </div>

        <p className="text-sm text-[#5d5658]" dir={lang === "ar" ? "rtl" : "ltr"}>
          {pickUi(UI_STRINGS.home.swipeHint, lang)}
        </p>

        <TodaySummaryCard compact showFinishButton showOpenTodayLink />
      </div>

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
