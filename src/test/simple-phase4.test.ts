import { describe, expect, it } from "vitest";
import { MOCK_GRAMMAR_RULES, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { buildGrammarExercises } from "@/lib/simple/grammar-exercises";
import { GRAMMAR_PATH_116, getGrammarStageNode, sampleMixRuleIds } from "@/lib/simple/grammar-path";
import { buildStageFinalExam, gradeFinalExam } from "@/lib/simple/exam-builder";
import { buildStageReport } from "@/lib/simple/report-aggregator";
import type {
  GrammarProgressState,
  StageReportRecord,
  StageSessionState,
} from "@/lib/simple/schemas";

describe("Phase 4 & 5: Grammar 116 stages, exercises, final exam & reports", () => {
  it("generates exact 116 grammar stages with Rule 1 = 4 stages and Rules 2..17 = 7 stages each in order 1..17", () => {
    expect(GRAMMAR_PATH_116).toHaveLength(116);
    expect(GRAMMAR_PATH_116[0]).toMatchObject({ stageId: 1, kind: "intro", primaryRuleId: 1 });
    expect(GRAMMAR_PATH_116[3]).toMatchObject({ stageId: 4, kind: "review", primaryRuleId: 1 });
    expect(GRAMMAR_PATH_116[4]).toMatchObject({ stageId: 5, kind: "intro", primaryRuleId: 2 });
    expect(GRAMMAR_PATH_116[8]).toMatchObject({
      stageId: 9,
      kind: "mix",
      primaryRuleId: 2,
      includedRuleIds: [1, 2],
    });
    const introRuleIds = GRAMMAR_PATH_116.filter((n) => n.kind === "intro").map(
      (n) => n.primaryRuleId,
    );
    expect(introRuleIds).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));

    const last = getGrammarStageNode(116);
    expect(last.primaryRuleId).toBe(17);
    expect(last.kind).toBe("mix");
    expect(last.includedRuleIds).toHaveLength(17);
  });

  it("samples mix rules deterministically favoring lower accuracy & due rules", () => {
    const grammarState: Pick<GrammarProgressState, "ruleAccuracy" | "ruleFsrsCards"> = {
      ruleAccuracy: { "1": 98, "2": 45, "3": 92 },
      ruleFsrsCards: {},
    };
    const a = sampleMixRuleIds({
      allowedRuleIds: [1, 2, 3],
      count: 2,
      grammarState,
      seed: 42,
    });
    const b = sampleMixRuleIds({
      allowedRuleIds: [1, 2, 3],
      count: 2,
      grammarState,
      seed: 42,
    });
    expect(a).toEqual(b);
    expect(a).toContain(2);
  });

  it("builds all 4 plain-code grammar exercise types", () => {
    const items = buildGrammarExercises({
      rules: MOCK_GRAMMAR_RULES.slice(0, 4),
      allowedTypes: ["fill_gap", "word_order", "scramble", "fix_error"],
      count: 8,
    });
    expect(items).toHaveLength(8);
    expect(new Set(items.map((i) => i.type)).size).toBe(4);
  });

  it("builds a 20-item 6-skill final exam and grades skills accurately", () => {
    const questions = buildStageFinalExam({
      story: MOCK_STORY_PARTS[0]!,
      pickedWords: ["teacher", "kite", "room"],
      words350: MOCK_WORDS_350,
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
    });
    expect(questions).toHaveLength(20);
    const perfectAnswers: Record<string, number> = {};
    for (const q of questions) perfectAnswers[q.id] = q.correctIndex;
    const result = gradeFinalExam(questions, perfectAnswers);
    expect(result.overallPct).toBe(100);
    expect(result.bySkill.listening).toBe(100);
    expect(result.bySkill.speaking).toBe(100);
  });

  it("builds StageReportRecord with near specifics and far 5-session comparison", () => {
    const prevReport: StageReportRecord = {
      sessionId: "prev-1",
      stageId: "my-first-day-p1",
      stageTitle: "My First Day — Part 1",
      completedAt: "2026-11-30T10:00:00.000Z",
      totalDurationSec: 2400,
      overallAccuracyPct: 72,
      typingAccuracyPct: 80,
      typingWpm: 20,
      missedWords: ["kite"],
      missedSentences: [],
      grammarByRule: { "1": 70 },
      examBySkill: {
        listening: 80,
        words: 75,
        reading: 70,
        grammar: 65,
        writing: 70,
        speaking: 72,
      },
      speakingReport: null,
      strengths: [],
      weaknesses: [],
      nearImprovements: [],
      farImprovements: [],
      stepStats: [],
    };

    const session: StageSessionState = {
      stageId: "my-first-day-p2",
      currentStep: 9,
      startedAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:45:00.000Z",
      activeElapsedSec: 2700,
      pickedWords: ["coffee", "table"],
      practicedWords: ["coffee", "table"],
      typingAccuracyPct: 92,
      typingWpm: 28,
      missedWords: ["wooden"],
      missedSentences: ["I take a seat at a round wooden table."],
      grammarCorrectCount: 3,
      grammarTotalCount: 5,
      writingDrafts: ["Sam sits at a round table."],
      speakingTranscript: "I talked about coffee and tables.",
      speakingElapsedSec: 180,
      speakingReport: null,
      stepStats: [],
      examResultBySkill: {
        listening: 90,
        words: 85,
        reading: 88,
        grammar: 68,
        writing: 82,
        speaking: 84,
      },
      completed: true,
    };

    const report = buildStageReport({
      sessionId: "s-2",
      stageTitle: "My First Day — Part 2",
      session,
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
      examBySkill: session.examResultBySkill!,
      previousReports: [prevReport],
    });

    expect(report.nearImprovements.join(" ")).toContain("wooden");
    expect(report.nearImprovements.join(" ")).toContain("Rule 1");
    expect(report.farImprovements.join(" ")).toContain("72% ->");
    expect(report.farImprovements.join(" ")).toContain("20 WPM average vs 28 WPM");
  });
});
