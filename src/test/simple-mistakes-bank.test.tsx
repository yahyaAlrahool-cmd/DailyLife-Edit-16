import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";
import { localSimpleStore } from "@/lib/simple/store/local";
import {
  applyMistakePracticeOutcome,
  buildSimilarRulePracticeItems,
  computeMistakePriorityWeight,
  mergeMistakeRecord,
  selectMistakePracticeQueue,
} from "@/lib/simple/mistakes-bank";
import type { MistakeRecord } from "@/lib/simple/schemas";
import { MistakesBankPage } from "@/components/simple/MistakesBankPage";
import { StageStep9FinalExam } from "@/components/simple/stage/StageStep9FinalExam";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageReportPage } from "@/components/simple/StageReportPage";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { buildStageReport } from "@/lib/simple/report-aggregator";

vi.mock("@/lib/simple/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/simple/data")>();
  return {
    ...actual,
    loadGrammarRules: async () => MOCK_GRAMMAR_RULES,
    loadWords350: async () => MOCK_WORDS_350,
    loadOxfordLevels: async () => MOCK_OXFORD_WORDS,
  };
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderWithRouter(node: ReactNode, initialEntry = "/mistakes") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = [
    "/",
    "/learn",
    "/learn/level",
    "/words",
    "/grammar",
    "/grammar/rule/$id",
    "/library",
    "/progress",
    "/mistakes",
    "/plan",
    "/settings",
    "/words/my/$wordId",
  ].map((p) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: p,
      component: () => null,
    }),
  );

  const routeTree = rootRoute.addChildren(routes);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("PART 3B: Mistakes Bank engine, store, UI & integrations", () => {
  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    await localSimpleStore.resetAll();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("merges duplicate mistakes, increments timesWrong, resets to Open, and exposes store CRUD", async () => {
    const day1 = new Date("2026-10-01T10:00:00Z");
    const first = mergeMistakeRecord(
      [],
      {
        kind: "grammar",
        prompt: 'Fill the gap: "She ____ to school."',
        userAnswer: "go",
        correctAnswer: "goes",
        whyWrong: "Missing -es after she.",
        whyRight: "Add -s/-es with he/she/it.",
        ruleId: 9,
        stageId: "a1-1",
        sourceLabel: "Stage 1 · Step 6 · Grammar",
      },
      day1,
    );

    expect(first.isNew).toBe(true);
    expect(first.record.timesWrong).toBe(1);
    expect(first.record.status).toBe("Open");
    expect(first.record.fsrsCard).not.toBeNull();

    // Mark as Improving first so we also test reset back to Open on repeat wrong
    const improving = applyMistakePracticeOutcome(
      first.record,
      true,
      new Date("2026-10-02T10:00:00Z"),
    );
    expect(improving.status).toBe("Improving");

    const day3 = new Date("2026-10-03T10:00:00Z");
    const merged = mergeMistakeRecord(
      [improving],
      {
        kind: "grammar",
        prompt: 'Fill the gap: "She ____ to school."',
        userAnswer: "going",
        correctAnswer: "goes",
        whyWrong: "Needs present simple.",
        whyRight: "Add -s/-es with he/she/it.",
        ruleId: 9,
        stageId: "a1-1",
        sourceLabel: "Stage 1 · Step 6 · Grammar",
      },
      day3,
    );

    expect(merged.isNew).toBe(false);
    expect(merged.nextMistakes).toHaveLength(1);
    expect(merged.record.timesWrong).toBe(2);
    expect(merged.record.count).toBe(2);
    expect(merged.record.status).toBe("Open");
    expect(merged.record.correctStreakDays).toEqual([]);
    expect(merged.record.userAnswer).toBe("going");

    // Store listMistakes / upsertMistake / removeMistake
    await localSimpleStore.upsertMistake(merged.record);
    const listed = await localSimpleStore.listMistakes();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.timesWrong).toBe(2);

    await localSimpleStore.removeMistake(merged.record.id);
    expect(await localSimpleStore.listMistakes()).toHaveLength(0);
  });

  it("transitions status Open -> Improving -> Fixed only after 2 right answers on different days", () => {
    const base = mergeMistakeRecord(
      [],
      {
        kind: "grammar",
        prompt: "He ____ coffee every morning.",
        userAnswer: "drink",
        correctAnswer: "drinks",
        whyWrong: "Needs -s.",
        whyRight: "He + drinks.",
        ruleId: 9,
        sourceLabel: "Stage 2 · Step 6",
      },
      new Date("2026-10-01T08:00:00Z"),
    ).record;

    // 1st correct -> Improving
    const afterRight1 = applyMistakePracticeOutcome(base, true, new Date("2026-10-02T09:00:00Z"));
    expect(afterRight1.status).toBe("Improving");
    expect(afterRight1.correctStreakDays).toEqual(["2026-10-02"]);

    // 2nd correct on the SAME day -> stays Improving
    const afterSameDayRight = applyMistakePracticeOutcome(
      afterRight1,
      true,
      new Date("2026-10-02T18:00:00Z"),
    );
    expect(afterSameDayRight.status).toBe("Improving");

    // 2nd correct on a DIFFERENT day -> Fixed
    const afterNextDayRight = applyMistakePracticeOutcome(
      afterSameDayRight,
      true,
      new Date("2026-10-03T09:00:00Z"),
    );
    expect(afterNextDayRight.status).toBe("Fixed");
    expect(afterNextDayRight.correctStreakDays).toEqual(["2026-10-02", "2026-10-03"]);

    // Wrong answer resets Fixed -> Open & increments timesWrong
    const relapsed = applyMistakePracticeOutcome(
      afterNextDayRight,
      false,
      new Date("2026-10-04T09:00:00Z"),
      "drank",
    );
    expect(relapsed.status).toBe("Open");
    expect(relapsed.timesWrong).toBe(2);
    expect(relapsed.correctStreakDays).toEqual([]);
  });

  it("does not throw when baseCard.lastReviewAt is in the future and still updates status", () => {
    const createdAt = new Date("2026-10-01T10:00:00Z");
    const initial = mergeMistakeRecord(
      [],
      {
        kind: "grammar",
        prompt: 'Fill the gap: "She ____ home."',
        userAnswer: "go",
        correctAnswer: "goes",
        whyWrong: "Needs -es.",
        whyRight: "Third person singular.",
        ruleId: 9,
        sourceLabel: "Stage 1",
      },
      createdAt,
    ).record;

    const futureReviewed = {
      ...initial,
      fsrsCard: {
        ...initial.fsrsCard!,
        lastReviewAt: "2026-12-01T12:00:00Z",
      },
    };

    const olderNow = new Date("2026-10-05T10:00:00Z");
    const afterGood = applyMistakePracticeOutcome(futureReviewed, true, olderNow);
    expect(afterGood.status).toBe("Improving");
    expect(afterGood.correctStreakDays).toEqual(["2026-10-05"]);

    const afterAgain = applyMistakePracticeOutcome(afterGood, false, olderNow, "went");
    expect(afterAgain.status).toBe("Open");
    expect(afterAgain.timesWrong).toBe(2);
    expect(afterAgain.correctStreakDays).toEqual([]);
  });

  it("weights Open and Improving first by timesWrong and FSRS due urgency", () => {
    const now = new Date("2026-10-10T12:00:00Z");

    const fixedRecord: MistakeRecord = {
      ...mergeMistakeRecord(
        [],
        {
          kind: "grammar",
          prompt: "Fixed item",
          userAnswer: "x",
          correctAnswer: "y",
          whyWrong: null,
          whyRight: null,
          ruleId: 1,
          sourceLabel: "Stage 1",
        },
        now,
      ).record,
      id: "m-fixed",
      status: "Fixed",
      timesWrong: 8,
      count: 8,
    };

    const openLow: MistakeRecord = {
      ...mergeMistakeRecord(
        [],
        {
          kind: "grammar",
          prompt: "Open low weight",
          userAnswer: "a",
          correctAnswer: "b",
          whyWrong: null,
          whyRight: null,
          ruleId: 1,
          sourceLabel: "Stage 1",
        },
        now,
      ).record,
      id: "m-open-low",
      status: "Open",
      timesWrong: 1,
      count: 1,
    };

    const openHigh: MistakeRecord = {
      ...openLow,
      id: "m-open-high",
      prompt: "Open high weight",
      timesWrong: 5,
      count: 5,
    };

    const improvingOverdue: MistakeRecord = {
      ...openLow,
      id: "m-improving-overdue",
      status: "Improving",
      timesWrong: 2,
      count: 2,
      fsrsCard: openLow.fsrsCard
        ? { ...openLow.fsrsCard, dueAt: "2026-10-05T00:00:00Z" }
        : undefined,
    };

    expect(computeMistakePriorityWeight(openHigh, now)).toBeGreaterThan(
      computeMistakePriorityWeight(openLow, now),
    );
    expect(computeMistakePriorityWeight(openLow, now)).toBeGreaterThan(
      computeMistakePriorityWeight(fixedRecord, now),
    );

    const queue = selectMistakePracticeQueue(
      [fixedRecord, openLow, improvingOverdue, openHigh],
      10,
      now,
    );
    // overdue Improving outranks a higher-wrong Open that is not due
    expect(queue.map((m) => m.id)).toEqual([
      "m-improving-overdue",
      "m-open-high",
      "m-open-low",
      "m-fixed",
    ]);
  });

  it("generates 5-8 similar practice items from the same rule", () => {
    const sample = mergeMistakeRecord([], {
      kind: "grammar",
      prompt: 'Fill the gap: "He ____ to class."',
      userAnswer: "walk",
      correctAnswer: "walks",
      whyWrong: "Needs -s.",
      whyRight: "Add -s.",
      ruleId: 9,
      sourceLabel: "Stage 1",
    }).record;

    const similar = buildSimilarRulePracticeItems(sample, MOCK_GRAMMAR_RULES, 6);
    expect(similar.length).toBeGreaterThanOrEqual(5);
    expect(similar.length).toBeLessThanOrEqual(8);
    expect(similar.every((item) => item.ruleId === 9)).toBe(true);
  });

  it("renders /mistakes with filters, rule/kind grouping, search, weakest rules, and 4 actions", async () => {
    const m1 = mergeMistakeRecord([], {
      kind: "grammar",
      prompt: 'Fill the gap: "My teacher ____ a short story."',
      userAnswer: "read",
      correctAnswer: "reads",
      whyWrong: "Singular subject needs -s.",
      whyRight: "Present simple adds -s for he/she/it.",
      why: "My teacher is third-person singular, so the verb needs -s.",
      tip: "He / she / it -> verb + s",
      ruleId: 9,
      word: "reads",
      sourceLabel: "Stage 1 · Step 6 · Grammar",
      itemSnapshot: {
        exerciseType: "fill_gap",
        prompt: 'Fill the gap: "My teacher ____ a short story."',
        options: ["read", "reads", "reading", "to read"],
        correctAnswer: "reads",
        sentence: "My teacher reads a short story.",
      },
    }).record;

    const m2Raw = mergeMistakeRecord([], {
      kind: "order",
      prompt: "Put these words in the right order",
      userAnswer: "I school walk to",
      correctAnswer: "I walk to school",
      whyWrong: "Subject + verb + place.",
      whyRight: "Start with subject I.",
      ruleId: 1,
      sourceLabel: "Stage 1 · Step 6 · Word order",
      itemSnapshot: {
        exerciseType: "word_order",
        prompt: "Put these words in the right order",
        options: ["school", "I", "to", "walk"],
        orderedTokens: ["I", "walk", "to", "school"],
        correctAnswer: "I walk to school",
        sentence: "I walk to school.",
      },
    }).record;
    const m2 = applyMistakePracticeOutcome(m2Raw, true, new Date("2026-10-05T10:00:00Z"));

    await localSimpleStore.upsertMistake(m1);
    await localSimpleStore.upsertMistake(m2);

    renderWithRouter(<MistakesBankPage />);

    await screen.findByText(/My teacher ____ a short story/i);
    expect(screen.getByText(/Your answer: read/i)).toBeInTheDocument();
    expect(screen.getByText(/Correct answer: reads/i)).toBeInTheDocument();
    expect(screen.getByText(/Stage 1 · Step 6 · Grammar/i)).toBeInTheDocument();

    // Weakest rules breakdown visible
    expect(screen.getByText(/Weakest rules & areas/i)).toBeInTheDocument();

    // Filter by Improving
    fireEvent.click(screen.getByRole("button", { name: /^Improving \(1\)/i }));
    expect(screen.queryByText(/My teacher ____ a short story/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Put these words in the right order/i)).toBeInTheDocument();

    // Back to All + group by kind + search
    fireEvent.click(screen.getByRole("button", { name: /^All \(2\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /Group by kind/i }));
    const search = screen.getByLabelText("Search mistakes");
    fireEvent.change(search, { target: { value: "teacher" } });
    expect(screen.getByText(/My teacher ____ a short story/i)).toBeInTheDocument();
    expect(screen.queryByText(/Put these words in the right order/i)).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });

    // Action 1: Explain the rule
    const explainButtons = screen.getAllByRole("button", { name: /Explain the rule/i });
    fireEvent.click(explainButtons[0]!);
    expect(screen.getByRole("dialog", { name: /Rule and word explanation/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));

    // Action 2: Practice similar sentences (runs 5-8 generated items in fullscreen StageStep6Grammar)
    const similarButtons = screen.getAllByRole("button", { name: /Practice similar sentences/i });
    fireEvent.click(similarButtons[0]!);
    await screen.findByText(/Similar sentences · Rule/i);
    fireEvent.click(screen.getByRole("button", { name: /Back to Mistakes Bank/i }));

    // Action 3: Practice this word
    const wordButtons = await screen.findAllByRole("button", { name: /Practice this word/i });
    fireEvent.click(wordButtons[0]!);
    await screen.findByText(/Practice this word/i);
    expect(screen.getByRole("button", { name: /^Listen$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Quiz me/i })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Back to Mistakes Bank/i })[0]!);

    // Action 4: Build the sentence (opens DraggableWordBuilder)
    const buildButtons = await screen.findAllByRole("button", { name: /Build the sentence/i });
    fireEvent.click(buildButtons[0]!);
    await screen.findByTestId("dnd-answer-row");
    fireEvent.click(screen.getAllByRole("button", { name: /Back to Mistakes Bank/i })[0]!);

    // Fullscreen "Practice my mistakes" session + status transition to Improving
    const practiceBtn = await screen.findByRole("button", { name: /Practice my mistakes/i });
    fireEvent.click(practiceBtn);
    await screen.findByText(/Mistakes drill/i);
    const correctOption = screen.getByRole("button", { name: /^reads$/i });
    fireEvent.click(correctOption);

    await waitFor(async () => {
      const updated = await localSimpleStore.listMistakes();
      const target = updated.find((item) => item.id === m1.id);
      expect(target?.status).toBe("Improving");
    });
  });

  it("saves wrong Final Exam & Listening questions automatically on finish", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    const rule = MOCK_GRAMMAR_RULES[0]!;
    const onFinishExam = vi.fn();
    const footerStore = createSessionFooterStore();

    renderWithRouter(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep9FinalExam
          story={story}
          pickedWords={["morning", "school", "teacher", "story"]}
          words350={MOCK_WORDS_350}
          grammarRule={rule}
          uiLang="en"
          onBackStep={() => {}}
          onFinishExam={onFinishExam}
        />
        <StageFooter footerStore={footerStore} />
      </SessionWorkspaceProvider>,
    );

    await screen.findByRole("button", { name: /Finish exam/i });

    // Answer the first 12 questions (picking the last MCQ option when present, skipping non-MCQ types) and finish
    for (let q = 0; q < 12; q++) {
      const optionBtns = screen
        .getAllByRole("button")
        .filter((b) => b.classList.contains("dh-option-row"));
      if (optionBtns.length >= 2) {
        // Pick the last option to guarantee wrong answers across multiple-choice questions
        fireEvent.click(optionBtns[optionBtns.length - 1]!);
      }

      if (q < 11) {
        fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
      } else {
        const finishBtn = screen.getAllByRole("button", { name: /Finish exam/i })[0]!;
        fireEvent.click(finishBtn);
      }
    }

    await waitFor(async () => {
      const saved = await localSimpleStore.listMistakes();
      expect(saved.length).toBeGreaterThan(0);
      expect(saved.some((m) => m.kind === "exam" || m.kind === "listening")).toBe(true);
    });
  });

  it("displays 'New mistakes from this stage: N' on StageReportPage and nav badge in SimpleShell", async () => {
    const m = mergeMistakeRecord([], {
      kind: "exam",
      prompt: "Exam question 1",
      userAnswer: "wrong",
      correctAnswer: "right",
      whyWrong: "Reason",
      whyRight: "Tip",
      ruleId: 1,
      stageId: "a1-1",
      sourceLabel: "Stage 1 · Final exam",
    }).record;
    await localSimpleStore.upsertMistake(m);

    const report = buildStageReport({
      sessionId: "a1-1-test",
      stageTitle: "Part 1",
      session: {
        stageId: "a1-1",
        currentStep: 9,
        startedAt: "2026-10-10T10:00:00Z",
        updatedAt: "2026-10-10T10:30:00Z",
        activeElapsedSec: 600,
        pickedWords: ["morning"],
        practicedWords: ["morning"],
        typingAccuracyPct: 92,
        typingWpm: 35,
        missedWords: [],
        missedSentences: [],
        grammarCorrectCount: 4,
        grammarTotalCount: 5,
        writingDrafts: [],
        speakingTranscript: "",
        speakingElapsedSec: 0,
        speakingReport: null,
        stepStats: [],
        examResultBySkill: {
          listening: 100,
          words: 80,
          reading: 100,
          grammar: 80,
          writing: 90,
          speaking: 85,
        },
        completed: true,
        currentItemIndex: 1,
        currentItemTotal: 1,
        stepState: {},
      },
      grammarRule: MOCK_GRAMMAR_RULES[0]!,
      examBySkill: {
        listening: 100,
        words: 80,
        reading: 100,
        grammar: 80,
        writing: 90,
        speaking: 85,
      },
      previousReports: [],
      newMistakesCount: 3,
    });
    await localSimpleStore.saveReport(report);

    renderWithRouter(
      <SimpleShell>
        <StageReportPage sessionId="a1-1-test" />
      </SimpleShell>,
      "/learn",
    );

    await screen.findByText(/New mistakes from this stage:/i);
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review in Mistakes Bank/i })).toHaveAttribute(
      "href",
      "/mistakes",
    );
    expect(screen.getByTestId("nav-mistakes-badge")).toHaveTextContent("1");
  });
});
