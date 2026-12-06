import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";

class ResizeObserverMock {
  private readonly cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe() {
    this.cb([], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

describe("Tap-word bottom bar & locked FitText layout (Step 5a and Step 5c)", () => {
  const story = MOCK_STORY_PARTS[0]!;

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);

    // Give jsdom realistic layout metrics that respond dynamically to fontSize changes
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return 920;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return 520;
    });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return 860;
    });
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const fs = Number.parseFloat(this.style.fontSize || "32");
      return Number.isFinite(fs) ? fs * 10 : 320;
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function renderStep5(step5Mode: "read" | "readAlong") {
    return render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep5ReadAndType
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={[]}
          pickedWords={["story"]}
          audioSpeed={1}
          showArabic={true}
          initialResume={{
            step5Mode,
            step5PageIndex: 0,
          }}
          onChangeSpeed={() => {}}
          onUpsertWord={async () => {}}
          onRecordMetrics={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );
  }

  for (const mode of ["read", "readAlong"] as const) {
    it(`Step 5 (${mode}): locks font size & box position on word tap and renders details only in fixed bottom bar`, () => {
      const { container } = renderStep5(mode);

      const bottomBar = screen.getByTestId("tap-word-bottom-bar");
      expect(bottomBar).toHaveClass("h-[64px]");

      // Find the FitText scaled measure box containing the story text
      const wordButtons = Array.from(container.querySelectorAll("button")).filter(
        (btn) =>
          /^[A-Za-z]+/.test(btn.textContent?.trim() ?? "") &&
          !btn.closest('[data-testid="tap-word-bottom-bar"]') &&
          !btn.textContent?.includes("Step") &&
          !btn.textContent?.includes("Play"),
      );
      expect(wordButtons.length).toBeGreaterThan(2);

      const targetBtn =
        wordButtons.find((b) => /story|teacher|school|morning/i.test(b.textContent ?? "")) ??
        wordButtons[0]!;
      const measureBox = targetBtn.closest("[style*='font-size']") as HTMLElement | null;
      expect(measureBox).not.toBeNull();

      const beforeFontSize = measureBox!.style.fontSize;
      const beforeRect = measureBox!.getBoundingClientRect();
      const beforeBarRect = bottomBar.getBoundingClientRect();

      expect(beforeFontSize).toMatch(/^\d+px$/);

      fireEvent.click(targetBtn);

      // No floating popup/bubble/tooltip anywhere
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();

      // Bottom bar shows tapped word, Listen, and Add to My Words
      expect(bottomBar).toHaveTextContent(
        new RegExp(targetBtn.textContent!.trim().replace(/[^a-zA-Z]/g, ""), "i"),
      );
      expect(bottomBar).toHaveTextContent("Listen");
      expect(bottomBar).toHaveTextContent("Add to My Words");

      // Font size and box geometry stay identical before and after tap
      const afterFontSize = measureBox!.style.fontSize;
      const afterRect = measureBox!.getBoundingClientRect();
      const afterBarRect = bottomBar.getBoundingClientRect();

      expect(afterFontSize).toBe(beforeFontSize);
      expect(afterRect.top).toBe(beforeRect.top);
      expect(afterRect.left).toBe(beforeRect.left);
      expect(afterRect.width).toBe(beforeRect.width);
      expect(afterRect.height).toBe(beforeRect.height);
      expect(afterBarRect.height).toBe(beforeBarRect.height);
    });
  }
});
