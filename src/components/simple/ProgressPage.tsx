import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Calendar } from "lucide-react";
import { TodaySummaryCard } from "@/components/simple/TodaySummaryCard";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { getStudyDayKey, listRecentDayKeys } from "@/lib/simple/activity";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";

type ChartSeriesPoint = {
  dayKey: string;
  minutes: number;
  accuracyPct: number | null;
  wordsLearned: number;
  mistakesResolved: number;
  hasReport: boolean;
};

export function ProgressPage() {
  const {
    myWords,
    mistakes,
    progress,
    reports,
    grammar,
    settings,
    activityEvents,
    dailyAggregates,
  } = useSimpleStore();
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const lang = settings.uiLang;

  const recent5 = useMemo(() => reports.slice(-5), [reports]);

  const avgAccuracy = useMemo(() => {
    if (reports.length === 0) return 0;
    const sum = reports.reduce((acc, r) => acc + r.overallAccuracyPct, 0);
    return Math.round(sum / reports.length);
  }, [reports]);

  const todayKey = getStudyDayKey(Date.now(), settings.dayStartHour);

  const chartSeries = useMemo<ChartSeriesPoint[]>(() => {
    const keys = listRecentDayKeys(todayKey, rangeDays);
    return keys.map((dayKey) => {
      const saved = dailyAggregates[dayKey];
      if (saved) {
        return {
          dayKey,
          minutes: saved.activeMinutes,
          accuracyPct: saved.itemsAnswered > 0 ? saved.overallAccuracyPct : null,
          wordsLearned: saved.wordsLearned,
          mistakesResolved: saved.mistakesFixed + saved.mistakesImproved,
          hasReport: true,
        };
      }

      const dayEvents = activityEvents.filter((e) => e.dayKey === dayKey);
      let activeSec = 0;
      let itemsAnswered = 0;
      let itemsCorrect = 0;
      let mistakesResolved = 0;
      const wordsSet = new Set<string>();
      for (const ev of dayEvents) {
        if (ev.type === "active_time") activeSec += ev.seconds ?? 0;
        if (ev.type === "item_answered") {
          itemsAnswered += 1;
          if (ev.correct) itemsCorrect += 1;
        }
        if ((ev.type === "word_added" || ev.type === "word_practiced") && ev.word) {
          wordsSet.add(ev.word.toLowerCase());
        }
        if (ev.type === "mistake_fixed" || ev.type === "mistake_improved") {
          mistakesResolved += 1;
        }
      }

      const fallbackMins = progress.minutesByDay[dayKey] ?? 0;
      const minutes = activeSec > 0 ? Math.round(activeSec / 60) : fallbackMins;
      return {
        dayKey,
        minutes,
        accuracyPct:
          itemsAnswered > 0 ? Math.round((itemsCorrect / itemsAnswered) * 100) : null,
        wordsLearned: wordsSet.size,
        mistakesResolved,
        hasReport: dayEvents.length > 0 || fallbackMins > 0,
      };
    });
  }, [todayKey, rangeDays, dailyAggregates, activityEvents, progress.minutesByDay]);

  const maxMinutesBar = Math.max(
    settings.dailyGoalMinutes,
    ...chartSeries.map((d) => d.minutes),
    30,
  );
  const maxWordsMistakes = Math.max(
    4,
    ...chartSeries.map((d) => Math.max(d.wordsLearned, d.mistakesResolved)),
  );

  const accuracyPoints = useMemo(() => {
    const withData = chartSeries
      .map((pt, index) => ({ ...pt, index }))
      .filter((pt) => pt.accuracyPct !== null);
    return withData;
  }, [chartSeries]);

  const polylinePoints = useMemo(() => {
    if (accuracyPoints.length === 0) return "";
    const width = 320;
    const height = 96;
    const denom = Math.max(1, chartSeries.length - 1);
    return accuracyPoints
      .map((pt) => {
        const x = Math.round((pt.index / denom) * width);
        const y = Math.round(height - ((pt.accuracyPct ?? 0) / 100) * (height - 16) - 8);
        return `${x},${y}`;
      })
      .join(" ");
  }, [accuracyPoints, chartSeries.length]);

  const savedReportsList = useMemo(
    () =>
      Object.values(dailyAggregates)
        .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
        .slice(0, 10),
    [dailyAggregates],
  );

  return (
    <div className="dh-fade-up space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div dir={lang === "ar" ? "rtl" : "ltr"}>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
            {pickUi(UI_STRINGS.progress.title, lang)}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/progress/today"
            className="dh-simple-btn dh-simple-btn-surface h-10 px-4 text-xs"
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            <span dir={lang === "ar" ? "rtl" : "ltr"}>
              {pickUi(UI_STRINGS.progress.openToday, lang)}
            </span>
          </Link>
        </div>
      </header>

      {/* Today's live study summary + Finish my day */}
      <TodaySummaryCard compact={false} showFinishButton showOpenTodayLink />

      {/* Top Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="dh-simple-card p-5">
          <p className="dh-simple-tabular text-4xl font-extrabold text-[#f4f1f0]">
            {myWords.length}
          </p>
          <p dir={lang === "ar" ? "rtl" : "ltr"} className="mt-1 text-xs text-[#a8a2a3]">
            {pickUi(UI_STRINGS.progress.wordsLearned, lang)}
          </p>
        </div>
        <div className="dh-simple-card p-5">
          <p className="dh-simple-tabular text-4xl font-extrabold text-[#f4f1f0]">
            {progress.streakDays}
          </p>
          <p dir={lang === "ar" ? "rtl" : "ltr"} className="mt-1 text-xs text-[#a8a2a3]">
            {pickUi(UI_STRINGS.progress.dayStreak, lang)}
          </p>
        </div>
        <div className="dh-simple-card p-5">
          <p className="dh-simple-tabular text-4xl font-extrabold text-[#f4f1f0]">
            {reports.length > 0 ? `${avgAccuracy}%` : "—"}
          </p>
          <p dir={lang === "ar" ? "rtl" : "ltr"} className="mt-1 text-xs text-[#a8a2a3]">
            {pickUi(UI_STRINGS.progress.accuracy, lang)}
          </p>
        </div>
        <Link
          to="/mistakes"
          className="dh-simple-card flex flex-col justify-between p-5 hover:border-[#2fd37a]"
        >
          <p className="dh-simple-tabular text-4xl font-extrabold text-[#ffb454]">
            {mistakes.length}
          </p>
          <p className="mt-1 text-xs text-[#a8a2a3]">Mistakes bank</p>
        </Link>
      </div>

      {/* 7-day / 30-day charts */}
      <section className="dh-simple-card space-y-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#f4f1f0]">
              Daily trends ({rangeDays} days)
            </h2>
            <p className="text-xs text-[#a8a2a3]">
              Click any day bar or point to open that day&apos;s End-of-Day report.
            </p>
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Chart range">
            <button
              type="button"
              onClick={() => setRangeDays(7)}
              aria-pressed={rangeDays === 7}
              data-active={rangeDays === 7 ? "true" : "false"}
              className="dh-simple-pill h-9 px-3 text-xs"
            >
              7 days
            </button>
            <button
              type="button"
              onClick={() => setRangeDays(30)}
              aria-pressed={rangeDays === 30}
              data-active={rangeDays === 30 ? "true" : "false"}
              className="dh-simple-pill h-9 px-3 text-xs"
            >
              30 days
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Chart 1: Minutes per day */}
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-[#f4f1f0]">Minutes per day</span>
              <span className="dh-simple-tabular text-[#a8a2a3]">
                Goal {settings.dailyGoalMinutes}m
              </span>
            </div>
            <div className="flex h-28 items-end gap-1 pt-2">
              {chartSeries.map((pt) => {
                const h =
                  pt.minutes > 0
                    ? Math.max(10, Math.round((pt.minutes / maxMinutesBar) * 96))
                    : 4;
                const reached = pt.minutes >= settings.dailyGoalMinutes;
                return (
                  <Link
                    key={pt.dayKey}
                    to="/progress/day/$dayKey"
                    params={{ dayKey: pt.dayKey }}
                    title={`${pt.dayKey}: ${pt.minutes} min`}
                    aria-label={`${pt.dayKey}: ${pt.minutes} minutes`}
                    className="flex flex-1 flex-col items-center justify-end gap-1"
                  >
                    <div
                      className="w-full rounded-[4px] transition-opacity hover:opacity-80"
                      style={{
                        height: `${h}px`,
                        backgroundColor:
                          pt.minutes === 0 ? "#2b2728" : reached ? "#2fd37a" : "#ffb454",
                      }}
                    />
                    {rangeDays === 7 && (
                      <span className="dh-simple-tabular text-[10px] text-[#a8a2a3]">
                        {pt.dayKey.slice(8)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Chart 2: Accuracy trend (SVG) */}
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-[#f4f1f0]">Accuracy trend</span>
              <span className="text-[#a8a2a3]">0–100%</span>
            </div>
            {accuracyPoints.length === 0 ? (
              <div className="flex h-28 items-center justify-center text-xs text-[#5d5658]">
                Answer items or finish stages to chart daily accuracy.
              </div>
            ) : (
              <div className="space-y-2">
                <svg viewBox="0 0 320 96" className="h-24 w-full overflow-visible">
                  <line x1="0" y1="48" x2="320" y2="48" stroke="#2b2728" strokeDasharray="3 3" />
                  {accuracyPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#2fd37a"
                      strokeWidth="2.5"
                      points={polylinePoints}
                    />
                  )}
                  {accuracyPoints.map((pt) => {
                    const denom = Math.max(1, chartSeries.length - 1);
                    const cx = Math.round((pt.index / denom) * 320);
                    const cy = Math.round(96 - ((pt.accuracyPct ?? 0) / 100) * 80 - 8);
                    return (
                      <circle
                        key={pt.dayKey}
                        cx={cx}
                        cy={cy}
                        r="4"
                        fill="#2fd37a"
                        stroke="#0f0d0e"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </svg>
                <div className="flex flex-wrap gap-1">
                  {accuracyPoints.slice(-5).map((pt) => (
                    <Link
                      key={pt.dayKey}
                      to="/progress/day/$dayKey"
                      params={{ dayKey: pt.dayKey }}
                      className="dh-simple-tabular rounded border border-[#2b2728] px-1.5 py-0.5 text-[10px] text-[#a8a2a3] hover:border-[#2fd37a] hover:text-[#f4f1f0]"
                    >
                      {pt.dayKey.slice(5)}: {pt.accuracyPct}%
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Chart 3: Words & mistakes resolved */}
          <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-[#f4f1f0]">Words & mistakes</span>
              <span className="text-[#a8a2a3]">Learned · Fixed</span>
            </div>
            <div className="flex h-28 items-end gap-1 pt-2">
              {chartSeries.map((pt) => {
                const wordsH =
                  pt.wordsLearned > 0
                    ? Math.max(8, Math.round((pt.wordsLearned / maxWordsMistakes) * 90))
                    : 3;
                const mistakesH =
                  pt.mistakesResolved > 0
                    ? Math.max(8, Math.round((pt.mistakesResolved / maxWordsMistakes) * 90))
                    : 3;
                return (
                  <Link
                    key={pt.dayKey}
                    to="/progress/day/$dayKey"
                    params={{ dayKey: pt.dayKey }}
                    title={`${pt.dayKey}: ${pt.wordsLearned} words, ${pt.mistakesResolved} mistakes`}
                    className="flex flex-1 flex-col items-center justify-end gap-1"
                  >
                    <div className="flex w-full items-end justify-center gap-0.5">
                      <div
                        className="w-1/2 rounded-t-[3px]"
                        style={{
                          height: `${wordsH}px`,
                          backgroundColor: pt.wordsLearned > 0 ? "#2fd37a" : "#2b2728",
                        }}
                      />
                      <div
                        className="w-1/2 rounded-t-[3px]"
                        style={{
                          height: `${mistakesH}px`,
                          backgroundColor: pt.mistakesResolved > 0 ? "#ffb454" : "#2b2728",
                        }}
                      />
                    </div>
                    {rangeDays === 7 && (
                      <span className="dh-simple-tabular text-[10px] text-[#a8a2a3]">
                        {pt.dayKey.slice(8)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Last 5 Sessions + 17 Grammar Rules */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="dh-simple-card flex flex-col justify-between p-5">
          <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-xs font-semibold text-[#a8a2a3]">
            {pickUi(UI_STRINGS.progress.last5Sessions, lang)}
          </p>
          {recent5.length === 0 ? (
            <div className="flex h-36 items-center justify-center text-xs text-[#5d5658]">
              Complete a stage to see your last 5 sessions trend.
            </div>
          ) : (
            <div className="mt-4 flex h-36 items-end gap-3 pt-2">
              {recent5.map((rep, idx) => {
                const h = Math.max(
                  24,
                  Math.min(120, Math.round((rep.overallAccuracyPct / 100) * 120)),
                );
                return (
                  <Link
                    key={rep.sessionId}
                    to="/learn/report/$sessionId"
                    params={{ sessionId: rep.sessionId }}
                    title={`${rep.stageTitle}: ${rep.overallAccuracyPct}%`}
                    className="flex flex-1 flex-col items-center gap-1.5"
                  >
                    <div
                      className="w-full rounded-[8px] transition-opacity hover:opacity-85"
                      style={{
                        height: `${h}px`,
                        backgroundColor: idx === recent5.length - 1 ? "var(--dh-green)" : "#238b54",
                      }}
                    />
                    <span className="dh-simple-tabular text-[11px] font-bold text-[#a8a2a3]">
                      {rep.overallAccuracyPct}%
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section className="dh-simple-card space-y-4 p-5">
          <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-xs font-semibold text-[#a8a2a3]">
            {pickUi(UI_STRINGS.progress.grammarRules17, lang)}
          </p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 17 }, (_, i) => i + 1).map((ruleId) => {
              const acc = grammar.ruleAccuracy[String(ruleId)];
              const learned = acc !== undefined;
              return (
                <Link
                  key={ruleId}
                  to="/grammar/rule/$id"
                  params={{ id: String(ruleId) }}
                  aria-label={`Rule ${ruleId}${learned ? ` (${acc}%)` : ""}`}
                  className={`dh-simple-tabular flex size-10 items-center justify-center rounded-[10px] border text-xs font-extrabold transition-transform hover:scale-[1.04] ${
                    learned
                      ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                      : "border-[#2b2728] bg-[#0f0d0e] text-[#5d5658] hover:text-[#f4f1f0]"
                  }`}
                >
                  {ruleId}
                </Link>
              );
            })}
          </div>
        </section>
      </div>

      {/* Saved End-of-Day Reports & Saved Stage Reports */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="dh-simple-card space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#f4f1f0]">End-of-Day reports</h2>
            <Link
              to="/progress/day/$dayKey"
              params={{ dayKey: todayKey }}
              className="text-xs font-semibold text-[#2fd37a] hover:underline"
            >
              Open today ({todayKey})
            </Link>
          </div>
          {savedReportsList.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">
              Click &ldquo;Finish my day&rdquo; anytime to save your daily evaluation report.
            </p>
          ) : (
            <div className="space-y-2">
              {savedReportsList.map((rep) => (
                <Link
                  key={rep.dayKey}
                  to="/progress/day/$dayKey"
                  params={{ dayKey: rep.dayKey }}
                  className="flex items-center justify-between rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-3.5 py-2.5 text-xs hover:border-[#2fd37a]"
                >
                  <span className="dh-simple-tabular font-bold text-[#f4f1f0]">{rep.dayKey}</span>
                  <span className="dh-simple-tabular font-bold text-[#2fd37a]">
                    {rep.activeMinutes}m · {rep.overallAccuracyPct}% · {rep.goalResult.replace("_", " ")}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="dh-simple-card space-y-3 p-5">
          <h2 dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-bold text-[#f4f1f0]">
            {pickUi(UI_STRINGS.progress.completedReports, lang)}
          </h2>
          {reports.length === 0 ? (
            <p className="text-xs text-[#a8a2a3]">No stage reports saved yet.</p>
          ) : (
            <div className="space-y-2">
              {reports
                .slice()
                .reverse()
                .slice(0, 6)
                .map((rep) => (
                  <Link
                    key={rep.sessionId}
                    to="/learn/report/$sessionId"
                    params={{ sessionId: rep.sessionId }}
                    className="flex items-center justify-between rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-3.5 py-2.5 text-xs hover:border-[#2fd37a]"
                  >
                    <span className="font-bold text-[#f4f1f0]">{rep.stageTitle}</span>
                    <span className="dh-simple-tabular font-bold text-[#2fd37a]">
                      {rep.overallAccuracyPct}% · {rep.typingWpm} WPM
                    </span>
                  </Link>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
