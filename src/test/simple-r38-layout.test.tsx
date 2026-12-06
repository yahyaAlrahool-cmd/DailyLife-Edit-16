import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HelperDock, clearHelperDockMemoryForTest } from "@/components/simple/stage/HelperDock";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import { StageStep3PickWords } from "@/components/simple/stage/StageStep3PickWords";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { groupSegmentsIntoParagraphs } from "@/lib/simple/paragraph-merge";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function assertNoCardBackgroundWrapsElement(
  el: HTMLElement | null,
  stopAt: HTMLElement | null = null,
) {
  let cur: HTMLElement | null = el;
  while (cur && cur !== stopAt) {
    const cls = cur.className ?? "";
    expect(cls).not.toMatch(/\bdh-simple-card\b/);
    expect(cls).not.toMatch(/\bbg-surface(\/\d+)?\b/);
    expect(cls).not.toMatch(/\bbg-\[#141112\]\b/);
    expect(cls).not.toMatch(/\bbg-\[#1b1819\]\b/);
    expect(cls).not.toMatch(/\brounded-lg\s+border\b/);
    cur = cur.parentElement;
  }
}

describe("PART R3.8: HelperDock position, Step 6 narrow layout, and cardless continuous paragraphs", () => {
  const story = MOCK_STORY_PARTS[0]!;

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    clearHelperDockMemoryForTest();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("R3.8.1: positions HelperDock vertically centered on the right aligned with Exit, bottom sheet on narrow viewports, and remembers per-step position", () => {
    const { rerender } = render(
      <HelperDock title="Example sentence" stepKey="step-4" open={true} onOpenChange={() => {}}>
        <p>Today is my first morning at a new school.</p>
      </HelperDock>,
    );

    const layer = screen.getByTestId("helper-dock-layer");
    expect(layer.className).toContain("lg:top-1/2");
    expect(layer.className).toContain("lg:-translate-y-1/2");
    expect(layer.className).toContain("bottom-[76px]");
    expect(layer.firstElementChild?.className).toContain("max-w-[1600px]");
    expect(layer.firstElementChild?.className).toContain("lg:px-10");
    expect(layer.firstElementChild?.className).toContain("justify-end");

    const dragBar = screen.getByRole("group", {
      name: /Move Example sentence panel/i,
    });
    fireEvent.keyDown(dragBar, { key: "ArrowLeft", shiftKey: true });
    fireEvent.keyDown(dragBar, { key: "ArrowUp", shiftKey: true });

    const dockStep4 = screen.getByTestId("helper-dock");
    const step4Transform = dockStep4.style.transform;
    expect(step4Transform).toContain("translate3d(");

    // Switch to Step 6 -> remembers separate default position for step-6
    rerender(
      <HelperDock title="Rule reminder" stepKey="step-6" open={true} onOpenChange={() => {}}>
        <p>Parts of speech</p>
      </HelperDock>,
    );
    expect(screen.getByTestId("helper-dock").style.transform).toBe("");

    // Return to Step 4 -> restores remembered position for step-4
    rerender(
      <HelperDock title="Example sentence" stepKey="step-4" open={true} onOpenChange={() => {}}>
        <p>Today is my first morning at a new school.</p>
      </HelperDock>,
    );
    expect(screen.getByTestId("helper-dock").style.transform).toBe(step4Transform);

    // Minimize toggle works and persists per step
    fireEvent.click(screen.getByRole("button", { name: "Minimize Example sentence" }));
    expect(screen.getByTestId("helper-dock")).toHaveAttribute("data-minimized", "true");
  });

  it("R3.8.1: Step 4 Practice words removes HelperDock and renders inline example sentences directly under the target word", () => {
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["school"]}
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

    expect(screen.queryByTestId("helper-dock")).not.toBeInTheDocument();
    const example = screen.getByTestId("step4-example-0");
    expect(example).toHaveTextContent(/school/i);
  });

  it("R3.8.2: Step 6 Grammar keeps answer options narrow (320-420px), removes empty vertical gap, and puts Rule reminder in HelperDock", () => {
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
          onSaveGrammarProgress={async () => {}}
          onRecordCounts={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const optionsList = screen.getByTestId("grammar-options-list");
    const optionButtons = Array.from(optionsList.querySelectorAll("button"));
    expect(optionButtons.length).toBeGreaterThanOrEqual(2);
    for (const btn of optionButtons) {
      expect(btn.className).toContain("w-fit");
      expect(btn.className).toContain("min-w-[min(320px,100%)]");
      expect(btn.className).toContain("max-w-[min(420px,100%)]");
      expect(btn.className).toContain("dh-option-row");
    }

    const dock = screen.getByTestId("helper-dock");
    expect(dock).toHaveAttribute("data-step-key", "step-6");
    expect(dock).toHaveTextContent(/Rule reminder/i);
  });

  it("R3.8.3: Step 5 Read Along, Step 2 Subtitles, and Step 3 Pick Words render story text without a card background and merge segments into continuous paragraphs (< segment count)", () => {
    expect(story.sentences.length).toBeGreaterThanOrEqual(4);
    expect(groupSegmentsIntoParagraphs(story.sentences).length).toBeLessThan(
      story.sentences.length,
    );

    // 1. Step 5 Read along
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep5ReadAndType
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={[]}
          pickedWords={["morning"]}
          audioSpeed={1}
          showArabic={true}
          initialResume={{ step5Mode: "readAlong", step5PageIndex: 0 }}
          onChangeSpeed={() => {}}
          onUpsertWord={async () => {}}
          onRecordMetrics={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const readAlongSurface = screen.getByTestId("read-along-text-surface");
    const readAlongParagraphs = readAlongSurface.querySelectorAll("p");
    expect(readAlongParagraphs.length).toBeGreaterThanOrEqual(1);
    expect(readAlongParagraphs.length).toBeLessThan(story.sentences.length);
    assertNoCardBackgroundWrapsElement(readAlongParagraphs[0]!);
    expect(readAlongSurface.parentElement?.className).not.toContain("max-w-6xl");

    cleanup();

    // 2. Step 2 Listen with subtitles
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep2Subtitles
          story={story}
          audioSpeed={1}
          onChangeSpeed={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
    const subtitleSurface = screen.getByTestId("subtitles-text-surface");
    const subtitleParagraphs = subtitleSurface.querySelectorAll("p");
    expect(subtitleParagraphs.length).toBeGreaterThanOrEqual(1);
    expect(subtitleParagraphs.length).toBeLessThan(story.sentences.length);
    assertNoCardBackgroundWrapsElement(subtitleParagraphs[0]!);

    cleanup();

    // 3. Step 3 Pick words
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep3PickWords
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          selectedWords={[]}
          onChangeSelectedWords={() => {}}
          onPracticeWords={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
    const pickSurface = screen.getByTestId("pick-words-text-surface");
    const pickParagraphs = pickSurface.querySelectorAll("p");
    expect(pickParagraphs.length).toBeGreaterThanOrEqual(1);
    expect(pickParagraphs.length).toBeLessThan(story.sentences.length);
    assertNoCardBackgroundWrapsElement(pickParagraphs[0]!);
  });
});
