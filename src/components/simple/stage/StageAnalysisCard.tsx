import { useEffect, useState } from "react";
import type { SpeakingReport, StageSessionState } from "@/lib/simple/schemas";
import { isLiveAiTutorEnabled, requestTutorChat } from "@/services/tutor";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";

interface StageAnalysisCardProps {
  stageTitle: string;
  session: StageSessionState;
  transcript: string;
  onSaveSpeakingReport: (report: SpeakingReport) => void;
  onSpeakAgain: () => void;
  onContinueToExam: () => void;
}

const STEP_SHORT_LABELS = [
  { step: 1, short: "Listen", mins: 4 },
  { step: 2, short: "Subs", mins: 6 },
  { step: 3, short: "Words", mins: 8 },
  { step: 5, short: "Write", mins: 6 },
  { step: 6, short: "Read", mins: 6 },
  { step: 7, short: "Gram.", mins: 6 },
  { step: 8, short: "Essay", mins: 6 },
  { step: 9, short: "Speak", mins: 5 },
];

export function StageAnalysisCard({
  stageTitle,
  session,
  transcript,
  onSaveSpeakingReport,
  onSpeakAgain,
  onContinueToExam,
}: StageAnalysisCardProps) {
  const aiTutorEnabled = isLiveAiTutorEnabled();
  const [report, setReport] = useState<SpeakingReport | null>(session.speakingReport);
  const [loading, setLoading] = useState(aiTutorEnabled && session.speakingReport === null);
  const [tutorNotice, setTutorNotice] = useState<string | null>(null);

  useEffect(() => {
    if (session.speakingReport) {
      setReport(session.speakingReport);
      setLoading(false);
      return;
    }

    const grammarPct =
      session.grammarTotalCount > 0
        ? Math.round((session.grammarCorrectCount / session.grammarTotalCount) * 100)
        : 80;

    const buildLocalReport = (extraStrength?: string): SpeakingReport => ({
      transcript,
      strengths: [
        `Typing ${session.typingAccuracyPct}% at ${session.typingWpm} WPM. ${
          session.pickedWords.length > 0
            ? `${session.pickedWords.length} words saved to My Words.`
            : "Consistent listening focus."
        }`,
        extraStrength ?? "Clear flow across listening, reading, and speaking.",
      ],
      needsWork: [
        grammarPct < 80
          ? `Grammar ${grammarPct}%: review rule examples carefully.`
          : session.missedWords.length > 0
            ? `Spelling precision on: ${session.missedWords.slice(0, 3).join(", ")}.`
            : "Push for slightly longer spoken sentences.",
      ],
      doNext: [
        `Review ${
          session.missedWords[0] ?? session.pickedWords[0] ?? "today's story phrases"
        } for 10 minutes tomorrow.`,
      ],
      source: extraStrength ? "tutor" : "local_fallback",
      createdAt: new Date().toISOString(),
    });

    if (!aiTutorEnabled) {
      const localReport = buildLocalReport();
      setReport(localReport);
      setLoading(false);
      onSaveSpeakingReport(localReport);
      return;
    }

    let mounted = true;
    setLoading(true);
    setTutorNotice(null);
    const summaryPrompt = [
      `Stage: ${stageTitle}.`,
      `Typing accuracy: ${session.typingAccuracyPct}%, ${session.typingWpm} WPM.`,
      `Grammar score: ${session.grammarCorrectCount}/${Math.max(1, session.grammarTotalCount)}.`,
      `Picked words: ${session.pickedWords.join(", ") || "none"}.`,
      `Spoken transcript: "${transcript.trim() || "(no speech captured)"}"`,
      "Give 1 short sentence each for Strengths, Needs work, and Do next.",
    ].join(" ");

    void requestTutorChat({
      message: summaryPrompt,
      stageCode: session.stageId,
      currentUnitText: transcript.slice(0, 600),
    })
      .then((res) => {
        if (!mounted) return;
        if (res.status === "resting") {
          setTutorNotice(res.fallbackMessage ?? "Tutor resting, continue with prepared exercises");
        } else if (res.usedMock && res.notice) {
          setTutorNotice(res.notice);
        }
        const liveStrength = res.status === "ok" && !res.usedMock ? res.data.replyText : undefined;
        const nextReport = buildLocalReport(liveStrength);
        setReport(nextReport);
        onSaveSpeakingReport(nextReport);
      })
      .catch(() => {
        if (!mounted) return;
        setTutorNotice("Tutor resting, continue with prepared exercises");
        const fallbackReport = buildLocalReport();
        setReport(fallbackReport);
        onSaveSpeakingReport(fallbackReport);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [aiTutorEnabled, session, stageTitle, transcript, onSaveSpeakingReport]);

  useRegisterSessionFooter(
    {
      backLabel: "Speak again",
      onBack: onSpeakAgain,
      primaryLabel: "Next: Final exam",
      onPrimary: onContinueToExam,
      centerStat: "Stage analysis",
    },
    [onSpeakAgain, onContinueToExam],
  );

  const totalMinutes = Math.max(1, Math.round(session.activeElapsedSec / 60));

  return (
    <div className="dh-fade-up mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col justify-center gap-4 pb-[6vh]">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-[#2fd37a]">
            Stage analysis · after your speaking
          </p>
          <h2 className="mt-1 text-2xl font-extrabold text-[#f4f1f0] sm:text-3xl">
            {stageTitle} · {totalMinutes} minutes
          </h2>
        </div>
        {report && (
          <span
            data-testid="analysis-tutor-badge"
            className="rounded-[10px] border border-[#2b2728] bg-[#1b1819] px-3 py-1 font-mono text-[11px] font-semibold text-[#a8a2a3]"
          >
            {report.source === "tutor"
              ? "Live AI tutor"
              : aiTutorEnabled
                ? "basic check"
                : "basic check - AI tutor off"}
          </span>
        )}
      </div>

      <div className="grid shrink-0 items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="dh-simple-card flex flex-col justify-between gap-3 p-5">
          <p className="text-xs font-semibold text-[#a8a2a3]">Time and accuracy per step</p>
          <div className="grid grid-cols-8 items-end gap-2 pt-2">
            {STEP_SHORT_LABELS.map((item) => {
              const recorded = session.stepStats.find((s) => s.step === item.step);
              const mins = recorded ? Math.max(1, Math.round(recorded.elapsedSec / 60)) : item.mins;
              const acc = recorded?.accuracyPct ?? 85;
              const good = acc >= 80;
              const barH = Math.min(110, Math.max(32, mins * 8));

              return (
                <div key={item.step} className="flex flex-col items-center gap-2">
                  <div
                    className="w-full rounded-[8px]"
                    style={{
                      height: `${barH}px`,
                      backgroundColor: good ? "var(--dh-green)" : "var(--dh-warm)",
                    }}
                  />
                  <div className="text-center">
                    <p className="text-[11px] font-semibold text-[#a8a2a3]">{item.short}</p>
                    <p className="dh-simple-tabular text-[11px] font-bold text-[#f4f1f0]">
                      {mins}m
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="dh-simple-card flex flex-col justify-center space-y-2 p-5">
          <p className="text-sm font-bold text-[#f4f1f0]">What you said (text)</p>
          <p className="text-sm leading-relaxed text-[#a8a2a3]">
            {transcript.trim() || "No spoken transcript captured — ready for the final exam."}
          </p>
        </div>
      </div>

      {tutorNotice && (
        <p
          data-testid="analysis-tutor-notice"
          className="shrink-0 rounded-[10px] border border-[#ffb454]/50 bg-[#1b1819] px-3 py-2 text-xs text-[#ffb454]"
        >
          {tutorNotice}
        </p>
      )}

      {loading ? (
        <div className="dh-simple-card shrink-0 p-5 text-xs text-[#a8a2a3]">
          Building speaking analysis...
        </div>
      ) : (
        report && (
          <div className="grid shrink-0 items-start gap-3 md:grid-cols-3">
            <div className="dh-simple-card space-y-1.5 p-4">
              <p className="text-sm font-bold text-[#2fd37a]">Strengths</p>
              <p className="text-xs leading-relaxed text-[#a8a2a3]">{report.strengths.join(" ")}</p>
            </div>
            <div className="dh-simple-card space-y-1.5 p-4">
              <p className="text-sm font-bold text-[#ffb454]">Needs work</p>
              <p className="text-xs leading-relaxed text-[#a8a2a3]">{report.needsWork.join(" ")}</p>
            </div>
            <div className="dh-simple-card space-y-1.5 p-4">
              <p className="text-sm font-bold text-[#f4f1f0]">Do next</p>
              <p className="text-xs leading-relaxed text-[#a8a2a3]">{report.doNext.join(" ")}</p>
            </div>
          </div>
        )
      )}
    </div>
  );
}
