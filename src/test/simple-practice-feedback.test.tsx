import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLoggedMissingExplanationsForTest,
  computePracticeItemScore,
  MISSING_EXPLANATION_TEXT,
  resolvePracticeFeedback,
} from "@/lib/simple/practice-feedback";
import {
  clearFreezeLogs,
  getFreezeLogs,
  setFreezeLoggerArmed,
  type FreezeLogEntry,
} from "@/lib/simple/perf-logger";
import { localSimpleStore } from "@/lib/simple/store/local";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
  MOCK_OXFORD_WORDS,
} from "@/content/simple/mock/data";
import { createMyWordRecord } from "@/lib/simple/word-bank";
import { buildGrammarExercises } from "@/lib/simple/grammar-exercises";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { StageStep9FinalExam } from "@/components/simple/stage/StageStep9FinalExam";
import { DueReviewCard, WordsHubPage } from "@/components/simple/WordsHubPage";
import { WordDetailPage } from "@/components/simple/WordDetailPage";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderWithRouter(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const wordsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words",
    component: () => null,
  });
  const wordDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words/my/$wordId",
    component: () => null,
  });
  const learnStageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/learn/session/$stageId",
    component: () => null,
  });
  const grammarRuleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/grammar/rule/$id",
    component: () => null,
  });
  const routeTree = rootRoute.addChildren([
    indexRoute,
    wordsRoute,
    wordDetailRoute,
    learnStageRoute,
    grammarRuleRoute,
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("PART R3.7: Instant correction in practice modes & mistakes bank", () => {
  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    setFreezeLoggerArmed(true);
    clearFreezeLogs();
    clearLoggedMissingExplanationsForTest();
    await localSimpleStore.resetAll();
  });

  afterEach(() => {
    cleanup();
    setFreezeLoggerArmed(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("never invents missing explanations and enforces 0-on-wrong scoring invariant", () => {
    const missing = resolvePracticeFeedback({
      source: "grammar",
      itemId: "item-missing",
      prompt: "She ____ to school.",
      isCorrect: false,
      userAnswer: "go",
      correctAnswer: "goes",
      moduleWhyRight: null,
      moduleWhyWrong: null,
      isFirstAttempt: true,
    });

    expect(missing.whyRight).toBe(MISSING_EXPLANATION_TEXT);
    expect(missing.whyWrong).toBe(MISSING_EXPLANATION_TEXT);
    expect(missing.hasModuleWhyRight).toBe(false);
    expect(missing.hasModuleWhyWrong).toBe(false);
    expect(missing.score).toBe(0);

    const perfEvents = getFreezeLogs().filter(
      (e: FreezeLogEntry) => e.kind === "practice:missingExplanation",
    );
    expect(perfEvents.length).toBeGreaterThanOrEqual(2);

    const moduleGrounded = resolvePracticeFeedback({
      source: "grammar",
      itemId: "item-ok",
      prompt: "He ____ coffee.",
      isCorrect: true,
      userAnswer: "drinks",
      correctAnswer: "drinks",
      moduleWhyRight: "Present simple adds -s with he/she/it.",
      moduleWhyWrong: null,
      isFirstAttempt: true,
    });
    expect(moduleGrounded.whyRight).toBe("Present simple adds -s with he/she/it.");
    expect(moduleGrounded.score).toBe(100);

    expect(computePracticeItemScore({ isCorrect: false })).toBe(0);
    expect(computePracticeItemScore({ isCorrect: true, priorWrongAttempt: true })).toBe(0);
    expect(computePracticeItemScore({ isCorrect: true, priorWrongAttempt: false })).toBe(100);
  });

  it("shows fixed-height instant correction, locks 0 score, records mistake, and requires Next in StageStep6Grammar", async () => {
    const onRecordCounts = vi.fn();
    const onSaveGrammarProgress = vi.fn(async () => {});
    const onCompleteStep = vi.fn();
    const rule1 = MOCK_GRAMMAR_RULES[0]!;
    const fillGapExercises = buildGrammarExercises({
      rules: [rule1],
      allowedTypes: ["fill_gap"],
      count: 2,
    });
    const firstQ = fillGapExercises[0]!;
    const wrongOption = firstQ.options.find(
      (opt) => opt.toLowerCase().trim() !== firstQ.correctAnswer.toLowerCase().trim(),
    )!;

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep6Grammar
          grammarStageId={1}
          grammarRules={MOCK_GRAMMAR_RULES}
          grammarState={{
            completedGrammarStageIds: [],
            ruleAccuracy: {},
            ruleAttempts: {},
            ruleFsrsCards: {},
          }}
          allowedTypes={["fill_gap"]}
          exerciseCount={2}
          initialShowingIntro={false}
          onSaveGrammarProgress={onSaveGrammarProgress}
          onRecordCounts={onRecordCounts}
          onCompleteStep={onCompleteStep}
        />
      </SessionWorkspaceProvider>,
    );

    const panelBefore = screen.getByTestId("practice-feedback-panel");
    expect(panelBefore).toHaveAttribute("data-feedback-status", "idle");
    const classBefore = panelBefore.className;

    // Click wrong answer
    fireEvent.click(screen.getByRole("button", { name: wrongOption }));

    const panelAfter = screen.getByTestId("practice-feedback-panel");
    expect(panelAfter).toHaveAttribute("data-feedback-status", "wrong");
    expect(panelAfter.className).toContain("h-[204px]");
    expect(classBefore).toContain("h-[204px]");

    expect(panelAfter).toHaveTextContent(`Your answer: ${wrongOption}`);
    expect(panelAfter).toHaveTextContent(`Correct answer: ${firstQ.correctAnswer}`);
    expect(panelAfter).toHaveTextContent(/Why:/i);
    expect(panelAfter).toHaveTextContent(/Tip:/i);
    expect(panelAfter).not.toHaveTextContent(rule1.usage);

    const reviewLink = screen.getByRole("link", { name: /Review the rule/i });
    expect(reviewLink).toHaveAttribute("href", `/grammar/rule/${firstQ.ruleId}`);

    // Score is locked at 0 and mistake is immediately in store
    expect(onRecordCounts).toHaveBeenCalledWith(0, 1);
    expect(onSaveGrammarProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        ruleAccuracy: { [String(firstQ.ruleId)]: 0 },
      }),
    );

    const savedMistakes = await localSimpleStore.listMistakes();
    expect(savedMistakes).toHaveLength(1);
    expect(savedMistakes[0]?.userAnswer).toBe(wrongOption);
    expect(savedMistakes[0]?.correctAnswer).toBe(firstQ.correctAnswer);

    // Re-clicking correct option cannot change 0 score
    fireEvent.click(screen.getByRole("button", { name: firstQ.correctAnswer }));
    expect(onRecordCounts).toHaveBeenCalledTimes(1);

    // Must click Next explicitly to move to question 2
    expect(onCompleteStep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("practice-feedback-panel")).toHaveAttribute(
      "data-feedback-status",
      "idle",
    );
  });

  it("logs missing explanation and shows 'No explanation yet' on correct answer when item explanation and formula are blank", () => {
    const blankRule = { ...MOCK_GRAMMAR_RULES[0]!, formula: "", usage: "" };
    render(
      <StageStep6Grammar
        grammarStageId={1}
        grammarRules={[blankRule, ...MOCK_GRAMMAR_RULES.slice(1)]}
        grammarState={{
          completedGrammarStageIds: [],
          ruleAccuracy: {},
          ruleAttempts: {},
          ruleFsrsCards: {},
        }}
        allowedTypes={["fill_gap"]}
        exerciseCount={1}
        initialShowingIntro={false}
        onSaveGrammarProgress={async () => {}}
        onRecordCounts={() => {}}
        onCompleteStep={() => {}}
      />,
    );

    const firstQ = buildGrammarExercises({
      rules: [blankRule],
      allowedTypes: ["fill_gap"],
      count: 1,
    })[0]!;
    fireEvent.click(screen.getByRole("button", { name: firstQ.correctAnswer }));

    const panel = screen.getByTestId("practice-feedback-panel");
    expect(panel).toHaveAttribute("data-feedback-status", "correct");
    expect(panel).toHaveTextContent("Correct");
    expect(panel).toHaveTextContent(MISSING_EXPLANATION_TEXT);
    expect(
      getFreezeLogs().some((e: FreezeLogEntry) => e.kind === "practice:missingExplanation"),
    ).toBe(true);
  });

  it("wires Step 5 Quick Word Quiz with instant correction, 0-on-wrong, mistake bank, and no auto-advance", async () => {
    vi.useFakeTimers();
    const story = MOCK_STORY_PARTS[0]!;
    const pickedWord = story.sentences[0]!.newWords[0] ?? "morning";
    const firstSentence = story.pages[0]?.phrases[0] ?? story.sentences[0]!.text;
    const targetPhrase = firstSentence.toLowerCase().includes(pickedWord.toLowerCase())
      ? firstSentence
      : (story.sentences.find((s) => s.text.toLowerCase().includes(pickedWord.toLowerCase()))
          ?.text ?? firstSentence);

    const customStory = {
      ...story,
      pages: [
        {
          pageNumber: 1,
          text: targetPhrase,
          imageUrl: null,
          phrases: [targetPhrase],
        },
      ],
    };

    const onUpsertWord = vi.fn(async () => {});

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep5ReadAndType
          story={customStory}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={[]}
          pickedWords={[pickedWord]}
          audioSpeed={1}
          showArabic={false}
          initialResume={{ step5Mode: "type", typingSource: "phrases", typingPromptIndex: 0 }}
          onChangeSpeed={() => {}}
          onUpsertWord={onUpsertWord}
          onRecordMetrics={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    // Type the full phrase to trigger the Quick word quiz
    await act(async () => {
      for (const ch of targetPhrase) {
        fireEvent.keyDown(window, { key: ch });
      }
      vi.advanceTimersByTime(600);
    });

    expect(screen.getByText(/Quick word quiz/i)).toBeInTheDocument();

    const optionButtons = screen
      .getAllByRole("button")
      .filter((btn) => /^[1-4]\.\s/.test(btn.textContent ?? ""));
    expect(optionButtons).toHaveLength(4);

    // Find a wrong option (the one that doesn't match pickedWord case-insensitively)
    const wrongBtn = optionButtons.find(
      (btn) => !(btn.textContent ?? "").toLowerCase().includes(pickedWord.toLowerCase()),
    )!;
    fireEvent.click(wrongBtn);

    const panel = screen.getByTestId("practice-feedback-panel");
    expect(panel).toHaveAttribute("data-feedback-status", "wrong");
    expect(screen.getByRole("link", { name: /Review the rule/i })).toBeInTheDocument();
    expect(onUpsertWord).toHaveBeenCalledTimes(1);

    // Does NOT auto-advance on wrong answer even after 2 seconds
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText(/Quick word quiz/i)).toBeInTheDocument();

    const mistakes = await localSimpleStore.listMistakes();
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]?.kind).toBe("word");

    // Clicking Next advances cleanly out of Quick Word Quiz
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByText(/Quick word quiz/i)).not.toBeInTheDocument();
  });

  it("locks FSRS rating to Again on wrong DueReviewCard answer and surfaces Mistakes tab in WordsHubPage", async () => {
    const wordRec = createMyWordRecord({
      word: "coffee",
      pos: "noun",
      examples: ["I drink coffee every morning."],
      source: {
        stageId: "my-first-day-p1",
        part: 1,
        stepName: "Pick words",
        sentenceText: "I drink coffee every morning.",
      },
    });
    await localSimpleStore.upsertMyWord(wordRec);

    const onRate = vi.fn(async () => {});
    const onRecordMistake = vi.fn(async (input) => localSimpleStore.recordMistake(input));

    render(
      <DueReviewCard
        wordRecord={wordRec}
        words350={MOCK_WORDS_350}
        oxford={MOCK_OXFORD_WORDS}
        myWords={[wordRec]}
        showArabic={false}
        onRecordMistake={onRecordMistake}
        onRate={onRate}
      />,
    );

    const wrongOptionBtn = screen
      .getAllByRole("button")
      .find(
        (btn) =>
          btn.textContent &&
          !["Again", "Hard", "Good", "Easy"].includes(btn.textContent) &&
          !btn.getAttribute("aria-label") &&
          btn.textContent.toLowerCase() !== "coffee",
      )!;
    fireEvent.click(wrongOptionBtn);

    expect(screen.getByTestId("practice-feedback-panel")).toHaveAttribute(
      "data-feedback-status",
      "wrong",
    );
    expect(onRecordMistake).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hard" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Good" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Easy" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onRate).toHaveBeenCalledWith("Again");

    cleanup();

    renderWithRouter(<WordsHubPage />);
    const mistakesBtn = await screen.findByRole("button", { name: /Mistakes \(1\)/i });
    fireEvent.click(mistakesBtn);
    expect(screen.getByText(/Your answer:/i)).toBeInTheDocument();
    expect(screen.getByText(/Correct answer: coffee/i)).toBeInTheDocument();
  });

  it("shows instant correction in WordDetailPage quiz drill without auto-advancing", async () => {
    const wordRec = createMyWordRecord({
      word: "water",
      pos: "noun",
      examples: ["She drinks water after running."],
      source: {
        stageId: "my-first-day-p1",
        part: 1,
        stepName: "Pick words",
        sentenceText: "She drinks water after running.",
      },
    });
    await localSimpleStore.upsertMyWord(wordRec);

    renderWithRouter(<WordDetailPage wordId={wordRec.id} />);
    fireEvent.click(await screen.findByRole("button", { name: /Quiz me/i }));

    const wrongOpt = screen
      .getAllByRole("button")
      .find(
        (b) =>
          b.textContent &&
          !["Listen", "Say it", "Type it", "Quiz me", "Restart"].includes(b.textContent) &&
          !b.getAttribute("aria-label") &&
          b.textContent.toLowerCase() !== "water",
      )!;
    fireEvent.click(wrongOpt);

    const panel = screen.getByTestId("practice-feedback-panel");
    expect(panel).toHaveAttribute("data-feedback-status", "wrong");
    expect(panel).toHaveTextContent(/Correct answer: water/i);

    const mistakes = await localSimpleStore.listMistakes();
    expect(mistakes).toHaveLength(1);
  });

  it("keeps Simple Mode StageStep9FinalExam neutral with Answer saved only (no instant correction panel)", () => {
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep9FinalExam
          story={MOCK_STORY_PARTS[0]!}
          pickedWords={["story"]}
          words350={MOCK_WORDS_350}
          grammarRule={MOCK_GRAMMAR_RULES[0]!}
          initialQuestionIndex={4}
          onFinishExam={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
    const examBtn = screen
      .getAllByRole("button")
      .find((b) => /^[1-4]/.test(b.textContent?.trim() ?? ""));
    expect(examBtn).toBeDefined();
    fireEvent.click(examBtn!);
    expect(screen.queryByTestId("practice-feedback-panel")).not.toBeInTheDocument();
    expect(screen.queryByText(/Correct answer:/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("exam-answer-saved")).toHaveTextContent("Answer saved");
  });
});
