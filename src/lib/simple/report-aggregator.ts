import type {
  GrammarRule,
  SkillAccuracy,
  StageReportRecord,
  StageSessionState,
} from "@/lib/simple/schemas";

/**
 * Aggregates StageSessionState + exam + last 5 sessions into a complete StageReportRecord
 * separating NEAR (specific words/rule/sentence from this stage) and FAR (multi-session trend) feedback.
 */
export function buildStageReport(input: {
  sessionId: string;
  stageTitle: string;
  session: StageSessionState;
  grammarRule: GrammarRule;
  examBySkill: SkillAccuracy;
  examOverallPct?: number;
  speakingSkipped?: boolean;
  previousReports: readonly StageReportRecord[];
  newMistakesCount?: number;
  now?: Date;
}): StageReportRecord {
  const now = input.now ?? new Date();
  const s = input.session;
  const ex = input.examBySkill;
  const speakingSkipped = Boolean(input.speakingSkipped);

  const skillEntries: Array<{ key: string; pct: number; skipped?: boolean }> = [
    { key: "Listening", pct: ex.listening },
    { key: "Words", pct: ex.words },
    { key: "Reading", pct: ex.reading },
    { key: "Grammar", pct: ex.grammar },
    { key: "Writing", pct: ex.writing },
    { key: "Speaking", pct: ex.speaking, skipped: speakingSkipped },
  ];

  const gradedSkills = skillEntries.filter((item) => !item.skipped);
  const overallAccuracyPct =
    input.examOverallPct !== undefined
      ? Math.max(0, Math.min(100, Math.round(input.examOverallPct)))
      : gradedSkills.length === 0
        ? 100
        : Math.round(gradedSkills.reduce((acc, item) => acc + item.pct, 0) / gradedSkills.length);

  const grammarPct =
    s.grammarTotalCount > 0
      ? Math.round((s.grammarCorrectCount / s.grammarTotalCount) * 100)
      : ex.grammar;

  const strengths: string[] = [];
  for (const sk of gradedSkills) {
    if (sk.pct >= 80) {
      strengths.push(`${sk.key} (${sk.pct}%)`);
    }
  }
  if (s.pickedWords.length > 0) {
    strengths.push(`${s.pickedWords.length} new words saved to My Words`);
  }
  if (strengths.length === 0) {
    strengths.push(`Completed ${input.stageTitle} with steady focus.`);
  }

  const weaknesses: string[] = [];
  for (const sk of gradedSkills) {
    if (sk.pct < 75) {
      weaknesses.push(`${sk.key} (${sk.pct}%)`);
    }
  }
  if (s.missedWords.length > 0) {
    weaknesses.push(`Missed typing words: ${s.missedWords.slice(0, 4).join(", ")}`);
  }

  const nearImprovements: string[] = [];
  if (s.missedWords.length > 0) {
    nearImprovements.push(`Review words from this part: ${s.missedWords.slice(0, 4).join(", ")}.`);
  }
  if (s.missedSentences.length > 0) {
    nearImprovements.push(`Retry sentence: "${s.missedSentences[0]}"`);
  }
  if (grammarPct < 80) {
    nearImprovements.push(
      `Revisit Rule ${input.grammarRule.id} (${input.grammarRule.titleEn}): ${input.grammarRule.formula}`,
    );
  }
  if (nearImprovements.length === 0) {
    nearImprovements.push(
      `Keep using "${s.pickedWords[0] ?? "today's new words"}" aloud in tomorrow's warm-up.`,
    );
  }

  // Far improvements derived across last 5 sessions
  const recent5 = input.previousReports.slice(-5);
  const farImprovements: string[] = [];
  if (recent5.length === 0) {
    farImprovements.push("First completed stage saved — your 5-session trend starts here.");
  } else {
    const prevAvgAcc = Math.round(
      recent5.reduce((acc, r) => acc + r.overallAccuracyPct, 0) / recent5.length,
    );
    const prevAvgWpm = Math.round(
      recent5.reduce((acc, r) => acc + r.typingWpm, 0) / recent5.length,
    );
    const accDelta = overallAccuracyPct - prevAvgAcc;
    const wpmDelta = s.typingWpm - prevAvgWpm;

    farImprovements.push(
      `Accuracy across last ${recent5.length} sessions: ${prevAvgAcc}% -> ${overallAccuracyPct}% (${
        accDelta >= 0 ? `+${accDelta}%` : `${accDelta}%`
      }).`,
    );
    farImprovements.push(
      `Typing speed trend: ${prevAvgWpm} WPM average vs ${s.typingWpm} WPM today (${
        wpmDelta >= 0 ? `+${wpmDelta}` : `${wpmDelta}`
      } WPM).`,
    );

    const lowGrammarReports = recent5.filter((r) => r.examBySkill.grammar < 75).length;
    if (lowGrammarReports >= 2) {
      farImprovements.push(
        "Grammar dipped across multiple recent sessions — schedule 10 minutes in Grammar Lab.",
      );
    }
  }

  return {
    sessionId: input.sessionId,
    stageId: s.stageId,
    stageTitle: input.stageTitle,
    completedAt: now.toISOString(),
    totalDurationSec: Math.max(60, s.activeElapsedSec),
    overallAccuracyPct,
    typingAccuracyPct: s.typingAccuracyPct,
    typingWpm: s.typingWpm,
    missedWords: s.missedWords,
    missedSentences: s.missedSentences,
    grammarByRule: {
      [String(input.grammarRule.id)]: grammarPct,
    },
    examBySkill: ex,
    speakingReport: s.speakingReport,
    strengths,
    weaknesses:
      weaknesses.length > 0 ? weaknesses : ["No major weak skill below 75% in this stage."],
    nearImprovements,
    farImprovements,
    stepStats: s.stepStats,
    ...(input.newMistakesCount !== undefined ? { newMistakesCount: input.newMistakesCount } : {}),
    ...(speakingSkipped ? { speakingSkipped: true } : {}),
  };
}
