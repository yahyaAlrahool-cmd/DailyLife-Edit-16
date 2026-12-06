import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_GRAMMAR_RULES, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import {
  buildStageFinalExam,
  evaluateExamWritingLocal,
  gradeFinalExam,
  type ExamAnswerInput,
} from "@/lib/simple/exam-builder";
import {
  clearExplainerDevWarningsForTest,
  explainExamQuestion,
} from "@/lib/simple/explain/registry";
import {
  clearLoggedMissingExplanationsForTest,
  computePracticeItemScore,
  MISSING_EXPLANATION_TEXT,
} from "@/lib/simple/practice-feedback";
import { buildStageReport } from "@/lib/simple/report-aggregator";
import { localSimpleStore } from "@/lib/simple/store/local";
import type { GrammarProgressState } from "@/lib/simple/schemas";
import {
  createSessionFooterStore,
  SessionWorkspaceProvider,
} from "@/components/simple/SessionWorkspaceContext";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { StageStep9FinalExam } from "@/components/simple/stage/StageStep9FinalExam";

function renderWithRouter(ui: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <>{ui}</> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <>{ui}</>,
  });
  const wordsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words",
    component: () => <div />,
  });
  const grammarRuleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/grammar/rule/$id",
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, wordsRoute, grammarRuleRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  clearExplainerDevWarningsForTest();
  clearLoggedMissingExplanationsForTest();
});

describe("Part 3D: Final Exam skill types, 0-score grading & Correction Report", () => {
  it("builds all 6 real skill question types with no audio on silent Reading", () => {
    const questions = buildStageFinalExam({
      story: MOCK_STORY_PARTS[0]!,
      pickedWords: ["morning", "school", "teacher", "story"],
      words350: MOCK_WORDS_350,
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
    });

    expect(questions).toHaveLength(20);
    expect(questions.filter((q) => q.questionKind === "listening_type")).toHaveLength(4);
    expect(questions.filter((q) => q.questionKind === "words_pick")).toHaveLength(2);
    expect(questions.filter((q) => q.questionKind === "words_type")).toHaveLength(2);
    expect(questions.filter((q) => q.questionKind === "reading_mcq")).toHaveLength(4);
    expect(questions.filter((q) => q.questionKind === "grammar_mcq")).toHaveLength(2);
    expect(questions.filter((q) => q.questionKind === "grammar_order")).toHaveLength(1);
    expect(questions.filter((q) => q.questionKind === "grammar_fill")).toHaveLength(1);
    expect(questions.filter((q) => q.questionKind === "writing_text")).toHaveLength(2);
    expect(questions.filter((q) => q.questionKind === "speaking_mic")).toHaveLength(2);

    // Silent Reading has passageText and zero audioText
    for (const rq of questions.filter((q) => q.skill === "reading")) {
      expect(rq.audioText).toBeUndefined();
      expect(rq.passageText && rq.passageText.length > 0).toBe(true);
    }
  });

  it("scores wrong answers 0 in both exam and practice modes", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    const rule = MOCK_GRAMMAR_RULES[0]!;
    const questions = buildStageFinalExam({
      story,
      pickedWords: ["morning", "school", "teacher", "story"],
      words350: MOCK_WORDS_350,
      grammarRule: rule,
    });

    const wrongAnswers: Record<string, ExamAnswerInput> = {};
    for (const q of questions) {
      if (
        q.questionKind === "listening_type" ||
        q.questionKind === "words_type" ||
        q.questionKind === "grammar_fill"
      ) {
        wrongAnswers[q.id] = { kind: "typed", text: "completely wrong text", complete: false };
      } else if (q.questionKind === "grammar_order") {
        wrongAnswers[q.id] = { kind: "order", tokens: ["wrong", "order"], text: "wrong order" };
      } else if (q.questionKind === "writing_text") {
        wrongAnswers[q.id] = { kind: "writing", text: "bad" };
      } else if (q.questionKind === "speaking_mic") {
        wrongAnswers[q.id] = { kind: "speaking", transcript: "unrelated noise", skipped: false };
      } else {
        const wrongIdx = (q.correctIndex + 1) % q.options.length;
        wrongAnswers[q.id] = { kind: "mcq", index: wrongIdx };
      }
    }

    const graded = gradeFinalExam(questions, wrongAnswers);
    expect(graded.overallPct).toBe(0);
    expect(graded.speakingSkipped).toBe(false);
    expect(graded.bySkill).toEqual({
      listening: 0,
      words: 0,
      reading: 0,
      grammar: 0,
      writing: 0,
      speaking: 0,
    });
    for (const item of graded.questionResults) {
      expect(item.status).toBe("wrong");
      expect(item.score).toBe(0);
    }

    // Plain-code local writing rubric scores invalid draft 0 and clean sentence 100
    expect(evaluateExamWritingLocal("bad draft", ["teacher"]).score).toBe(0);
    expect(evaluateExamWritingLocal("The friendly teacher reads today.", ["teacher"]).score).toBe(
      100,
    );

    // Practice scoring invariant: wrong answer scores 0 and updates StageStep6Grammar ruleAccuracy to 0
    expect(computePracticeItemScore({ isCorrect: false })).toBe(0);
    expect(computePracticeItemScore({ isCorrect: true, priorWrongAttempt: true })).toBe(0);

    const saveGrammar = vi.fn(async (_next: Partial<GrammarProgressState>) => {});
    const recordCounts = vi.fn();
    renderWithRouter(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep6Grammar
          grammarStageId={1}
          grammarRules={MOCK_GRAMMAR_RULES}
          grammarState={{
            completedGrammarStageIds: [],
            ruleAccuracy: { "1": 100 },
            ruleAttempts: { "1": 0 },
            ruleFsrsCards: {},
          }}
          exercisesOverride={[
            {
              id: "g-test-1",
              ruleId: 1,
              ruleTitle: rule.titleEn,
              type: "fix_error",
              prompt: "Pick the right sentence.",
              hint: rule.formula,
              options: ["He go now.", "He goes now."],
              correctAnswer: "He goes now.",
              explanation: "Third-person singular takes -es.",
            },
          ]}
          initialShowingIntro={false}
          onSaveGrammarProgress={saveGrammar}
          onRecordMistake={async () => {}}
          onRecordCounts={recordCounts}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    await screen.findByRole("button", { name: "He go now." });
    fireEvent.click(screen.getByRole("button", { name: "He go now." }));
    await waitFor(() => {
      expect(saveGrammar).toHaveBeenCalled();
    });
    const lastSavedArg = saveGrammar.mock.calls[0]?.[0];
    expect(lastSavedArg?.ruleAccuracy?.["1"]).toBe(0);
    expect(recordCounts).toHaveBeenCalledWith(0, 1);
  });

  it("skips unavailable Speaking without counting it wrong in overall score or StageReport", () => {
    const questions = buildStageFinalExam({
      story: MOCK_STORY_PARTS[0]!,
      pickedWords: ["morning", "school", "teacher", "story"],
      words350: MOCK_WORDS_350,
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
    });

    const answers: Record<string, ExamAnswerInput> = {};
    for (const q of questions) {
      if (q.skill === "speaking") {
        answers[q.id] = { kind: "speaking", transcript: "", skipped: true };
      } else if (
        q.questionKind === "listening_type" ||
        q.questionKind === "words_type" ||
        q.questionKind === "grammar_fill"
      ) {
        answers[q.id] = { kind: "typed", text: q.correctAnswer, complete: true };
      } else if (q.questionKind === "grammar_order") {
        answers[q.id] = { kind: "order", tokens: q.orderedTokens ?? [], text: q.correctAnswer };
      } else if (q.questionKind === "writing_text") {
        const tw = q.targetWords?.[0] ?? "";
        answers[q.id] = {
          kind: "writing",
          text: `My friendly class writes about ${tw || "story"} every day.`,
        };
      } else {
        answers[q.id] = { kind: "mcq", index: q.correctIndex };
      }
    }

    const graded = gradeFinalExam(questions, answers);
    expect(graded.speakingSkipped).toBe(true);
    expect(graded.skippedCount).toBe(2);
    // 18/18 graded questions correct => 100%, never reduced by skipped speaking
    expect(graded.overallPct).toBe(100);

    const report = buildStageReport({
      sessionId: "s-skip",
      stageTitle: "Part 1",
      session: {
        stageId: "my-first-day-p1",
        currentStep: 9,
        startedAt: "2026-12-01T10:00:00Z",
        updatedAt: "2026-12-01T10:30:00Z",
        activeElapsedSec: 600,
        pickedWords: ["morning"],
        practicedWords: ["morning"],
        typingAccuracyPct: 100,
        typingWpm: 30,
        missedWords: [],
        missedSentences: [],
        grammarCorrectCount: 5,
        grammarTotalCount: 5,
        writingDrafts: [],
        speakingTranscript: "",
        speakingElapsedSec: 0,
        speakingReport: null,
        stepStats: [],
        examResultBySkill: graded.bySkill,
        completed: true,
      },
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
      examBySkill: graded.bySkill,
      examOverallPct: graded.overallPct,
      speakingSkipped: graded.speakingSkipped,
      previousReports: [],
    });

    expect(report.overallAccuracyPct).toBe(100);
    expect(report.speakingSkipped).toBe(true);
    expect(report.weaknesses.join(" ")).not.toContain("Speaking");
  });

  it("renders non-clickable skill indicators, neutral exam answers, full 20-question report with Prev/Next, and saves non-skipped wrongs to Mistakes Bank", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    const rule = MOCK_GRAMMAR_RULES[0]!;
    const footerStore = createSessionFooterStore();
    const onFinishExam = vi.fn();

    renderWithRouter(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep9FinalExam
          story={story}
          pickedWords={["morning", "school", "teacher", "story"]}
          words350={MOCK_WORDS_350}
          grammarRule={rule}
          uiLang="en"
          showArabic
          showDraftArabic
          onBackStep={() => {}}
          onFinishExam={onFinishExam}
        />
        <StageFooter footerStore={footerStore} />
      </SessionWorkspaceProvider>,
    );

    // 1. Category progress row is NOT clickable tabs; Listening uses InlineTextTypist
    const progressRow = await screen.findByTestId("exam-skill-progress");
    expect(progressRow.querySelectorAll("button")).toHaveLength(0);
    expect(screen.getByTestId("exam-listening-typist")).toBeInTheDocument();

    // Jump to Words pick question (index 4) via Next footer button
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    }

    // Pick wrong option on Words MCQ -> neutral "Answer saved", no feedback panel
    const optionBtns = screen
      .getAllByRole("button")
      .filter((b) => b.classList.contains("dh-option-row"));
    expect(optionBtns.length).toBeGreaterThanOrEqual(2);
    const allQs = buildStageFinalExam({
      story,
      pickedWords: ["morning", "school", "teacher", "story"],
      words350: MOCK_WORDS_350,
      grammarRule: rule,
    });
    const qWords = allQs[4]!;
    const wrongOptBtn = optionBtns[(qWords.correctIndex + 1) % optionBtns.length]!;
    vi.useFakeTimers();
    fireEvent.click(wrongOptBtn);
    expect(screen.queryByTestId("practice-feedback-panel")).not.toBeInTheDocument();
    expect(screen.getByTestId("exam-answer-saved")).toHaveTextContent("Answer saved");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    vi.useRealTimers();

    // Step to Reading (index 8) -> verify silent reading passage & NO audio button
    for (let i = 5; i < 8; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    }
    expect(screen.getByTestId("exam-reading-passage")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play audio prompt" })).not.toBeInTheDocument();

    // Step to Grammar word order (index 14) -> verify neutral DraggableWordBuilder
    for (let i = 8; i < 14; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    }
    expect(screen.getByTestId("exam-grammar-order")).toBeInTheDocument();

    // Step to Writing (index 16) -> verify "basic check - AI tutor off" label
    for (let i = 14; i < 16; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    }
    expect(screen.getByTestId("exam-writing-input")).toBeInTheDocument();
    expect(screen.getByTestId("exam-writing-local-badge")).toHaveTextContent(
      "basic check - AI tutor off",
    );

    // Step to Speaking (index 18) -> verify unavailable mic skip notice
    for (let i = 16; i < 18; i++) {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    }
    expect(screen.getByTestId("exam-speaking-unavailable")).toHaveTextContent(
      /Speaking skipped \(not counted wrong\)/i,
    );

    // Finish exam
    fireEvent.click(screen.getAllByRole("button", { name: /Finish exam/i })[0]!);

    // 2. Full Correction Report lists all 20 questions with Prev/Next navigation
    const reportList = await screen.findByTestId("exam-report-question-list");
    expect(reportList.querySelectorAll("button")).toHaveLength(20);
    expect(screen.getByTestId("practice-feedback-panel")).toBeInTheDocument();
    expect(screen.getByText(/Review the rule/i)).toBeInTheDocument();

    // Speaking skill shows "Skipped" in report when mic is unavailable
    expect(screen.getAllByText(/^Skipped$/i).length).toBeGreaterThanOrEqual(1);

    // Navigate across all questions with Prev/Next
    fireEvent.click(screen.getByTestId("exam-review-tab-0"));
    const nextBtn = screen.getByRole("button", { name: "Next question" });
    fireEvent.click(nextBtn);
    expect(screen.getByText(/Question 2 of 20/i)).toBeInTheDocument();
    const prevBtn = screen.getByRole("button", { name: "Previous question" });
    fireEvent.click(prevBtn);
    expect(screen.getByText(/Question 1 of 20/i)).toBeInTheDocument();

    // Jump to Q5 (the wrong Words MCQ answer) and verify exact recorded userAnswer is shown
    fireEvent.click(screen.getByTestId("exam-review-tab-4"));
    const expectedWrongWord = qWords.options[(qWords.correctIndex + 1) % optionBtns.length]!;
    expect(screen.getByTestId("practice-feedback-panel")).toHaveTextContent(expectedWrongWord);

    // Wrong non-skipped questions were saved to Mistakes Bank, NOT skipped speaking
    await waitFor(async () => {
      const mistakes = await localSimpleStore.listMistakes();
      expect(mistakes.length).toBeGreaterThan(0);
      expect(mistakes.some((m) => m.sourceLabel.includes("Speaking"))).toBe(false);
    });
  });

  it("never invents explanations when missing and logs a DEV warning with 'No explanation yet'", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const missingRes = explainExamQuestion({
      question: {
        id: "exam-unknown-0",
        skill: "words",
        skillLabel: "Words",
        questionKind: "words_pick",
        prompt: "Orphan item",
        correctAnswer: "",
        options: [],
        correctIndex: 0,
      },
      userAnswer: "abc",
      status: "wrong",
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
    });

    expect(missingRes.whyWrong).toBe(MISSING_EXPLANATION_TEXT);
    expect(missingRes.why).toBe(MISSING_EXPLANATION_TEXT);
    if (import.meta.env.DEV) {
      expect(warnSpy).toHaveBeenCalled();
    }
    warnSpy.mockRestore();
  });
});
