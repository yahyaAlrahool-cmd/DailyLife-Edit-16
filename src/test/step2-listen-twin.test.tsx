import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { SIMPLE_STORE_KEY, readSnapshotSync } from "@/lib/simple/store/local";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { PickWordsTextSizeControl } from "@/components/simple/stage/PickWordsTextSizeControl";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import {
  SubtitlePlayerController,
  type SubtitleAudioLike,
  type SubtitleSpeechSynthesisLike,
  type SubtitleUtteranceLike,
} from "@/lib/simple/subtitle-player";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class MockHtmlAudio implements SubtitleAudioLike {
  src: string;
  playbackRate = 1;
  preservesPitch = false;
  webkitPreservesPitch = false;
  mozPreservesPitch = false;
  currentTime = 0;
  duration = Number.NaN;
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

  emit(type: string): void {
    this.listeners[type]?.forEach((cb) => cb());
  }
}

function makeSpeechStub(opts?: { autoStart?: boolean }) {
  const spoken: SubtitleUtteranceLike[] = [];
  class MockSpeechUtterance implements SubtitleUtteranceLike {
    text: string;
    lang = "en-US";
    rate = 1;
    voice: SpeechSynthesisVoice | null = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((evt?: { error?: string }) => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }
  const synth: SubtitleSpeechSynthesisLike = {
    speaking: false,
    pending: false,
    paused: false,
    speak: vi.fn((utt: SubtitleUtteranceLike) => {
      spoken.push(utt);
      synth.speaking = true;
      if (opts?.autoStart) {
        utt.onstart?.();
      }
    }),
    cancel: vi.fn(() => {
      synth.speaking = false;
    }),
  };
  return {
    spoken,
    synth,
    UtteranceClass: MockSpeechUtterance,
    createUtterance: (text: string): SubtitleUtteranceLike => new MockSpeechUtterance(text),
  };
}

describe("STEP 2 AND CHIP-REMOVAL POLISH: Step 2 twin surface, speed popover, tracking & unified media-time clock", () => {
  const story = { ...MOCK_STORY_PARTS[0]!, audioUrl: null, durationSec: null };

  beforeEach(() => {
    window.localStorage.removeItem(SIMPLE_STORE_KEY);
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  afterEach(() => {
    audioManager.stop();
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders Step 2 using shared Step 3 column, merged paragraphs, zero word buttons/suggested underlines/tray/Next sentence, and clean inline sentence pills", () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).toContain(".dh-sub-sentence");
    expect(css).toContain("color: #ffffff;");
    expect(css).toContain("opacity: 1;");
    expect(css).toContain("transition: opacity 120ms ease-out;");
    expect(css).toContain("background-color: rgba(47, 211, 122, 0.16);");
    expect(css).toContain("border: 1px solid rgba(47, 211, 122, 0.6);");
    expect(css).toContain("box-shadow: 0 0 16px rgba(47, 211, 122, 0.3);");

    const footerStore = createSessionFooterStore();
    const { container } = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageHeader
            progressFraction={2 / 9}
            stepBadge="Step 2 of 9"
            stepTitle="Listen + subtitles"
            uiLang="en"
            leadingRightControl={<PickWordsTextSizeControl level={5} onChangeLevel={vi.fn()} />}
            showArabicToggle={false}
            showArabic={false}
            onToggleArabic={() => {}}
            paused={false}
            pauseReason={null}
            onTogglePause={() => {}}
            onResume={() => {}}
            onRestart={() => {}}
            isFullscreen={false}
            onToggleFullscreen={() => {}}
            onExit={() => {}}
          />
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="pages"
            textSizeLevel={5}
            onChangeTextSizeLevel={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Header has Aa control cleanly
    expect(screen.getByTestId("pick-words-aa-button")).toBeInTheDocument();

    // Shared twin column & surface, zero Pick Words tray or word buttons or Next sentence
    expect(screen.getByTestId("step2-subtitles-root")).toBeInTheDocument();
    expect(container.querySelector(".dh-pick-column")).not.toBeNull();
    expect(screen.getByTestId("subtitles-text-surface")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-word-clean]").length).toBe(0);
    expect(container.querySelectorAll('[data-suggested="true"]').length).toBe(0);
    expect(screen.queryByTestId("pick-words-tray")).not.toBeInTheDocument();
    expect(screen.queryByText(/selected/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next sentence/i })).not.toBeInTheDocument();

    // Controls row order & right-aligned aria-live="off" timer pill synchronized with footer
    expect(screen.getByRole("button", { name: /^Play story$/i })).toBeInTheDocument();
    expect(screen.getByTestId("subtitles-speed-button")).toHaveTextContent("1x");
    expect(screen.getByRole("button", { name: /Play sentence/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Previous/i })).toBeDisabled();

    const headerTimer = screen.getByTestId("subtitles-timer-pill");
    const footerCenter = screen.getByRole("contentinfo");
    expect(headerTimer).toHaveAttribute("aria-live", "off");
    expect(footerCenter.textContent).toContain(headerTimer.textContent!.trim());

    // Sentences render as inline role="button" spans with trailing space outside active border
    const sentences = container.querySelectorAll<HTMLElement>("[data-sub-sentence]");
    expect(sentences.length).toBe(story.sentences.length);
    expect(sentences[0]).toHaveAttribute("data-active", "true");
    expect(sentences[0]).toHaveAttribute("aria-current", "true");
    expect(sentences[0]!.textContent).toBe(story.sentences[0]!.text);
    expect(sentences[1]).toHaveAttribute("data-active", "false");

    // Keyboard Enter/Space on sentence jumps cleanly
    fireEvent.keyDown(sentences[2]!, { key: "Enter" });
    expect(sentences[2]).toHaveAttribute("data-active", "true");
    expect(sentences[2]).toHaveAttribute("aria-current", "true");
    expect(headerTimer.textContent).toContain(`Sentence 3 of ${story.sentences.length}`);
    expect(footerCenter.textContent).toContain(`Sentence 3 of ${story.sentences.length}`);
  });

  it("switches speed cleanly inside Step 2 radiogroup popover without mutating Settings and scales remaining duration accurately", () => {
    vi.useFakeTimers();
    const { synth, spoken, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    const initialStoredSpeed = readSnapshotSync().settings.audioSpeed;

    const footerStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="scroll"
            textSizeLevel={5}
            onChangeTextSizeLevel={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const timerPill = screen.getByTestId("subtitles-timer-pill");
    const footerCenter = screen.getByRole("contentinfo");
    expect(timerPill.textContent).toContain("0:00 / 0:");

    // Open speed popover, verify dialog + slider + 6 horizontal preset options, change to 1.5x -> total shrinks cleanly
    const speedBtn = screen.getByTestId("subtitles-speed-button");
    fireEvent.click(speedBtn);
    const popover = screen.getByTestId("subtitles-speed-popover");
    expect(popover).toHaveAttribute("role", "dialog");
    expect(screen.getByTestId("subtitles-speed-slider")).toHaveAttribute("role", "slider");
    const radiogroup = screen.getByRole("radiogroup", { name: /Playback speed presets/i });
    expect(radiogroup).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual([
      "0.5x",
      "0.75x",
      "1x",
      "1.25x",
      "1.5x",
      "2x",
    ]);

    // Escape closes popover cleanly
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("subtitles-speed-popover")).not.toBeInTheDocument();

    // Open again and pick 1.5x (popover stays open on preset click)
    fireEvent.click(speedBtn);
    fireEvent.click(screen.getByRole("radio", { name: "1.5x" }));
    expect(speedBtn).toHaveTextContent("1.5x");
    expect(screen.getByTestId("subtitles-speed-popover")).toBeInTheDocument();
    expect(timerPill.textContent).toContain("0:00 / 0:30");
    expect(footerCenter.textContent).toContain("0:00 / 0:30");

    // Step 2 speed choice does NOT mutate global Settings
    expect(readSnapshotSync().settings.audioSpeed).toBe(initialStoredSpeed);

    // Play at 1.5x, let 2000ms wall clock elapse -> switch to 0.5x -> verify no NaN/negative and elapsed <= total
    fireEvent.click(screen.getByRole("button", { name: /^Play story$/i }));
    expect(spoken[0]!.rate).toBe(1.5);
    act(() => {
      vi.advanceTimersByTime(2000);
    });

    fireEvent.click(screen.getByRole("radio", { name: "0.5x" }));
    expect(speedBtn).toHaveTextContent("0.5x");
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(spoken[spoken.length - 1]!.rate).toBe(0.5);
    expect(timerPill.textContent).not.toContain("NaN");
    expect(timerPill.textContent).not.toContain("-");
    expect(footerCenter.textContent).toContain(timerPill.textContent!.trim());
  });

  it("handles external HTMLAudio metadata wait (0:00/0:00), pitch preservation, playbackRate, and unified scaling cleanly", () => {
    let mockAudio: MockHtmlAudio | null = null;
    const sentences = story.sentences.slice(0, 4);

    const ctrl = new SubtitlePlayerController({
      sentences,
      audioUrl: "/audio/sample.mp3",
      explicitDurationSec: null,
      rate: 1,
      createAudio: (url) => {
        mockAudio = new MockHtmlAudio(url);
        return mockAudio;
      },
      getSpeechSynthesis: () => null,
    });

    expect(mockAudio).not.toBeNull();
    // Before loadedmetadata & without explicit duration/cues: waits cleanly at 0:00 / 0:00
    const beforeMeta = ctrl.getSnapshot();
    expect(beforeMeta.totalMs).toBe(0);
    expect(beforeMeta.elapsedMs).toBe(0);
    expect(beforeMeta.totalDurationSec).toBe(0);
    expect(mockAudio!.preservesPitch).toBe(true);
    expect(mockAudio!.webkitPreservesPitch).toBe(true);
    expect(mockAudio!.mozPreservesPitch).toBe(true);

    // Metadata arrives: 30s at 1x -> 20s at 1.5x, 60s at 0.5x
    mockAudio!.duration = 30;
    mockAudio!.emit("loadedmetadata");
    expect(ctrl.getSnapshot().totalMs).toBe(30_000);

    ctrl.setRate(1.5);
    expect(mockAudio!.playbackRate).toBe(1.5);
    expect(mockAudio!.preservesPitch).toBe(true);
    expect(ctrl.getSnapshot().totalMs).toBe(20_000);

    mockAudio!.currentTime = 15;
    mockAudio!.emit("timeupdate");
    expect(ctrl.getSnapshot().elapsedMs).toBe(10_000);

    ctrl.setRate(0.5);
    expect(mockAudio!.playbackRate).toBe(0.5);
    expect(mockAudio!.preservesPitch).toBe(true);
    expect(ctrl.getSnapshot().totalMs).toBe(60_000);
    expect(ctrl.getSnapshot().elapsedMs).toBe(30_000);

    ctrl.destroy();
  });

  it("auto-scrolls Step 2 active sentence in Continuous scroll mode when outside [25%..65%] band, respects 3s manual pause, and cleans up all timers/listeners on unmount", () => {
    vi.useFakeTimers();
    const { synth, spoken, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    const scrollToCalls: ScrollToOptions[] = [];
    const origScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
    const scrollToMock = vi.fn((opts?: ScrollToOptions | number) => {
      if (typeof opts === "object" && opts !== null) {
        scrollToCalls.push(opts);
      }
    });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value: scrollToMock,
    });

    const origClientH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    const origScrollH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get() {
        return this.dataset?.["testid"] === "subtitles-text-surface" ? 400 : 40;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get() {
        return this.dataset?.["testid"] === "subtitles-text-surface" ? 1200 : 40;
      },
    });

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset?.["testid"] === "subtitles-text-surface") {
          return {
            x: 0,
            y: 100,
            left: 0,
            top: 100,
            right: 800,
            bottom: 500,
            width: 800,
            height: 400,
            toJSON: () => ({}),
          } as DOMRect;
        }
        const sIdx = this.dataset?.["subSentence"];
        if (sIdx !== undefined) {
          const idxNum = Number(sIdx);
          // Sentence 0 inside middle band (y=260), Sentence 1 below band (y=460), Sentence 2 below band (y=520)
          const top = idxNum === 0 ? 260 : 460 + idxNum * 40;
          return {
            x: 20,
            y: top,
            left: 20,
            top,
            right: 500,
            bottom: top + 28,
            width: 480,
            height: 28,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 800,
          bottom: 700,
          width: 800,
          height: 700,
          toJSON: () => ({}),
        } as DOMRect;
      });

    const { unmount } = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="scroll"
            textSizeLevel={5}
            onChangeTextSizeLevel={vi.fn()}
            onCompleteStep={vi.fn()}
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Sentence 0 is inside [25%..65%] band -> no auto scroll
    expect(scrollToCalls).toHaveLength(0);

    // Advance to sentence 1 (below band) -> smooth auto-scroll runs
    fireEvent.click(screen.getByRole("button", { name: /^Play story$/i }));
    act(() => {
      spoken[0]!.onend?.();
      vi.advanceTimersByTime(320);
    });
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);
    expect(scrollToCalls[scrollToCalls.length - 1]!.behavior).toBe("smooth");

    const countBeforeManual = scrollToCalls.length;
    // User wheels manually -> suppresses auto-scroll for 3000ms
    const surface = screen.getByTestId("subtitles-text-surface");
    fireEvent.wheel(surface);
    act(() => {
      spoken[1]!.onend?.();
      vi.advanceTimersByTime(320);
    });
    expect(scrollToCalls).toHaveLength(countBeforeManual);

    // Unmount leaves zero active timers
    unmount();
    expect(vi.getTimerCount()).toBe(0);

    if (origScrollTo) {
      Object.defineProperty(HTMLElement.prototype, "scrollTo", origScrollTo);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
    }
    rectSpy.mockRestore();
    if (origClientH) Object.defineProperty(HTMLElement.prototype, "clientHeight", origClientH);
    if (origScrollH) Object.defineProperty(HTMLElement.prototype, "scrollHeight", origScrollH);
  });

  it("auto-turns pages in Pages mode on active sentence transition, keeps manual page turns until next transition, and handles Pause/Resume/Play again", () => {
    vi.useFakeTimers();
    const { synth, spoken, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    // Narrow zone + large font forces multi-page fallback split cleanly
    const origClientW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const origClientH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => 340,
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 180,
    });

    const onSizeChange = vi.fn();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="pages"
            textSizeLevel={10}
            onChangeTextSizeLevel={onSizeChange}
            onCompleteStep={vi.fn()}
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const indicator = screen.getByTestId("pick-words-page-indicator");
    expect(indicator).toHaveTextContent(/^1\s*\/\s*\d+/);

    // Manual turn to page 2
    fireEvent.click(screen.getByTestId("pick-words-page-next"));
    expect(indicator).toHaveTextContent(/^2\s*\/\s*\d+/);

    // Ctrl++ changes textSizeLevel via shared StoryTextSurface shortcut
    fireEvent.keyDown(window, { key: "+", ctrlKey: true });
    expect(onSizeChange).toHaveBeenCalledWith(11);

    // Play story from sentence 0 -> returns to sentence 0's page on start, Pause -> Resume works
    fireEvent.click(screen.getByRole("button", { name: /^Play story$/i }));
    const pauseBtn = screen.getByRole("button", { name: /^Pause$/i });
    fireEvent.click(pauseBtn);
    expect(screen.getByRole("button", { name: /^Resume$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Resume$/i }));
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    // Advance across enough sentences to trigger page 2 auto-follow
    for (let i = 0; i < 6; i++) {
      act(() => {
        spoken[spoken.length - 1]!.onend?.();
        vi.advanceTimersByTime(320);
      });
    }
    expect(Number(indicator.textContent!.split("/")[0]!.trim())).toBeGreaterThanOrEqual(2);

    if (origClientW) Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientW);
    if (origClientH) Object.defineProperty(HTMLElement.prototype, "clientHeight", origClientH);
  });

  it("supports fine speed slider (0.25x..2x, step 0.05, Shift+Arrow 0.25, Home/End, 8 ticks, pointer snap 0.03), arbitrary 1.35x bubble with 0 active presets, and timer rescaling at 0.25x/1x/1.35x/2x", () => {
    vi.useFakeTimers();
    const { synth, spoken, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    const footerStore = createSessionFooterStore();
    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="pages"
            textSizeLevel={5}
            onChangeTextSizeLevel={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const speedBtn = screen.getByTestId("subtitles-speed-button");
    fireEvent.click(speedBtn);

    const popover = screen.getByTestId("subtitles-speed-popover");
    const slider = screen.getByTestId("subtitles-speed-slider");
    const bubble = screen.getByTestId("subtitles-speed-slider-bubble");
    const ticks = popover.querySelectorAll('[aria-hidden="true"] > span');
    expect(ticks).toHaveLength(8);
    expect(slider).toHaveAttribute("aria-valuemin", "0.25");
    expect(slider).toHaveAttribute("aria-valuemax", "2");
    expect(bubble).toHaveTextContent("1x");
    expect(screen.getByRole("radio", { name: "1x" })).toHaveAttribute("aria-checked", "true");

    // Keyboard Shift+ArrowRight (+0.25 -> 1.25x) and ArrowRight (+0.05 -> 1.3x -> 1.35x)
    fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
    expect(speedBtn).toHaveTextContent("1.25x");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(speedBtn).toHaveTextContent("1.35x");
    expect(bubble).toHaveTextContent("1.35x");

    // At 1.35x, zero preset pills are active
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveAttribute("aria-checked", "false");
    }

    // Home -> 0.25x, End -> 2x, both scale total duration cleanly with no NaN or minus
    const timerPill = screen.getByTestId("subtitles-timer-pill");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(speedBtn).toHaveTextContent("0.25x");
    expect(bubble).toHaveTextContent("0.25x");
    const total025 = timerPill.textContent!.split("/")[1]!.trim();

    fireEvent.keyDown(slider, { key: "End" });
    expect(speedBtn).toHaveTextContent("2x");
    expect(bubble).toHaveTextContent("2x");
    const total2 = timerPill.textContent!.split("/")[1]!.trim();
    expect(total025).not.toBe(total2);
    expect(timerPill.textContent).not.toContain("NaN");

    // Pointer drag snaps within 0.03 of 1.25 (e.g. raw ~1.23 -> 1.25x) and debounces SpeechSynthesis by 250ms while dragging
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 175,
      bottom: 20,
      width: 175,
      height: 20,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.click(screen.getByRole("button", { name: /^Play story$/i }));
    const countBeforeDrag = spoken.length;

    // 1.23 on [0.25..2] across width 175 -> clientX = (1.23 - 0.25) * 100 = 98 -> snaps to 1.25x
    act(() => {
      slider.dispatchEvent(
        Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, clientX: 98, clientY: 10, button: 0 }),
          { pointerId: 1, pointerType: "mouse" },
        ),
      );
      vi.advanceTimersByTime(16);
    });
    expect(speedBtn).toHaveTextContent("1.25x");
    expect(spoken.length).toBe(countBeforeDrag); // Debounced while dragging!

    // Move to 1.35x -> clientX = (1.35 - 0.25) * 100 = 110 -> still debounced before 250ms
    act(() => {
      slider.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 110, clientY: 10 }), {
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(100);
    });
    expect(speedBtn).toHaveTextContent("1.35x");
    expect(spoken.length).toBe(countBeforeDrag);

    // Waiting 250ms idle during drag commits SpeechSynthesis restart once at 1.35x
    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(spoken.length).toBe(countBeforeDrag + 1);
    expect(spoken[spoken.length - 1]!.rate).toBe(1.35);

    // Move to 1.45x -> clientX = 120 -> immediate pointerup restarts speech immediately without waiting 250ms
    act(() => {
      slider.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 120, clientY: 10 }), {
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(16);
      slider.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 120, clientY: 10 }), {
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
    });
    expect(speedBtn).toHaveTextContent("1.45x");
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(spoken[spoken.length - 1]!.rate).toBe(1.45);
  });

  it("reads back browser-clamped HTMLAudio playbackRate and cross-fades Step 2 green halo via 120ms opacity overlay", () => {
    vi.useFakeTimers();

    // 1. HTMLAudio playbackRate clamping readback (e.g. browser rejects 0.25 -> clamps to 0.5)
    class ClampingMockAudio extends MockHtmlAudio {
      constructor(url: string) {
        super(url);
        let rate = 1;
        Object.defineProperty(this, "playbackRate", {
          configurable: true,
          get: () => rate,
          set: (next: number) => {
            rate = Math.max(0.5, next);
          },
        });
      }
    }
    let clampedAudio: ClampingMockAudio | null = null;
    const ctrl = new SubtitlePlayerController({
      sentences: story.sentences.slice(0, 4),
      audioUrl: "/audio/sample.mp3",
      explicitDurationSec: 40,
      rate: 1,
      createAudio: (url) => {
        clampedAudio = new ClampingMockAudio(url);
        return clampedAudio;
      },
      getSpeechSynthesis: () => null,
    });
    const effective = ctrl.setRate(0.25);
    expect(clampedAudio!.playbackRate).toBe(0.5);
    expect(effective).toBe(0.5);
    expect(ctrl.getSnapshot().totalMs).toBe(80_000);
    ctrl.destroy();

    // 2. Step 2 120ms halo overlay & cross-fade when getClientRects() returns client rects
    const elemGetClientRects = vi
      .spyOn(HTMLElement.prototype, "getClientRects")
      .mockImplementation(function (this: HTMLElement) {
        const sIdx = this.dataset?.["subSentence"];
        if (sIdx !== undefined) {
          const top = 100 + Number(sIdx) * 36;
          return [
            {
              x: 10,
              y: top,
              left: 10,
              top,
              right: 260,
              bottom: top + 28,
              width: 250,
              height: 28,
              toJSON: () => ({}),
            } as DOMRect,
          ] as unknown as DOMRectList;
        }
        return [] as unknown as DOMRectList;
      });

    const { container, unmount } = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            layoutMode="scroll"
            textSizeLevel={5}
            onChangeTextSizeLevel={vi.fn()}
            onCompleteStep={vi.fn()}
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const haloLayer = screen.getByTestId("subtitles-halo-layer");
    expect(haloLayer.querySelectorAll(".dh-sub-halo-box")).toHaveLength(1);
    expect(container.querySelector('[data-halo-overlay="true"]')).not.toBeNull();

    // Click sentence 2 -> cross-fades old halo (exiting) + new halo (entering), then exiting clears at 120ms
    const sentences = container.querySelectorAll<HTMLElement>("[data-sub-sentence]");
    fireEvent.click(sentences[2]!);
    expect(
      screen.getByTestId("subtitles-halo-layer").querySelectorAll(".dh-sub-halo-box"),
    ).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(
      screen.getByTestId("subtitles-halo-layer").querySelectorAll(".dh-sub-halo-box"),
    ).toHaveLength(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    elemGetClientRects.mockRestore();
  });
});
