import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import type { PhraseSpeaker } from "@/lib/simple/phrase-speaker";
import { stageStepResumeSchema, type StoryPart } from "@/lib/simple/schemas";
import { SIMPLE_STORE_KEY, localSimpleStore } from "@/lib/simple/store/local";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { StageSessionPage } from "@/components/simple/StageSessionPage";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { StageStep5Write } from "@/components/simple/stage/StageStep5Write";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function makeFakeSpeaker() {
  const speak = vi.fn();
  const cancel = vi.fn();
  const destroy = vi.fn();
  const speaker: PhraseSpeaker = { speak, cancel, destroy };
  return { speaker, speak, cancel, destroy };
}

function installMockMatchMedia(initialMatches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? initialMatches : false,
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
  const routes = ["/learn", "/learn/level", "/learn/report/$sessionId", "/words", "/settings"].map(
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

function makeStory(overrides?: Partial<StoryPart>): StoryPart {
  const base = MOCK_STORY_PARTS[0]!;
  return {
    ...base,
    audioUrl: null,
    durationSec: null,
    sentences: [
      {
        text: "One cat sat.",
        startMs: 0,
        endMs: 1200,
        newWords: [],
        arabic: "جلس قط واحد.",
      },
      {
        text: "She walked home.",
        startMs: 1300,
        endMs: 2600,
        newWords: [],
        arabic: "مشت إلى البيت.",
      },
      {
        text: "He smiled.",
        startMs: 2700,
        endMs: 3600,
        newWords: [],
        arabic: "هو ابتسم.",
      },
    ],
    ...overrides,
  };
}

function typeWord(text: string) {
  for (const ch of text) {
    fireEvent.keyDown(window, { key: ch });
  }
}

function dispatchPointerTap(
  target: Element,
  opts: { clientX?: number; clientY?: number; pointerId?: number; pointerType?: string } = {},
) {
  const { clientX = 0, clientY = 0, pointerId = 1, pointerType = "mouse" } = opts;
  fireEvent.pointerDown(target, { button: 0, clientX, clientY, pointerId, pointerType });
  fireEvent.pointerUp(target, { button: 0, clientX, clientY, pointerId, pointerType });
}

function dispatchTouchEvent(
  target: Element,
  type: "touchstart" | "touchmove" | "touchend",
  coords: { clientX: number; clientY: number },
) {
  const touchObj = {
    identifier: 1,
    target,
    clientX: coords.clientX,
    clientY: coords.clientY,
    pageX: coords.clientX,
    pageY: coords.clientY,
    screenX: coords.clientX,
    screenY: coords.clientY,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  };
  const ev = new Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent;
  Object.defineProperty(ev, "touches", {
    value: type === "touchend" ? [] : [touchObj],
    configurable: true,
  });
  Object.defineProperty(ev, "changedTouches", {
    value: [touchObj],
    configurable: true,
  });
  target.dispatchEvent(ev);
}

describe("STEP 5 WRITE POLISH: stable typing, free phrase nav, word selection + Arabic translation", () => {
  beforeEach(async () => {
    await localSimpleStore.resetAll();
    window.localStorage.removeItem(SIMPLE_STORE_KEY);
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    if (typeof globalThis.PointerEvent === "undefined") {
      class PointerEventPolyfill extends MouseEvent {
        pointerId: number;
        pointerType: string;
        constructor(type: string, params: PointerEventInit = {}) {
          super(type, params);
          this.pointerId = params.pointerId ?? 1;
          this.pointerType = params.pointerType ?? "mouse";
        }
      }
      vi.stubGlobal("PointerEvent", PointerEventPolyfill);
    }
    installMockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1) renders every char in its own span with uniform font styling, uses zero-width absolute transform caret, and keeps layout shift-free on typing & Backspace", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "src/styles/simple-motion.css"), "utf8");
    expect(css).toContain(".dh-write-caret-abs");
    expect(css).toContain("position: absolute;");
    expect(css).toContain("width: 2px;");

    const story = makeStory({
      sentences: [{ text: "classmate.", startMs: 0, endMs: 1000, newWords: [], arabic: null }],
    });
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const stableRoot = screen.getByTestId("typist-stable-text");
    expect(stableRoot).toHaveStyle({ userSelect: "none" });
    expect(screen.getAllByTestId("write-line")[0]!.className).toContain("whitespace-nowrap");

    // Caret is zero-width absolute positioned via transform (not inline .dh-caret-blink)
    const caret = screen.getByTestId("typist-caret");
    expect(caret.className).toContain("dh-write-caret-abs");
    expect(caret.className).not.toContain("dh-caret-blink");
    expect(caret.style.transform).toContain("translate3d(");

    // Every character of "classmate." is already in its own span at mount
    const countPendingOrMatchedSpans = () =>
      stableRoot.querySelectorAll("span.text-\\[\\#5b5255\\], span.text-\\[\\#2fd37a\\]").length;
    expect(countPendingOrMatchedSpans()).toBe("classmate.".length);

    // Typing correct prefix changes only color spans without altering char count or line wrappers
    typeWord("clas");
    expect(countPendingOrMatchedSpans()).toBe("classmate.".length);
    expect(stableRoot.querySelectorAll("span.text-\\[\\#2fd37a\\]")).toHaveLength(4);
    expect(stableRoot.querySelectorAll("span.text-\\[\\#5b5255\\]")).toHaveLength(6);

    // Typing wrong letter inserts inline wrong-tail on that line, and Backspace restores exact char spans
    typeWord("x");
    expect(screen.getByTestId("typist-wrong-tail")).toHaveTextContent("x");
    expect(countPendingOrMatchedSpans()).toBe("classmate.".length);
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.queryByTestId("typist-wrong-tail")).not.toBeInTheDocument();
    expect(countPendingOrMatchedSpans()).toBe("classmate.".length);
  });

  it("2) keeps Footer Back/Next stage-only (never moving phrases, Next always enabled), preserves ArrowLeft/Right stage nav, and gates final Enter on all phrases completed", async () => {
    vi.useFakeTimers();
    const story = makeStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();
    const onBackStep = vi.fn();
    const onCompleteStep = vi.fn();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onBackStep={onBackStep}
            onCompleteStep={onCompleteStep}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Next is enabled even with 0 phrases completed, and moving to phrase 1 then clicking Back/Next calls stage handlers only
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    const backBtn = screen.getByRole("button", { name: /^Back$/i });
    const nextBtn = screen.getByRole("button", { name: /^Next$/i });
    expect(nextBtn).not.toBeDisabled();

    fireEvent.click(backBtn);
    expect(onBackStep).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    fireEvent.click(nextBtn);
    expect(onCompleteStep).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // On final phrase, completing only phrase 3 when phrases 1 & 2 are incomplete does NOT finish step on Enter
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
    typeWord("He smiled.");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCompleteStep).toHaveBeenCalledTimes(1);

    // Now go back and complete phrases 2 & 1, return to phrase 3 and press Enter -> completes step!
    fireEvent.keyDown(window, { key: "ArrowUp" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    typeWord("She walked home.");
    fireEvent.keyDown(window, { key: "ArrowUp" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    typeWord("One cat sat.");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCompleteStep).toHaveBeenCalledTimes(2);

    // StageSessionPage-level ArrowLeft/ArrowRight still switches stages when idle, blocked mid-typing
    vi.useRealTimers();
    cleanup();
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={MOCK_STORY_PARTS[0]!.id} initialStep={5} />
      </SimpleShell>,
      "/learn",
    );
    expect(await screen.findByText("Step 5 of 10")).toBeInTheDocument();
    await screen.findByTestId("write-active-phrase");

    // Typing mid-phrase blocks ArrowRight stage switch
    fireEvent.keyDown(window, { key: "M" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("Step 5 of 10")).toBeInTheDocument();

    // Backspace back to clean idle allows ArrowRight -> Step 6, ArrowLeft -> Step 5 (respecting 500ms cooldown)
    fireEvent.keyDown(window, { key: "Backspace" });
    await new Promise((r) => setTimeout(r, 520));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => expect(screen.getByText("Step 6 of 10")).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 520));
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await waitFor(() => expect(screen.getByText("Step 5 of 10")).toBeInTheDocument());
  });

  it("3) supports ArrowDown / ArrowUp free navigation without wrap, works on typist proxy input, and respects modifiers/modals/real inputs", () => {
    vi.useFakeTimers();
    const story = makeStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <input aria-label="Other real input" />
          <div role="slider" tabIndex={0} aria-label="Slider control" />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // ArrowUp at index 0 stays at 0 (no wrap)
    fireEvent.keyDown(window, { key: "ArrowUp" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");

    // ArrowDown works even when focus is on hidden typist proxy input
    const proxyInput = document.querySelector(
      'input[data-dh-typist-proxy="true"]',
    ) as HTMLInputElement;
    proxyInput.focus();
    fireEvent.keyDown(proxyInput, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Modifiers are ignored
    fireEvent.keyDown(window, { key: "ArrowDown", ctrlKey: true });
    fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(window, { key: "ArrowUp", metaKey: true });
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Real non-proxy input & slider block ArrowUp/ArrowDown
    const otherInput = screen.getByLabelText("Other real input");
    otherInput.focus();
    fireEvent.keyDown(otherInput, { key: "ArrowDown" });
    const slider = screen.getByLabelText("Slider control");
    slider.focus();
    fireEvent.keyDown(slider, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Advance to index 2 and ensure extra ArrowDown stays at index 2 (no wrap)
    proxyInput.focus();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
  });

  it("4) accumulates wheel deltaY (~40px threshold) and applies cooldown to prevent inertia multi-skip", () => {
    vi.useFakeTimers();
    const story = makeStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const root = screen.getByTestId("step5-write-root");

    // Accumulate 15 + 15 = 30 (< 40): does not step yet
    fireEvent.wheel(root, { deltaY: 15 });
    fireEvent.wheel(root, { deltaY: 15 });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();

    // + 15 reaches 45 (>= 40): triggers single forward step
    fireEvent.wheel(root, { deltaY: 15 });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();

    // Inertia burst immediately after inside 550ms cooldown does NOT step again
    fireEvent.wheel(root, { deltaY: 90 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Wait remaining 150ms for cooldown to clear, then wheel up moves back 2 -> 1
    act(() => {
      vi.advanceTimersByTime(150);
    });
    fireEvent.wheel(root, { deltaY: -45 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");
  });

  it("5) navigates phrases on vertical touch swipe >= 40px and ignores short drags < 40px", () => {
    vi.useFakeTimers();
    const story = makeStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const root = screen.getByTestId("step5-write-root");

    // Short 25px swipe should NOT navigate
    dispatchTouchEvent(root, "touchstart", { clientX: 180, clientY: 300 });
    dispatchTouchEvent(root, "touchmove", { clientX: 180, clientY: 280 });
    dispatchTouchEvent(root, "touchend", { clientX: 180, clientY: 275 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");

    // Swipe up 60px (>= 40px) advances 1 -> 2
    dispatchTouchEvent(root, "touchstart", { clientX: 180, clientY: 300 });
    dispatchTouchEvent(root, "touchmove", { clientX: 180, clientY: 255 });
    dispatchTouchEvent(root, "touchend", { clientX: 180, clientY: 240 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Swipe down 60px navigates back 2 -> 1
    dispatchTouchEvent(root, "touchstart", { clientX: 180, clientY: 200 });
    dispatchTouchEvent(root, "touchmove", { clientX: 180, clientY: 245 });
    dispatchTouchEvent(root, "touchend", { clientX: 180, clientY: 260 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");
  });

  it("6) preserves partial & completed typing per phrase across free navigation, and Header Restart wipes all Write progress", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={5} />
      </SimpleShell>,
      "/learn",
    );
    expect(await screen.findByText("Step 5 of 10")).toBeInTheDocument();
    await screen.findByTestId("write-active-phrase");

    // Partially type phrase 0 ("My n")
    typeWord("My n");
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#2fd37a\\]"),
    ).toHaveLength(4);

    // Move to phrase 1 and complete it
    fireEvent.keyDown(window, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByRole("contentinfo")).toHaveTextContent(
        `Sentence 2 of ${story.sentences.length}`,
      ),
    );
    typeWord(story.sentences[1]!.text);
    expect(screen.queryByTestId("typist-caret")).not.toBeInTheDocument();

    // Return to phrase 0: partial progress & caret preserved!
    fireEvent.keyDown(window, { key: "ArrowUp" });
    await waitFor(() =>
      expect(screen.getByRole("contentinfo")).toHaveTextContent(
        `Sentence 1 of ${story.sentences.length}`,
      ),
    );
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#2fd37a\\]"),
    ).toHaveLength(4);
    expect(screen.getByTestId("typist-caret")).toBeInTheDocument();

    // Go back down to phrase 1: completed phrase stays all green with no caret!
    fireEvent.keyDown(window, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByRole("contentinfo")).toHaveTextContent(
        `Sentence 2 of ${story.sentences.length}`,
      ),
    );
    expect(screen.queryByTestId("typist-caret")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#5b5255\\]"),
    ).toHaveLength(0);

    // Header Restart opens confirmation dialog -> "Restart this step" clears all partial & completed progress and resets to sentence 1
    fireEvent.click(screen.getByRole("button", { name: /^Restart$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Restart this step/i }));
    await waitFor(() =>
      expect(screen.getByRole("contentinfo")).toHaveTextContent(
        `Sentence 1 of ${story.sentences.length}`,
      ),
    );
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#2fd37a\\]"),
    ).toHaveLength(0);
    expect(screen.getByTestId("typist-caret")).toBeInTheDocument();
  });

  it("7) maintains backward-compatible resume schema, opens at the first non-completed phrase, and restores completed phrases green", () => {
    vi.useFakeTimers();
    const parsedLegacy = stageStepResumeSchema.parse({ writeSentenceIndex: 2 });
    expect(parsedLegacy.writeSentenceIndex).toBe(2);
    expect(parsedLegacy.completedWriteIndices).toBeUndefined();

    const parsedOutOfOrder = stageStepResumeSchema.parse({
      writeSentenceIndex: 2,
      completedWriteIndices: [2, 0],
    });
    expect(parsedOutOfOrder.completedWriteIndices).toEqual([2, 0]);

    const story = makeStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            initialSentenceIndex={2}
            initialCompletedIndices={[2, 0]}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // First non-completed index among [2, 0] is index 1 (Sentence 2 of 3)
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");
    expect(screen.getByTestId("typist-caret")).toBeInTheDocument();

    // Navigating to index 2 shows pre-completed phrase completely green with no caret
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
    expect(screen.queryByTestId("typist-caret")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#5b5255\\]"),
    ).toHaveLength(0);
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#2fd37a\\]"),
    ).toHaveLength("He smiled.".length);
  });

  it("8) runs backward mirror transition CSS, queues 1 pending navigation during active transition, and speaks every entered phrase", () => {
    vi.useFakeTimers();
    const css = fs.readFileSync(path.join(process.cwd(), "src/styles/simple-motion.css"), "utf8");
    expect(css).toContain("@keyframes dh-write-out-back");
    expect(css).toContain("translate3d(0, 170px, 0)");
    expect(css).toContain("@keyframes dh-write-in-back");
    expect(css).toContain("translate3d(0, -170px, 0)");
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-write-outgoing-back');
    expect(css).toContain('.dh-simple[data-motion="device"] .dh-write-incoming-back');

    const story = makeStory();
    const { speaker, speak, cancel } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ text: "One cat sat." }));

    // Trigger forward 0 -> 1 AND press ArrowDown twice during transition -> queues 1 pending (executes 1 -> 2 right after settle)
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });

    act(() => {
      vi.advanceTimersByTime(450);
    });
    // Settled at 1 and immediately launched pending 1 -> 2 transition
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
    expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ text: "He smiled." }));

    // Navigate backward 2 -> 1: applies backward mirror classes & defers footer counter until 450ms settle
    const cancelsBefore = cancel.mock.calls.length;
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(cancel.mock.calls.length).toBeGreaterThan(cancelsBefore);
    expect(screen.getByTestId("write-outgoing-phrase").className).toContain(
      "dh-write-outgoing-back",
    );
    expect(screen.getByTestId("write-active-phrase").className).toContain("dh-write-incoming-back");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 3 of 3");
    expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ text: "She walked home." }));

    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");
  });

  it("9) handles additive word selection (double-click unselected, mouse drag, 400ms touch long-press + drag, >8px swipe cancel) excluding spaces & punctuation", () => {
    vi.useFakeTimers();
    const story = makeStory({
      sentences: [
        {
          text: "My teacher reads a story.",
          startMs: 0,
          endMs: 2000,
          newWords: [],
          arabic: "معلمي يقرأ قصة.",
        },
        {
          text: "Next phrase.",
          startMs: 2100,
          endMs: 3000,
          newWords: [],
          arabic: "العبارة التالية.",
        },
      ],
    });
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const phrase = screen.getByTestId("write-active-phrase");
    const word0 = phrase.querySelector('[data-write-word-idx="0"]')!;
    const word1 = phrase.querySelector('[data-write-word-idx="1"]')!;
    const word4 = phrase.querySelector('[data-write-word-idx="4"]')!;
    expect(word1).toHaveAttribute("data-write-word", "teacher");
    expect(word4).toHaveAttribute("data-write-word", "story");
    // Trailing "." must NOT be inside the word span
    expect(word4.textContent).toBe("story");

    // Double-click unselected word 1 adds word 1
    dispatchPointerTap(word1, { clientX: 50, clientY: 20 });
    dispatchPointerTap(word1, { clientX: 50, clientY: 20 });
    expect(word1).toHaveAttribute("data-selected", "true");

    // Advance past double-tap window, then double-click unselected word 4 -> adds word 4 WITHOUT losing word 1!
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(word4, { clientX: 160, clientY: 20 });
    dispatchPointerTap(word4, { clientX: 160, clientY: 20 });
    expect(word1).toHaveAttribute("data-selected", "true");
    expect(word4).toHaveAttribute("data-selected", "true");

    // Touch > 8px before 400ms cancels long-press and swipes to phrase 2
    const root = screen.getByTestId("step5-write-root");
    dispatchTouchEvent(word0, "touchstart", { clientX: 20, clientY: 200 });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    dispatchTouchEvent(word0, "touchmove", { clientX: 20, clientY: 150 });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    dispatchTouchEvent(word0, "touchend", { clientX: 20, clientY: 140 });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 2");

    // Swipe back to phrase 1, verify mouse drag selects contiguous range cleanly, and touch 400ms long-press selects word
    fireEvent.keyDown(window, { key: "ArrowUp" });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    const w0 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="0"]')!;
    const w1 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="1"]')!;
    const w2 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="2"]')!;
    fireEvent.pointerDown(w0, {
      button: 0,
      clientX: 10,
      clientY: 20,
      pointerId: 2,
      pointerType: "mouse",
    });
    fireEvent.pointerMove(w2, { clientX: 90, clientY: 20, pointerId: 2, pointerType: "mouse" });
    fireEvent.pointerUp(w2, {
      button: 0,
      clientX: 90,
      clientY: 20,
      pointerId: 2,
      pointerType: "mouse",
    });
    expect(w0).toHaveAttribute("data-selected", "true");
    expect(w1).toHaveAttribute("data-selected", "true");
    expect(w2).toHaveAttribute("data-selected", "true");

    // Escape clears, then touch 400ms long-press selects word 4 without swipe
    fireEvent.keyDown(window, { key: "Escape" });
    const w4 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="4"]')!;
    expect(w0).toHaveAttribute("data-selected", "false");
    dispatchTouchEvent(w4, "touchstart", { clientX: 160, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    dispatchTouchEvent(w4, "touchend", { clientX: 160, clientY: 20 });
    expect(w4).toHaveAttribute("data-selected", "true");
  });

  it("10) translates selected words or full phrase in RTL Tajawal Arabic card on double-tap of selected word, honors all clear triggers, and never blocks typing", () => {
    vi.useFakeTimers();
    const story = makeStory({
      sentences: [
        {
          text: "teacher story.",
          startMs: 0,
          endMs: 1500,
          newWords: [],
          arabic: "قصة المعلم.",
        },
        {
          text: "Second.",
          startMs: 1600,
          endMs: 2200,
          newWords: [],
          arabic: null,
        },
      ],
    });
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            words350={MOCK_WORDS_350}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const w0 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="0"]')!;
    const w1 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="1"]')!;

    // Double-click unselected w0 -> selects w0; double-click already-selected w0 -> shows RTL Tajawal card for "teacher"
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });

    const card1 = screen.getByTestId("write-translation-card");
    expect(card1).toHaveAttribute("dir", "rtl");
    expect(card1.className).toContain("bg-[#151315]");
    expect(card1.className).toContain("border-[#262224]");
    expect(card1).toHaveTextContent("معلم");

    // Clicking the card itself does NOT clear selection or close card
    fireEvent.pointerDown(card1);
    expect(screen.getByTestId("write-translation-card")).toBeInTheDocument();

    // Typing still works normally while words are selected and card is open!
    typeWord("tea");
    expect(
      screen.getByTestId("write-active-phrase").querySelectorAll("span.text-\\[\\#2fd37a\\]"),
    ).toHaveLength(3);
    expect(screen.getByTestId("write-translation-card")).toBeInTheDocument();

    // Double-click unselected w1 -> adds w1 -> double-click selected w1 -> full sentence selected => sentence Arabic!
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w1, { clientX: 110, clientY: 20 });
    dispatchPointerTap(w1, { clientX: 110, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w1, { clientX: 110, clientY: 20 });
    dispatchPointerTap(w1, { clientX: 110, clientY: 20 });
    expect(screen.getByTestId("write-translation-card")).toHaveTextContent("قصة المعلم.");

    // Single tap inside phrase clears after 280ms
    fireEvent.pointerDown(w0, { button: 0, clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(w0, { button: 0, clientX: 20, clientY: 20, pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(280);
    });
    expect(screen.queryByTestId("write-translation-card")).not.toBeInTheDocument();
    expect(w0).toHaveAttribute("data-selected", "false");

    // Re-open card then click outside phrase -> clears immediately
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    expect(screen.getByTestId("write-translation-card")).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByTestId("story-cover-card"));
    expect(screen.queryByTestId("write-translation-card")).not.toBeInTheDocument();

    // Re-open card then Escape clears; re-open card then phrase navigation clears
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    expect(screen.getByTestId("write-translation-card")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("write-translation-card")).not.toBeInTheDocument();

    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    expect(screen.getByTestId("write-translation-card")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.queryByTestId("write-translation-card")).not.toBeInTheDocument();
  });

  it("11) leaves zero leaked timers after Write pointer/wheel/touch/transition cleanup, and restores Quick word quiz in Stage 6 Read", () => {
    vi.useFakeTimers();
    const story = MOCK_STORY_PARTS[0]!;
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    const writeView = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const root = screen.getByTestId("step5-write-root");
    const w0 = screen
      .getByTestId("write-active-phrase")
      .querySelector('[data-write-word-idx="0"]')!;
    fireEvent.wheel(root, { deltaY: 60 });
    dispatchTouchEvent(w0, "touchstart", { clientX: 20, clientY: 20 });
    dispatchPointerTap(w0, { clientX: 20, clientY: 20 });
    writeView.unmount();
    expect(vi.getTimerCount()).toBe(0);

    // Stage 6 Read restores Quick word quiz cleanly
    vi.useRealTimers();
    const readFooterStore = createSessionFooterStore();
    const onUpsertWord = vi.fn(async () => {});
    const readView = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: readFooterStore.setFooterState }}>
          <StageStep5ReadAndType
            stageMode="read"
            stepNumber={6}
            story={story}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            myWords={[]}
            pickedWords={["morning"]}
            audioSpeed={1}
            showArabic={true}
            onChangeSpeed={vi.fn()}
            onUpsertWord={onUpsertWord}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={readFooterStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const quizBtn = screen.getByRole("button", { name: /Quick word quiz/i });
    fireEvent.click(quizBtn);
    const quizDialog = screen.getByRole("dialog", { name: /Quick word quiz/i });
    expect(quizDialog).toHaveTextContent(/Quick word quiz/i);
    expect(quizDialog).toHaveTextContent(/morning/i);

    const firstOpt = within(quizDialog).getByRole("button", { name: /^1\./ }) as HTMLButtonElement;
    expect(firstOpt.disabled).toBe(false);
    fireEvent.click(firstOpt);
    expect(firstOpt.disabled).toBe(true);
    expect(onUpsertWord).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Close word quiz/i }));
    expect(screen.queryByRole("dialog", { name: /Quick word quiz/i })).not.toBeInTheDocument();
    readView.unmount();
  });
});
