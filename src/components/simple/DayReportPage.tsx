import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  BotOff,
  CheckCircle2,
  Clock,
  Minus,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import {
  aggregateDayActivity,
  buildEndOfDayTutorPayload,
  getStudyDayKey,
} from "@/lib/simple/activity";
import { loadGrammarRules } from "@/lib/simple/data";
import { getAllReadingHistory, type ReadingHistoryEntry } from "@/lib/simple/reading-recorder";
import type { GrammarRule } from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { isLiveAiTutorEnabled, requestTutorChat } from "@/services/tutor";
import { ReadingProgressCard } from "@/components/simple/ReadingProgressCard";

export interface DayReportPageProps {
  dayKey: string;
}

function formatSignedDelta(value: number, unit = ""): string {
  if (value > 0) return `+${value}${unit}`;
  if (value < 0) return `${value}${unit}`;
  return `0${unit}`;
}

export function DayReportPage({ dayKey }: DayReportPageProps) {
  const { settings, progress, myWords, mistakes, reports, activityEvents, dailyAggregates } =
    useSimpleStore();
  const [grammarRules, setGrammarRules] = useState<GrammarRule[]>([]);
  const [readingHistory, setReadingHistory] = useState<ReadingHistoryEntry[]>([]);
  const [tutorNote, setTutorNote] = useState<{
    replyText: string;
    followUpQuestion: string | null;
    usedMock: boolean;
  } | null>(null);
  const [tutorNotice, setTutorNotice] = useState<string | null>(null);
  const [loadingTutorNote, setLoadingTutorNote] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setTutorNote(null);
    setTutorNotice(null);
    setLoadingTutorNote(false);
  }, [dayKey]);

  useEffect(() => {
    let active = true;
    void loadGrammarRules().then((rules) => {
      if (active) setGrammarRules(rules);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getAllReadingHistory().then((rows) => {
      if (active) setReadingHistory(rows);
    });
    return () => {
      active = false;
    };
  }, [dayKey]);

  const lang = settings.uiLang;
  const aiTutorEnabled = isLiveAiTutorEnabled();
  const todayKey = getStudyDayKey(Date.now(), settings.dayStartHour);
  const savedReport = dailyAggregates[dayKey];
  const hasEventsForDay = useMemo(
    () => activityEvents.some((ev) => ev.dayKey === dayKey),
    [activityEvents, dayKey],
  );
  const hasMinutesForDay = (progress.minutesByDay[dayKey] ?? 0) > 0;

  const computedLiveReport = useMemo(() => {
    if (savedReport && savedReport.finishedByUser && dayKey !== todayKey) {
      return savedReport;
    }
    if (dayKey !== todayKey && !hasEventsForDay && !hasMinutesForDay && !savedReport) {
      return null;
    }
    return aggregateDayActivity({
      dayKey,
      events: activityEvents,
      settings,
      progress,
      myWords,
      mistakes,
      reports,
      grammarRules,
      previousAggregates: dailyAggregates,
      finishedByUser: savedReport?.finishedByUser ?? false,
    });
  }, [
    savedReport,
    dayKey,
    todayKey,
    hasEventsForDay,
    hasMinutesForDay,
    activityEvents,
    settings,
    progress,
    myWords,
    mistakes,
    reports,
    grammarRules,
    dailyAggregates,
  ]);

  const report = savedReport && dayKey !== todayKey ? savedReport : computedLiveReport;
  const tutorPayload = useMemo(() => (report ? buildEndOfDayTutorPayload(report) : null), [report]);

  const savedDayKeys = useMemo(
    () =>
      Object.keys(dailyAggregates)
        .sort((a, b) => b.localeCompare(a))
        .slice(0, 7),
    [dailyAggregates],
  );

  const dayReadingAttempts = useMemo(
    () =>
      readingHistory.filter((entry) => {
        const ts = Date.parse(entry.startedAt);
        if (!Number.isFinite(ts)) return false;
        return getStudyDayKey(ts, settings.dayStartHour) === dayKey;
      }),
    [dayKey, readingHistory, settings.dayStartHour],
  );

  async function handleAskTutorNote() {
    if (!aiTutorEnabled || !tutorPayload || loadingTutorNote) return;
    setLoadingTutorNote(true);
    setTutorNotice(null);
    const compactSummary = [
      `Day ${tutorPayload.dayKey}:`,
      `${tutorPayload.activeMinutes}/${tutorPayload.goalMinutes} min (${tutorPayload.goalResult}), streak ${tutorPayload.streakDays}d.`,
      `Accuracy ${tutorPayload.overallAccuracyPct}% across ${tutorPayload.itemsAnswered} items, ${tutorPayload.stagesCompleted} stages, ${tutorPayload.stepsCompleted} steps.`,
      `Words learned ${tutorPayload.wordsLearned}, practiced ${tutorPayload.wordsPracticed}, typing ${tutorPayload.typingWpm} WPM (${tutorPayload.typingAccuracyPct}%).`,
      `Writing ${tutorPayload.writingWords}w, speaking ${tutorPayload.speakingMinutes}m, mistakes fixed ${tutorPayload.mistakesFixed}/${tutorPayload.mistakesCreated} new.`,
      tutorPayload.bestStrengths.length > 0
        ? `Strengths: ${tutorPayload.bestStrengths.map((s) => `${s.label} (${s.accuracyPct}%)`).join(", ")}.`
        : "",
      tutorPayload.worstWeakSpots.length > 0
        ? `Weak spots: ${tutorPayload.worstWeakSpots.map((w) => `${w.label} (${w.accuracyPct}%)`).join(", ")}.`
        : "",
      tutorPayload.tomorrowSuggestions.length > 0
        ? `Tomorrow: ${tutorPayload.tomorrowSuggestions.slice(0, 2).join("; ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 1450);

    try {
      const res = await requestTutorChat({
        message:
          `Write a concise 2-sentence encouraging End-of-Day coach note and 1 clear focus tip for tomorrow from this summary: ${compactSummary}`.slice(
            0,
            1180,
          ),
        currentUnitText: compactSummary,
      });
      if (!mountedRef.current) return;
      if (res.status === "resting") {
        setTutorNotice(res.fallbackMessage ?? "Tutor resting, continue with prepared exercises");
      } else if (res.usedMock && res.notice) {
        setTutorNotice(res.notice);
      }
      setTutorNote({
        replyText: res.data.replyText,
        followUpQuestion: res.data.followUpQuestion ?? null,
        usedMock: res.usedMock,
      });
    } catch {
      if (mountedRef.current) {
        setTutorNotice("Tutor resting, continue with prepared exercises");
      }
    } finally {
      if (mountedRef.current) {
        setLoadingTutorNote(false);
      }
    }
  }

  if (!report) {
    return (
      <div className="dh-fade-up space-y-6">
        <header className="space-y-1">
          <Link
            to="/progress"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>{pickUi(UI_STRINGS.progress.backToProgress, lang)}</span>
          </Link>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0]">
            {pickUi(UI_STRINGS.progress.endOfDayTitle, lang)} · {dayKey}
          </h1>
        </header>

        <section className="dh-simple-card space-y-3 p-6 text-center">
          <p className="text-base font-bold text-[#f4f1f0]">No saved data for {dayKey}</p>
          <p className="text-sm text-[#a8a2a3]">
            No study activity or saved End-of-Day report was recorded for this study day.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link to="/progress/today" className="dh-simple-btn dh-simple-btn-primary px-4 text-xs">
              Open Today
            </Link>
            <Link to="/progress" className="dh-simple-btn dh-simple-btn-surface px-4 text-xs">
              Back to Progress
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const areaEntries = Object.entries(report.timeByAreaSec)
    .filter(([, sec]) => sec > 0)
    .sort((a, b) => b[1] - a[1]);
  const maxAreaSec = Math.max(60, ...areaEntries.map(([, sec]) => sec));
  const skillEntries = Object.entries(report.skillAccuracy);
  const maxHourlySec = Math.max(60, ...report.hourlyTimeline.map((b) => b.activeSeconds));

  const verdictBorder =
    report.goalResult === "reached"
      ? "border-[#2fd37a]/60"
      : report.goalResult === "partly"
        ? "border-[#ffb454]/60"
        : "border-[#2b2728]";

  const verdictBadgeClass =
    report.goalResult === "reached"
      ? "bg-[#2fd37a] text-[#072213]"
      : report.goalResult === "partly"
        ? "bg-[#ffb454] text-[#221706]"
        : "bg-[#2b2728] text-[#f4f1f0]";

  const verdictBadgeLabel =
    report.goalResult === "reached"
      ? "Reached"
      : report.goalResult === "partly"
        ? "Partly reached"
        : "Not reached";

  return (
    <div className="dh-fade-up space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/progress"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span dir={lang === "ar" ? "rtl" : "ltr"}>
                {pickUi(UI_STRINGS.progress.backToProgress, lang)}
              </span>
            </Link>
            <Link
              to="/progress/today"
              className="text-xs font-semibold text-[#2fd37a] hover:underline"
            >
              {pickUi(UI_STRINGS.progress.openToday, lang)}
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-3xl font-extrabold tracking-tight text-[#f4f1f0]"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              {pickUi(UI_STRINGS.progress.endOfDayTitle, lang)}
            </h1>
            <span className="dh-simple-tabular rounded-md border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-xs font-bold text-[#a8a2a3]">
              {report.dayKey}
            </span>
            <span className="rounded-md border border-[#2b2728] bg-[#0f0d0e] px-2 py-0.5 text-[11px] font-bold text-[#2fd37a]">
              {report.finishedByUser ? "Saved" : "Live draft"}
            </span>
          </div>
        </div>

        {savedDayKeys.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {savedDayKeys.map((k) => (
              <Link
                key={k}
                to="/progress/day/$dayKey"
                params={{ dayKey: k }}
                className={`dh-simple-tabular rounded-md border px-2.5 py-1 text-xs font-bold ${
                  k === report.dayKey
                    ? "border-[#2fd37a] bg-[#2fd37a]/15 text-[#2fd37a]"
                    : "border-[#2b2728] bg-[#0f0d0e] text-[#a8a2a3] hover:text-[#f4f1f0]"
                }`}
              >
                {k.slice(5)}
              </Link>
            ))}
          </div>
        )}
      </header>

      {/* 1. Goal Result & Verdict */}
      <section className={`dh-simple-card space-y-4 p-5 ${verdictBorder}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-md px-2.5 py-0.5 text-xs font-extrabold ${verdictBadgeClass}`}
              >
                {verdictBadgeLabel}
              </span>
              <span className="dh-simple-tabular text-sm font-bold text-[#f4f1f0]">
                {report.activeMinutes} / {report.goalMinutes} min
              </span>
            </div>
            <p className="text-base font-bold text-[#f4f1f0]">{report.verdictLine}</p>
          </div>
          <div className="dh-simple-tabular flex flex-wrap gap-3 text-xs text-[#a8a2a3]">
            <span>
              <strong className="text-[#f4f1f0]">{report.stagesCompleted}</strong> stages
            </span>
            <span>
              <strong className="text-[#f4f1f0]">{report.stepsCompleted}</strong> steps
            </span>
            <span>
              <strong className="text-[#2fd37a]">{report.overallAccuracyPct}%</strong> accuracy (
              {report.itemsCorrect}/{report.itemsAnswered})
            </span>
            <span>
              <strong className="text-[#f4f1f0]">{report.wordsLearned}</strong> words learned
            </span>
          </div>
        </div>

        {/* Summary stat strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
              {report.wordsPicked} / {report.wordsAdded} / {report.wordsPracticed}
            </p>
            <p className="text-[11px] text-[#a8a2a3]">Picked / Added / Practiced</p>
          </div>
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#2fd37a]">
              {report.typingPhrasesCount > 0
                ? `${report.typingWpm} WPM · ${report.typingAccuracyPct}%`
                : "—"}
            </p>
            <p className="text-[11px] text-[#a8a2a3]">
              Typing ({report.typingPhrasesCount} phrases)
            </p>
          </div>
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
              {report.writingWords} words
            </p>
            <p className="text-[11px] text-[#a8a2a3]">
              Writing ({report.writingQuestionsAnswered} prompts)
            </p>
          </div>
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
              {report.speakingMinutes}m · {report.speakingWords}w
            </p>
            <p className="text-[11px] text-[#a8a2a3]">Speaking recorded</p>
          </div>
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#ffb454]">
              {report.mistakesFixed} / {report.mistakesImproved} / {report.mistakesCreated}
            </p>
            <p className="text-[11px] text-[#a8a2a3]">Fixed / Improved / New</p>
          </div>
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs">
            <p className="dh-simple-tabular text-lg font-extrabold text-[#f4f1f0]">
              {report.streakDays} days
            </p>
            <p className="text-[11px] text-[#a8a2a3]">Study streak</p>
          </div>
        </div>
      </section>

      {/* 2. Yesterday & 7-Day Average Comparison */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="dh-simple-card space-y-2 p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#f4f1f0]">
            <TrendingUp className="size-4 text-[#2fd37a]" aria-hidden="true" />
            <span>Compared to yesterday</span>
          </h2>
          {!report.comparisonYesterday.hasYesterdayData ? (
            <p className="text-xs text-[#a8a2a3]">
              No saved End-of-Day report for yesterday yet — check back tomorrow for day-over-day
              deltas.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">Minutes</p>
                <p className="dh-simple-tabular mt-1 flex items-center gap-1 text-base font-extrabold text-[#f4f1f0]">
                  {report.comparisonYesterday.activeMinutesDelta > 0 ? (
                    <ArrowUpRight className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
                  ) : report.comparisonYesterday.activeMinutesDelta < 0 ? (
                    <ArrowDownRight className="size-3.5 text-[#ff6b6b]" aria-hidden="true" />
                  ) : (
                    <Minus className="size-3.5 text-[#a8a2a3]" aria-hidden="true" />
                  )}
                  <span>
                    {formatSignedDelta(report.comparisonYesterday.activeMinutesDelta, "m")}
                  </span>
                </p>
              </div>
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">Accuracy</p>
                <p className="dh-simple-tabular mt-1 text-base font-extrabold text-[#f4f1f0]">
                  {report.comparisonYesterday.accuracyDelta === null
                    ? "—"
                    : formatSignedDelta(report.comparisonYesterday.accuracyDelta, "%")}
                </p>
              </div>
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">Words</p>
                <p className="dh-simple-tabular mt-1 text-base font-extrabold text-[#f4f1f0]">
                  {formatSignedDelta(report.comparisonYesterday.wordsDelta)}
                </p>
              </div>
            </div>
          )}
        </section>

        <section className="dh-simple-card space-y-2 p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#f4f1f0]">
            <Clock className="size-4 text-[#ffb454]" aria-hidden="true" />
            <span>Compared to 7-day average</span>
          </h2>
          {report.comparison7DayAvg.daysCount === 0 ? (
            <p className="text-xs text-[#a8a2a3]">
              Save at least one previous day report to compare against your 7-day rolling baseline.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">
                  Minutes (avg {report.comparison7DayAvg.avgMinutes}m)
                </p>
                <p className="dh-simple-tabular mt-1 text-base font-extrabold text-[#f4f1f0]">
                  {formatSignedDelta(report.comparison7DayAvg.activeMinutesDelta, "m")}
                </p>
              </div>
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">
                  Accuracy (avg{" "}
                  {report.comparison7DayAvg.avgAccuracy !== null
                    ? `${report.comparison7DayAvg.avgAccuracy}%`
                    : "—"}
                  )
                </p>
                <p className="dh-simple-tabular mt-1 text-base font-extrabold text-[#f4f1f0]">
                  {report.comparison7DayAvg.accuracyDelta === null
                    ? "—"
                    : formatSignedDelta(report.comparison7DayAvg.accuracyDelta, "%")}
                </p>
              </div>
              <div className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                <p className="text-[#a8a2a3]">Words ({report.comparison7DayAvg.daysCount}d)</p>
                <p className="dh-simple-tabular mt-1 text-base font-extrabold text-[#f4f1f0]">
                  {formatSignedDelta(report.comparison7DayAvg.wordsDelta)}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. Time Per Area & Skill/Grammar Accuracy */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="dh-simple-card space-y-3 p-5">
          <h2 className="text-sm font-bold text-[#f4f1f0]">Time spent per area</h2>
          {areaEntries.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">No area-specific seconds logged on this day.</p>
          ) : (
            <div className="space-y-2.5">
              {areaEntries.map(([area, sec]) => {
                const widthPct = Math.max(4, Math.round((sec / maxAreaSec) * 100));
                const mins = Math.round(sec / 60);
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
          <h2 className="text-sm font-bold text-[#f4f1f0]">Accuracy per skill & grammar rule</h2>
          {skillEntries.length === 0 && report.grammarRulesTouched.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">No answered skill or rule items logged today.</p>
          ) : (
            <div className="space-y-3">
              {skillEntries.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {skillEntries.map(([skill, stat]) => (
                    <div
                      key={skill}
                      className="rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-2.5 text-xs"
                    >
                      <p className="capitalize text-[#a8a2a3]">{skill}</p>
                      <p className="dh-simple-tabular text-base font-extrabold text-[#f4f1f0]">
                        {stat.accuracyPct}%
                      </p>
                      <p className="dh-simple-tabular text-[11px] text-[#5d5658]">
                        {stat.correct}/{stat.attempts}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {report.grammarRulesTouched.length > 0 && (
                <div className="space-y-1.5">
                  {report.grammarRulesTouched.map((r) => (
                    <Link
                      key={r.ruleId}
                      to="/grammar/rule/$id"
                      params={{ id: String(r.ruleId) }}
                      className="flex items-center justify-between rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 text-xs hover:border-[#2fd37a]"
                    >
                      <span className="font-semibold text-[#f4f1f0]">
                        Rule {r.ruleId}: {r.ruleTitle}
                      </span>
                      <span className="dh-simple-tabular font-bold text-[#2fd37a]">
                        {r.accuracyPct}% ({r.correct}/{r.attempts})
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ReadingProgressCard attempts={dayReadingAttempts} />

      {/* 4. Best 3 Strengths & Worst 3 Weak Spots */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="dh-simple-card space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#2fd37a]">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <span>Best 3 strengths</span>
          </h2>
          {report.bestStrengths.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">
              Answer practice or exam items to highlight your top words and rules.
            </p>
          ) : (
            <ul className="space-y-2">
              {report.bestStrengths.map((s, idx) => (
                <li
                  key={`${s.label}-${idx}`}
                  className="rounded-[10px] border border-[#2fd37a]/30 bg-[#0f0d0e] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#f4f1f0]">{s.label}</span>
                    <span className="dh-simple-tabular font-extrabold text-[#2fd37a]">
                      {s.accuracyPct}%
                    </span>
                  </div>
                  <p className="mt-1 text-[#a8a2a3]">{s.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dh-simple-card space-y-3 p-5">
          <h2 className="text-sm font-bold text-[#ffb454]">Worst 3 weak spots</h2>
          {report.worstWeakSpots.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">No weak spots flagged for this day.</p>
          ) : (
            <ul className="space-y-2">
              {report.worstWeakSpots.map((w, idx) => (
                <li
                  key={`${w.label}-${idx}`}
                  className="rounded-[10px] border border-[#ffb454]/30 bg-[#0f0d0e] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#f4f1f0]">{w.label}</span>
                    <span className="dh-simple-tabular font-extrabold text-[#ffb454]">
                      {w.accuracyPct}%
                    </span>
                  </div>
                  <p className="mt-1 text-[#a8a2a3]">{w.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 5. What Improved, What Needs Work, Tomorrow Suggestions */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="dh-simple-card space-y-2.5 p-5">
          <h2 className="text-sm font-bold text-[#f4f1f0]">What improved</h2>
          {report.whatImproved.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">
              Fixed mistakes, Strong words, and typing wins appear here.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs text-[#d6d1d2]">
              {report.whatImproved.map((line, i) => (
                <li key={i} className="rounded-[8px] border border-[#2b2728] bg-[#0f0d0e] p-2.5">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dh-simple-card space-y-2.5 p-5">
          <h2 className="text-sm font-bold text-[#f4f1f0]">What needs work</h2>
          {report.whatNeedsWork.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">Nothing urgent flagged right now.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-[#d6d1d2]">
              {report.whatNeedsWork.map((line, i) => (
                <li key={i} className="rounded-[8px] border border-[#2b2728] bg-[#0f0d0e] p-2.5">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dh-simple-card space-y-2.5 p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#2fd37a]">
            <Sparkles className="size-4" aria-hidden="true" />
            <span>Tomorrow</span>
          </h2>
          <div className="space-y-1.5">
            {report.tomorrowSuggestions.map((sug) => {
              const ruleMatch = /^\/grammar\/rule\/(\d+)$/.exec(sug.route);
              if (ruleMatch) {
                return (
                  <Link
                    key={sug.id}
                    to="/grammar/rule/$id"
                    params={{ id: ruleMatch[1]! }}
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-2.5 text-xs hover:border-[#2fd37a]"
                  >
                    <span className="text-[#f4f1f0]">{sug.text}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-[#2fd37a]" aria-hidden="true" />
                  </Link>
                );
              }
              return (
                <Link
                  key={sug.id}
                  to={sug.route as "/learn" | "/words" | "/mistakes" | "/grammar"}
                  className="flex items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] p-2.5 text-xs hover:border-[#2fd37a]"
                >
                  <span className="text-[#f4f1f0]">{sug.text}</span>
                  <ArrowRight className="size-3.5 shrink-0 text-[#2fd37a]" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </section>
      </div>

      {/* 6. 24-Hour Study Timeline */}
      <section className="dh-simple-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#f4f1f0]">24-hour study timeline</h2>
          <span className="dh-simple-tabular text-xs text-[#a8a2a3]">
            Ordered from day boundary {String(settings.dayStartHour).padStart(2, "0")}:00
          </span>
        </div>
        <div className="grid grid-cols-12 gap-1.5 pt-2 sm:grid-cols-[repeat(24,minmax(0,1fr))]">
          {report.hourlyTimeline.map((bucket, idx) => {
            const hPct =
              bucket.activeSeconds > 0
                ? Math.max(12, Math.round((bucket.activeSeconds / maxHourlySec) * 100))
                : 4;
            return (
              <div
                key={bucket.hour}
                title={`${bucket.label}: ${bucket.activeMinutes}m (${bucket.activeSeconds}s)`}
                className="flex flex-col items-center gap-1"
              >
                <div className="flex h-20 w-full items-end rounded-[4px] bg-[#0f0d0e] p-0.5">
                  <div
                    className="w-full rounded-[3px]"
                    style={{
                      height: `${hPct}%`,
                      backgroundColor: bucket.activeSeconds > 0 ? "#2fd37a" : "#2b2728",
                    }}
                  />
                </div>
                <span className="dh-simple-tabular text-[10px] text-[#a8a2a3]">
                  {idx % 3 === 0 ? bucket.label.slice(0, 2) : ""}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 7. End-of-Day Tutor Note (live when VITE_ENABLE_LIVE_AI_TUTOR=true; disabled off mode otherwise) */}
      <section className="dh-simple-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[#f4f1f0]">Tutor note</h2>
              <span
                data-testid="day-report-tutor-badge"
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                  aiTutorEnabled && (!tutorNote || !tutorNote.usedMock)
                    ? "border-[#2fd37a]/40 bg-[#2fd37a]/10 text-[#2fd37a]"
                    : "border-[#2b2728] bg-[#0f0d0e] text-[#a8a2a3]"
                }`}
              >
                {aiTutorEnabled
                  ? tutorNote?.usedMock
                    ? "Prepared fallback"
                    : "Live AI tutor"
                  : pickUi(UI_STRINGS.progress.aiTutorOff, lang)}
              </span>
            </div>
            <p className="text-xs text-[#a8a2a3]">
              Summary-only payload ready ({tutorPayload ? tutorPayload.dayKey : report.dayKey} ·{" "}
              {tutorPayload ? Object.keys(tutorPayload).length : 0} summary fields, zero raw
              events).
            </p>
          </div>

          {aiTutorEnabled ? (
            <button
              type="button"
              disabled={loadingTutorNote || !tutorPayload}
              onClick={() => void handleAskTutorNote()}
              data-tutor-summary-ready={tutorPayload ? "true" : "false"}
              className="dh-simple-btn dh-simple-btn-primary px-4 text-xs"
            >
              <Bot className="size-4" aria-hidden="true" />
              <span dir={lang === "ar" ? "rtl" : "ltr"}>
                {loadingTutorNote
                  ? "Writing note..."
                  : pickUi(UI_STRINGS.progress.askTutorNote, lang)}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled
              aria-disabled="true"
              data-tutor-summary-ready={tutorPayload ? "true" : "false"}
              className="dh-simple-btn dh-simple-btn-surface cursor-not-allowed px-4 text-xs opacity-60"
            >
              <BotOff className="size-4" aria-hidden="true" />
              <span dir={lang === "ar" ? "rtl" : "ltr"}>
                {pickUi(UI_STRINGS.progress.askTutorNote, lang)} (
                {pickUi(UI_STRINGS.progress.aiTutorOff, lang)})
              </span>
            </button>
          )}
        </div>

        {tutorNotice && (
          <p
            data-testid="day-report-tutor-notice"
            className="rounded-[10px] border border-[#ffb454]/50 bg-[#0f0d0e] px-3 py-2 text-xs text-[#ffb454]"
          >
            {tutorNotice}
          </p>
        )}

        {tutorNote && (
          <div
            data-testid="day-report-tutor-note"
            className="space-y-1.5 rounded-[12px] border border-[#2fd37a]/40 bg-[#0f0d0e] p-4 text-xs leading-relaxed text-[#f4f1f0]"
          >
            <p>{tutorNote.replyText}</p>
            {tutorNote.followUpQuestion && (
              <p className="font-semibold text-[#2fd37a]">{tutorNote.followUpQuestion}</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
