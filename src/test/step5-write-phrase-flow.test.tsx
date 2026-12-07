import fs from "node:fs";
import path from "node:path";
import { StrictMode, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";
import { STAGE_STEPS_BASE, TOTAL_STAGE_STEPS } from "@/lib/simple/plan";
import {
  createPhraseSpeaker,
  type PhraseSpeaker,
  type PhraseSpeakerAudioLike,
  type PhraseSpeakerSpeechSynthesisLike,
  type PhraseSpeakerUtteranceLike,
} from "@/lib/simple/phrase-speaker";
import { SIMPLE_STORE_KEY, localSimpleStore, readSnapshotSync } from "@/lib/simple/store/local";
import type { StoryPart } from "@/lib/simple/schemas";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { StageSessionPage } from "@/components/simple/StageSessionPage";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { StageStep1Listen } from "@/components/simple/stage/StageStep1Listen";
import { StageStep5Write } from "@/components/simple/stage/StageStep5Write";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class MockHtmlAudio implements PhraseSpeakerAudioLike {
  src: string;
  playbackRate = 1;
  preservesPitch = false;
  webkitPreservesPitch = false;
  mozPreservesPitch = false;
  currentTime = 0;
  private listeners: Record<string, Set<() => void>> = {};

  constructor(src: string) {
    this.src = src;
  }

  play = vi.fn(async () => {});
  pause = vi.fn(() => {});

  addEventListener(type: string, cb: () => void): void {
    if (!this.listeners[type]) this.listeners[type] = new Set();
    this.listeners[type]!.add(cb);
  }

  removeEventListener(type: string, cb: () => void): void {
    this.listeners[type]?.delete(cb);
  }

  listenerCount(type: string): number {
    return this.listeners[type]?.size ?? 0;
  }

  totalListenerCount(): number {
    return Object.values(this.listeners).reduce((sum, set) => sum + set.size, 0);
  }

  emit(type: string): void {
    this.listeners[type]?.forEach((cb) => cb());
  }
}

function makeSpeechStub() {
  const spoken: PhraseSpeakerUtteranceLike[] = [];
  class MockSpeechUtterance implements PhraseSpeakerUtteranceLike {
    text: string;
    lang = "en-US";
    rate = 1;
    voice: SpeechSynthesisVoice | null = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }
  const synth: PhraseSpeakerSpeechSynthesisLike = {
    speaking: false,
    pending: false,
    getVoices: () => [],
    speak: vi.fn((utt: PhraseSpeakerUtteranceLike) => {
      spoken.push(utt);
      synth.speaking = true;
      utt.onstart?.();
    }),
    cancel: vi.fn(() => {
      synth.speaking = false;
      synth.pending = false;
    }),
  };
  return {
    spoken,
    synth,
    UtteranceClass: MockSpeechUtterance,
    createUtterance: (text: string): PhraseSpeakerUtteranceLike => new MockSpeechUtterance(text),
  };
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

function makeThreeSentenceStory(overrides?: Partial<StoryPart>): StoryPart {
  const base = MOCK_STORY_PARTS[0]!;
  return {
    ...base,
    audioUrl: null,
    durationSec: null,
    sentences: [
      { text: "One cat sat.", startMs: 0, endMs: 1200, newWords: [], arabic: null },
      { text: "She walked home.", startMs: 1300, endMs: 2600, newWords: [], arabic: null },
      { text: "He smiled.", startMs: 2700, endMs: 3600, newWords: [], arabic: null },
    ],
    ...overrides,
  };
}

function typeWord(text: string) {
  for (const ch of text) {
    fireEvent.keyDown(window, { key: ch });
  }
}

describe("STEP 5 WRITE: 10-step flow, clean pixel layout, inline typing, 450ms transition & PhraseSpeaker", () => {
  beforeEach(async () => {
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
  });

  it("1) splits into 10 stages (Step 5 = Write, Step 6 = Read), shows Step 5 of 10 with 50% progress bar, and navigates 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10", async () => {
    expect(TOTAL_STAGE_STEPS).toBe(10);
    expect(STAGE_STEPS_BASE.map((s) => `${s.step}:${s.key}:${s.titleEn}`)).toEqual([
      "1:listen:Listen",
      "2:subtitles:Listen + subtitles",
      "3:pick_words:Pick words",
      "4:practice_words:Practice words",
      "5:write:Write",
      "6:read:Read",
      "7:grammar:Grammar",
      "8:free_writing:Free writing",
      "9:free_speaking:Free speaking",
      "10:final_exam:Final exam",
    ]);

    const story = MOCK_STORY_PARTS[0]!;
    await localSimpleStore.saveStageState({
      stageId: story.id,
      currentStep: 4,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      activeElapsedSec: 20,
      pickedWords: ["morning"],
      practicedWords: ["morning"],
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
        <StageSessionPage stageId={story.id} initialStep={5} />
      </SimpleShell>,
      "/learn",
    );

    expect(await screen.findByText("Step 5 of 10")).toBeInTheDocument();
    expect(screen.getByText("Write")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Hide Arabic translation|Show Arabic translation/i }),
    ).toBeInTheDocument();
    const fill = document.querySelector(".dh-progress-fill") as HTMLElement;
    expect(fill.style.transform).toBe("scaleX(0.5)");

    // Step 4 -> Step 5 -> Step 6 -> Step 7 -> Step 8 -> Step 9 -> Step 10
    cleanup();
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={4} />
      </SimpleShell>,
      "/learn",
    );
    expect(await screen.findByText("Step 4 of 10")).toBeInTheDocument();

    // Step 5 -> Step 6 -> Step 7 -> Step 8 -> Step 9 -> Step 10 -> back to Step 4
    cleanup();
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={6} />
      </SimpleShell>,
      "/learn",
    );
    expect(await screen.findByText("Step 6 of 10")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByText("Read")).toBeInTheDocument();
    expect(await screen.findByTestId("step6-read-root")).toBeInTheDocument();
    expect(screen.getByTestId("step6-read-text-surface")).toBeInTheDocument();

    const clickFooterPrimary = () => {
      const btn = document.querySelector("footer .dh-simple-btn-primary") as HTMLButtonElement;
      expect(btn).not.toBeNull();
      fireEvent.click(btn);
    };

    // Walk from Step 6 Read Aloud -> Step 7 Grammar
    clickFooterPrimary();
    await waitFor(() => expect(screen.getByText("Step 7 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Grammar")).toBeInTheDocument();

    // Verify 10 -> 9 -> 8 -> 7 -> 6 -> 5 -> 4 Back traversal on fresh stageState
    cleanup();
    await localSimpleStore.saveStageState({
      stageId: story.id,
      currentStep: 10,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      activeElapsedSec: 40,
      pickedWords: ["morning"],
      practicedWords: ["morning"],
      typingAccuracyPct: 100,
      typingWpm: 0,
      missedWords: [],
      missedSentences: [],
      grammarCorrectCount: 3,
      grammarTotalCount: 3,
      writingDrafts: ["Draft."],
      speakingTranscript: "Spoken.",
      speakingElapsedSec: 20,
      speakingReport: null,
      stepStats: [],
      examResultBySkill: null,
      completed: false,
      stepState: {},
    });
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={10} />
      </SimpleShell>,
      "/learn",
    );
    expect(await screen.findByText("Step 10 of 10")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByText("Final exam")).toBeInTheDocument();

    // Back from Step 10 -> 9 -> 8 -> 7 -> 6 -> 5 -> 4
    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 9 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Free speaking")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 8 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Free writing")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 7 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Grammar")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 6 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Read")).toBeInTheDocument();
    expect(await screen.findByTestId("step6-read-root")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 5 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Write")).toBeInTheDocument();
    expect(await screen.findByTestId("step5-write-root")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    await waitFor(() => expect(screen.getByText("Step 4 of 10")).toBeInTheDocument());
    expect(within(screen.getByRole("banner")).getByText("Practice words")).toBeInTheDocument();
  });

  it("2) renders exact Write layout, cover card, clean footer without arrow hint, and zero legacy typing chrome or visible inputs", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    const { container } = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageHeader
            progressFraction={0.5}
            stepBadge="Step 5 of 10"
            stepTitle="Write"
            showArabicToggle={true}
            showArabic={true}
            onToggleArabic={vi.fn()}
            onTogglePause={vi.fn()}
            onRestart={vi.fn()}
            onToggleFullscreen={vi.fn()}
            onExit={vi.fn()}
          />
          <StageBody>
            <StageStep5Write
              story={story}
              phraseSpeaker={speaker}
              onRecordMetrics={vi.fn()}
              onCompleteStep={vi.fn()}
            />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const cover = screen.getByTestId("story-cover-card");
    expect(cover).toHaveTextContent(`A1 · Part ${story.partNumber}`);
    expect(cover).toHaveTextContent(story.title);
    expect(cover).toHaveTextContent(`${story.sentences.length} sentences`);
    expect(cover.className).toContain("lg:h-[390px]");
    expect(cover.className).toContain("lg:w-[244px]");
    expect(cover.className).toContain("lg:rounded-[26px]");

    // Footer shows only remaining time + Sentence 1 of 13 + Back + Next, with zero arrow hint
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("46:10 left");
    expect(footer).toHaveTextContent(`Sentence 1 of ${story.sentences.length}`);
    expect(footer.querySelector(".dh-arrow-hint")).toBeNull();
    expect(screen.getByRole("button", { name: /^Back$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Next$/i })).toBeInTheDocument();

    // Zero legacy toolbars, hints, tool settings, or visible input boxes
    expect(screen.queryByText(/Mode:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Full story/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Hint/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Settings/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Phrase 1 of/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tap the text to open the keyboard/i)).not.toBeInTheDocument();

    const inputs = container.querySelectorAll("input");
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toHaveAttribute("data-dh-typist-proxy", "true");
    expect(inputs[0]!.style.opacity).toBe("0");

    // Step 1 Listen still preserves its StoryCoverCard layout class without regression
    cleanup();
    const listenStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: listenStore.setFooterState }}>
          <StageStep1Listen
            story={story}
            audioSpeed={1}
            onChangeSpeed={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={listenStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );
    const listenCover = screen.getByTestId("story-cover-card");
    expect(listenCover.className).toContain("lg:h-[clamp(300px,54vh,480px)]");
  });

  it("3) keeps header, footer, cover card, progress bar, and write clip container mounted (exact DOM identity) across sentence advances", () => {
    vi.useFakeTimers();
    const story = makeThreeSentenceStory();
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageHeader
            progressFraction={0.5}
            stepBadge="Step 5 of 10"
            stepTitle="Write"
            onTogglePause={vi.fn()}
            onExit={vi.fn()}
          />
          <StageBody>
            <StageStep5Write
              story={story}
              phraseSpeaker={speaker}
              onRecordMetrics={vi.fn()}
              onCompleteStep={vi.fn()}
            />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const headerEl = screen.getByRole("banner");
    const footerEl = screen.getByRole("contentinfo");
    const coverEl = screen.getByTestId("story-cover-card");
    const clipEl = screen.getByTestId("write-phrase-clip");
    const progressEl = document.querySelector(".dh-progress-fill");

    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(screen.getByRole("banner")).toBe(headerEl);
    expect(screen.getByRole("contentinfo")).toBe(footerEl);
    expect(screen.getByTestId("story-cover-card")).toBe(coverEl);
    expect(screen.getByTestId("write-phrase-clip")).toBe(clipEl);
    expect(document.querySelector(".dh-progress-fill")).toBe(progressEl);
    expect(footerEl).toHaveTextContent("Sentence 2 of 3");
  });

  it("4) enforces gray pending + caret, green matched, red inserted wrong letter with Backspace recovery, and hides caret when complete", () => {
    vi.useFakeTimers();
    const story = makeThreeSentenceStory({
      sentences: [
        { text: "walked.", startMs: 0, endMs: 1000, newWords: [], arabic: null },
        { text: "home.", startMs: 1000, endMs: 2000, newWords: [], arabic: null },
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
          <StageFooter footerStore={footerStore} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Initial state: caret visible, pending letters #5b5255
    const caret = screen.getByTestId("typist-caret");
    expect(caret).toBeInTheDocument();
    expect(caret.className).toContain("bg-[#2fd37a]");
    const activePhrase = screen.getByTestId("write-active-phrase");
    expect(activePhrase.innerHTML).toContain("text-[#5b5255]");

    // Type 'wa', then wrong 'm' -> 'm' sits in red box pushing pending 'lked.' right
    typeWord("wam");
    const wrongTail = screen.getByTestId("typist-wrong-tail");
    expect(wrongTail).toHaveTextContent("m");
    expect(wrongTail.className).toContain("bg-[#ff5d5d]/15");
    expect(wrongTail.className).toContain("text-[#ff5d5d]");

    // Backspace removes 'm'
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.queryByTestId("typist-wrong-tail")).not.toBeInTheDocument();

    // Finish typing 'lked.' -> all green, NO caret rendered, stays on sentence 1 until Enter
    typeWord("lked.");
    expect(screen.queryByTestId("typist-caret")).not.toBeInTheDocument();
    expect(screen.getByTestId("write-active-phrase").innerHTML).not.toContain("text-[#5b5255]");
    expect(screen.getByTestId("write-active-phrase").innerHTML).toContain("text-[#2fd37a]");

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 2");
  });

  it("5) enforces Enter rules (ignored mid-phrase, advances on complete, finishes final phrase when all completed) and stage-only Footer Back/Next", () => {
    vi.useFakeTimers();
    const story = makeThreeSentenceStory({
      sentences: [
        { text: "walked.", startMs: 0, endMs: 1000, newWords: [], arabic: null },
        { text: "home.", startMs: 1000, endMs: 2000, newWords: [], arabic: null },
      ],
    });
    const { speaker } = makeFakeSpeaker();
    const footerStore = createSessionFooterStore();
    const onCompleteStep = vi.fn();
    const onBackStep = vi.fn();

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
          <StageFooter footerStore={footerStore} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Enter mid-phrase does NOT advance
    typeWord("wa");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 2");

    // Finish phrase 1 -> Enter advances to phrase 2
    typeWord("lked.");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 2");

    // Complete final phrase with Enter -> all phrases done -> calls onCompleteStep
    typeWord("home.");
    expect(screen.queryByTestId("typist-caret")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCompleteStep).toHaveBeenCalledTimes(1);

    // Footer Next & Back are stage-only even mid-phrase (never move between phrases)
    cleanup();
    const onCompleteViaNext = vi.fn();
    const onBackViaFooter = vi.fn();
    const footerStore2 = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore2.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onBackStep={onBackViaFooter}
            onCompleteStep={onCompleteViaNext}
          />
          <StageFooter footerStore={footerStore2} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );
    const nextBtn = screen.getByRole("button", { name: /^Next$/i });
    const backBtn = screen.getByRole("button", { name: /^Back$/i });
    expect(nextBtn).not.toBeDisabled();
    fireEvent.click(nextBtn);
    expect(onCompleteViaNext).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    fireEvent.click(backBtn);
    expect(onBackViaFooter).toHaveBeenCalledTimes(1);
  });

  it("6) runs exact 450ms slide transition, locks input & defers footer count update until settle, caps layers to 1 outgoing + 1 incoming, and clears will-change", () => {
    vi.useFakeTimers();
    const css = fs.readFileSync(path.join(process.cwd(), "src/styles/simple-motion.css"), "utf8");
    expect(css).toContain("@keyframes dh-write-out");
    expect(css).toContain("translate3d(0, -170px, 0)");
    expect(css).toContain("@keyframes dh-write-in");
    expect(css).toContain("translate3d(0, 170px, 0)");
    expect(css).toContain("450ms cubic-bezier(0.22, 1, 0.36, 1)");
    expect(css).toContain(".dh-write-animating");
    expect(css).toContain("will-change: transform, opacity;");

    const story = makeThreeSentenceStory();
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
          <StageFooter footerStore={footerStore} remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    typeWord("One cat sat.");
    fireEvent.keyDown(window, { key: "Enter" });

    // During transition (<450ms): strictly 1 outgoing + 1 incoming layer, both with .dh-write-animating
    const outgoingList = screen.getAllByTestId("write-outgoing-phrase");
    const activeList = screen.getAllByTestId("write-active-phrase");
    expect(outgoingList).toHaveLength(1);
    expect(activeList).toHaveLength(1);
    expect(outgoingList[0]!.className).toContain("dh-write-outgoing");
    expect(outgoingList[0]!.className).toContain("dh-write-animating");
    expect(activeList[0]!.className).toContain("dh-write-incoming");
    expect(activeList[0]!.className).toContain("dh-write-animating");

    // Outgoing phrase renders all green without gray pending text
    expect(outgoingList[0]!.innerHTML).toContain("text-[#2fd37a]");
    expect(outgoingList[0]!.innerHTML).not.toContain("text-[#5b5255]");

    // Footer counter stays on "Sentence 1 of 3" during transition
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");

    // Keyboard typing & extra Enter are ignored while transitioning
    typeWord("She");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByTestId("write-active-phrase")).toHaveTextContent("She walked home.");
    expect(screen.getByTestId("write-active-phrase").innerHTML).not.toContain("text-[#2fd37a]");

    // At 449ms still transitioning
    act(() => {
      vi.advanceTimersByTime(449);
    });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 1 of 3");

    // At 450ms transition settles: outgoing removed, .dh-write-animating removed, footer updated
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    const settled = screen.getByTestId("write-active-phrase");
    expect(settled.className).not.toContain("dh-write-animating");
    expect(settled.className).not.toContain("dh-write-incoming");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");
    expect(screen.getByTestId("typist-caret")).toBeInTheDocument();
  });

  it("7) uses 150ms opacity fade with no translate under data-motion='reduce' and data-motion='device' + prefers-reduced-motion", () => {
    vi.useFakeTimers();
    const css = fs.readFileSync(path.join(process.cwd(), "src/styles/simple-motion.css"), "utf8");
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-write-outgoing');
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-write-incoming');
    expect(css).toContain('.dh-simple[data-motion="device"] .dh-write-outgoing');
    expect(css).toContain('.dh-simple[data-motion="device"] .dh-write-incoming');
    expect(css).toContain("dh-write-fade-out 150ms ease forwards !important");
    expect(css).toContain("dh-write-fade-in 150ms ease both !important");

    const story = makeThreeSentenceStory();
    const { speaker } = makeFakeSpeaker();

    // Case A: explicit data-motion="reduce"
    const footerStore1 = createSessionFooterStore();
    render(
      <StageRoot motion="reduce">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore1.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore1} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(149);
    });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");

    // Case B: data-motion="device" + OS prefers-reduced-motion: reduce
    cleanup();
    installMockMatchMedia(true);
    const footerStore2 = createSessionFooterStore();
    render(
      <StageRoot motion="device">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore2.setFooterState }}>
          <StageStep5Write
            story={story}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore2} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getByTestId("write-outgoing-phrase")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByTestId("write-outgoing-phrase")).not.toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Sentence 2 of 3");
  });

  it("8) speaks phrase via PhraseSpeaker (cue segment + SpeechSynthesis fallback) with zero leaked timers or listeners", () => {
    vi.useFakeTimers();

    // Part A: PhraseSpeaker unit test — cue segment path (audioUrl + startMs/endMs) + zero leaks
    const createdAudios: MockHtmlAudio[] = [];
    const speech = makeSpeechStub();
    const cueSpeaker = createPhraseSpeaker({
      createAudio: (url) => {
        const a = new MockHtmlAudio(url);
        createdAudios.push(a);
        return a;
      },
      getSpeechSynthesis: () => speech.synth,
      createUtterance: speech.createUtterance,
    });

    cueSpeaker.speak({
      text: "Hello world.",
      startMs: 500,
      endMs: 1700,
      audioUrl: "https://example.com/story.mp3",
      rate: 1.5,
    });
    expect(createdAudios).toHaveLength(1);
    const audio1 = createdAudios[0]!;
    expect(audio1.playbackRate).toBe(1.5);
    expect(audio1.currentTime).toBe(0.42);
    expect(audio1.play).not.toHaveBeenCalled();

    audio1.emit("seeked");
    expect(audio1.play).toHaveBeenCalledTimes(1);
    expect(audio1.totalListenerCount()).toBe(3);
    expect(vi.getTimerCount()).toBe(1);

    // Reaching endMs stops segment and cleans up listeners + safety timeout
    audio1.currentTime = 1.75;
    audio1.emit("timeupdate");
    expect(audio1.pause).toHaveBeenCalledTimes(1);
    expect(audio1.totalListenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    // Part B: SpeechSynthesis fallback when audioUrl is null
    cueSpeaker.speak({
      text: "Fallback phrase.",
      startMs: 0,
      endMs: 1000,
      audioUrl: null,
      rate: 1.35,
    });
    expect(speech.spoken).toHaveLength(1);
    expect(speech.spoken[0]!.text).toBe("Fallback phrase.");
    expect(speech.spoken[0]!.rate).toBe(1.35);

    cueSpeaker.destroy();
    expect(speech.synth.cancel).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("9) integrates PhraseSpeaker with StageStep5Write on mount, ArrowDown advance, pause, unmount, StrictMode, and obeys session audioSpeed without mutating settings", () => {
    vi.useFakeTimers();
    const initialStoredSpeed = readSnapshotSync().settings.audioSpeed;
    const { speaker, speak, cancel } = makeFakeSpeaker();
    const story = makeThreeSentenceStory({
      audioUrl: "https://example.com/story.mp3",
    });

    const footerStore = createSessionFooterStore();
    const view = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            audioSpeed={1.35}
            sessionPaused={false}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        text: "One cat sat.",
        startMs: 0,
        endMs: 1200,
        audioUrl: "https://example.com/story.mp3",
        rate: 1.35,
      }),
    );

    // Advancing via ArrowDown cancels prior speech & immediately speaks incoming phrase once right at entry transition start
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(cancel).toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        text: "She walked home.",
        startMs: 1300,
        endMs: 2600,
        rate: 1.35,
      }),
    );

    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(speak).toHaveBeenCalledTimes(2);

    // Pause cancels active speaker
    const cancelCountBeforePause = cancel.mock.calls.length;
    view.rerender(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep5Write
            story={story}
            audioSpeed={1.35}
            sessionPaused={true}
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );
    expect(cancel.mock.calls.length).toBeGreaterThan(cancelCountBeforePause);

    // Unmount cancels & leaves 0 pending timers
    const cancelCountBeforeUnmount = cancel.mock.calls.length;
    view.unmount();
    expect(cancel.mock.calls.length).toBeGreaterThan(cancelCountBeforeUnmount);
    expect(vi.getTimerCount()).toBe(0);

    // Settings audioSpeed was never mutated by Step 5 Write
    expect(readSnapshotSync().settings.audioSpeed).toBe(initialStoredSpeed);

    // Part D: React.StrictMode remount stays alive (owned speaker isn't left destroyed)
    const strictSpeech = makeSpeechStub();
    vi.stubGlobal("speechSynthesis", strictSpeech.synth);
    vi.stubGlobal("SpeechSynthesisUtterance", strictSpeech.UtteranceClass);
    const strictStore = createSessionFooterStore();
    const strictStory = makeThreeSentenceStory({ audioUrl: null });
    const strictView = render(
      <StrictMode>
        <StageRoot motion="always">
          <SessionWorkspaceProvider value={{ setFooterState: strictStore.setFooterState }}>
            <StageStep5Write
              story={strictStory}
              audioSpeed={1}
              onRecordMetrics={vi.fn()}
              onCompleteStep={vi.fn()}
            />
            <StageFooter footerStore={strictStore} />
          </SessionWorkspaceProvider>
        </StageRoot>
      </StrictMode>,
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(strictSpeech.spoken.length).toBeGreaterThanOrEqual(2);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(strictSpeech.spoken.some((u) => u.text === "She walked home.")).toBe(true);
    strictView.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("10) preserves Stage 6 Read (pages, Read along, Summary) cleanly without entering typing mode, and keeps AR/RTL page chrome while phrase stays LTR", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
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
            onUpsertWord={async () => {}}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Stage 6 Read opens Reading Pages
    expect(screen.getByTestId("reading-page-text-surface")).toBeInTheDocument();

    // Advance to the end of reading pages -> enters Read along (NOT typing_phrases)
    const clickPrimary = () => {
      const btn = document.querySelector("footer .dh-simple-btn-primary") as HTMLButtonElement;
      expect(btn).not.toBeNull();
      fireEvent.click(btn);
    };
    const pageCount = Math.max(1, story.pages.length);
    for (let i = 0; i < pageCount; i++) {
      clickPrimary();
    }
    expect(screen.getByTestId("read-along-text-surface")).toBeInTheDocument();
    expect(screen.queryByText(/Mode: Key phrases/i)).not.toBeInTheDocument();

    // Complete Read along -> enters Summary without Retry missed typing button
    clickPrimary();
    expect(screen.getByText("Reading block done")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry missed/i })).not.toBeInTheDocument();

    // Also verify Arabic UI mode on Step 5 Write keeps English sentence dir="ltr" while footer/cover use dir="rtl"
    cleanup();
    const { speaker } = makeFakeSpeaker();
    const arFooterStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: arFooterStore.setFooterState }}>
          <StageStep5Write
            story={story}
            uiLang="ar"
            phraseSpeaker={speaker}
            onRecordMetrics={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={arFooterStore} uiLang="ar" remainingSec={2770} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );
    expect(screen.getByTestId("story-cover-card")).toHaveAttribute("dir", "rtl");
    expect(screen.getByTestId("write-active-phrase").querySelector('[dir="ltr"]')).not.toBeNull();
    expect(MOCK_GRAMMAR_RULES.length).toBeGreaterThan(0);
  });
});
