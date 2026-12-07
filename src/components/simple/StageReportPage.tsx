import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { getReadingHistory, type ReadingHistoryEntry } from "@/lib/simple/reading-recorder";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { formatMmSs } from "@/lib/simple/session-timer";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { ReadingProgressCard } from "@/components/simple/ReadingProgressCard";

export function StageReportPage({ sessionId }: { sessionId: string }) {
  const { reports, mistakes, settings } = useSimpleStore();
  const lang = settings.uiLang;
  const [readingHistory, setReadingHistory] = useState<ReadingHistoryEntry[]>([]);

  const report =
    reports.find((r) => r.sessionId === sessionId) ??
    reports.find((r) => r.stageId === sessionId) ??
    reports[reports.length - 1] ??
    null;

  const reportStageId = report?.stageId ?? null;
  useEffect(() => {
    if (!reportStageId) {
      setReadingHistory([]);
      return;
    }
    let active = true;
    void getReadingHistory(reportStageId).then((rows) => {
      if (active) setReadingHistory(rows);
    });
    return () => {
      active = false;
    };
  }, [reportStageId]);

  if (!report) {
    return (
      <div className="dh-simple-card mx-auto max-w-md space-y-4 p-6 text-center">
        <h1 className="text-2xl font-extrabold text-[#f4f1f0]">No stage report yet</h1>
        <p className="text-xs text-[#a8a2a3]">
          Complete a full 9-step stage to see your detailed strengths, missed words, and
          multi-session trend.
        </p>
        <Link
          to="/learn/level"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-primary"
        >
          {pickUi(UI_STRINGS.report.backToLevel, lang)}
        </Link>
      </div>
    );
  }

  const mins = Math.max(1, Math.round(report.totalDurationSec / 60));
  const newMistakesCount =
    report.newMistakesCount ?? mistakes.filter((m) => m.stageId === report.stageId).length;

  return (
    <div className="dh-fade-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/learn/level"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{pickUi(UI_STRINGS.report.backToLevel, lang)}</span>
        </Link>
        <Link
          to="/progress"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-surface min-h-[42px] px-4 text-xs"
        >
          {pickUi(UI_STRINGS.report.viewAllProgress, lang)}
        </Link>
      </div>

      <header>
        <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-xs font-semibold text-[#2fd37a]">
          {pickUi(UI_STRINGS.report.stageReport, lang)}
        </p>
        <h1 className="mt-1 text-3xl font-extrabold text-[#f4f1f0] sm:text-4xl">
          {report.stageTitle} · {mins} minutes
        </h1>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="dh-simple-card p-4">
          <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a]">
            {report.overallAccuracyPct}%
          </p>
          <p className="mt-1 text-xs text-[#a8a2a3]">overall exam score</p>
        </div>
        <div className="dh-simple-card p-4">
          <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a]">
            {report.typingAccuracyPct}%
          </p>
          <p className="mt-1 text-xs text-[#a8a2a3]">typing accuracy</p>
        </div>
        <div className="dh-simple-card p-4">
          <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a]">
            {report.typingWpm}
          </p>
          <p className="mt-1 text-xs text-[#a8a2a3]">typing WPM</p>
        </div>
        <div className="dh-simple-card p-4">
          <p className="dh-simple-tabular text-3xl font-extrabold text-[#2fd37a]">
            {formatMmSs(report.totalDurationSec)}
          </p>
          <p className="mt-1 text-xs text-[#a8a2a3]">active time</p>
        </div>
      </div>

      <div className="dh-simple-card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm font-bold text-[#f4f1f0]">
          New mistakes from this stage:{" "}
          <span
            className={`dh-simple-tabular font-extrabold ${
              newMistakesCount > 0 ? "text-[#ffb454]" : "text-[#2fd37a]"
            }`}
          >
            {newMistakesCount}
          </span>
        </p>
        <Link
          to="/mistakes"
          className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs"
        >
          Review in Mistakes Bank
        </Link>
      </div>

      <ReadingProgressCard attempts={readingHistory} />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="dh-simple-card space-y-2 p-5">
          <h2 dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-bold text-[#2fd37a]">
            {pickUi(UI_STRINGS.report.strengths, lang)}
          </h2>
          <ul className="space-y-1 text-xs leading-relaxed text-[#f4f1f0]">
            {report.strengths.map((s, i) => (
              <li key={i}>• {s}</li>
            ))}
          </ul>
        </div>
        <div className="dh-simple-card space-y-2 p-5">
          <h2 dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-bold text-[#ffb454]">
            {pickUi(UI_STRINGS.report.needsWork, lang)}
          </h2>
          <ul className="space-y-1 text-xs leading-relaxed text-[#f4f1f0]">
            {report.weaknesses.map((w, i) => (
              <li key={i}>• {w}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="dh-simple-card space-y-2 p-5">
          <h2 dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-bold text-[#f4f1f0]">
            {pickUi(UI_STRINGS.report.nearFocus, lang)}
          </h2>
          <ul className="space-y-1.5 text-xs leading-relaxed text-[#a8a2a3]">
            {report.nearImprovements.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>

        <div className="dh-simple-card space-y-2 p-5">
          <h2 dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-bold text-[#f4f1f0]">
            {pickUi(UI_STRINGS.report.farTrend, lang)}
          </h2>
          <ul className="space-y-1.5 text-xs leading-relaxed text-[#a8a2a3]">
            {report.farImprovements.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      </div>

      {report.speakingReport && (
        <div className="dh-simple-card space-y-2 p-5">
          <h2 className="text-sm font-bold text-[#2fd37a]">Free speaking feedback</h2>
          <p className="text-xs text-[#a8a2a3]">
            Do next: {report.speakingReport.doNext.join(" ")}
          </p>
          {report.speakingReport.transcript && (
            <p className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-xs text-[#f4f1f0]">
              {report.speakingReport.transcript}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <Link
          to="/words"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-surface"
        >
          {pickUi(UI_STRINGS.report.reviewWords, lang)}
        </Link>
        <Link
          to="/learn/level"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-primary"
        >
          {pickUi(UI_STRINGS.report.continueLearning, lang)}
        </Link>
      </div>
    </div>
  );
}
