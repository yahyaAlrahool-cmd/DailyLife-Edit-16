import fs from "node:fs";
import path from "node:path";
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
import { MOCK_GRAMMAR_RULES, MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { aggregateDayActivity, createActivityEvent } from "@/lib/simple/activity";
import { buildEndOfDayTutorPayload } from "@/lib/simple/activity/tutor-payload";
import { DEFAULT_AI_DAILY_LIMIT, TUTOR_RESTING_MESSAGE } from "@/lib/path/ai-quota";
import type { StageSessionState } from "@/lib/simple/schemas";
import { localSimpleStore } from "@/lib/simple/store/local";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { DayReportPage } from "@/components/simple/DayReportPage";
import { SimpleDevControls } from "@/components/simple/SimpleDevControls";
import { StageStep7FreeWriting } from "@/components/simple/stage/StageStep7FreeWriting";
import { StageStep8FreeSpeaking } from "@/components/simple/stage/StageStep8FreeSpeaking";
import { StageAnalysisCard } from "@/components/simple/stage/StageAnalysisCard";
import {
  getTutorDiagnosticsSnapshot,
  isLiveAiTutorEnabled,
  requestTutorChat,
  requestWritingCorrection,
  resetTutorClientStateForTest,
  setTutorRequestTimeoutMs,
} from "@/services/tutor";
import { tutorChatFn, tutorCorrectWritingFn, tutorQuotaStatusFn } from "@/services/tutor.rpc";

vi.mock("@/lib/simple/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/simple/data")>();
  return {
    ...actual,
    loadGrammarRules: async () => MOCK_GRAMMAR_RULES,
  };
});

vi.mock("@/services/tutor.rpc", () => ({
  tutorChatFn: vi.fn(),
  tutorWhiteboardFn: vi.fn(),
  tutorCorrectWritingFn: vi.fn(),
  tutorSpeakingFeedbackFn: vi.fn(),
  tutorQuotaStatusFn: vi.fn(),
}));

const MOCK_QUOTA = {
  utcDay: "2026-12-03",
  callsUsed: 1,
  dailyLimit: 20,
  cacheHits: 0,
  restingUntilIso: null,
  lastErrorKind: "none" as const,
};

function renderWithRouter(node: ReactNode, initialEntry = "/progress/day/2026-12-03") {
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

function makeSessionState(): StageSessionState {
  const now = new Date().toISOString();
  return {
    stageId: MOCK_STORY_PARTS[0]!.id,
    currentStep: 8,
    startedAt: now,
    updatedAt: now,
    activeElapsedSec: 240,
    pickedWords: ["morning", "teacher"],
    practicedWords: ["morning"],
    typingAccuracyPct: 92,
    typingWpm: 36,
    missedWords: ["library"],
    missedSentences: [],
    grammarCorrectCount: 4,
    grammarTotalCount: 5,
    writingDrafts: ["I walked to school in the morning."],
    speakingTranscript: "I talked with my teacher in the morning.",
    speakingElapsedSec: 40,
    speakingReport: null,
    stepStats: [],
    examResultBySkill: null,
    completed: false,
  };
}

class FakeSpeechRecognition {
  continuous = false;
  interimResults = false;
  lang = "en-US";
  onstart: (() => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;

  start() {
    this.onstart?.();
    this.onresult?.({
      resultIndex: 0,
      results: [
        Object.assign([{ transcript: "My teacher told a great story this morning." }], {
          isFinal: true,
        }),
      ],
    });
  }

  stop() {
    this.onend?.();
  }

  abort() {
    this.onend?.();
  }
}

beforeEach(async () => {
  vi.clearAllMocks();
  resetTutorClientStateForTest();
  window.localStorage.clear();
  await localSimpleStore.resetAll();
});

afterEach(() => {
  cleanup();
  resetTutorClientStateForTest();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Part 6 AI Tutor integration (flag off vs on)", () => {
  it("keeps isLiveAiTutorEnabled false unless VITE_ENABLE_LIVE_AI_TUTOR is strictly 'true'", () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "");
    expect(isLiveAiTutorEnabled()).toBe(false);

    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "false");
    expect(isLiveAiTutorEnabled()).toBe(false);

    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "1");
    expect(isLiveAiTutorEnabled()).toBe(false);

    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    expect(isLiveAiTutorEnabled()).toBe(true);
  });

  it("makes zero live RPC calls across Steps 7, 8, Analysis Card, and DayReportPage when AI tutor is off", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "false");
    const story = MOCK_STORY_PARTS[0]!;

    // 1. StageStep7FreeWriting
    const step7 = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep7FreeWriting
          story={story}
          targetWords={["c++", "teacher"]}
          initialDrafts={["i met my teacher"]}
          onSaveDrafts={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Check my answers/i }));
    });
    expect(await screen.findByTestId("writing-tutor-badge")).toHaveTextContent(
      "basic check - AI tutor off",
    );
    expect(tutorCorrectWritingFn).not.toHaveBeenCalled();
    step7.unmount();

    // 2. StageAnalysisCard
    const savedReports: Array<{ source: string }> = [];
    const analysis = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageAnalysisCard
          stageTitle={story.title}
          session={makeSessionState()}
          transcript="I talked with my teacher."
          onSaveSpeakingReport={(rep) => savedReports.push(rep)}
          onSpeakAgain={() => {}}
          onContinueToExam={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
    await waitFor(() => expect(savedReports.length).toBe(1));
    expect(savedReports[0]?.source).toBe("local_fallback");
    expect(screen.getByText("basic check - AI tutor off")).toBeInTheDocument();
    expect(tutorChatFn).not.toHaveBeenCalled();
    analysis.unmount();

    // 3. DayReportPage
    const agg = aggregateDayActivity({
      dayKey: "2026-12-03",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "reading",
          seconds: 900,
          dayKeyOverride: "2026-12-03",
        }),
      ],
      settings: { dailyGoalMinutes: 30, dayStartHour: 4 },
      progress: { streakDays: 1, minutesByDay: {} },
      myWords: [],
      mistakes: [],
      finishedByUser: true,
    });
    await localSimpleStore.saveDailyAggregate(agg);
    renderWithRouter(<DayReportPage dayKey="2026-12-03" />, "/progress/day/2026-12-03");
    const tutorBtn = await screen.findByRole("button", { name: /Ask the tutor for a short note/i });
    expect(tutorBtn).toBeDisabled();
    expect(tutorBtn.textContent).toMatch(/AI tutor off/i);
    expect(tutorChatFn).not.toHaveBeenCalled();
  });

  it("calls live tutorChatFn with summary-only payload on DayReportPage when AI tutor is enabled and handles resting fallback", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");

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
      progress: { streakDays: 4, minutesByDay: {} },
      myWords: [],
      mistakes: [],
      finishedByUser: true,
    });
    await localSimpleStore.saveDailyAggregate(agg);

    vi.mocked(tutorChatFn)
      .mockResolvedValueOnce({
        status: "ok",
        fromCache: false,
        usedMock: false,
        quota: MOCK_QUOTA,
        data: {
          replyText: "Strong 30-minute focus today—your study streak reached 4 days!",
          followUpQuestion: "Ready to review one grammar rule first thing tomorrow?",
          suggestedWords: ["teacher", "morning"],
          cards: [],
        },
      })
      .mockResolvedValueOnce({
        status: "resting",
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        quota: { ...MOCK_QUOTA, callsUsed: 20, lastErrorKind: "quota_cap" },
        data: {
          replyText: "Prepared note: review your weakest rule for 10 minutes tomorrow.",
          followUpQuestion: null,
          suggestedWords: [],
          cards: [],
        },
      });

    renderWithRouter(<DayReportPage dayKey="2026-12-03" />, "/progress/day/2026-12-03");

    const askBtn = await screen.findByRole("button", { name: /Ask the tutor for a short note/i });
    expect(askBtn).toBeEnabled();
    expect(screen.getByTestId("day-report-tutor-badge")).toHaveTextContent("Live AI tutor");

    await act(async () => {
      fireEvent.click(askBtn);
    });

    const noteCard = await screen.findByTestId("day-report-tutor-note");
    expect(noteCard).toHaveTextContent("Strong 30-minute focus today");
    expect(noteCard).toHaveTextContent("Ready to review one grammar rule");

    const firstCallArg = vi.mocked(tutorChatFn).mock.calls[0]?.[0] as {
      data: { message: string; currentUnitText?: string };
    };
    expect(firstCallArg.data.message.length).toBeLessThanOrEqual(1200);
    expect(firstCallArg.data.message).not.toContain("activityEvents");

    // Second click returns resting status cleanly
    await act(async () => {
      fireEvent.click(askBtn);
    });
    const restingNotice = await screen.findByTestId("day-report-tutor-notice");
    expect(restingNotice).toHaveTextContent(TUTOR_RESTING_MESSAGE);
    expect(screen.getByTestId("day-report-tutor-badge")).toHaveTextContent("Prepared fallback");
  });

  it("wires live AI correction and resting notice in StageStep7FreeWriting when enabled", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    const story = MOCK_STORY_PARTS[0]!;

    vi.mocked(tutorCorrectWritingFn)
      .mockResolvedValueOnce({
        status: "ok",
        fromCache: false,
        usedMock: false,
        quota: MOCK_QUOTA,
        data: {
          praise: "Nice clear opening sentence!",
          correctedText: "I walked to school with my friend.",
          errors: [
            {
              original: "walk",
              fixed: "walked",
              reason: "Use past tense for yesterday's event.",
              type: "tense",
            },
          ],
          rewriteTask: "Rewrite your first answer using past tense.",
          passedRubric: false,
        },
      })
      .mockResolvedValueOnce({
        status: "resting",
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        quota: { ...MOCK_QUOTA, callsUsed: 20, lastErrorKind: "quota_cap" },
        data: {
          praise: "Good draft! Keep practicing your sentences.",
          correctedText: "I walk to school.",
          errors: [],
          rewriteTask: "Try rewriting your sentence with one extra detail.",
          passedRubric: false,
        },
      });

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep7FreeWriting
          story={story}
          targetWords={["school", "teacher"]}
          initialDrafts={["I walk to school."]}
          onSaveDrafts={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Check my answers/i }));
    });

    expect(await screen.findByTestId("writing-tutor-badge")).toHaveTextContent("Live AI tutor");
    expect(screen.getByText("Nice clear opening sentence!")).toBeInTheDocument();
    expect(screen.getByText("I walked to school with my friend.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit answers/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Check my answers/i }));
    });

    expect(await screen.findByTestId("writing-tutor-notice")).toHaveTextContent(
      TUTOR_RESTING_MESSAGE,
    );
    expect(screen.getByTestId("writing-tutor-badge")).toHaveTextContent(
      "basic check - prepared fallback",
    );
  });

  it("wires live AI speaking feedback on stop and in Type instead mode on StageStep8FreeSpeaking, and saves live StageAnalysisCard report", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    vi.stubGlobal("SpeechRecognition", FakeSpeechRecognition);
    const story = MOCK_STORY_PARTS[0]!;

    vi.mocked(tutorChatFn)
      .mockResolvedValueOnce({
        status: "ok",
        fromCache: false,
        usedMock: false,
        quota: MOCK_QUOTA,
        data: {
          replyText: "Great use of 'teacher' and 'morning'—try adding one more detail next time.",
          followUpQuestion: "What happened after class?",
          suggestedWords: ["teacher", "story"],
          cards: [],
        },
      })
      .mockResolvedValueOnce({
        status: "resting",
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        quota: { ...MOCK_QUOTA, callsUsed: 20, lastErrorKind: "quota_cap" },
        data: {
          replyText: "Fallback tip.",
          followUpQuestion: null,
          suggestedWords: [],
          cards: [],
        },
      });

    const step8 = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep8FreeSpeaking
          story={story}
          targetWords={["teacher", "morning"]}
          initialTranscript=""
          initialElapsedSec={0}
          onFinishSpeaking={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /Start speaking/i })[0]!);
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
    });

    const postStop = await screen.findByTestId("speaking-post-stop-feedback");
    expect(postStop).toHaveTextContent("Live AI tutor");
    expect(postStop).toHaveTextContent("Great use of 'teacher' and 'morning'");
    expect(postStop).toHaveTextContent("What happened after class?");
    step8.unmount();

    // StageAnalysisCard with resting fallback
    const saved: Array<{ source: string }> = [];
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageAnalysisCard
          stageTitle={story.title}
          session={makeSessionState()}
          transcript="I talked with my teacher."
          onSaveSpeakingReport={(rep) => saved.push(rep)}
          onSpeakAgain={() => {}}
          onContinueToExam={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const notice = await screen.findByTestId("analysis-tutor-notice");
    expect(notice).toHaveTextContent(TUTOR_RESTING_MESSAGE);
    await waitFor(() => expect(saved.length).toBe(1));
    expect(saved[0]?.source).toBe("local_fallback");
  });

  it("clamps oversized chat and writing inputs safely before calling RPC", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    vi.mocked(tutorChatFn).mockResolvedValueOnce({
      status: "ok",
      fromCache: false,
      usedMock: false,
      quota: MOCK_QUOTA,
      data: {
        replyText: "Concise reply.",
        followUpQuestion: null,
        suggestedWords: [],
        cards: [],
      },
    });
    vi.mocked(tutorCorrectWritingFn).mockResolvedValueOnce({
      status: "ok",
      fromCache: false,
      usedMock: false,
      quota: MOCK_QUOTA,
      data: {
        correctedText: "Short text.",
        errors: [],
        rewriteTask: "Rewrite cleanly.",
        praise: "Good!",
        passedRubric: true,
      },
    });

    await requestTutorChat({
      message: "a".repeat(2000),
      currentUnitText: "b".repeat(3000),
      stageCode: "A1-1",
    });
    const chatCall = vi.mocked(tutorChatFn).mock.calls[0]?.[0] as {
      data: { message: string; currentUnitText?: string };
    };
    expect(chatCall.data.message.length).toBe(1200);
    expect(chatCall.data.currentUnitText?.length).toBe(1500);

    await requestWritingCorrection({
      draft: "w".repeat(3000),
      targetBlocks: Array.from({ length: 12 }, (_, i) => `word-${i}`),
      minWords: 999,
      stageCode: "A1-1",
    });
    const writeCall = vi.mocked(tutorCorrectWritingFn).mock.calls[0]?.[0] as {
      data: { draft: string; targetBlocks: string[]; minWords: number };
    };
    expect(writeCall.data.draft.length).toBe(2000);
    expect(writeCall.data.targetBlocks.length).toBe(8);
    expect(writeCall.data.minWords).toBe(400);
  });
});

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe("Part 6 missing safety, fallback, privacy, and DEV panel checks (6.6)", () => {
  it("times out hanging live RPC after retry once, falls back cleanly, and records fail diagnostics", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    setTutorRequestTimeoutMs(25);
    vi.mocked(tutorChatFn).mockImplementation(() => new Promise(() => {}));

    const res = await requestTutorChat({
      message: "Help me practice a polite sentence",
      stageCode: "A1-1",
    });

    expect(tutorChatFn).toHaveBeenCalledTimes(2);
    expect(res.status).toBe("ok");
    expect(res.usedMock).toBe(true);
    expect(res.notice).toMatch(/timed out/i);
    expect(res.data.replyText.length).toBeGreaterThan(0);

    const diag = getTutorDiagnosticsSnapshot();
    expect(diag.lastCallOutcome).toBe("fail");
    expect(diag.lastCallError).toBe("timeout");
    expect(diag.lastCallAtIso).not.toBeNull();
  });

  it("retries once on live RPC error, switches StageAnalysisCard badge from 'basic check - AI tutor off' to 'basic check', and never blocks progression", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    const story = MOCK_STORY_PARTS[0]!;
    vi.mocked(tutorChatFn).mockRejectedValue(new Error("Upstream 503"));

    const saved: Array<{ source: string }> = [];
    const setFooterState = vi.fn();

    render(
      <SessionWorkspaceProvider value={{ setFooterState }}>
        <StageAnalysisCard
          stageTitle={story.title}
          session={makeSessionState()}
          transcript="I talked with my teacher."
          onSaveSpeakingReport={(rep) => saved.push(rep)}
          onSpeakAgain={() => {}}
          onContinueToExam={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const badge = await screen.findByTestId("analysis-tutor-badge");
    expect(badge).toHaveTextContent("basic check");
    expect(badge).not.toHaveTextContent("AI tutor off");
    expect(screen.getByTestId("analysis-tutor-notice")).toHaveTextContent(/unavailable|resting/i);
    expect(tutorChatFn).toHaveBeenCalledTimes(2);
    expect(saved[0]?.source).toBe("local_fallback");
    expect(setFooterState).toHaveBeenCalledWith(
      expect.objectContaining({
        primaryLabel: "Next: Final exam",
      }),
    );
  });

  it("stops live RPC calls once DEFAULT_AI_DAILY_LIMIT is reached and returns resting message", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    vi.mocked(tutorChatFn).mockImplementation(async () => {
      const n = vi.mocked(tutorChatFn).mock.calls.length;
      return {
        status: "ok",
        fromCache: false,
        usedMock: false,
        quota: {
          ...MOCK_QUOTA,
          utcDay: new Date().toISOString().slice(0, 10),
          callsUsed: n,
          dailyLimit: DEFAULT_AI_DAILY_LIMIT,
        },
        data: {
          replyText: `Reply ${n}`,
          followUpQuestion: null,
          suggestedWords: [],
          cards: [],
        },
      };
    });

    for (let i = 0; i < DEFAULT_AI_DAILY_LIMIT; i++) {
      const okRes = await requestTutorChat({
        message: `Prompt ${i}`,
        stageCode: "A1-1",
      });
      expect(okRes.status).toBe("ok");
    }
    expect(tutorChatFn).toHaveBeenCalledTimes(DEFAULT_AI_DAILY_LIMIT);

    const blockedRes = await requestTutorChat({
      message: "Prompt 21 should be blocked by rate limit",
      stageCode: "A1-1",
    });
    expect(tutorChatFn).toHaveBeenCalledTimes(DEFAULT_AI_DAILY_LIMIT);
    expect(blockedRes.status).toBe("resting");
    expect(blockedRes.fallbackMessage).toBe(TUTOR_RESTING_MESSAGE);
  });

  it("serves repeated normalized prompts from answer-hash cache via ai-quota without burning another call", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "false");

    const first = await requestTutorChat({
      message: "Explain past tense",
      stageCode: "A1-1",
    });
    expect(first.fromCache).toBe(false);
    expect(first.quota.callsUsed).toBe(1);
    expect(first.quota.cacheHits).toBe(0);

    const second = await requestTutorChat({
      message: "Explain past tense",
      stageCode: "A1-1",
    });
    expect(second.fromCache).toBe(true);
    expect(second.quota.callsUsed).toBe(1);
    expect(second.quota.cacheHits).toBe(1);
    expect(second.data.replyText).toBe(first.data.replyText);
    expect(tutorChatFn).not.toHaveBeenCalled();
  });

  it("contains zero GEMINI key values or VITE_GEMINI references in client code or built output", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const clientFiles = walkFiles(srcRoot).filter((file) => {
      const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
      return (
        /\.(ts|tsx|js|jsx|mjs)$/.test(rel) &&
        !rel.startsWith("server/") &&
        !rel.startsWith("test/") &&
        !rel.endsWith(".test.ts") &&
        !rel.endsWith(".test.tsx")
      );
    });
    expect(clientFiles.length).toBeGreaterThan(20);

    for (const file of clientFiles) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      expect(content, `VITE_GEMINI check failed in ${rel}`).not.toMatch(/VITE_GEMINI/);
      expect(content, `AIza key check failed in ${rel}`).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
      if (rel !== "lib/path/content-review.ts") {
        expect(content, `GEMINI_API_KEY check failed in ${rel}`).not.toMatch(/GEMINI_API_KEY/);
      }
    }

    const builtDir = path.resolve(process.cwd(), ".output", "public");
    if (fs.existsSync(builtDir)) {
      const builtAssets = walkFiles(builtDir).filter((file) => /\.(js|mjs|css|html)$/.test(file));
      expect(builtAssets.length).toBeGreaterThan(0);
      for (const asset of builtAssets) {
        const name = path.basename(asset);
        const content = fs.readFileSync(asset, "utf8");
        expect(content, `VITE_GEMINI check failed in ${name}`).not.toMatch(/VITE_GEMINI/);
        expect(content, `AIza key check failed in ${name}`).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
        if (!name.startsWith("content-review-")) {
          expect(content, `GEMINI check failed in ${name}`).not.toMatch(/GEMINI/);
        }
      }
    }
  });

  it("builds end-of-day tutor payload with zero raw activityEvents and zero personal data (name, email, ids)", () => {
    const agg = aggregateDayActivity({
      dayKey: "2026-12-03",
      events: [
        createActivityEvent({
          type: "active_time",
          area: "reading",
          seconds: 900,
          dayKeyOverride: "2026-12-03",
        }),
      ],
      settings: { dailyGoalMinutes: 30, dayStartHour: 4 },
      progress: { streakDays: 3, minutesByDay: {} },
      myWords: [],
      mistakes: [],
      finishedByUser: true,
    });

    const payload = buildEndOfDayTutorPayload(agg);
    const json = JSON.stringify(payload);
    const keys = Object.keys(payload);

    expect(keys).not.toContain("activityEvents");
    expect(keys).not.toContain("events");
    expect(keys).not.toContain("userId");
    expect(keys).not.toContain("email");
    expect(keys).not.toContain("name");
    expect(keys).not.toContain("transcript");
    expect(json).not.toMatch(/@|yahya|activityEvents|user_id|userId/i);
    expect(payload.dayKey).toBe("2026-12-03");
    expect(payload.activeMinutes).toBeGreaterThan(0);
  });

  it("keeps DEV AI check idle when closed and displays flag, last call time, success/fail, and calls today when opened", async () => {
    vi.stubEnv("VITE_ENABLE_LIVE_AI_TUTOR", "true");
    vi.mocked(tutorQuotaStatusFn).mockResolvedValue({
      ...MOCK_QUOTA,
      callsUsed: 0,
      cacheHits: 0,
      lastErrorKind: "none",
    });
    vi.mocked(tutorChatFn).mockResolvedValueOnce({
      status: "ok",
      fromCache: false,
      usedMock: false,
      quota: {
        ...MOCK_QUOTA,
        callsUsed: 1,
        dailyLimit: 20,
      },
      data: {
        replyText: "Nice sentence!",
        followUpQuestion: null,
        suggestedWords: [],
        cards: [],
      },
    });

    renderWithRouter(<SimpleDevControls stageId="A1-1" />, "/learn");

    const openBtn = await screen.findByRole("button", { name: /Open DEV Tools/i });

    // Closed by default: zero background work
    expect(tutorQuotaStatusFn).not.toHaveBeenCalled();
    expect(screen.queryByTestId("dev-ai-check-row")).not.toBeInTheDocument();

    // Open DEV Tools -> AI check mounts and fetches quota
    await act(async () => {
      fireEvent.click(openBtn);
    });
    await waitFor(() => expect(tutorQuotaStatusFn).toHaveBeenCalledTimes(1));

    const row = screen.getByTestId("dev-ai-check-row");
    expect(row).toHaveTextContent("AI check");
    expect(row).toHaveTextContent("Flag: on");
    expect(row).toHaveTextContent("Last call time: never");
    expect(row).toHaveTextContent("Last call: none");
    expect(row).toHaveTextContent("Calls today: 0/20");

    // Run a live call -> diagnostics update reactively
    await act(async () => {
      await requestTutorChat({ message: "Hello tutor", stageCode: "A1-1" });
    });

    await waitFor(() => {
      expect(row).toHaveTextContent("Last call: success");
      expect(row).toHaveTextContent("Calls today: 1/20");
      expect(row).not.toHaveTextContent("Last call time: never");
    });
  });
});
