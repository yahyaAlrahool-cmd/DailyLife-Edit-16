import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Flame, Sparkles } from "lucide-react";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import {
  aggregateDayActivity,
  buildAndSaveDailyAggregate,
  getStudyDayKey,
} from "@/lib/simple/activity";
import { loadGrammarRules } from "@/lib/simple/data";
import type { GrammarRule } from "@/lib/simple/schemas";
import { globalActivityTracker } from "@/lib/simple/activity/tracker";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";

export interface TodaySummaryCardProps {
  compact?: boolean;
  showFinishButton?: boolean;
  showOpenTodayLink?: boolean;
  onFinished?: (dayKey: string) => void;
}

export function TodaySummaryCard({
  compact = false,
  showFinishButton = true,
  showOpenTodayLink = true,
  onFinished,
}: TodaySummaryCardProps) {
  const { settings, progress, myWords, mistakes, reports, activityEvents, dailyAggregates } =
    useSimpleStore();
  const navigate = useNavigate();
  const [grammarRules, setGrammarRules] = useState<GrammarRule[]>([]);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    let active = true;
    void loadGrammarRules().then((rules) => {
      if (active) setGrammarRules(rules);
    });
    return () => {
      active = false;
    };
  }, []);

  const todayKey = getStudyDayKey(Date.now(), settings.dayStartHour);
  const savedToday = dailyAggregates[todayKey];

  const todaySummary = useMemo(
    () =>
      aggregateDayActivity({
        dayKey: todayKey,
        events: activityEvents,
        settings,
        progress,
        myWords,
        mistakes,
        reports,
        grammarRules,
        previousAggregates: dailyAggregates,
        finishedByUser: savedToday?.finishedByUser ?? false,
      }),
    [
      todayKey,
      activityEvents,
      settings,
      progress,
      myWords,
      mistakes,
      reports,
      grammarRules,
      dailyAggregates,
      savedToday?.finishedByUser,
    ],
  );

  const lang = settings.uiLang;
  const pct = Math.min(
    100,
    Math.round((todaySummary.activeMinutes / Math.max(1, todaySummary.goalMinutes)) * 100),
  );
  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - pct / 100);

  const goalBadgeColor =
    todaySummary.goalResult === "reached"
      ? "border-[#2fd37a]/50 bg-[#2fd37a]/15 text-[#2fd37a]"
      : todaySummary.goalResult === "partly"
        ? "border-[#ffb454]/50 bg-[#ffb454]/15 text-[#ffb454]"
        : "border-[#2b2728] bg-[#0f0d0e] text-[#a8a2a3]";

  const goalResultLabel =
    todaySummary.goalResult === "reached"
      ? "Goal reached"
      : todaySummary.goalResult === "partly"
        ? "Partly reached"
        : "In progress";

  async function handleFinishMyDay() {
    if (finishing) return;
    setFinishing(true);
    try {
      globalActivityTracker.flushNow();
      const saved = await buildAndSaveDailyAggregate({
        dayKey: todayKey,
        finishedByUser: true,
        grammarRules,
      });
      globalActivityTracker.clearPrompt();
      if (onFinished) {
        onFinished(saved.dayKey);
      } else {
        void navigate({
          to: "/progress/day/$dayKey",
          params: { dayKey: saved.dayKey },
        });
      }
    } finally {
      setFinishing(false);
    }
  }

  return (
    <section
      aria-label="Today's study summary"
      className="dh-simple-card space-y-4 p-5"
      data-testid="today-summary-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {/* Circular SVG goal ring */}
          <div className="relative flex size-20 shrink-0 items-center justify-center">
            <svg className="size-20 -rotate-90" viewBox="0 0 72 72" aria-hidden="true">
              <circle cx="36" cy="36" r={ringRadius} fill="none" stroke="#2b2728" strokeWidth="7" />
              <circle
                cx="36"
                cy="36"
                r={ringRadius}
                fill="none"
                stroke={todaySummary.goalResult === "reached" ? "#2fd37a" : "#ffb454"}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="dh-simple-tabular text-sm font-extrabold text-[#f4f1f0]">
                {pct}%
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className="text-base font-extrabold text-[#f4f1f0]"
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                {pickUi(UI_STRINGS.progress.todayTitle, lang)}
              </h2>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${goalBadgeColor}`}
              >
                {goalResultLabel}
              </span>
            </div>
            <p className="dh-simple-tabular text-sm text-[#a8a2a3]">
              <strong className="text-[#f4f1f0]">{todaySummary.activeMinutes}</strong> /{" "}
              {todaySummary.goalMinutes} min · {todayKey}
            </p>
            <p className="text-xs text-[#a8a2a3]">{todaySummary.verdictLine}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showOpenTodayLink && (
            <Link
              to="/progress/today"
              className="dh-simple-btn dh-simple-btn-surface h-10 px-4 text-xs"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              {pickUi(UI_STRINGS.progress.openToday, lang)}
            </Link>
          )}
          {showFinishButton && (
            <button
              type="button"
              onClick={() => void handleFinishMyDay()}
              disabled={finishing}
              className="dh-simple-btn dh-simple-btn-primary h-10 px-4 text-xs"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              <span>{finishing ? "Saving..." : pickUi(UI_STRINGS.progress.finishMyDay, lang)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Metrics grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
            {todaySummary.stagesCompleted} / {todaySummary.stepsCompleted}
          </p>
          <p className="text-[11px] text-[#a8a2a3]">Stages / steps</p>
        </div>

        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular text-lg font-extrabold text-[#2fd37a]">
            {todaySummary.itemsAnswered > 0 ? `${todaySummary.overallAccuracyPct}%` : "—"}
          </p>
          <p className="text-[11px] text-[#a8a2a3]">{todaySummary.itemsAnswered} items answered</p>
        </div>

        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
            +{todaySummary.wordsAdded} / {todaySummary.wordsPracticed}
          </p>
          <p className="text-[11px] text-[#a8a2a3]">Words added / practiced</p>
        </div>

        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
            {todaySummary.typingPhrasesCount > 0 ? `${todaySummary.typingWpm} WPM` : "—"}
          </p>
          <p className="text-[11px] text-[#a8a2a3]">
            {todaySummary.typingPhrasesCount > 0
              ? `Typing ${todaySummary.typingAccuracyPct}%`
              : "Typing speed"}
          </p>
        </div>

        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
            {todaySummary.writingWords}w · {todaySummary.speakingMinutes}m
          </p>
          <p className="text-[11px] text-[#a8a2a3]">Writing & speaking</p>
        </div>

        <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
          <p className="dh-simple-tabular flex items-center gap-1 text-lg font-extrabold text-[#ffb454]">
            <span>{todaySummary.mistakesFixed}</span>
            <span className="text-xs text-[#a8a2a3]">
              / {todaySummary.mistakesImproved} imp · {todaySummary.mistakesCreated} new
            </span>
          </p>
          <p className="text-[11px] text-[#a8a2a3]">Mistakes fixed</p>
        </div>
      </div>

      {/* Grammar rules touched + streak */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2b2728] pt-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 font-semibold text-[#a8a2a3]">
            <Sparkles className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
            Grammar rules touched:
          </span>
          {todaySummary.grammarRulesTouched.length === 0 ? (
            <span className="text-[#5d5658]">None yet today</span>
          ) : (
            todaySummary.grammarRulesTouched.map((rule) => (
              <Link
                key={rule.ruleId}
                to="/grammar/rule/$id"
                params={{ id: String(rule.ruleId) }}
                className="dh-simple-tabular rounded-md border border-[#2b2728] bg-[#0f0d0e] px-2 py-0.5 text-[11px] font-bold text-[#f4f1f0] hover:border-[#2fd37a]"
              >
                R{rule.ruleId}: {rule.accuracyPct}%
              </Link>
            ))
          )}
        </div>
        <span className="dh-simple-tabular flex items-center gap-1 font-bold text-[#ffb454]">
          <Flame className="size-3.5" aria-hidden="true" />
          {todaySummary.streakDays}d streak
        </span>
      </div>
    </section>
  );
}
