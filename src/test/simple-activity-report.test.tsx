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
import { MOCK_GRAMMAR_RULES } from "@/content/simple/mock/data";
import {
  ACTIVITY_IDLE_THRESHOLD_MS,
  aggregateDayActivity,
  buildActivityExportData,
  buildAndSaveDailyAggregate,
  buildEndOfDayTutorPayload,
  createActivityClockState,
  createActivityEvent,
  drainPendingClockEvents,
  evaluateGoalResult,
  flushActivityQueueNow,
  getPendingActivityQueueLength,
  getStudyDayKey,
  logActivity,
  pruneActivityEvents,
  pruneDailyAggregates,
  recordActivityClockInput,
  resetActivityLoggerForTests,
  setActivityClockContext,
  setActivityClockHidden,
  tickActivityClock,
} from "@/lib/simple/activity";
import { localSimpleStore, readSnapshotSync } from "@/lib/simple/store/local";
import type { MistakeRecord, MyWordRecord } from "@/lib/simple/schemas";
import { TodayPage } from "@/components/simple/TodayPage";
import { DayReportPage } from "@/components/simple/DayReportPage";
import { ProgressPage } from "@/components/simple/ProgressPage";
import { HomePage } from "@/components/simple/HomePage";
import { SettingsPage } from "@/components/simple/SettingsPage";
import { WordsHubPage } from "@/components/simple/WordsHubPage";

vi.mock("@/lib/simple/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/simple/data")>();
  return {
    ...actual,
    loadGrammarRules: async () => MOCK_GRAMMAR_RULES,
  };
});

function renderWithRouter(node: ReactNode, initialEntry = "/progress/today") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = [
    "/",
    "/learn",
    "/words",
    "/grammar",
    "/grammar/rule/$id",
    "/mistakes",
    "/progress",
    "/progress/today",
    "/progress/day/$dayKey",
    "/learn/report/$sessionId",
    "/settings",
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

function makeWordFixture(
  word: string,
  dueIso: string,
  status: "New" | "Learning" | "Strong" = "Learning",
): MyWordRecord {
  const now = "2026-12-03T10:00:00.000Z";
  return {
    id: `w-${word}`,
    word,
    pos: "noun",
    meaningEn: `Meaning of ${word}`,
    meaningAr: null,
    examples: [`Example using ${word}.`],
    audioUrl: null,
    source: {
      stageId: "my-first-day-p1",
      part: 1,
      stepName: "Pick words",
      sentenceText: `Example using ${word}.`,
    },
    status,
    fsrsCard: {
      id: `card-${word}`,
      itemType: "word",
      itemId: `w-${word}`,
      label: word,
      dueAt: dueIso,
      stability: 2,
      difficulty: 5,
      scheduledDays: 1,
      learningSteps: 0,
      reps: 1,
      lapses: 0,
      state: "Learning",
      lastReviewAt: now,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function makeMistakeFixture(
  id: string,
  kind: MistakeRecord["kind"],
  status: MistakeRecord["status"],
): MistakeRecord {
  const now = "2026-12-03T10:00:00.000Z";
  return {
    id,
    kind,
    prompt: "She ____ to school every day.",
    userAnswer: "go",
    correctAnswer: "goes",
    whyWrong: "Third-person singular needs -es.",
    whyRight: "Use goes with she.",
    why: null,
    tip: null,
    patternTag: null,
    arWhy: null,
    ruleId: 1,
    wordId: null,
    word: null,
    stageId: "my-first-day-p1",
    sourceLabel: "Grammar",
    itemSnapshot: null,
    count: 1,
    timesWrong: 1,
    status,
    correctStreakDays: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe("Part 4: Activity Tracker & End-of-Day Evaluation", () => {
  beforeEach(async () => {
    resetActivityLoggerForTests();
    await localSimpleStore.resetAll();
  });

  afterEach(() => {
    cleanup();
    resetActivityLoggerForTests();
    vi.useRealTimers();
  });

  it("applies configurable dayStartHour (04:00 boundary puts 03:30 into yesterday)", () => {
    const beforeBoundary = new Date(2026, 11, 4, 3, 30, 0);
    const atBoundary = new Date(2026, 11, 4, 4, 0, 0);
    const earlyCustom = new Date(2026, 11, 4, 1, 30, 0);

    expect(getStudyDayKey(beforeBoundary, 4)).toBe("2026-12-03");
    expect(getStudyDayKey(atBoundary, 4)).toBe("2026-12-04");
    expect(getStudyDayKey(beforeBoundary, 2)).toBe("2026-12-04");
    expect(getStudyDayKey(earlyCustom, 2)).toBe("2026-12-03");
  });

  it("excludes paused time, hidden tab time, and idle >= 30s in active study clock", () => {
    const t0 = new Date(2026, 11, 3, 14, 0, 0).getTime();
    let clock = createActivityClockState(t0, "/learn/session/my-first-day-p1", 0);
    clock = setActivityClockContext(clock, { stageId: "my-first-day-p1", step: 5 }, t0);

    // 4 seconds active typing
    for (let i = 1; i <= 4; i += 1) {
      clock = recordActivityClockInput(clock, t0 + i * 1000);
      clock = tickActivityClock(clock, t0 + i * 1000);
    }
    expect(Math.round(clock.todayActiveSecTotal)).toBe(4);

    // Pause excludes time
    clock = setActivityClockContext(clock, { paused: true }, t0 + 4000);
    clock = tickActivityClock(clock, t0 + 9000);
    expect(Math.round(clock.todayActiveSecTotal)).toBe(4);

    // Resume + hide tab excludes time
    clock = setActivityClockContext(clock, { paused: false }, t0 + 9000);
    clock = setActivityClockHidden(clock, true, t0 + 9000);
    clock = tickActivityClock(clock, t0 + 14000);
    expect(Math.round(clock.todayActiveSecTotal)).toBe(4);

    // Unhide + idle past 30s excludes time
    clock = setActivityClockHidden(clock, false, t0 + 14000);
    const afterIdleMs = t0 + 14000 + ACTIVITY_IDLE_THRESHOLD_MS + 2000;
    clock = tickActivityClock(clock, afterIdleMs);
    expect(Math.round(clock.todayActiveSecTotal)).toBe(4);

    const { events } = drainPendingClockEvents(clock, afterIdleMs, 4);
    const typingTimeEv = events.find((e) => e.type === "active_time" && e.area === "typing");
    expect(typingTimeEv?.seconds).toBe(4);
  });

  it("evaluates goal verdicts accurately (reached, partly, not_reached)", () => {
    expect(evaluateGoalResult(60, 60).goalResult).toBe("reached");
    expect(evaluateGoalResult(75, 60).goalResult).toBe("reached");
    expect(evaluateGoalResult(20, 60).goalResult).toBe("partly");
    expect(evaluateGoalResult(5, 60).goalResult).toBe("not_reached");
    expect(evaluateGoalResult(0, 60).goalResult).toBe("not_reached");
  });

  it("aggregates areas, rules, words, strengths/weak spots, yesterday & 7-day comparisons, and Tomorrow suggestions", () => {
    const dayKey = "2026-12-03";
    const yesterdayKey = "2026-12-02";
    const tsMid = new Date(2026, 11, 3, 18, 15, 0).getTime();

    const events = [
      createActivityEvent({
        type: "active_time",
        area: "grammar",
        seconds: 900,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "active_time",
        area: "vocabulary",
        seconds: 600,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "active_time",
        area: "typing",
        seconds: 300,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "session_end",
        area: "exams",
        stageId: "my-first-day-p1",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "step_end",
        area: "grammar",
        stageId: "my-first-day-p1",
        step: 6,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "item_answered",
        area: "grammar",
        skill: "grammar",
        ruleId: 1,
        ruleTitle: "Present Simple",
        correct: true,
        sentence: "She walks to work.",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "item_answered",
        area: "grammar",
        skill: "grammar",
        ruleId: 1,
        ruleTitle: "Present Simple",
        correct: true,
        sentence: "He drinks coffee.",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "item_answered",
        area: "grammar",
        skill: "grammar",
        ruleId: 2,
        ruleTitle: "Past Simple",
        correct: false,
        sentence: "They went home early.",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "item_answered",
        area: "grammar",
        skill: "grammar",
        ruleId: 2,
        ruleTitle: "Past Simple",
        correct: false,
        sentence: "Did you see him?",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "typing_phrase",
        area: "typing",
        accuracyPct: 96,
        wpm: 48,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "word_added",
        area: "vocabulary",
        word: "morning",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "word_practiced",
        area: "vocabulary",
        word: "morning",
        movedToStrong: true,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "writing_submitted",
        area: "writing",
        wordCount: 42,
        questionsAnswered: 3,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "speaking_recorded",
        area: "speaking",
        seconds: 120,
        wordCount: 35,
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
      createActivityEvent({
        type: "mistake_fixed",
        area: "mistakes",
        mistakeId: "m1",
        ts: tsMid,
        dayKeyOverride: dayKey,
      }),
    ];

    const yesterdayAgg = aggregateDayActivity({
      dayKey: yesterdayKey,
      events: [
        createActivityEvent({
          type: "active_time",
          area: "reading",
          seconds: 1200,
          ts: tsMid - 86_400_000,
          dayKeyOverride: yesterdayKey,
        }),
        createActivityEvent({
          type: "item_answered",
          area: "reading",
          skill: "reading",
          correct: true,
          sentence: "Old sentence.",
          ts: tsMid - 86_400_000,
          dayKeyOverride: yesterdayKey,
        }),
      ],
      settings: { dailyGoalMinutes: 30, dayStartHour: 4 },
      progress: { streakDays: 1, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });

    const report = aggregateDayActivity({
      dayKey,
      events,
      settings: { dailyGoalMinutes: 30, dayStartHour: 4 },
      progress: { streakDays: 4, minutesByDay: {} },
      myWords: [makeWordFixture("morning", "2026-12-03T08:00:00.000Z", "Strong")],
      mistakes: [makeMistakeFixture("m2", "grammar", "Open")],
      grammarRules: MOCK_GRAMMAR_RULES,
      previousAggregates: { [yesterdayKey]: yesterdayAgg },
      nowMs: tsMid,
    });

    expect(report.activeMinutes).toBe(30);
    expect(report.goalResult).toBe("reached");
    expect(report.stagesCompleted).toBe(1);
    expect(report.stepsCompleted).toBe(1);
    expect(report.overallAccuracyPct).toBe(50);
    expect(report.typingWpm).toBe(48);
    expect(report.typingAccuracyPct).toBe(96);
    expect(report.writingWords).toBe(42);
    expect(report.speakingMinutes).toBe(2);
    expect(report.mistakesFixed).toBe(1);
    expect(report.bestStrengths[0]?.ruleId).toBe(1);
    expect(report.worstWeakSpots[0]?.ruleId).toBe(2);
    expect(report.comparisonYesterday.hasYesterdayData).toBe(true);
    expect(report.comparisonYesterday.activeMinutesDelta).toBe(10);
    expect(report.comparisonYesterday.accuracyDelta).toBe(-50);
    expect(report.comparison7DayAvg.daysCount).toBe(1);
    expect(report.tomorrowSuggestions.some((s) => s.route === "/words")).toBe(true);
    expect(report.tomorrowSuggestions.some((s) => s.route.includes("/grammar/rule/2"))).toBe(true);
    expect(report.tomorrowSuggestions.some((s) => s.route === "/mistakes")).toBe(true);
  });

  it("prunes raw events older than 30 days and daily aggregates older than 365 days", () => {
    const nowMs = new Date(2026, 11, 3, 12, 0, 0).getTime();
    const recentEv = createActivityEvent({
      type: "reading_page",
      pageNumber: 1,
      dayKeyOverride: "2026-12-01",
    });
    const oldEv = createActivityEvent({
      type: "reading_page",
      pageNumber: 2,
      dayKeyOverride: "2026-10-01",
    });

    const keptEvents = pruneActivityEvents([oldEv, recentEv], nowMs, 4);
    expect(keptEvents.map((e) => e.dayKey)).toEqual(["2026-12-01"]);

    const freshAgg = aggregateDayActivity({
      dayKey: "2026-11-30",
      events: [],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 0, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });
    const staleAgg = aggregateDayActivity({
      dayKey: "2025-10-01",
      events: [],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 0, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });

    const prunedAggs = pruneDailyAggregates(
      { "2025-10-01": staleAgg, "2026-11-30": freshAgg },
      nowMs,
      4,
    );
    expect(Object.keys(prunedAggs)).toEqual(["2026-11-30"]);
  });

  it("batches queued events, flushes on demand, exports JSON, and clears activity history", async () => {
    logActivity({ type: "word_picked", area: "vocabulary", word: "coffee" });
    logActivity({ type: "reading_page", area: "reading", pageNumber: 2 });
    expect(getPendingActivityQueueLength()).toBe(2);

    await flushActivityQueueNow();
    expect(getPendingActivityQueueLength()).toBe(0);
    expect(readSnapshotSync().activityEvents.length).toBe(2);

    await buildAndSaveDailyAggregate({ dayKey: "2026-12-03", finishedByUser: true });
    const exportObj = buildActivityExportData(readSnapshotSync());
    expect(exportObj.app).toBe("Daily Hour");
    expect(exportObj.activityEvents.length).toBe(2);
    expect(exportObj.dailyAggregates["2026-12-03"]?.finishedByUser).toBe(true);

    await localSimpleStore.clearActivityHistory();
    expect(readSnapshotSync().activityEvents.length).toBe(0);
    expect(Object.keys(readSnapshotSync().dailyAggregates).length).toBe(0);
  });

  it("builds a summary-only tutor payload without raw activityEvents", () => {
    const agg = aggregateDayActivity({
      dayKey: "2026-12-03",
      events: [
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          ruleId: 1,
          ruleTitle: "Present Simple",
          correct: false,
          sentence: "She walk home.",
          dayKeyOverride: "2026-12-03",
        }),
      ],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 2, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });

    const payload = buildEndOfDayTutorPayload(agg);
    expect(payload.dayKey).toBe("2026-12-03");
    expect("activityEvents" in payload).toBe(false);
    expect("events" in payload).toBe(false);
    expect(payload.worstWeakSpots.length).toBe(1);
  });

  it("renders TodayPage in friendly empty state", async () => {
    renderWithRouter(<TodayPage />, "/progress/today");
    await waitFor(() => {
      expect(screen.getByText(/No study activity logged yet today/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Finish my day/i })).toBeInTheDocument();
  });

  it("renders DayReportPage with empty notice when day has no data and disabled AI tutor off button when report exists", async () => {
    renderWithRouter(<DayReportPage dayKey="2026-01-01" />, "/progress/day/2026-01-01");
    await waitFor(() => {
      expect(screen.getByText(/No saved data for 2026-01-01/i)).toBeInTheDocument();
    });
    cleanup();

    const agg = aggregateDayActivity({
      dayKey: "2026-12-03",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "grammar",
          seconds: 1800,
          dayKeyOverride: "2026-12-03",
        }),
      ],
      settings: { dailyGoalMinutes: 30, dayStartHour: 4 },
      progress: { streakDays: 3, minutesByDay: {} },
      myWords: [],
      mistakes: [],
      finishedByUser: true,
    });
    await localSimpleStore.saveDailyAggregate(agg);

    renderWithRouter(<DayReportPage dayKey="2026-12-03" />, "/progress/day/2026-12-03");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /End-of-Day Report/i })).toBeInTheDocument();
    });
    const tutorBtn = screen.getByRole("button", { name: /Ask the tutor for a short note/i });
    expect(tutorBtn).toBeDisabled();
    expect(tutorBtn.textContent).toMatch(/AI tutor off/i);
  });

  it("renders ProgressPage with 7-day / 30-day toggle and Today summary card", async () => {
    renderWithRouter(<ProgressPage />, "/progress");
    await waitFor(() => {
      expect(screen.getByTestId("today-summary-card")).toBeInTheDocument();
    });

    const btn30 = screen.getByRole("button", { name: /30 days/i });
    await act(async () => {
      fireEvent.click(btn30);
    });
    expect(screen.getByText(/Daily trends \(30 days\)/i)).toBeInTheDocument();
  });

  it("flushes queued events and leaves 0 pending timers when a step component unmounts or tracker receives pagehide/visibilitychange/stop", async () => {
    const { SIMPLE_STORE_KEY } = await import("@/lib/simple/store/local");
    const { globalActivityTracker } = await import("@/lib/simple/activity/tracker");
    const { MOCK_STORY_PARTS, MOCK_WORDS_350, MOCK_OXFORD_WORDS } =
      await import("@/content/simple/mock/data");
    const { SessionWorkspaceProvider } =
      await import("@/components/simple/SessionWorkspaceContext");
    const { StageStep4PracticeWords } =
      await import("@/components/simple/stage/StageStep4PracticeWords");

    vi.useFakeTimers();

    const view = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={MOCK_STORY_PARTS[0]!}
          pickedWords={["story", "teacher"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={true}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    expect(getPendingActivityQueueLength()).toBe(2);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    view.unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(getPendingActivityQueueLength()).toBe(0);
    const persisted = await localSimpleStore.listActivity();
    expect(persisted.some((ev) => ev.type === "word_added" && ev.word === "story")).toBe(true);
    expect(persisted.some((ev) => ev.type === "word_added" && ev.word === "teacher")).toBe(true);
    const rawStorage = window.localStorage.getItem(SIMPLE_STORE_KEY);
    expect(rawStorage).toBeTruthy();
    expect(JSON.parse(rawStorage!).activityEvents.length).toBeGreaterThanOrEqual(2);

    // Also verify tracker flushes and clears timers on pagehide, visibilitychange (hidden), and stop()
    globalActivityTracker.start("/learn");
    logActivity({ type: "route_visit", area: "vocabulary", route: "/words" });
    expect(getPendingActivityQueueLength()).toBe(1);
    window.dispatchEvent(new Event("pagehide"));
    expect(getPendingActivityQueueLength()).toBe(0);

    logActivity({ type: "route_visit", area: "grammar", route: "/grammar" });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(getPendingActivityQueueLength()).toBe(0);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });

    globalActivityTracker.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(getPendingActivityQueueLength()).toBe(0);
    const afterTracker = await localSimpleStore.listActivity();
    expect(afterTracker.some((ev) => ev.route === "/words")).toBe(true);
    expect(afterTracker.some((ev) => ev.route === "/grammar")).toBe(true);
  });

  it("computes multi-day 7-day rolling averages across prior aggregates", () => {
    const dayKey = "2026-12-03";
    const prior1 = aggregateDayActivity({
      dayKey: "2026-12-02",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "reading",
          seconds: 1200,
          dayKeyOverride: "2026-12-02",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "reading",
          skill: "reading",
          correct: true,
          dayKeyOverride: "2026-12-02",
        }),
      ],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 1, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });
    const prior2 = aggregateDayActivity({
      dayKey: "2026-12-01",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "grammar",
          seconds: 2400,
          dayKeyOverride: "2026-12-01",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: true,
          dayKeyOverride: "2026-12-01",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: false,
          dayKeyOverride: "2026-12-01",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: true,
          dayKeyOverride: "2026-12-01",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: false,
          dayKeyOverride: "2026-12-01",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: true,
          dayKeyOverride: "2026-12-01",
        }),
      ],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 1, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });
    const prior3 = aggregateDayActivity({
      dayKey: "2026-11-30",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "listening",
          seconds: 3600,
          dayKeyOverride: "2026-11-30",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "listening",
          skill: "listening",
          correct: true,
          dayKeyOverride: "2026-11-30",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "listening",
          skill: "listening",
          correct: true,
          dayKeyOverride: "2026-11-30",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "listening",
          skill: "listening",
          correct: true,
          dayKeyOverride: "2026-11-30",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "listening",
          skill: "listening",
          correct: true,
          dayKeyOverride: "2026-11-30",
        }),
        createActivityEvent({
          type: "item_answered",
          area: "listening",
          skill: "listening",
          correct: false,
          dayKeyOverride: "2026-11-30",
        }),
      ],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 1, minutesByDay: {} },
      myWords: [],
      mistakes: [],
    });

    const today = aggregateDayActivity({
      dayKey,
      events: [
        createActivityEvent({
          type: "active_time",
          area: "grammar",
          seconds: 3000,
          dayKeyOverride: dayKey,
        }),
        createActivityEvent({
          type: "item_answered",
          area: "grammar",
          skill: "grammar",
          correct: true,
          dayKeyOverride: dayKey,
        }),
      ],
      settings: { dailyGoalMinutes: 60, dayStartHour: 4 },
      progress: { streakDays: 4, minutesByDay: {} },
      myWords: [],
      mistakes: [],
      previousAggregates: {
        "2026-12-02": prior1,
        "2026-12-01": prior2,
        "2026-11-30": prior3,
      },
    });

    // Prior minutes: 20, 40, 60 -> avg 40; Prior accuracies: 100, 60, 80 -> avg 80
    expect(today.comparison7DayAvg.daysCount).toBe(3);
    expect(today.comparison7DayAvg.avgMinutes).toBe(40);
    expect(today.comparison7DayAvg.avgAccuracy).toBe(80);
    expect(today.comparison7DayAvg.activeMinutesDelta).toBe(10);
    expect(today.comparison7DayAvg.accuracyDelta).toBe(20);
  });

  it("logs item_answered and word_practiced from WordsHubPage / DueReviewCard and flushes cleanly on unmount", async () => {
    const wordRec = makeWordFixture("morning", "2020-01-01T08:00:00.000Z", "Learning");
    await localSimpleStore.upsertMyWord(wordRec);

    const hubView = renderWithRouter(<WordsHubPage />, "/words");
    const reviewDueBtn = await hubView.findByRole("button", { name: /Review due words \(1\)/i });
    fireEvent.click(reviewDueBtn);
    await hubView.findByText(/Choose an option to check immediately/i);

    const optionButtons = Array.from(
      hubView.container.querySelectorAll<HTMLButtonElement>(".dh-simple-card .grid button"),
    );
    expect(optionButtons.length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      fireEvent.click(optionButtons[0]!);
    });

    const againBtn = await hubView.findByRole("button", { name: /^Again$/i });
    await act(async () => {
      fireEvent.click(againBtn);
    });
    await flushActivityQueueNow();

    const logged = await localSimpleStore.listActivity();
    expect(
      logged.some(
        (ev) => ev.type === "item_answered" && ev.area === "vocabulary" && ev.word === "morning",
      ),
    ).toBe(true);
    expect(
      logged.some(
        (ev) => ev.type === "word_practiced" && ev.area === "vocabulary" && ev.word === "morning",
      ),
    ).toBe(true);

    // Verify WordsHubPage flushes queued activity with 0 leaked timers on unmount
    vi.useFakeTimers();
    logActivity({
      type: "word_practiced",
      area: "vocabulary",
      word: "morning",
      movedToStrong: false,
    });
    expect(getPendingActivityQueueLength()).toBe(1);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    hubView.unmount();
    expect(getPendingActivityQueueLength()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("renders Today card on /learn (HomePage) with grammar rules touched, streak, and Finish my day button", async () => {
    const dayKey = getStudyDayKey(Date.now(), 4);
    await localSimpleStore.saveProgress({
      ...readSnapshotSync().progress,
      streakDays: 5,
    });
    logActivity({
      type: "item_answered",
      area: "grammar",
      skill: "grammar",
      ruleId: 1,
      ruleTitle: "Present Simple",
      correct: true,
      dayKeyOverride: dayKey,
    });
    await flushActivityQueueNow();

    renderWithRouter(<HomePage />, "/learn");
    await waitFor(() => {
      expect(screen.getByTestId("today-summary-card")).toBeInTheDocument();
    });
    expect(screen.getByText(/5d streak/i)).toBeInTheDocument();
    expect(screen.getByText(/R1: 100%/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Finish my day/i })).toBeInTheDocument();
  });

  it("supports SettingsPage Day-starts-at boundary, JSON export, and Delete activity history with confirm", async () => {
    logActivity({ type: "reading_page", area: "reading", pageNumber: 1 });
    await buildAndSaveDailyAggregate({ dayKey: "2026-12-03", finishedByUser: true });

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:daily-hour-test");
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      renderWithRouter(<SettingsPage />, "/settings");
      const daySelect = (await screen.findByLabelText(/Day starts at/i)) as HTMLSelectElement;
      expect(daySelect.value).toBe("4");
      await act(async () => {
        fireEvent.change(daySelect, { target: { value: "5" } });
      });
      expect(readSnapshotSync().settings.dayStartHour).toBe(5);
      expect(getStudyDayKey(new Date(2026, 11, 4, 4, 30, 0), 5)).toBe("2026-12-03");

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Export my data \(JSON\)/i }));
      });
      expect(clickSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: /Delete activity history/i }));
      const confirmBtn = await screen.findByRole("button", { name: /^Delete history$/i });
      await act(async () => {
        fireEvent.click(confirmBtn);
      });
      expect(readSnapshotSync().activityEvents).toEqual([]);
      expect(readSnapshotSync().dailyAggregates).toEqual({});
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });
});
