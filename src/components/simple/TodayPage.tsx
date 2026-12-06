import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Calendar, CheckCircle2 } from "lucide-react";
import { TodaySummaryCard } from "@/components/simple/TodaySummaryCard";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { aggregateDayActivity, getStudyDayKey } from "@/lib/simple/activity";
import { loadGrammarRules } from "@/lib/simple/data";
import type { GrammarRule } from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";

export function TodayPage() {
  const {
    settings,
    progress,
    myWords,
    mistakes,
    reports,
    activityEvents,
    dailyAggregates,
  } = useSimpleStore();
  const [grammarRules, setGrammarRules] = useState<GrammarRule[]>([]);

  useEffect(() => {
    let active = true;
    void loadGrammarRules().then((rules) => {
      if (active) setGrammarRules(rules);
    });
    return () => {
      active = false;
    };
  }, []);

  const lang = settings.uiLang;
  const todayKey = getStudyDayKey(Date.now(), settings.dayStartHour);
  const savedToday = dailyAggregates[todayKey];

  const todayReport = useMemo(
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

  const areaRows = useMemo(
    () =>
      Object.entries(todayReport.timeByAreaSec)
        .filter(([, sec]) => sec > 0)
        .sort((a, b) => b[1] - a[1]),
    [todayReport.timeByAreaSec],
  );
  const maxAreaSec = Math.max(60, ...areaRows.map(([, s]) => s));

  const skillRows = useMemo(
    () => Object.entries(todayReport.skillAccuracy),
    [todayReport.skillAccuracy],
  );

  const isEmpty =
    todayReport.activeMinutes === 0 &&
    todayReport.itemsAnswered === 0 &&
    todayReport.wordsAdded === 0 &&
    todayReport.wordsPracticed === 0 &&
    todayReport.writingWords === 0 &&
    todayReport.speakingSeconds === 0;

  return (
    <div className="dh-fade-up space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            to="/progress"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span dir={lang === "ar" ? "rtl" : "ltr"}>
              {pickUi(UI_STRINGS.progress.backToProgress, lang)}
            </span>
          </Link>
          <h1
            className="text-3xl font-extrabold tracking-tight text-[#f4f1f0]"
            dir={lang === "ar" ? "rtl" : "ltr"}
          >
            {pickUi(UI_STRINGS.progress.todayTitle, lang)}
          </h1>
          <p className="dh-simple-tabular text-xs text-[#a8a2a3]">
            Study day {todayKey} (resets at {String(settings.dayStartHour).padStart(2, "0")}:00)
          </p>
        </div>

        <Link
          to="/progress/day/$dayKey"
          params={{ dayKey: todayKey }}
          className="dh-simple-btn dh-simple-btn-surface h-10 px-4 text-xs"
        >
          <Calendar className="size-3.5" aria-hidden="true" />
          <span dir={lang === "ar" ? "rtl" : "ltr"}>
            {pickUi(UI_STRINGS.progress.endOfDayTitle, lang)}
          </span>
        </Link>
      </header>

      <TodaySummaryCard compact={false} showFinishButton showOpenTodayLink={false} />

      {isEmpty ? (
        <section className="dh-simple-card space-y-3 p-6 text-center">
          <p className="text-base font-bold text-[#f4f1f0]">No study activity logged yet today</p>
          <p className="text-sm text-[#a8a2a3]">
            Start a stage, practice words, run a grammar drill, or fix mistakes — every minute and
            answer updates here automatically.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link to="/learn" className="dh-simple-btn dh-simple-btn-primary px-5 text-xs">
              Start learning
            </Link>
            <Link to="/words" className="dh-simple-btn dh-simple-btn-surface px-4 text-xs">
              Review words
            </Link>
            <Link to="/mistakes" className="dh-simple-btn dh-simple-btn-surface px-4 text-xs">
              Mistakes bank
            </Link>
          </div>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="dh-simple-card space-y-3 p-5">
            <h2 className="text-sm font-bold text-[#f4f1f0]">Time by study area</h2>
            {areaRows.length === 0 ? (
              <p className="text-xs text-[#a8a2a3]">Active area seconds will appear as you study.</p>
            ) : (
              <div className="space-y-2.5">
                {areaRows.map(([area, sec]) => {
                  const widthPct = Math.max(4, Math.round((sec / maxAreaSec) * 100));
                  const mins = Math.max(1, Math.round(sec / 60));
                  return (
                    <div key={area} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="capitalize text-[#f4f1f0]">{area}</span>
                        <span className="dh-simple-tabular font-bold text-[#2fd37a]">
                          {sec < 60 ? `${sec}s` : `${mins}m`}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#0f0d0e]">
                        <div
                          className="h-full rounded-full bg-[#2fd37a]"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="dh-simple-card space-y-3 p-5">
            <h2 className="text-sm font-bold text-[#f4f1f0]">Skills & grammar accuracy today</h2>
            {skillRows.length === 0 && todayReport.grammarRulesTouched.length === 0 ? (
              <p className="text-xs text-[#a8a2a3]">
                Answer grammar, word, listening, reading, or exam items to see per-skill accuracy.
              </p>
            ) : (
              <div className="space-y-3">
                {skillRows.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {skillRows.map(([skill, stat]) => (
                      <div
                        key={skill}
                        className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs"
                      >
                        <p className="capitalize text-[#a8a2a3]">{skill}</p>
                        <p className="dh-simple-tabular text-base font-extrabold text-[#f4f1f0]">
                          {stat.accuracyPct}%
                        </p>
                        <p className="dh-simple-tabular text-[11px] text-[#5d5658]">
                          {stat.correct}/{stat.attempts} right
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {todayReport.grammarRulesTouched.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#a8a2a3]">Grammar rules practiced</p>
                    {todayReport.grammarRulesTouched.map((rule) => (
                      <Link
                        key={rule.ruleId}
                        to="/grammar/rule/$id"
                        params={{ id: String(rule.ruleId) }}
                        className="flex items-center justify-between rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 text-xs hover:border-[#2fd37a]"
                      >
                        <span className="font-semibold text-[#f4f1f0]">
                          Rule {rule.ruleId}: {rule.ruleTitle}
                        </span>
                        <span className="dh-simple-tabular font-bold text-[#2fd37a]">
                          {rule.accuracyPct}% ({rule.correct}/{rule.attempts})
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {savedToday?.finishedByUser && (
        <div className="dh-simple-card flex flex-wrap items-center justify-between gap-3 border-[#2fd37a]/40 p-4 text-xs">
          <div className="flex items-center gap-2 text-[#2fd37a]">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <span>Today&apos;s End-of-Day report is saved and ready to inspect.</span>
          </div>
          <Link
            to="/progress/day/$dayKey"
            params={{ dayKey: todayKey }}
            className="dh-simple-btn dh-simple-btn-surface h-9 px-3.5 text-xs"
          >
            Open End-of-Day Report
          </Link>
        </div>
      )}
    </div>
  );
}
