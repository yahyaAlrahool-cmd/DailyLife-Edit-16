import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import * as dataModule from "@/lib/simple/data";
import { MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { GRAMMAR_RULE_1_PARTS_OF_SPEECH } from "@/content/simple/grammar/rule-01-parts-of-speech";
import { simpleStoreSnapshotSchema } from "@/lib/simple/schemas";
import {
  SIMPLE_STORE_KEY,
  createDefaultSnapshot,
  localSimpleStore,
} from "@/lib/simple/store/local";
import { GrammarRule1Lesson } from "@/components/simple/GrammarRule1Lesson";
import { StageSessionPage } from "@/components/simple/StageSessionPage";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function installMockMatchMedia(reduced = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  });
}

async function renderWithRouter(node: ReactNode, initialEntry = "/learn") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = ["/learn", "/learn/level", "/learn/report/$sessionId", "/grammar/rule/$id"].map(
    (p) => createRoute({ getParentRoute: () => rootRoute, path: p, component: () => <>{node}</> }),
  );
  const routeTree = rootRoute.addChildren(routes);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

describe("Grammar Rule 1 inside StageSessionPage (Step 7)", () => {
  const story = MOCK_STORY_PARTS[0]!; // my-first-day-p1 (grammarStageId: 1 -> Rule 1)

  beforeEach(async () => {
    dataModule.resetSimpleDataCache();
    await localSimpleStore.resetAll();
    window.localStorage.removeItem(SIMPLE_STORE_KEY);
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    installMockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    dataModule.resetSimpleDataCache();
  });

  it("1. mounts embedded Rule 1 lesson inside Step 7 and renders none of the legacy Step 7 UI or standalone Rule 1 chrome", async () => {
    await renderWithRouter(<StageSessionPage stageId={story.id} initialStep={7} />);

    expect(await screen.findByTestId("grammar-rule1-body")).toHaveAttribute(
      "data-variant",
      "embedded",
    );
    expect(screen.getByTestId("grammar-page-overview")).toBeInTheDocument();

    // None of the old StageStep6Grammar Rule 1 strings
    expect(screen.queryByText("Noun + Verb + Adjective + Adverb")).not.toBeInTheDocument();
    expect(screen.queryByText(/Start \d+ practice items/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rule 1 of 17/i)).not.toBeInTheDocument();

    // None of the standalone Rule 1 header badge or standalone pause overlay
    expect(screen.queryByText("Grammar 1 of 17")).not.toBeInTheDocument();
    expect(screen.queryByTestId("grammar-rule1-paused-overlay")).not.toBeInTheDocument();
  });

  it("2. renders session header [AR | EN] toggle (no single AR button), clean footer (time left only + lesson CTA), and persists settings.uiLang", async () => {
    const view = await renderWithRouter(<StageSessionPage stageId={story.id} initialStep={7} />);

    expect(await screen.findByTestId("grammar-page-overview")).toBeInTheDocument();

    const header = screen.getByRole("banner");
    expect(within(header).getByText("Step 7 of 10")).toBeInTheDocument();
    expect(within(header).getByText("Grammar")).toBeInTheDocument();
    expect(within(header).getByTestId("grammar-lang-toggle")).toBeInTheDocument();
    expect(within(header).getByTestId("grammar-lang-en")).toHaveAttribute("aria-pressed", "true");
    expect(within(header).getByTestId("grammar-lang-ar")).toHaveAttribute("aria-pressed", "false");
    expect(
      within(header).queryByRole("button", {
        name: /Hide Arabic translation|Show Arabic translation/i,
      }),
    ).not.toBeInTheDocument();

    // Session chrome buttons present
    expect(within(header).getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Restart" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Exit" })).toBeInTheDocument();

    // Session footer: only time left in center pill, no Rule 1 / accuracy / arrow hint
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByText(/left/)).toBeInTheDocument();
    expect(within(footer).queryByText(/Rule 1/i)).not.toBeInTheDocument();
    expect(within(footer).queryByText(/accuracy/i)).not.toBeInTheDocument();
    expect(within(footer).queryByText(/Next.*Back/i)).not.toBeInTheDocument();
    expect(within(footer).getByRole("button", { name: "Start" })).toBeInTheDocument();

    // Navigate into Practice, select a word, toggle AR -> preserves state, updates strings & persists uiLang
    fireEvent.click(within(footer).getByRole("button", { name: "Start" }));
    fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-page-practice")).toBeInTheDocument();
    expect(within(footer).getByRole("button", { name: "Check" })).toBeDisabled();

    fireEvent.click(screen.getByTestId("practice-word-1"));
    expect(within(footer).getByRole("button", { name: "Check" })).toBeEnabled();

    fireEvent.click(within(header).getByTestId("grammar-lang-ar"));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "ar");
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");
    const arInstruction = screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.instruction.ar);
    expect(arInstruction).toHaveAttribute("dir", "rtl");
    expect(arInstruction.className).toContain("dh-ar");
    expect(within(header).getByText("القواعد")).toBeInTheDocument();
    expect(
      within(footer).getByRole("button", {
        name: GRAMMAR_RULE_1_PARTS_OF_SPEECH.controls.check.ar,
      }),
    ).toBeInTheDocument();

    const savedSettings = await localSimpleStore.getSettings();
    expect(savedSettings.uiLang).toBe("ar");

    // Remount preserves Arabic selection; switching back to EN restores English
    view.unmount();
    await renderWithRouter(<StageSessionPage stageId={story.id} initialStep={7} />);
    expect(await screen.findByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "ar");
    fireEvent.click(screen.getByTestId("grammar-lang-en"));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "en");
    expect((await localSimpleStore.getSettings()).uiLang).toBe("en");
  });

  it("3. runs full lesson end-to-end inside Step 7, ends with Next (not Next rule) to enter Step 8, and Overview Back returns to Step 6", async () => {
    const firstView = await renderWithRouter(
      <StageSessionPage stageId={story.id} initialStep={7} />,
    );
    expect(await screen.findByTestId("grammar-page-overview")).toBeInTheDocument();

    // Overview Back -> Step 6
    const footer1 = screen.getByRole("contentinfo");
    fireEvent.click(within(footer1).getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Step 6 of 10")).toBeInTheDocument();
    firstView.unmount();

    // Re-enter Step 7 fresh
    await localSimpleStore.resetAll();
    await renderWithRouter(<StageSessionPage stageId={story.id} initialStep={7} />);
    expect(await screen.findByTestId("grammar-page-overview")).toBeInTheDocument();

    const footer = screen.getByRole("contentinfo");
    // Overview -> Discover -> Categories -> Practice
    fireEvent.click(within(footer).getByRole("button", { name: "Start" }));
    expect(screen.getByTestId("grammar-page-discover")).toBeInTheDocument();
    fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-page-categories")).toBeInTheDocument();
    fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-page-practice")).toBeInTheDocument();

    // Practice item 1: wrong word first -> Try again -> correct nouns
    fireEvent.click(screen.getByTestId("practice-word-0")); // "The" (wrong)
    fireEvent.click(within(footer).getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("practice-word-0")).toHaveAttribute("data-word-state", "wrong");
    fireEvent.click(within(footer).getByRole("button", { name: "Try again" }));

    for (const item of GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items) {
      for (const idx of item.nounIndices) {
        fireEvent.click(screen.getByTestId(`practice-word-${idx}`));
      }
      fireEvent.click(within(footer).getByRole("button", { name: "Check" }));
      fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    }

    // Quick check >= 4/5 (pass with 4/5)
    expect(screen.getByTestId("grammar-page-quick-check")).toBeInTheDocument();
    GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions.forEach((q, idx) => {
      const pick = idx === 0 ? q.options.find((o) => o !== q.correctAnswer)! : q.correctAnswer;
      fireEvent.click(screen.getByTestId(`qc-option-${pick}`));
      fireEvent.click(within(footer).getByRole("button", { name: "Check" }));
      fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    });

    // Complete page: primary button says "Next" (NOT "Next rule") and advances to Step 8
    expect(screen.getByTestId("grammar-page-complete")).toBeInTheDocument();
    expect(
      screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.complete.headline.en),
    ).toBeInTheDocument();
    expect(within(footer).queryByRole("button", { name: "Next rule" })).not.toBeInTheDocument();
    fireEvent.click(within(footer).getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Step 8 of 10")).toBeInTheDocument();
    expect(screen.getByText("Free writing")).toBeInTheDocument();
  });

  it("4. shares grammar.ruleLessons progress two ways, opens Overview without auto-skip when already completed, and handles legacy snapshots", async () => {
    // Legacy snapshot without grammar.ruleLessons works cleanly
    const legacySnapshot = createDefaultSnapshot();
    const rawWithoutRuleLessons = JSON.parse(JSON.stringify(legacySnapshot)) as {
      grammar: Record<string, unknown>;
    };
    delete rawWithoutRuleLessons.grammar["ruleLessons"];
    const parsedLegacy = simpleStoreSnapshotSchema.parse(rawWithoutRuleLessons);
    await localSimpleStore.saveGrammarState(parsedLegacy.grammar);

    // Partial progress in standalone GrammarRule1Lesson (Discover + Categories done) -> shows in Step 7 (resumes at Practice)
    const standalone = render(<GrammarRule1Lesson />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");
    standalone.unmount();

    const sessionView = await renderWithRouter(
      <StageSessionPage stageId={story.id} initialStep={7} />,
    );
    expect(await screen.findByTestId("grammar-page-practice")).toBeInTheDocument();

    // Complete Practice + Quick Check in session Step 7 -> standalone sees ruleCompleted: true
    const footer = screen.getByRole("contentinfo");
    for (const item of GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items) {
      for (const idx of item.nounIndices) {
        fireEvent.click(screen.getByTestId(`practice-word-${idx}`));
      }
      fireEvent.click(within(footer).getByRole("button", { name: "Check" }));
      fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    }
    for (const q of GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions) {
      fireEvent.click(screen.getByTestId(`qc-option-${q.correctAnswer}`));
      fireEvent.click(within(footer).getByRole("button", { name: "Check" }));
      fireEvent.click(within(footer).getByRole("button", { name: "Next" }));
    }
    expect(screen.getByTestId("grammar-page-complete")).toBeInTheDocument();
    sessionView.unmount();

    const savedGrammar = await localSimpleStore.getGrammarState();
    expect(savedGrammar.ruleLessons?.["1"]?.ruleCompleted).toBe(true);

    // Re-entering Step 7 when ruleCompleted is already true still opens Overview (does NOT auto-skip)
    const replayView = await renderWithRouter(
      <StageSessionPage stageId={story.id} initialStep={7} />,
    );
    expect(await screen.findByTestId("grammar-page-overview")).toBeInTheDocument();
    expect(screen.getByText("Step 7 of 10")).toBeInTheDocument();
    replayView.unmount();
  });

  it("5. keeps Rules 2–17 on StageStep6Grammar with the single AR toggle button", async () => {
    vi.spyOn(dataModule, "loadStoryPart").mockResolvedValue({
      ...story,
      id: "rule2-story",
      grammarStageId: 5, // Rule 2
    });

    await renderWithRouter(<StageSessionPage stageId="rule2-story" initialStep={7} />);

    await waitFor(() => {
      expect(screen.getByText(/Rule 2 of 17/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Start \d+ practice items/i })).toBeInTheDocument();
    expect(screen.queryByTestId("grammar-rule1-body")).not.toBeInTheDocument();

    const header = screen.getByRole("banner");
    expect(within(header).queryByTestId("grammar-lang-toggle")).not.toBeInTheDocument();
    expect(
      within(header).getByRole("button", {
        name: /Hide Arabic translation|Show Arabic translation/i,
      }),
    ).toBeInTheDocument();
  });

  it("6. freezes lesson on Pause without state loss, preserves ruleCompleted on Restart, and leaks 0 timers/listeners on unmount", async () => {
    // Seed earlier ruleCompleted: true so Restart test can verify it stays true
    await localSimpleStore.saveGrammarState({
      completedGrammarStageIds: [],
      ruleAccuracy: {},
      ruleAttempts: {},
      ruleFsrsCards: {},
      ruleLessons: {
        "1": {
          ruleId: 1,
          currentPage: "complete",
          completedStages: ["discover", "categories", "practice", "quick_check"],
          practiceCompletedIndices: [0, 1, 2, 3],
          quickCheckScore: 5,
          quickCheckPassed: true,
          ruleCompleted: true,
          elapsedSec: 42,
        },
      },
    });

    // Warm up React delegation listeners before tracking component deltas
    const warmup = render(<div />);
    warmup.unmount();

    const activeListeners: Array<{ target: string; type: string; listener: unknown }> = [];
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRemove = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRemove = document.removeEventListener.bind(document);

    vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
      activeListeners.push({ target: "window", type, listener });
      return origWinAdd(type, listener, options);
    });
    vi.spyOn(window, "removeEventListener").mockImplementation((type, listener, options) => {
      const idx = activeListeners.findIndex(
        (e) => e.target === "window" && e.type === type && e.listener === listener,
      );
      if (idx >= 0) activeListeners.splice(idx, 1);
      return origWinRemove(type, listener, options);
    });
    vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
      activeListeners.push({ target: "document", type, listener });
      return origDocAdd(type, listener, options);
    });
    vi.spyOn(document, "removeEventListener").mockImplementation((type, listener, options) => {
      const idx = activeListeners.findIndex(
        (e) => e.target === "document" && e.type === type && e.listener === listener,
      );
      if (idx >= 0) activeListeners.splice(idx, 1);
      return origDocRemove(type, listener, options);
    });

    vi.useFakeTimers();

    const view = await renderWithRouter(<StageSessionPage stageId={story.id} initialStep={7} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("grammar-page-overview")).toBeInTheDocument();
    const header = screen.getByRole("banner");
    const footer = screen.getByRole("contentinfo");

    // Advance 3s and move to Practice -> select word 1
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    const timerBeforePause = within(footer).getByText(/left/).textContent;

    fireEvent.click(screen.getByTestId("overview-stage-card-practice"));
    fireEvent.click(screen.getByTestId("practice-word-1"));
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");

    // Pause: timer stops ticking, interactive buttons & footer Back/Primary are disabled
    fireEvent.click(within(header).getByRole("button", { name: "Pause" }));
    expect(screen.getByTestId("practice-word-0")).toBeDisabled();
    expect(within(footer).getByRole("button", { name: "Check" })).toBeDisabled();
    expect(within(footer).getByRole("button", { name: "Back" })).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(within(footer).getByText(/left/).textContent).toBe(timerBeforePause);

    // Resume: state preserved and controls re-enabled
    fireEvent.click(within(header).getByRole("button", { name: "Resume" }));
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");
    expect(screen.getByTestId("practice-word-0")).toBeEnabled();
    expect(within(footer).getByRole("button", { name: "Check" })).toBeEnabled();

    // Header Restart -> Restart this step: returns to Overview, clears run answers, keeps earlier ruleCompleted: true
    fireEvent.click(within(header).getByRole("button", { name: "Restart" }));
    fireEvent.click(screen.getByRole("button", { name: "Restart this step" }));

    expect(screen.getByTestId("grammar-page-overview")).toBeInTheDocument();
    const afterRestart = await localSimpleStore.getGrammarState();
    expect(afterRestart.ruleLessons?.["1"]?.ruleCompleted).toBe(true);
    expect(afterRestart.ruleLessons?.["1"]?.completedStages).toEqual([]);
    expect(afterRestart.ruleLessons?.["1"]?.practiceCompletedIndices).toEqual([]);

    // Unmount leaves zero timers and zero leaked listeners
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(activeListeners).toEqual([]);
  });
});
