import fs from "node:fs";
import path from "node:path";
import { StrictMode, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import type { StoryPart } from "@/lib/simple/schemas";
import { simpleSettingsSchema, simpleStoreSnapshotSchema } from "@/lib/simple/schemas";
import {
  SIMPLE_STORE_KEY,
  createDefaultSnapshot,
  localSimpleStore,
  readSnapshotSync,
} from "@/lib/simple/store/local";
import {
  buildStoryParagraphs,
  clampTextSizeLevel,
  computeTargetChipIndex,
  findPageIndexForWordOrdinal,
  shouldJustifyLastLine,
  splitParagraphsIntoPages,
  textSizeLevelToPx,
} from "@/lib/simple/pick-words-layout";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { SettingsPage } from "@/components/simple/SettingsPage";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { PickWordsTextSizeControl } from "@/components/simple/stage/PickWordsTextSizeControl";
import { StageStep3PickWords } from "@/components/simple/stage/StageStep3PickWords";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageSessionPage } from "@/components/simple/StageSessionPage";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function makeLongStory(): StoryPart {
  const baseSentences = MOCK_STORY_PARTS[0]!.sentences;
  const repeated = Array.from({ length: 30 }, (_, i) => {
    const src = baseSentences[i % baseSentences.length]!;
    return { ...src, text: `${src.text} Part ${i + 1} continues with small morning windows.` };
  });
  return {
    ...MOCK_STORY_PARTS[0]!,
    id: "long-pick-story-p1",
    sentences: repeated,
  };
}

async function renderWithRouter(node: ReactNode, initialEntry = "/settings") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = ["/learn", "/learn/level", "/words", "/settings"].map((p) =>
    createRoute({ getParentRoute: () => rootRoute, path: p, component: () => <>{node}</> }),
  );
  const routeTree = rootRoute.addChildren(routes);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

describe("STEP 3 REDESIGN: Pick words", () => {
  const story = MOCK_STORY_PARTS[0]!;

  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    await localSimpleStore.resetAll();
  });

  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await localSimpleStore.resetAll();
  });

  it("adds textSizeLevel (default 5) and pickWordsLayout (default 'pages') safely with backward compatibility and SettingsPage UI", async () => {
    const fresh = createDefaultSnapshot();
    expect(fresh.settings.textSizeLevel).toBe(5);
    expect(fresh.settings.pickWordsLayout).toBe("pages");

    const legacy = simpleSettingsSchema.parse({
      dailyGoalMinutes: 120,
      dayStartHour: 4,
      uiLang: "en",
      showArabic: true,
      showDraftArabic: true,
      showVerifiedArabic: true,
      autoAdvance: true,
      fullscreenSessions: true,
      reduceMotion: false,
      audioSpeed: 1,
    });
    expect(legacy.textSizeLevel).toBe(5);
    expect(legacy.pickWordsLayout).toBe("pages");

    const legacySnap = simpleStoreSnapshotSchema.parse({
      version: 2,
      settings: { dailyGoalMinutes: 90 },
      progress: {},
      grammar: {},
    });
    expect(legacySnap.settings.textSizeLevel).toBe(5);
    expect(legacySnap.settings.pickWordsLayout).toBe("pages");

    expect(textSizeLevelToPx(1)).toBe(14.4);
    expect(textSizeLevelToPx(5)).toBe(20);
    expect(textSizeLevelToPx(7)).toBe(22.8);
    expect(textSizeLevelToPx(10)).toBe(27);
    expect(textSizeLevelToPx(15)).toBe(34);
    expect(clampTextSizeLevel(99)).toBe(15);
    expect(clampTextSizeLevel(-3)).toBe(1);

    await renderWithRouter(
      <SimpleShell>
        <SettingsPage />
      </SimpleShell>,
      "/settings",
    );

    expect(screen.getByText("Text layout")).toBeInTheDocument();
    expect(
      screen.getByText("How long texts are shown on the Listen and Pick words pages."),
    ).toBeInTheDocument();

    const pagesRadio = screen.getByRole("radio", { name: /^Pages\b/i });
    const scrollRadio = screen.getByRole("radio", { name: /Continuous scroll/i });
    expect(pagesRadio).toHaveAttribute("aria-checked", "true");
    expect(scrollRadio).toHaveAttribute("aria-checked", "false");

    await act(async () => {
      fireEvent.click(scrollRadio);
    });
    expect(scrollRadio).toHaveAttribute("aria-checked", "true");
    expect(readSnapshotSync().settings.pickWordsLayout).toBe("scroll");

    const saved = window.localStorage.getItem(SIMPLE_STORE_KEY);
    expect(saved).toBeTruthy();
    expect(simpleStoreSnapshotSchema.parse(JSON.parse(saved!)).settings.pickWordsLayout).toBe(
      "scroll",
    );
  });

  it("removes the right-hand box completely, separates trailing punctuation from word buttons, disables Next at 0 words, and keeps tray out of DOM at 0 words", () => {
    const footerStore = createSessionFooterStore();
    const onPractice = vi.fn();

    function Harness() {
      const [selected, setSelected] = useState<string[]>([]);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={onPractice}
            />
            <StageFooter footerStore={footerStore} />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<Harness />);

    expect(screen.queryByText(/Selected \d+ words/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Suggested for you/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add all suggested/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Details:/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("pick-words-tray")).not.toBeInTheDocument();

    const practiceBtn = screen.getByRole("button", { name: /Practice these words \(0\)/i });
    expect(practiceBtn).toBeDisabled();
    expect(screen.getByText("0 selected")).toBeInTheDocument();

    // Tap "small" (suggested word with dashed underline)
    const smallBtn = screen.getAllByRole("button", { name: "small" })[0]!;
    expect(smallBtn).toHaveAttribute("data-suggested", "true");
    expect(smallBtn.textContent).toBe("small");

    fireEvent.click(smallBtn);

    // Every occurrence of "small" highlights and tray enters DOM with interactive chip button
    for (const btn of screen.getAllByRole("button", { name: "small" })) {
      expect(btn).toHaveAttribute("aria-pressed", "true");
      expect(btn).toHaveAttribute("data-selected", "true");
    }
    const tray = screen.getByTestId("pick-words-tray");
    expect(tray).toBeInTheDocument();
    const chip = tray.querySelector('[data-chip-word="small"]')!;
    expect(chip.tagName).toBe("BUTTON");
    expect(chip).toHaveAttribute("aria-label", "Remove small. Drag to reorder.");
    expect(chip).toHaveTextContent("small");

    expect(screen.getByText("1 selected")).toBeInTheDocument();
    const enabledBtn = screen.getByRole("button", { name: /Practice these words \(1\)/i });
    expect(enabledBtn).toBeEnabled();
    fireEvent.click(enabledBtn);
    expect(onPractice).toHaveBeenCalledTimes(1);

    // Tapping a selected word again unselects it and hides tray after 220ms
    vi.useFakeTimers();
    fireEvent.click(screen.getAllByRole("button", { name: "small" })[0]!);
    expect(screen.getByRole("button", { name: /Practice these words \(0\)/i })).toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(230);
    });
    expect(screen.queryByTestId("pick-words-tray")).not.toBeInTheDocument();
  });

  it("enforces the 72% last-line justification threshold and shared stage-width CSS rules including reduced-motion support", () => {
    expect(shouldJustifyLastLine(400, 568)).toBe(false); // 70.4%
    expect(shouldJustifyLastLine(408.95, 568)).toBe(false); // 71.998%
    expect(shouldJustifyLastLine(409, 568)).toBe(true); // 72.0%
    expect(shouldJustifyLastLine(568, 568)).toBe(true);
    expect(shouldJustifyLastLine(100, 0)).toBe(false);

    const tokensCss = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-tokens.css"),
      "utf8",
    );
    expect(tokensCss).toContain("--dh-stage-max-width: 1600px;");
    expect(tokensCss).toContain("--dh-stage-side-pad: 20px;");
    expect(tokensCss).toContain("--dh-stage-side-pad: 32px;");
    expect(tokensCss).toContain("--dh-stage-side-pad: 40px;");
    expect(tokensCss).toContain(".dh-stage-container");

    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).not.toContain("min(640px, max(320px, 44vw))");
    expect(css).toContain("--dh-stage-max-width");
    expect(css).toContain("--dh-stage-side-pad");
    expect(css).toContain(".dh-stage-container .dh-pick-column");
    expect(css).toContain("text-align: justify;");
    expect(css).toContain("text-justify: inter-word;");
    expect(css).toContain("hyphens: manual;");
    expect(css).toContain("line-height: 1.62;");
    expect(css).toContain("letter-spacing: -0.1px;");
    expect(css).toContain("color: #e9e4e6;");
    expect(css).toContain("cursor: grab;");
    expect(css).toContain("cursor: grabbing;");
    expect(css).toContain('.dh-simple[data-motion="reduce"]');
    expect(css).toContain('.dh-simple[data-motion="device"]');
  });

  it("controls text size cleanly with Aa popover slider, -/+ buttons, Escape/outside click, and Ctrl++/Ctrl+-/Ctrl+wheel shortcuts", async () => {
    const onChangeLevel = vi.fn();

    function AaHarness() {
      const [level, setLevel] = useState(5);
      return (
        <StageRoot motion="always">
          <StageHeader
            progressFraction={3 / 9}
            stepBadge="Step 3 of 9"
            stepTitle="Pick words"
            leadingRightControl={
              <PickWordsTextSizeControl
                level={level}
                onChangeLevel={(next) => {
                  setLevel(next);
                  onChangeLevel(next);
                }}
              />
            }
            onTogglePause={() => {}}
            onRestart={() => {}}
            onToggleFullscreen={() => {}}
            onExit={() => {}}
          />
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={[]}
              onChangeSelectedWords={() => {}}
              onPracticeWords={() => {}}
              textSizeLevel={level}
              onChangeTextSizeLevel={(next) => {
                setLevel(next);
                onChangeLevel(next);
              }}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<AaHarness />);

    const aaBtn = screen.getByTestId("pick-words-aa-button");
    expect(aaBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("pick-words-aa-popover")).not.toBeInTheDocument();

    fireEvent.click(aaBtn);
    expect(aaBtn).toHaveAttribute("aria-expanded", "true");
    const popover = screen.getByTestId("pick-words-aa-popover");
    expect(popover).toBeInTheDocument();
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("5 / 15");

    // Stepper + increases level and updates paragraph fontSize
    fireEvent.click(screen.getByTestId("pick-words-size-increase"));
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("6 / 15");
    const surface = screen.getByTestId("pick-words-text-surface");
    expect((surface.querySelector("p") as HTMLElement).style.fontSize).toBe("21.4px");

    // Slider keyboard arrows
    const slider = screen.getByTestId("pick-words-size-slider");
    expect(slider).toHaveAttribute("aria-valuemax", "15");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("7 / 15");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("6 / 15");

    // Ctrl++ and Ctrl+- shortcuts
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("7 / 15");
    fireEvent.keyDown(window, { key: "-", ctrlKey: true });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("6 / 15");

    // Ctrl+wheel calls preventDefault
    const wheelEv = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(wheelEv);
    });
    expect(wheelEv.defaultPrevented).toBe(true);

    // Escape closes popover
    vi.useFakeTimers();
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("pick-words-aa-popover")).not.toBeInTheDocument();

    // Outside pointerdown also closes popover
    vi.useRealTimers();
    fireEvent.click(aaBtn);
    expect(screen.getByTestId("pick-words-aa-popover")).toBeInTheDocument();
    vi.useFakeTimers();
    fireEvent.pointerDown(document.body);
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("pick-words-aa-popover")).not.toBeInTheDocument();
    expect(onChangeLevel).toHaveBeenCalled();
  });

  it("supports Pages mode navigation (buttons, PageDown/PageUp, ArrowRight/ArrowLeft without skipping Step 3, 40px swipe) and preserves first visible word across font-size change", async () => {
    const longStory = makeLongStory();
    const paragraphs = buildStoryParagraphs(longStory);
    const pagesMedium = splitParagraphsIntoPages({
      measureRoot: null,
      paragraphs,
      availableHeightPx: 320,
      columnWidthPx: 500,
      fontSizePx: textSizeLevelToPx(5),
    });
    expect(pagesMedium.length).toBeGreaterThan(2);
    const anchorFromPage2 = pagesMedium[1]!.firstWordOrdinal;
    const pagesLarge = splitParagraphsIntoPages({
      measureRoot: null,
      paragraphs,
      availableHeightPx: 320,
      columnWidthPx: 500,
      fontSizePx: textSizeLevelToPx(9),
    });
    const preservedIdx = findPageIndexForWordOrdinal(pagesLarge, anchorFromPage2);
    const preservedPage = pagesLarge[preservedIdx]!;
    expect(preservedPage.firstWordOrdinal).toBeLessThanOrEqual(anchorFromPage2!);
    expect(preservedPage.lastWordOrdinal).toBeGreaterThanOrEqual(anchorFromPage2!);

    // Full StageSessionPage Step 3 integration: ArrowRight turns page instead of jumping to Step 4
    await localSimpleStore.saveStageState({
      stageId: story.id,
      currentStep: 3,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      activeElapsedSec: 10,
      pickedWords: ["small"],
      practicedWords: [],
      typingAccuracyPct: 100,
      typingWpm: 0,
      missedWords: [],
      missedSentences: [],
      grammarCorrectCount: 0,
      grammarTotalCount: 0,
      writingDrafts: [],
      speakingTranscript: "",
      speakingElapsedSec: 0,
      speakingReport: null,
      stepStats: [],
      examResultBySkill: null,
      completed: false,
    });

    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={3} />
      </SimpleShell>,
      "/learn",
    );

    // Aa control appears on Step 3
    expect(await screen.findByTestId("pick-words-aa-button")).toBeInTheDocument();

    // Direct multi-page Step 3 navigation test
    cleanup();
    const footerStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep3PickWords
            story={longStory}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            selectedWords={["small"]}
            onChangeSelectedWords={() => {}}
            onPracticeWords={() => {}}
            layoutMode="pages"
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const pager = screen.getByTestId("pick-words-pager");
    expect(pager).toBeInTheDocument();
    const indicator = screen.getByTestId("pick-words-page-indicator");
    expect(indicator.textContent).toMatch(/^1\s*\/\s*\d+/);

    fireEvent.click(screen.getByTestId("pick-words-page-next"));
    expect(indicator.textContent).toMatch(/^2\s*\/\s*\d+/);

    fireEvent.keyDown(window, { key: "PageUp" });
    expect(indicator.textContent).toMatch(/^1\s*\/\s*\d+/);

    fireEvent.keyDown(window, { key: "PageDown" });
    expect(indicator.textContent).toMatch(/^2\s*\/\s*\d+/);

    // 40px swipe left -> next page (page 3)
    const surface = screen.getByTestId("pick-words-text-surface");
    act(() => {
      surface.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 250, clientY: 200, button: 0 }),
          { pointerId: 1 },
        ),
      );
      surface.dispatchEvent(
        Object.assign(
          new MouseEvent("pointermove", { bubbles: true, clientX: 190, clientY: 205 }),
          {
            pointerId: 1,
          },
        ),
      );
      surface.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 190, clientY: 205 }), {
          pointerId: 1,
        }),
      );
    });
    expect(indicator.textContent).toMatch(/^3\s*\/\s*\d+/);

    // Arrow key handler via footerStore turns page instead of calling onPracticeWords
    act(() => {
      expect(footerStore.getSnapshot().onStepArrowNav?.("prev")).toBe(true);
    });
    expect(indicator.textContent).toMatch(/^2\s*\/\s*\d+/);
  });

  it("switches to Continuous scroll mode cleanly without pager pill", () => {
    const longStory = makeLongStory();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep3PickWords
            story={longStory}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            selectedWords={["small"]}
            onChangeSelectedWords={() => {}}
            onPracticeWords={() => {}}
            layoutMode="scroll"
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(screen.queryByTestId("pick-words-pager")).not.toBeInTheDocument();
    const surface = screen.getByTestId("pick-words-text-surface");
    expect(surface.className).toContain("dh-pick-scroll-zone");
    expect(surface.querySelectorAll("p").length).toBe(buildStoryParagraphs(longStory).length);
  });

  it("REFINEMENT CHANGE 1: shares .dh-stage-container across StageHeader, StageBody, StageFooter and spans reading column to header boundaries", () => {
    const footerStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <StageHeader
          progressFraction={3 / 9}
          stepBadge="Step 3 of 9"
          stepTitle="Pick words"
          onExit={() => {}}
        />
        <StageBody>
          <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={["small"]}
              onChangeSelectedWords={() => {}}
              onPracticeWords={() => {}}
            />
          </SessionWorkspaceProvider>
        </StageBody>
        <StageFooter footerStore={footerStore} />
      </StageRoot>,
    );

    const headerEl = document.querySelector("header");
    const bodyInner = document.querySelector("main > div");
    const footerInner = document.querySelector("footer > div");
    expect(headerEl?.className).toContain("dh-stage-container");
    expect(bodyInner?.className).toContain("dh-stage-container");
    expect(footerInner?.className).toContain("dh-stage-container");

    const columnEl = screen.getByTestId("pick-words-tray").closest(".dh-pick-column");
    expect(columnEl).toBeTruthy();
    expect(bodyInner?.contains(columnEl!)).toBe(true);
  });

  it("REFINEMENT CHANGE 2: tap chip removes word from text & footer, renders hover x badge, supports Delete/Backspace/Enter/Space and aria-live announcements", () => {
    vi.useFakeTimers();
    const footerStore = createSessionFooterStore();

    function ChipHarness() {
      const [selected, setSelected] = useState<string[]>(["gives", "my", "teacher"]);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={() => {}}
            />
            <StageFooter footerStore={footerStore} />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<ChipHarness />);
    const live = screen.getByTestId("pick-words-live-region");
    const teacherChip = screen.getByRole("button", { name: "Remove teacher. Drag to reorder." });
    expect(teacherChip).toHaveAttribute("tabIndex", "0");
    expect(teacherChip.querySelector(".dh-pick-chip-badge")).toBeNull();

    // Clicking chip removes "teacher" everywhere in story + tray and announces removal
    fireEvent.click(teacherChip);
    expect(screen.queryByRole("button", { name: "Remove teacher. Drag to reorder." })).toBeNull();
    for (const btn of screen.getAllByRole("button", { name: /teacher/i })) {
      expect(btn).toHaveAttribute("data-selected", "false");
    }
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Practice these words \(2\)/i })).toBeEnabled();
    expect(live).toHaveTextContent("teacher removed");

    act(() => {
      vi.advanceTimersByTime(160);
    });

    // Keyboard Delete on "my" removes it too
    const myChip = screen.getByRole("button", { name: "Remove my. Drag to reorder." });
    fireEvent.keyDown(myChip, { key: "Delete" });
    expect(screen.queryByRole("button", { name: "Remove my. Drag to reorder." })).toBeNull();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(live).toHaveTextContent("my removed");

    // Keyboard Backspace on "gives" removes the final remaining chip
    const givesChip = screen.getByRole("button", { name: "Remove gives. Drag to reorder." });
    fireEvent.keyDown(givesChip, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: "Remove gives. Drag to reorder." })).toBeNull();
    expect(screen.getByText("0 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Practice these words \(0\)/i })).toBeDisabled();
    expect(live).toHaveTextContent("gives removed");
  });

  it("REFINEMENT CHANGE 2: computeTargetChipIndex handles single-row, cross-row (row 2 -> row 1 slot 2), and bottom row clamping without oscillation", () => {
    // Row 1: items 0..3 at y=10..42; Row 2: items 4..5 at y=50..82
    const rects = [
      { left: 0, right: 60, top: 10, bottom: 42 }, // 0 gives
      { left: 68, right: 112, top: 10, bottom: 42 }, // 1 my
      { left: 120, right: 196, top: 10, bottom: 42 }, // 2 teacher
      { left: 204, right: 268, top: 10, bottom: 42 }, // 3 small
      { left: 0, right: 84, top: 50, bottom: 82 }, // 4 sunlight
      { left: 92, right: 182, top: 50, bottom: 82 }, // 5 classmate
    ];

    // Dragging "sunlight" (index 4, row 2) to between "gives" (midX=30) and "my" (midX=90) in row 1 -> index 1
    expect(computeTargetChipIndex(rects, 65, 24, 4)).toBe(1);

    // Dragging "gives" (index 0, row 1) down past "sunlight" (midX=42) in row 2 -> index 4
    expect(computeTargetChipIndex(rects, 60, 64, 0)).toBe(4);

    // Dragging sole row-2 item back down below row 1 keeps it at end
    const soleRow2 = [...rects.slice(0, 4), { left: 0, right: 84, top: 50, bottom: 82 }];
    expect(computeTargetChipIndex(soleRow2, 20, 64, 4)).toBe(4);
  });

  it("REFINEMENT CHANGE 2: mouse drag (>6px) reorders chips across rows with clone + placeholder + glow without removing; Escape cancels; Shift+ArrowLeft/Right reorders keeping focus", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();

    function DragHarness() {
      const [words, setWords] = useState<string[]>([
        "gives",
        "my",
        "teacher",
        "small",
        "sunlight",
        "classmate",
      ]);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={words}
              onChangeSelectedWords={(next) => {
                setWords(next);
                onChange(next);
              }}
              onPracticeWords={() => {}}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<DragHarness />);

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({
        x: left,
        y: top,
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        toJSON: () => ({}),
      }) as DOMRect;

    const mockRects: Record<string, DOMRect> = {
      gives: makeRect(0, 10, 60, 32),
      my: makeRect(68, 10, 44, 32),
      teacher: makeRect(120, 10, 76, 32),
      small: makeRect(204, 10, 64, 32),
      sunlight: makeRect(0, 50, 84, 32),
      classmate: makeRect(92, 50, 90, 32),
    };

    const tray = screen.getByTestId("pick-words-tray");
    const chipsBox = tray.querySelector(".dh-pick-tray-chips")!;
    vi.spyOn(chipsBox, "getBoundingClientRect").mockReturnValue(makeRect(0, 0, 300, 84));
    for (const [w, rect] of Object.entries(mockRects)) {
      const btn = screen.getByRole("button", { name: `Remove ${w}. Drag to reorder.` });
      vi.spyOn(btn, "getBoundingClientRect").mockReturnValue(rect);
    }

    // 0. Micro-movement (<6px) must NOT start drag
    const teacherBefore = screen.getByRole("button", { name: "Remove teacher. Drag to reorder." });
    act(() => {
      teacherBefore.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 140, clientY: 24, button: 0 }),
          { pointerId: 99, pointerType: "mouse" },
        ),
      );
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 143, clientY: 26 }), {
          pointerId: 99,
          pointerType: "mouse",
        }),
      );
    });
    expect(screen.queryByTestId("pick-words-drag-clone")).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 143, clientY: 26 }), {
          pointerId: 99,
          pointerType: "mouse",
        }),
      );
    });

    // 1. Mouse drag sunlight (idx 4, row 2) -> between gives and my (slot 1, x=65, y=24)
    const sunlightBtn = screen.getByRole("button", { name: "Remove sunlight. Drag to reorder." });
    act(() => {
      sunlightBtn.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 40, clientY: 64, button: 0 }),
          { pointerId: 1, pointerType: "mouse" },
        ),
      );
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 65, clientY: 24 }), {
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
    });

    // Floating clone + dashed placeholder appear while dragging
    const clone = screen.getByTestId("pick-words-drag-clone");
    expect(clone).toHaveTextContent("sunlight");
    expect(clone.style.transform).toContain("scale(1.06)");
    const placeholder = tray.querySelector('[data-chip-placeholder="true"]');
    expect(placeholder).toHaveAttribute("data-chip-word", "sunlight");

    // Finish drag -> click after pointerup must NOT remove sunlight; order commits + glow runs
    act(() => {
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 65, clientY: 24 }), {
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
    });
    // Simulate trailing browser click right after pointerup
    fireEvent.click(screen.getByRole("button", { name: "Remove sunlight. Drag to reorder." }));
    expect(onChange).toHaveBeenCalledWith([
      "gives",
      "sunlight",
      "my",
      "teacher",
      "small",
      "classmate",
    ]);
    expect(screen.getByTestId("pick-words-live-region")).toHaveTextContent(
      "sunlight moved to position 2 of 6",
    );

    act(() => {
      vi.advanceTimersByTime(190);
    });
    expect(
      screen.getByRole("button", { name: "Remove sunlight. Drag to reorder." }),
    ).toHaveAttribute("data-chip-glow", "true");
    act(() => {
      vi.advanceTimersByTime(620);
    });
    expect(
      screen.getByRole("button", { name: "Remove sunlight. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-glow", "true");

    // 2. Escape during active drag cancels cleanly without changing order
    onChange.mockClear();
    const myChip = screen.getByRole("button", { name: "Remove my. Drag to reorder." });
    act(() => {
      myChip.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 80, clientY: 24, button: 0 }),
          { pointerId: 2, pointerType: "mouse" },
        ),
      );
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 20, clientY: 24 }), {
          pointerId: 2,
          pointerType: "mouse",
        }),
      );
    });
    expect(screen.getByTestId("pick-words-drag-clone")).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(screen.queryByTestId("pick-words-drag-clone")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    // 3. Shift+ArrowRight moves "my" right and keeps focus on "my"; Shift+ArrowLeft moves it back
    myChip.focus();
    fireEvent.keyDown(myChip, { key: "ArrowRight", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith([
      "gives",
      "sunlight",
      "teacher",
      "my",
      "small",
      "classmate",
    ]);
    const myChipAfterRight = screen.getByRole("button", { name: "Remove my. Drag to reorder." });
    expect(document.activeElement).toBe(myChipAfterRight);
    expect(screen.getByTestId("pick-words-live-region")).toHaveTextContent(
      "my moved to position 4 of 6",
    );

    fireEvent.keyDown(myChipAfterRight, { key: "ArrowLeft", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith([
      "gives",
      "sunlight",
      "my",
      "teacher",
      "small",
      "classmate",
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Remove my. Drag to reorder." }),
    );
    expect(screen.getByTestId("pick-words-live-region")).toHaveTextContent(
      "my moved to position 3 of 6",
    );

    // 4. Touch press-and-hold (250ms lifts; moving before 250ms cancels lift so tray can scroll)
    onChange.mockClear();
    const smallChip = screen.getByRole("button", { name: "Remove small. Drag to reorder." });
    act(() => {
      smallChip.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 220, clientY: 24, button: 0 }),
          { pointerId: 3, pointerType: "touch" },
        ),
      );
      vi.advanceTimersByTime(100);
      // Scroll finger before 250ms -> does NOT lift drag clone
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 220, clientY: 44 }), {
          pointerId: 3,
          pointerType: "touch",
        }),
      );
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByTestId("pick-words-drag-clone")).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 220, clientY: 44 }), {
          pointerId: 3,
          pointerType: "touch",
        }),
      );
    });

    // Touch hold full 250ms lifts chip without moving first
    const smallChipAgain = screen.getByRole("button", { name: "Remove small. Drag to reorder." });
    act(() => {
      smallChipAgain.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 220, clientY: 24, button: 0 }),
          { pointerId: 4, pointerType: "touch" },
        ),
      );
      vi.advanceTimersByTime(260);
    });
    expect(screen.getByTestId("pick-words-drag-clone")).toHaveTextContent("small");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  });

  it("REFINEMENT CHANGE 2: respects reduced motion (data-motion='reduce') with no scale on drag clone", () => {
    render(
      <StageRoot motion="reduce">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep3PickWords
            story={story}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            selectedWords={["gives", "my", "teacher"]}
            onChangeSelectedWords={() => {}}
            onPracticeWords={() => {}}
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const givesChip = screen.getByRole("button", { name: "Remove gives. Drag to reorder." });
    act(() => {
      givesChip.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10, button: 0 }),
          { pointerId: 9, pointerType: "mouse" },
        ),
      );
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 30, clientY: 10 }), {
          pointerId: 9,
          pointerType: "mouse",
        }),
      );
    });

    const clone = screen.getByTestId("pick-words-drag-clone");
    expect(clone.style.transform).not.toContain("scale(1.06)");
  });

  it("POLISH CHANGE 1: supports levels 1..15 (15 ticks, aria-valuemax 15, N/15 pill, clamping at 1 and 15, and persistence > 10)", async () => {
    function Level15Harness() {
      const [level, setLevel] = useState(13);
      return (
        <StageRoot motion="always">
          <StageHeader
            progressFraction={3 / 9}
            stepBadge="Step 3 of 9"
            stepTitle="Pick words"
            leadingRightControl={
              <PickWordsTextSizeControl level={level} onChangeLevel={setLevel} />
            }
            onExit={() => {}}
          />
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={[]}
              onChangeSelectedWords={() => {}}
              onPracticeWords={() => {}}
              textSizeLevel={level}
              onChangeTextSizeLevel={setLevel}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<Level15Harness />);
    fireEvent.click(screen.getByTestId("pick-words-aa-button"));

    const popover = screen.getByTestId("pick-words-aa-popover");
    const ticks = popover.querySelectorAll('[aria-hidden="true"] > span');
    expect(ticks).toHaveLength(15);

    const slider = screen.getByTestId("pick-words-size-slider");
    expect(slider).toHaveAttribute("aria-valuemax", "15");
    expect(slider).toHaveAttribute("aria-valuemin", "1");
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("13 / 15");

    // Stepper + clamps at 15 and updates fontSize to 34px
    const incBtn = screen.getByTestId("pick-words-size-increase");
    const decBtn = screen.getByTestId("pick-words-size-decrease");
    fireEvent.click(incBtn);
    fireEvent.click(incBtn);
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("15 / 15");
    expect(incBtn).toBeDisabled();
    const surface = screen.getByTestId("pick-words-text-surface");
    expect((surface.querySelector("p") as HTMLElement).style.fontSize).toBe("34px");

    // ArrowRight / Ctrl++ stay clamped at 15
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("15 / 15");

    // Home clamps at 1; ArrowLeft / - / Ctrl+- stop at 1 (14.4px)
    fireEvent.keyDown(slider, { key: "Home" });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("1 / 15");
    expect(decBtn).toBeDisabled();
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "-", ctrlKey: true });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("1 / 15");
    expect((surface.querySelector("p") as HTMLElement).style.fontSize).toBe("14.4px");

    // End jumps to 15
    fireEvent.keyDown(slider, { key: "End" });
    expect(screen.getByTestId("pick-words-size-pill")).toHaveTextContent("15 / 15");

    // Persistence of level > 10 across localSimpleStore reload
    await act(async () => {
      await localSimpleStore.saveSettings({
        ...readSnapshotSync().settings,
        textSizeLevel: 14,
      });
    });
    const raw = window.localStorage.getItem(SIMPLE_STORE_KEY);
    expect(raw).toBeTruthy();
    expect(simpleStoreSnapshotSchema.parse(JSON.parse(raw!)).settings.textSizeLevel).toBe(14);
    expect(textSizeLevelToPx(7)).toBe(22.8);

    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).toContain("overflow-wrap: break-word;");
    expect(css).toContain("min-width: 0;");
  });

  it("POLISH CHANGE 2: renders 0 extra text paragraphs during 30 pointermoves with 11/30 chips & long story and executes 0 per-move getBoundingClientRect reads", () => {
    vi.useFakeTimers();
    const longStory = makeLongStory();
    const thirtyWords = [
      "gives",
      "my",
      "teacher",
      "small",
      "sunlight",
      "classmate",
      "morning",
      "window",
      "notebook",
      "bridge",
      "station",
      "letter",
      "market",
      "friend",
      "garden",
      "corner",
      "coffee",
      "dinner",
      "school",
      "winter",
      "summer",
      "ticket",
      "pencil",
      "jacket",
      "pocket",
      "street",
      "river",
      "mirror",
      "shadow",
      "pillow",
    ];
    let paragraphRenderCount = 0;
    const onReorder = vi.fn();

    function DragPerfHarness() {
      const [words, setWords] = useState<string[]>(thirtyWords);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={longStory}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={words}
              onChangeSelectedWords={(next) => {
                setWords(next);
                onReorder(next);
              }}
              onPracticeWords={() => {}}
              onTextParagraphRender={() => {
                paragraphRenderCount++;
              }}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<DragPerfHarness />);

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({
        x: left,
        y: top,
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        toJSON: () => ({}),
      }) as DOMRect;

    const tray = screen.getByTestId("pick-words-tray");
    const chipsBox = tray.querySelector(".dh-pick-tray-chips")!;
    vi.spyOn(chipsBox, "getBoundingClientRect").mockReturnValue(makeRect(0, 400, 900, 84));
    thirtyWords.forEach((w, idx) => {
      const row = Math.floor(idx / 10);
      const col = idx % 10;
      const btn = screen.getByRole("button", { name: `Remove ${w}. Drag to reorder.` });
      vi.spyOn(btn, "getBoundingClientRect").mockReturnValue(
        makeRect(col * 88, 406 + row * 40, 76, 32),
      );
    });

    const firstChip = screen.getByRole("button", { name: "Remove gives. Drag to reorder." });

    // Start drag cleanly (>6px lift)
    act(() => {
      firstChip.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 20, clientY: 422, button: 0 }),
          { pointerId: 11, pointerType: "mouse" },
        ),
      );
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 30, clientY: 422 }), {
          pointerId: 11,
          pointerType: "mouse",
        }),
      );
    });
    expect(screen.getByTestId("pick-words-drag-clone")).toBeInTheDocument();

    // Reset counters AFTER drag has started
    paragraphRenderCount = 0;
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    rectSpy.mockClear();

    // Fire 30 rapid pointermoves staying cleanly inside chip band
    act(() => {
      for (let i = 1; i <= 30; i++) {
        window.dispatchEvent(
          Object.assign(
            new MouseEvent("pointermove", { bubbles: true, clientX: 30 + i, clientY: 422 }),
            { pointerId: 11, pointerType: "mouse" },
          ),
        );
      }
      vi.advanceTimersByTime(16);
    });

    expect(paragraphRenderCount).toBe(0);
    expect(rectSpy).toHaveBeenCalledTimes(0);

    // Move across into slot 1 & drop: still 0 paragraph renders even after drop commit (membership unchanged!)
    act(() => {
      window.dispatchEvent(
        Object.assign(
          new MouseEvent("pointermove", { bubbles: true, clientX: 150, clientY: 422 }),
          {
            pointerId: 11,
            pointerType: "mouse",
          },
        ),
      );
      vi.advanceTimersByTime(16);
      window.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 150, clientY: 422 }), {
          pointerId: 11,
          pointerType: "mouse",
        }),
      );
    });
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(paragraphRenderCount).toBe(0);

    // Clone settles and vanishes in same frame real chip reveals
    act(() => {
      vi.advanceTimersByTime(190);
    });
    expect(screen.queryByTestId("pick-words-drag-clone")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove gives. Drag to reorder." })).toHaveAttribute(
      "data-chip-glow",
      "true",
    );

    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).toContain("contain: layout paint;");
    expect(css).toContain("touch-action: none;");
    expect(css).toContain('.dh-pick-tray[data-drag-active="true"] .dh-pick-chip');
    expect(css).not.toMatch(/\.dh-pick-word\s*\{[^}]*transition:/);
    expect(css).not.toMatch(/\.dh-pick-word\[data-selected="true"\]\s*\{[^}]*transition:/);
  });

  it("POLISH CHANGE 3: eliminates double flash on word tap (single StrictMode-safe ghost, hidden destination chip until same-frame land, multi-flight isolation, viewport skip, and reduced-motion single fade)", () => {
    vi.useFakeTimers();

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({
        x: left,
        y: top,
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset?.["wordClean"] === "outside") {
        return makeRect(0, -120, 60, 24);
      }
      if (this.dataset?.["wordClean"]) {
        return makeRect(120, 140, 60, 24);
      }
      if (this.dataset?.["chipWord"]) {
        return makeRect(180, 520, 74, 32);
      }
      return makeRect(0, 0, 600, 480);
    });

    function AddHarness() {
      const [selected, setSelected] = useState<string[]>([]);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={() => {}}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(
      <StrictMode>
        <AddHarness />
      </StrictMode>,
    );

    // 1. Tap "small": creates EXACTLY 1 ghost, 0 glow/enter-animation attributes, and real chip stays hidden until landing frame
    const smallBtn = screen.getAllByRole("button", { name: "small" })[0]!;
    fireEvent.click(smallBtn);
    expect(smallBtn).toHaveAttribute("data-selected", "true");

    const ghosts1 = screen.getAllByTestId("pick-words-ghost-pill");
    expect(ghosts1).toHaveLength(1);
    expect(ghosts1[0]).toHaveAttribute("data-ghost-word", "small");

    const tray = screen.getByTestId("pick-words-tray");
    expect(tray).toHaveAttribute("data-state", "entering");

    const smallChip = screen.getByRole("button", { name: "Remove small. Drag to reorder." });
    expect(smallChip).toHaveAttribute("data-chip-hidden", "true");
    expect(smallChip).not.toHaveAttribute("data-chip-glow", "true");
    expect(smallChip).not.toHaveAttribute("data-chip-entering");

    // Advance 100ms (tray enters & stays entered; tap a second word "morning" without restarting "small")
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(tray).toHaveAttribute("data-state", "entered");

    const morningBtn = screen.getAllByRole("button", { name: "morning" })[0]!;
    fireEvent.click(morningBtn);
    expect(tray).toHaveAttribute("data-state", "entered"); // tray must NOT re-enter on 2nd word
    expect(screen.getAllByTestId("pick-words-ghost-pill")).toHaveLength(2);

    // Finish first flight at 260ms: "small" ghost disappears AND real "small" chip becomes visible in SAME commit while "morning" continues flying!
    act(() => {
      vi.advanceTimersByTime(170);
    });
    const remainingGhosts = screen.getAllByTestId("pick-words-ghost-pill");
    expect(remainingGhosts).toHaveLength(1);
    expect(remainingGhosts[0]).toHaveAttribute("data-ghost-word", "morning");
    expect(
      screen.getByRole("button", { name: "Remove small. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-hidden");
    expect(
      screen.getByRole("button", { name: "Remove small. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-glow", "true");
    expect(
      screen.getByRole("button", { name: "Remove morning. Drag to reorder." }),
    ).toHaveAttribute("data-chip-hidden", "true");

    // Finish second flight
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(screen.queryByTestId("pick-words-ghost-pill")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove morning. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-hidden");

    // 2. Out-of-viewport word skips ghost cleanly
    const teacherBtn = screen.getAllByRole("button", { name: "teacher" })[0]!;
    vi.spyOn(teacherBtn, "getBoundingClientRect").mockReturnValue(makeRect(0, -120, 60, 24));
    fireEvent.click(teacherBtn);
    expect(screen.queryByTestId("pick-words-ghost-pill")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove teacher. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-hidden");

    // 3. Reduced motion: no ghost flight, chip uses single 150ms fade attribute once
    cleanup();
    function ReducedAddHarness() {
      const [selected, setSelected] = useState<string[]>([]);
      return (
        <StageRoot motion="reduce">
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={() => {}}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    render(<ReducedAddHarness />);
    fireEvent.click(screen.getAllByRole("button", { name: "small" })[0]!);
    expect(screen.queryByTestId("pick-words-ghost-pill")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove small. Drag to reorder." })).toHaveAttribute(
      "data-chip-entering",
      "start",
    );

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByRole("button", { name: "Remove small. Drag to reorder." })).toHaveAttribute(
      "data-chip-entering",
      "active",
    );

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(
      screen.getByRole("button", { name: "Remove small. Drag to reorder." }),
    ).not.toHaveAttribute("data-chip-entering");
  });

  it("CHANGE 1: removes x badge/hover border from CSS and executes reverse ghost flight with deferred highlight release, duplicate targeting, re-select cancel, last-chip tray exit, and reduced-motion/unmount safety", () => {
    vi.useFakeTimers();
    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).not.toContain(".dh-pick-chip-badge");
    expect(css).not.toContain('.dh-pick-ghost-pill[data-flight-dir="remove"]');
    expect(css).toContain(
      '.dh-pick-word[data-selected="true"][data-highlight-fading="true"]::before',
    );
    expect(css).toContain("transition: opacity 110ms ease-out;");
    expect(css).toContain('.dh-pick-tray[data-state="exiting"]');
    expect(css).toContain("opacity 200ms var(--ease-out, ease-out)");

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset?.["chipWord"]) {
          const w = this.dataset["chipWord"];
          const left = w === "gives" ? 40 : w === "small" ? 140 : 240;
          return {
            x: left,
            y: 620,
            left,
            top: 620,
            right: left + 76,
            bottom: 652,
            width: 76,
            height: 32,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["measureWord"]) {
          return {
            x: 100,
            y: 120,
            left: 100,
            top: 120,
            right: 152,
            bottom: 144,
            width: 52,
            height: 24,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["wordClean"]) {
          const ord = Number(this.dataset["w"] ?? "1");
          const top = ord === 2 ? 120 : 210;
          const left = 100 + (ord % 20) * 18;
          return {
            x: left,
            y: top,
            left,
            top,
            right: left + 52,
            bottom: top + 24,
            width: 52,
            height: 24,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["testid"] === "pick-words-text-surface") {
          return {
            x: 0,
            y: 80,
            left: 0,
            top: 80,
            right: 1200,
            bottom: 580,
            width: 1200,
            height: 500,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 1200,
          bottom: 700,
          width: 1200,
          height: 700,
          toJSON: () => ({}),
        } as DOMRect;
      });

    const footerStore = createSessionFooterStore();
    function ReverseHarness({ motion = "always" as const }: { motion?: "always" | "reduce" }) {
      const [selected, setSelected] = useState<string[]>(["gives", "small"]);
      return (
        <StageRoot motion={motion}>
          <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
            <StageStep3PickWords
              story={story}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={() => {}}
            />
            <StageFooter footerStore={footerStore} />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    const { unmount } = render(<ReverseHarness />);

    // 1. Click "small" chip -> chip leaves immediately, footer says "1 selected", reverse ghost spawns, text keeps highlight until 260ms land
    fireEvent.click(screen.getByRole("button", { name: "Remove small. Drag to reorder." }));
    expect(screen.queryByRole("button", { name: "Remove small. Drag to reorder." })).toBeNull();
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    const reverseGhosts = screen.getAllByTestId("pick-words-ghost-pill");
    expect(reverseGhosts).toHaveLength(1);
    expect(reverseGhosts[0]).toHaveAttribute("data-flight-dir", "remove");
    expect(reverseGhosts[0]).toHaveAttribute("data-ghost-word", "small");
    for (const btn of screen.getAllByRole("button", { name: "small" })) {
      expect(btn).toHaveAttribute("data-selected", "true");
    }

    // Re-selecting "small" mid-flight cancels reverse ghost cleanly (switches to add ghost) and keeps highlight on
    fireEvent.click(screen.getAllByRole("button", { name: "small" })[0]!);
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    const afterReselectGhosts = screen.getAllByTestId("pick-words-ghost-pill");
    expect(afterReselectGhosts).toHaveLength(1);
    expect(afterReselectGhosts[0]).toHaveAttribute("data-flight-dir", "add");
    for (const btn of screen.getAllByRole("button", { name: "small" })) {
      expect(btn).toHaveAttribute("data-selected", "true");
    }

    // Complete the add flight cleanly
    act(() => {
      vi.advanceTimersByTime(280);
    });
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();

    // 2. Tap highlighted "small" in text -> removes chip immediately, launches reverse ghost, unhighlights after 260ms
    fireEvent.click(screen.getAllByRole("button", { name: "small" })[0]!);
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    const secondGhost = screen.getByTestId("pick-words-ghost-pill");
    expect(secondGhost).toHaveAttribute("data-flight-dir", "remove");
    expect(screen.getAllByRole("button", { name: "small" })[0]).toHaveAttribute(
      "data-selected",
      "true",
    );

    act(() => {
      vi.advanceTimersByTime(265);
    });
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();
    expect(screen.getAllByRole("button", { name: "small" })[0]).toHaveAttribute(
      "data-selected",
      "false",
    );

    // 3. Remove last remaining chip ("gives"): tray fades out (220ms) while ghost flies full 260ms
    fireEvent.keyDown(screen.getByRole("button", { name: "Remove gives. Drag to reorder." }), {
      key: "Delete",
    });
    expect(screen.getByText("0 selected")).toBeInTheDocument();
    expect(screen.getByTestId("pick-words-tray")).toHaveAttribute("data-state", "exiting");
    expect(screen.getByTestId("pick-words-ghost-pill")).toHaveAttribute(
      "data-flight-dir",
      "remove",
    );

    act(() => {
      vi.advanceTimersByTime(205);
    });
    expect(screen.queryByTestId("pick-words-tray")).not.toBeInTheDocument();
    expect(screen.getByTestId("pick-words-ghost-pill")).toHaveAttribute(
      "data-flight-dir",
      "remove",
    );

    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();
    expect(screen.getAllByRole("button", { name: "gives" })[0]).toHaveAttribute(
      "data-selected",
      "false",
    );

    // 4. Reduced motion skips reverse ghost, unhighlights immediately, runs 150ms chip fade
    unmount();
    cleanup();
    render(<ReverseHarness motion="reduce" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove small. Drag to reorder." }));
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();
    expect(screen.getAllByRole("button", { name: "small" })[0]).toHaveAttribute(
      "data-selected",
      "false",
    );
    const trayEl = screen.getByTestId("pick-words-tray");
    expect(trayEl.querySelector('[data-chip-state="removing"]')).not.toBeNull();

    rectSpy.mockRestore();
  });

  it("LIGHT CHIP REMOVAL: drives WAAPI 220ms reverse ghost keyframes, fades highlight at 110ms->220ms, incurs 0 PickWordsParagraph renders on add/remove/fade/reorder/double-remove, and cleans up on cancel/offscreen/unmount", () => {
    vi.useFakeTimers();

    const animateCalls: Array<{
      keyframes: Keyframe[];
      options: KeyframeAnimationOptions;
      cancelled: boolean;
      el: HTMLElement;
    }> = [];
    const origAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = vi.fn(function (
      this: HTMLElement,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      const record = {
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: (typeof options === "object" && options
          ? options
          : {}) as KeyframeAnimationOptions,
        cancelled: false,
        el: this,
      };
      animateCalls.push(record);
      return {
        onfinish: null,
        cancel: vi.fn(() => {
          record.cancelled = true;
        }),
        finish: vi.fn(),
        play: vi.fn(),
        pause: vi.fn(),
      } as unknown as Animation;
    }) as typeof HTMLElement.prototype.animate;

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset?.["chipWord"]) {
          const w = this.dataset["chipWord"];
          const left = w === "gives" ? 40 : w === "small" ? 140 : 240;
          return {
            x: left,
            y: 620,
            left,
            top: 620,
            right: left + 76,
            bottom: 652,
            width: 76,
            height: 32,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["wordClean"] === "teacher") {
          // Offscreen below fold for offscreen fallback check
          return {
            x: 100,
            y: 2000,
            left: 100,
            top: 2000,
            right: 160,
            bottom: 2024,
            width: 60,
            height: 24,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["wordClean"]) {
          const ord = Number(this.dataset["w"] ?? "1");
          return {
            x: 100 + (ord % 15) * 18,
            y: 120,
            left: 100 + (ord % 15) * 18,
            top: 120,
            right: 156 + (ord % 15) * 18,
            bottom: 144,
            width: 56,
            height: 24,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.dataset?.["testid"] === "pick-words-text-surface") {
          return {
            x: 0,
            y: 80,
            left: 0,
            top: 80,
            right: 1200,
            bottom: 580,
            width: 1200,
            height: 500,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 1200,
          bottom: 700,
          width: 1200,
          height: 700,
          toJSON: () => ({}),
        } as DOMRect;
      });

    let paragraphRenderCount = 0;
    const longStory = makeLongStory();

    function LightHarness() {
      const [selected, setSelected] = useState<string[]>([
        "windows",
        "small",
        "morning",
        "teacher",
      ]);
      return (
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep3PickWords
              story={longStory}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              selectedWords={selected}
              onChangeSelectedWords={setSelected}
              onPracticeWords={() => {}}
              onTextParagraphRender={() => {
                paragraphRenderCount++;
              }}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      );
    }

    const { unmount } = render(<LightHarness />);
    expect(paragraphRenderCount).toBeGreaterThan(0);
    paragraphRenderCount = 0;
    animateCalls.length = 0;

    // 1. Remove "small" -> WAAPI 220ms flight with exact 3-stop opacity/scale curve, 0 shadow/filter, 0 paragraph renders
    fireEvent.click(screen.getByRole("button", { name: "Remove small. Drag to reorder." }));
    expect(paragraphRenderCount).toBe(0);

    const removeAnim = animateCalls.find(
      (c) =>
        c.el.dataset["testid"] === "pick-words-ghost-pill" && c.el.dataset["ghostWord"] === "small",
    );
    expect(removeAnim).toBeDefined();
    expect(removeAnim!.options).toEqual({
      duration: 220,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      fill: "both",
    });
    expect(removeAnim!.keyframes).toHaveLength(3);
    expect(removeAnim!.keyframes[0]).toMatchObject({ offset: 0, opacity: 1 });
    expect(String(removeAnim!.keyframes[0]!["transform"])).toContain("scale(1)");
    expect(removeAnim!.keyframes[1]).toEqual({ offset: 0.65, opacity: 1 });
    expect(removeAnim!.keyframes[2]).toMatchObject({ offset: 1, opacity: 0 });
    expect(String(removeAnim!.keyframes[2]!["transform"])).toContain("scale(0.92)");
    expect(removeAnim!.el.style.boxShadow).toBe("none");
    expect(removeAnim!.el.style.filter).toBe("none");

    // Highlight stays full before 110ms, transitions to fading at 110ms, unhighlights at 220ms (all with 0 paragraph renders)
    const smallBtns = screen.getAllByRole("button", { name: "small" });
    expect(smallBtns[0]).toHaveAttribute("data-selected", "true");
    expect(smallBtns[0]).not.toHaveAttribute("data-highlight-fading");

    act(() => {
      vi.advanceTimersByTime(112);
    });
    expect(smallBtns[0]).toHaveAttribute("data-selected", "true");
    expect(smallBtns[0]).toHaveAttribute("data-highlight-fading", "true");
    expect(paragraphRenderCount).toBe(0);

    act(() => {
      vi.advanceTimersByTime(115);
    });
    expect(smallBtns[0]).toHaveAttribute("data-selected", "false");
    expect(smallBtns[0]).not.toHaveAttribute("data-highlight-fading");
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();
    expect(paragraphRenderCount).toBe(0);

    // 2. Re-add "small" & test mid-fade re-select cancel + rapid double removal ("windows" & "morning")
    fireEvent.click(smallBtns[0]!);
    act(() => {
      vi.advanceTimersByTime(230);
    });
    expect(paragraphRenderCount).toBe(0);

    // Remove "windows" and immediately remove "morning" cleanly concurrently
    fireEvent.click(screen.getByRole("button", { name: "Remove windows. Drag to reorder." }));
    fireEvent.click(screen.getByRole("button", { name: "Remove morning. Drag to reorder." }));
    expect(screen.getAllByTestId("pick-words-ghost-pill")).toHaveLength(2);
    expect(paragraphRenderCount).toBe(0);

    // Advance 120ms (both highlights fading) then re-select "windows" mid-flight -> cancels its WAAPI animation & keeps highlight
    act(() => {
      vi.advanceTimersByTime(120);
    });
    const windowsAnim = [...animateCalls]
      .reverse()
      .find((c) => c.el.dataset["ghostWord"] === "windows");
    const windowsBtn = screen.getAllByRole("button", { name: "windows" })[0]!;
    expect(windowsBtn).toHaveAttribute("data-highlight-fading", "true");

    fireEvent.click(windowsBtn);
    expect(windowsAnim!.cancelled).toBe(true);
    expect(windowsBtn).toHaveAttribute("data-selected", "true");
    expect(windowsBtn).not.toHaveAttribute("data-highlight-fading");
    expect(paragraphRenderCount).toBe(0);

    act(() => {
      vi.advanceTimersByTime(230);
    });

    // 3. Reorder chip via Shift+ArrowLeft -> 0 paragraph renders
    const smallChipAfter = screen.getByRole("button", { name: "Remove small. Drag to reorder." });
    fireEvent.keyDown(smallChipAfter, { key: "ArrowLeft", shiftKey: true });
    expect(paragraphRenderCount).toBe(0);

    // 4. Offscreen word ("teacher") fallback: 120ms chip fade, unhighlights word immediately, 0 ghost pill
    animateCalls.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Remove teacher. Drag to reorder." }));
    expect(screen.queryByTestId("pick-words-ghost-pill")).toBeNull();
    expect(
      screen.getByTestId("pick-words-tray").querySelector('[data-chip-state="removing"]'),
    ).not.toBeNull();
    const teacherBtns = screen.getAllByRole("button", { name: "teacher" });
    expect(teacherBtns[0]).toHaveAttribute("data-selected", "false");
    expect(paragraphRenderCount).toBe(0);

    act(() => {
      vi.advanceTimersByTime(125);
    });
    expect(
      screen.getByTestId("pick-words-tray").querySelector('[data-chip-state="removing"]'),
    ).toBeNull();

    // 5. Unmount mid-flight removes all direct-DOM ghost nodes & clears 100% of timers
    fireEvent.click(screen.getByRole("button", { name: "Remove small. Drag to reorder." }));
    expect(screen.getAllByTestId("pick-words-ghost-pill")).toHaveLength(1);
    unmount();
    expect(document.querySelector('[data-testid="pick-words-ghost-pill"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    HTMLElement.prototype.animate = origAnimate;
    rectSpy.mockRestore();
  });
});
