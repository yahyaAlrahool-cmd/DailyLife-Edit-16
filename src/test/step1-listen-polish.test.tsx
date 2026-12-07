import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { SIMPLE_STORE_KEY, localSimpleStore, readSnapshotSync } from "@/lib/simple/store/local";
import { simpleSettingsSchema } from "@/lib/simple/schemas";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  SubtitlePlayerController,
  type SubtitleAudioLike,
  type SubtitleSpeechSynthesisLike,
  type SubtitleUtteranceLike,
} from "@/lib/simple/subtitle-player";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { STEP1_WAVE_HEIGHTS, StageStep1Listen } from "@/components/simple/stage/StageStep1Listen";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import { SettingsPage } from "@/components/simple/SettingsPage";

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
    cancel: synth.cancel,
    UtteranceClass: MockSpeechUtterance,
    createUtterance: (text: string): SubtitleUtteranceLike => new MockSpeechUtterance(text),
  };
}

function dispatchPointer(
  el: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointerenter" | "pointerleave",
  opts: { clientX?: number; clientY?: number; pointerId?: number; pointerType?: string } = {},
) {
  const evt = new MouseEvent(type, {
    bubbles: type !== "pointerenter" && type !== "pointerleave",
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: 0,
  });
  Object.assign(evt, {
    pointerId: opts.pointerId ?? 1,
    pointerType: opts.pointerType ?? "mouse",
  });
  el.dispatchEvent(evt);
}

describe("STEP 1 LISTEN PAGE POLISH: minimal layout, waveform scrub/swipe, speed popover, skip interval & RTL", () => {
  const story = { ...MOCK_STORY_PARTS[0]!, audioUrl: null, durationSec: null };

  beforeEach(async () => {
    await localSimpleStore.resetAll();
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

  it("removes legacy Step 1 clutter, omits footer arrow hint on Step 1 only, and renders exact 30-bar waveform + controls", () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).toContain('.dh-speed-popover[data-align="center"]');
    expect(css).toContain('.dh-speed-popover[data-placement="above"]');
    expect(css).toContain(".dh-wave-playhead");
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-wave-playhead');

    const footerStore = createSessionFooterStore();
    const { container, rerender } = render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep1Listen
            story={story}
            audioSpeed={1}
            skipIntervalSec={5}
            onChangeSpeed={vi.fn()}
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    // Removed legacy elements & zero tooltips/hints
    expect(screen.queryByText(/Step A/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Just listen/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Replay$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Listening settings/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/The text is hidden on purpose\. Just listen\./i),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Listen again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start typing/i })).not.toBeInTheDocument();
    expect(screen.queryByText("0.75x")).not.toBeInTheDocument();
    expect(screen.queryByText("1.25x")).not.toBeInTheDocument();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    // Heading + footer Next button + omitted arrow hint
    expect(screen.getByRole("heading", { name: "Listen to the whole story" })).toBeInTheDocument();
    const footer = screen.getByRole("contentinfo");
    expect(footer.querySelector(".dh-arrow-hint")).toBeNull();
    expect(screen.getByRole("button", { name: /^Next$/i })).toBeInTheDocument();

    // Waveform slider & 30 bars in base + green layers matching STEP1_WAVE_HEIGHTS
    const waveform = screen.getByTestId("step1-waveform");
    expect(waveform).toHaveAttribute("role", "slider");
    expect(waveform).toHaveAttribute("dir", "ltr");
    expect(waveform).toHaveAttribute("aria-valuemin", "0");
    expect(Number(waveform.getAttribute("aria-valuemax"))).toBeGreaterThan(0);

    const progressOverlay = screen.getByTestId("step1-waveform-progress");
    const baseLayer = progressOverlay.previousElementSibling as HTMLElement;
    expect(baseLayer.children).toHaveLength(30);
    expect(progressOverlay.children).toHaveLength(30);
    Array.from(baseLayer.children).forEach((bar, idx) => {
      const el = bar as HTMLElement;
      expect(el.style.height).toBe(`${STEP1_WAVE_HEIGHTS[idx]}%`);
      expect(el.style.width).toBe("2.2619%");
    });

    // Playhead starts hidden
    const playhead = screen.getByTestId("step1-waveform-playhead");
    expect(playhead).toHaveAttribute("data-visible", "false");

    // Elapsed & total row + Rewind / Speed / Forward row without visible numbers on skip buttons
    expect(screen.getByTestId("step1-elapsed-time")).toHaveTextContent("0:00");
    expect(screen.getByRole("button", { name: /Play story audio/i })).toBeInTheDocument();
    const rewindBtn = screen.getByTestId("step1-rewind-button");
    const speedBtn = screen.getByTestId("step1-speed-button");
    const forwardBtn = screen.getByTestId("step1-forward-button");
    expect(rewindBtn).toHaveAttribute("aria-label", "Back 5 seconds");
    expect(rewindBtn.textContent).toBe("");
    expect(speedBtn).toHaveTextContent("1x");
    expect(forwardBtn).toHaveAttribute("aria-label", "Forward 5 seconds");
    expect(forwardBtn.textContent).toBe("");

    // Step 2 still preserves footer arrow hint when Step 1 is left
    rerender(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep2Subtitles story={story} audioSpeed={1} onCompleteStep={vi.fn()} />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );
    expect(screen.getByRole("contentinfo").querySelector(".dh-arrow-hint")).not.toBeNull();
  });

  it("opens 5-preset speed popover, sets 1.35x via slider with scaled 0:15/0:34 timing, never mutates Settings, and closes on Escape/outside click", () => {
    vi.useFakeTimers();
    const { synth, spoken, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    const fixedStory = { ...story, durationSec: 46 };
    const initialStoredSpeed = readSnapshotSync().settings.audioSpeed;

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep1Listen
            story={fixedStory}
            audioSpeed={1}
            initialElapsedMs={21_000}
            onChangeSpeed={vi.fn()}
            onCompleteStep={vi.fn()}
          />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const elapsed = screen.getByTestId("step1-elapsed-time");
    const total = screen.getByTestId("step1-total-time");
    expect(elapsed).toHaveTextContent("0:21");
    expect(total).toHaveTextContent("0:46");

    const speedBtn = screen.getByTestId("step1-speed-button");
    fireEvent.click(speedBtn);

    const popover = screen.getByTestId("step1-speed-popover");
    expect(popover).toHaveAttribute("role", "dialog");
    expect(popover).toHaveAttribute("data-align", "center");

    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["0.5x", "0.75x", "1x", "1.5x", "2x"]);
    expect(screen.getByRole("radio", { name: "1x" })).toHaveAttribute("aria-checked", "true");

    const slider = screen.getByTestId("step1-speed-slider");
    const bubble = screen.getByTestId("step1-speed-slider-bubble");
    expect(slider).toHaveAttribute("aria-valuemin", "0.25");
    expect(slider).toHaveAttribute("aria-valuemax", "2");

    // 1x -> +0.25 (Shift+ArrowRight) -> +0.05 -> +0.05 = 1.35x (46/1.35 = 34.07 -> 0:34; 21/1.35 = 15.55 -> 0:15)
    fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(speedBtn).toHaveTextContent("1.35x");
    expect(bubble).toHaveTextContent("1.35x");
    expect(elapsed).toHaveTextContent("0:15");
    expect(total).toHaveTextContent("0:34");
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveAttribute("aria-checked", "false");
    }

    // Play uses 1.35x on SpeechSynthesis and never mutates stored Settings
    fireEvent.click(screen.getByRole("button", { name: /Play story audio/i }));
    expect(spoken[0]!.rate).toBe(1.35);
    expect(readSnapshotSync().settings.audioSpeed).toBe(initialStoredSpeed);

    // Escape closes popover
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("step1-speed-popover")).not.toBeInTheDocument();

    // Open again and outside pointerdown closes popover
    fireEvent.click(speedBtn);
    expect(screen.getByTestId("step1-speed-popover")).toBeInTheDocument();
    act(() => {
      dispatchPointer(document.body, "pointerdown");
    });
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("step1-speed-popover")).not.toBeInTheDocument();
  });

  it("scrubs waveform and swipes main column with 0 getBoundingClientRect calls on pointermove, shows playhead for 800ms, and seeks via buttons/keyboard", () => {
    vi.useFakeTimers();
    const { synth, UtteranceClass } = makeSpeechStub({ autoStart: true });
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceClass);

    const fixedStory = { ...story, durationSec: 46 };
    const footerStore = createSessionFooterStore();
    const onCompleteStep = vi.fn();

    render(
      <StageRoot motion="always">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep1Listen
            story={fixedStory}
            audioSpeed={1}
            skipIntervalSec={10}
            onCompleteStep={onCompleteStep}
          />
          <StageFooter footerStore={footerStore} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const waveform = screen.getByTestId("step1-waveform");
    const overlay = screen.getByTestId("step1-waveform-progress");
    const playhead = screen.getByTestId("step1-waveform-playhead");
    const elapsed = screen.getByTestId("step1-elapsed-time");
    const mainCol = screen.getByTestId("step1-main-column");

    const rectSpy = vi.spyOn(waveform, "getBoundingClientRect").mockReturnValue({
      x: 100,
      y: 200,
      left: 100,
      top: 200,
      right: 500,
      bottom: 296,
      width: 400,
      height: 96,
      toJSON: () => ({}),
    } as DOMRect);

    // 1. Waveform hover shows playhead, leave hides it
    fireEvent.pointerOver(waveform, { pointerType: "mouse" });
    expect(playhead).toHaveAttribute("data-visible", "true");
    fireEvent.pointerOut(waveform, { pointerType: "mouse" });
    expect(playhead).toHaveAttribute("data-visible", "false");

    // Touch hover is ignored
    const touchOver = new MouseEvent("pointerover", { bubbles: true, cancelable: true });
    Object.defineProperty(touchOver, "pointerType", { value: "touch" });
    act(() => {
      waveform.dispatchEvent(touchOver);
    });
    expect(playhead).toHaveAttribute("data-visible", "false");

    // 2. Waveform drag scrub: 1 getBoundingClientRect on pointerdown, 0 during pointermove!
    rectSpy.mockClear();
    act(() => {
      dispatchPointer(waveform, "pointerdown", { clientX: 200, pointerId: 2 });
    });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(playhead).toHaveAttribute("data-visible", "true");

    act(() => {
      dispatchPointer(waveform, "pointermove", { clientX: 300, pointerId: 2 });
      dispatchPointer(waveform, "pointermove", { clientX: 340, pointerId: 2 });
    });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    // (340 - 100) / 400 = 0.60 => clipPath right inset 40.0000%, ~27.6s -> 0:27
    expect(overlay.style.clipPath).toBe("inset(0 40.0000% 0 0)");
    expect(elapsed).toHaveTextContent("0:27");

    act(() => {
      dispatchPointer(waveform, "pointerup", { clientX: 340, pointerId: 2 });
    });
    expect(elapsed).toHaveTextContent("0:27");
    expect(playhead).toHaveAttribute("data-visible", "true");

    // Playhead hides 800ms after seek ends
    act(() => {
      vi.advanceTimersByTime(810);
    });
    expect(playhead).toHaveAttribute("data-visible", "false");

    // 3. Rewind (-10s) and Forward (+10s) buttons
    fireEvent.click(screen.getByTestId("step1-rewind-button"));
    expect(elapsed).toHaveTextContent("0:17");
    expect(playhead).toHaveAttribute("data-visible", "true");
    fireEvent.click(screen.getByTestId("step1-forward-button"));
    expect(elapsed).toHaveTextContent("0:27");

    // 4. Keyboard Home / End / ArrowLeft / ArrowRight & footer onStepArrowNav do not leave Step 1
    fireEvent.keyDown(window, { key: "Home" });
    expect(elapsed).toHaveTextContent("0:00");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(elapsed).toHaveTextContent("0:10");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(elapsed).toHaveTextContent("0:00");
    fireEvent.keyDown(window, { key: "End" });
    expect(elapsed).toHaveTextContent("0:46");
    expect(onCompleteStep).not.toHaveBeenCalled();

    // Also test footerStore onStepArrowNav directly (as StageSessionPage invokes it)
    let handled = false;
    act(() => {
      handled = Boolean(footerStore.getSnapshot().onStepArrowNav?.("prev"));
    });
    expect(handled).toBe(true);
    expect(elapsed).toHaveTextContent("0:36");

    // Spacebar toggles play/pause on body (and skips inside button/dialog)
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(screen.getByRole("button", { name: /Pause audio/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.keyDown(screen.getByTestId("step1-rewind-button"), { key: " ", code: "Space" });
    expect(screen.getByRole("button", { name: /Pause audio/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(screen.getByRole("button", { name: /Play story audio/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // 5. Horizontal touch swipe on main column (>=8px): right = forward, 0 getBoundingClientRect on pointermove
    fireEvent.keyDown(window, { key: "Home" });
    rectSpy.mockClear();
    act(() => {
      dispatchPointer(mainCol, "pointerdown", {
        clientX: 100,
        clientY: 200,
        pointerId: 9,
        pointerType: "touch",
      });
    });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    act(() => {
      // +200px across 400px waveWidth = +50% = 23s
      dispatchPointer(mainCol, "pointermove", {
        clientX: 300,
        clientY: 202,
        pointerId: 9,
        pointerType: "touch",
      });
    });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(elapsed).toHaveTextContent("0:23");
    act(() => {
      dispatchPointer(mainCol, "pointerup", {
        clientX: 300,
        clientY: 202,
        pointerId: 9,
        pointerType: "touch",
      });
    });
    expect(elapsed).toHaveTextContent("0:23");

    // Vertical-dominant gesture is ignored
    act(() => {
      dispatchPointer(mainCol, "pointerdown", {
        clientX: 100,
        clientY: 200,
        pointerId: 10,
        pointerType: "touch",
      });
      dispatchPointer(mainCol, "pointermove", {
        clientX: 105,
        clientY: 230,
        pointerId: 10,
        pointerType: "touch",
      });
      dispatchPointer(mainCol, "pointerup", {
        clientX: 105,
        clientY: 230,
        pointerId: 10,
        pointerType: "touch",
      });
    });
    expect(elapsed).toHaveTextContent("0:23");
  });

  it("supports real HTMLAudio seekToMediaMs / seekByMediaMs + clamping readback + SpeechSynthesis/silent seek while playing", () => {
    vi.useFakeTimers();

    // 1. Real HTMLAudio
    let mockAudio: MockHtmlAudio | null = null;
    const ctrl = new SubtitlePlayerController({
      sentences: story.sentences.slice(0, 4),
      audioUrl: "/audio/story.mp3",
      explicitDurationSec: null,
      rate: 1,
      createAudio: (url) => {
        mockAudio = new MockHtmlAudio(url);
        return mockAudio;
      },
      getSpeechSynthesis: () => null,
    });
    mockAudio!.duration = 40;
    mockAudio!.emit("loadedmetadata");
    ctrl.seekToMediaMs(15_000);
    expect(mockAudio!.currentTime).toBe(15);
    expect(ctrl.getSnapshot().elapsedMs).toBe(15_000);

    ctrl.setRate(1.5);
    ctrl.seekByMediaMs(5_000);
    expect(mockAudio!.currentTime).toBe(20);
    expect(ctrl.getSnapshot().totalMs).toBe(Math.round(40_000 / 1.5));
    ctrl.destroy();

    // 2. SpeechSynthesis seek mid-playback restarts utterance at target sentence without corrupting remaining duration
    const { spoken, synth, cancel, createUtterance } = makeSpeechStub({ autoStart: true });
    const ttsCtrl = new SubtitlePlayerController({
      sentences: story.sentences,
      audioUrl: null,
      explicitDurationSec: null,
      rate: 1,
      getSpeechSynthesis: () => synth,
      createUtterance,
    });
    ttsCtrl.play();
    expect(spoken).toHaveLength(1);
    ttsCtrl.seekToMediaMs(22_000);
    expect(cancel).toHaveBeenCalled();
    vi.advanceTimersByTime(60);
    expect(spoken.length).toBeGreaterThanOrEqual(2);
    expect(ttsCtrl.getSnapshot().status).toBe("playing");
    expect(ttsCtrl.getSnapshot().elapsedMs).toBe(22_000);
    ttsCtrl.destroy();
  });

  it("translates Step 1 Arabic copy cleanly while keeping waveform, timeline, controls, and seek LTR; cleans up timers on reduced-motion unmount", () => {
    vi.useFakeTimers();
    const fixedStory = { ...story, durationSec: 46 };
    const footerStore = createSessionFooterStore();

    const { unmount } = render(
      <StageRoot motion="reduce">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageStep1Listen
            story={fixedStory}
            audioSpeed={1}
            skipIntervalSec={15}
            uiLang="ar"
            onCompleteStep={vi.fn()}
          />
          <StageFooter footerStore={footerStore} uiLang="ar" />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const heading = screen.getByRole("heading", { name: "استمع إلى القصة كاملة" });
    expect(heading).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("button", { name: /^التالي$/i })).toBeInTheDocument();
    expect(screen.getByTestId("step1-waveform")).toHaveAttribute("dir", "ltr");
    expect(screen.getByTestId("step1-rewind-button").parentElement).toHaveAttribute("dir", "ltr");

    fireEvent.click(screen.getByTestId("step1-forward-button"));
    expect(screen.getByTestId("step1-elapsed-time")).toHaveTextContent("0:15");
    expect(screen.getByTestId("step1-waveform-playhead")).toHaveAttribute("data-visible", "true");

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("renders SettingsPage Skip interval pills (5s, 10s, 15s, 30s), persists choice, and defaults legacy JSON to 5", async () => {
    const legacy = simpleSettingsSchema.parse({
      dailyGoalMinutes: 60,
      uiLang: "en",
      audioSpeed: 1,
      dayStartHour: 4,
      showArabic: true,
    });
    expect(legacy.skipIntervalSec).toBe(5);

    const curSettings = await localSimpleStore.getSettings();
    await localSimpleStore.saveSettings({ ...curSettings, skipIntervalSec: 5 });

    const rootRoute = createRootRoute({ component: () => <SettingsPage /> });
    const settingsRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/settings",
      component: () => <SettingsPage />,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([settingsRoute]),
      history: createMemoryHistory({ initialEntries: ["/settings"] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);

    const btn5 = screen.getByRole("button", { name: "5s" });
    const btn10 = screen.getByRole("button", { name: "10s" });
    const btn15 = screen.getByRole("button", { name: "15s" });
    const btn30 = screen.getByRole("button", { name: "30s" });
    expect(btn5).toHaveAttribute("aria-pressed", "true");
    expect(btn10).toHaveAttribute("aria-pressed", "false");
    expect(btn15).toHaveAttribute("aria-pressed", "false");
    expect(btn30).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(btn30);
    expect(btn30).toHaveAttribute("aria-pressed", "true");
    expect(readSnapshotSync().settings.skipIntervalSec).toBe(30);
  });
});
