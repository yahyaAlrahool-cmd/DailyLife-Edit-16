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
import { MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { buildStoryParagraphs, textSizeLevelToPx } from "@/lib/simple/pick-words-layout";
import {
  MAX_RECORDING_MS,
  clearMemoryReadingAttempts,
  getReadingAttempt,
  getReadingHistory,
} from "@/lib/simple/reading-recorder";
import { SIMPLE_STORE_KEY, localSimpleStore } from "@/lib/simple/store/local";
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
import { StageStep6Read } from "@/components/simple/stage/StageStep6Read";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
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

interface MockMediaHarness {
  trackStop: ReturnType<typeof vi.fn>;
  getUserMedia: ReturnType<typeof vi.fn>;
  mediaRecorderInstances: MockMediaRecorder[];
  recognitionInstances: MockSpeechRecognition[];
}

class MockMediaRecorder {
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_stream: MediaStream) {}

  start = vi.fn(() => {
    this.state = "recording";
  });

  pause = vi.fn(() => {
    if (this.state === "recording") this.state = "paused";
  });

  resume = vi.fn(() => {
    if (this.state === "paused") this.state = "recording";
  });

  stop = vi.fn(() => {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({
      data: new Blob(["mock-audio"], { type: this.mimeType }),
    });
    this.onstop?.();
  });
}

class MockSpeechRecognition {
  lang = "en-US";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult:
    | ((event: {
        resultIndex?: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  stopped = false;
  aborted = false;

  start = vi.fn(() => {
    this.stopped = false;
    this.aborted = false;
    this.onstart?.();
  });

  stop = vi.fn(() => {
    this.stopped = true;
    this.onend?.();
  });

  abort = vi.fn(() => {
    this.aborted = true;
    this.onend?.();
  });

  emitTranscript(text: string, isFinal = true, idx = 0) {
    this.onresult?.({
      resultIndex: idx,
      results: [{ isFinal, 0: { transcript: text } }],
    });
  }
}

function installMediaHarness(opts?: {
  withSpeechRecognition?: boolean;
  denyGetUserMedia?: boolean;
}): MockMediaHarness {
  const trackStop = vi.fn();
  const fakeStream = {
    getTracks: () => [{ stop: trackStop }],
  } as unknown as MediaStream;

  const getUserMedia = opts?.denyGetUserMedia
    ? vi.fn(async () => {
        throw new Error("Permission denied");
      })
    : vi.fn(async () => fakeStream);

  const mediaRecorderInstances: MockMediaRecorder[] = [];
  const recognitionInstances: MockSpeechRecognition[] = [];

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    writable: true,
    value: { getUserMedia },
  });

  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    writable: true,
    value: {
      query: vi.fn(async () => ({ state: "granted" })),
    },
  });

  vi.stubGlobal(
    "MediaRecorder",
    class extends MockMediaRecorder {
      constructor(stream: MediaStream) {
        super(stream);
        mediaRecorderInstances.push(this);
      }
    },
  );

  if (opts?.withSpeechRecognition === false) {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  } else {
    class TrackedRecognition extends MockSpeechRecognition {
      constructor() {
        super();
        recognitionInstances.push(this);
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      writable: true,
      value: TrackedRecognition,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  }

  return {
    trackStop,
    getUserMedia,
    mediaRecorderInstances,
    recognitionInstances,
  };
}

describe("STEP 6 READ: Read Aloud page, typography, recording lifecycle & cleanup", () => {
  beforeEach(async () => {
    clearMemoryReadingAttempts();
    await localSimpleStore.resetAll();
    window.localStorage.removeItem(SIMPLE_STORE_KEY);
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    installMockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    clearMemoryReadingAttempts();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1) mounts StageStep6Read for Step 6 with Aa, no AR, clean footer (only time left), and zero legacy Read chrome", async () => {
    installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={6} />
      </SimpleShell>,
      "/learn",
    );

    expect(await screen.findByTestId("step6-read-root")).toBeInTheDocument();
    expect(screen.getByText("Step 6 of 10")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByText("Read")).toBeInTheDocument();

    const stageRoot = document.querySelector(".dh-stage-root") as HTMLElement;
    expect(stageRoot.getAttribute("data-step-key")).toBe("read");

    const fill = document.querySelector(".dh-progress-fill") as HTMLElement;
    expect(fill.style.transform).toBe("scaleX(0.6)");

    // Header has Aa, Pause, Restart, Fullscreen, Exit; NO AR toggle
    expect(screen.getByTestId("pick-words-aa-button")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Hide Arabic translation|Show Arabic translation/i }),
    ).toBeNull();

    // Footer has Back, centered time-left pill ONLY (no dot separator, no accuracy), and green Next
    const footer = document.querySelector("footer") as HTMLElement;
    expect(within(footer).getByRole("button", { name: /^Back$/i })).toBeInTheDocument();
    expect(within(footer).getByRole("button", { name: /^Next$/i })).toBeInTheDocument();
    expect(within(footer).getByText(/\bleft$/i)).toBeInTheDocument();
    expect(within(footer).queryByText("·")).toBeNull();
    expect(within(footer).queryByText(/accuracy/i)).toBeNull();

    // Zero legacy Read chrome, quizzes, covers, tips, or interactive words
    expect(screen.queryByTestId("reading-page-text-surface")).toBeNull();
    expect(screen.queryByTestId("read-along-text-surface")).toBeNull();
    expect(screen.queryByText(/Play all|Reading block done/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Play all|Pages|My Words|Save to My Words|Listen/i }),
    ).toBeNull();
  });

  it("2) renders full story paragraphs matching Step 2 buildStoryParagraphs (LTR, non-interactive, white, bottom gradient + 300px scroll padding)", () => {
    installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const expectedParas = buildStoryParagraphs(story);
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    const surface = screen.getByTestId("step6-read-text-surface");
    expect(surface).toHaveAttribute("dir", "ltr");
    expect(surface).toHaveClass("dh-read-scroll-zone");
    expect(surface).toHaveClass("select-none");

    const renderedParas = surface.querySelectorAll("[data-pick-para]");
    expect(renderedParas.length).toBe(expectedParas.length);
    expectedParas.forEach((para, idx) => {
      expect(renderedParas[idx]?.textContent).toBe(para.text);
    });

    // Zero interactive word buttons or underlines inside text surface
    expect(surface.querySelectorAll("button").length).toBe(0);
    expect(screen.getByTestId("step6-read-gradient")).toBeInTheDocument();

    // Verify 300px bottom padding CSS rule exists in simple-pick-words.css
    const css = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-pick-words.css"),
      "utf8",
    );
    expect(css).toMatch(/\.dh-read-scroll-zone[\s\S]*padding-bottom:\s*300px/);
  });

  it("3) Aa header control opens font-size popover and resizes Step 6 story text", async () => {
    installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={6} />
      </SimpleShell>,
      "/learn",
    );

    const surface = await screen.findByTestId("step6-read-text-surface");
    const firstPara = surface.querySelector("[data-pick-para='0']") as HTMLElement;
    expect(firstPara.style.fontSize).toBe(`${textSizeLevelToPx(5)}px`);

    fireEvent.click(screen.getByTestId("pick-words-aa-button"));
    const slider = await screen.findByTestId("pick-words-size-slider");
    fireEvent.keyDown(slider, { key: "ArrowRight" });

    await waitFor(() => {
      expect(firstPara.style.fontSize).toBe(`${textSizeLevelToPx(6)}px`);
    });
  });

  it("4) starts recording on circle click, shows pulsing rings + ticking mm:ss pill, shows result timer for 3s+700ms, and saves passing attempt on stop", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    const circle = screen.getByTestId("step6-record-circle");
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();
    expect(screen.queryByTestId("step6-pulse-ring-1")).toBeNull();

    await act(async () => {
      fireEvent.click(circle);
      await Promise.resolve();
    });

    expect(harness.getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(harness.mediaRecorderInstances.length).toBe(1);
    expect(harness.recognitionInstances.length).toBe(1);
    expect(harness.recognitionInstances[0]!.lang).toBe("en-US");
    expect(harness.recognitionInstances[0]!.continuous).toBe(true);
    expect(harness.recognitionInstances[0]!.interimResults).toBe(true);

    expect(screen.getByTestId("step6-pulse-ring-1")).toBeInTheDocument();
    expect(screen.getByTestId("step6-pulse-ring-2")).toBeInTheDocument();
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:00");

    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:20");

    act(() => {
      harness.recognitionInstances[0]!.emitTranscript(
        "My name is Sam I live in a small town Today is my first morning at a new school My teacher reads a short story to the class We sit in a small room with wide windows",
        true,
        0,
      );
    });

    await act(async () => {
      fireEvent.click(circle);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByTestId("step6-pulse-ring-1")).toBeNull();
    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "success");
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:20");
    expect(harness.trackStop).toHaveBeenCalledTimes(1);
    expect(harness.recognitionInstances[0]!.stop).toHaveBeenCalled();

    // Result timer holds 3s then fades out over 700ms
    await act(async () => {
      vi.advanceTimersByTime(3700);
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    const saved = await getReadingAttempt(story.id);
    expect(saved).not.toBeNull();
    expect(saved!.storyId).toBe(story.id);
    expect(saved!.audioBlob).toBeInstanceOf(Blob);
    expect(saved!.wordEvents.length).toBeGreaterThanOrEqual(30);
    expect(saved!.durationMs).toBeGreaterThanOrEqual(20_000);
  });

  it("5) Enter key stops recording ONLY while active and does nothing while idle", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Idle Enter does NOT start recording
    fireEvent.keyDown(window, { key: "Enter" });
    expect(harness.getUserMedia).not.toHaveBeenCalled();
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    // Start recording and hold past min threshold
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("step6-timer-pill")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });

    // Enter stops active recording
    await act(async () => {
      fireEvent.keyDown(window, { key: "Enter" });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "success");
    await act(async () => {
      vi.advanceTimersByTime(3700);
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    const saved = await getReadingAttempt(story.id);
    expect(saved).not.toBeNull();
  });

  it("6) clicking Footer Next while recording stops and saves before calling onCompleteStep", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();
    const onCompleteStep = vi.fn();

    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={onCompleteStep} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    act(() => {
      harness.recognitionInstances[0]!.emitTranscript(
        "My name is Sam I live in a small town Today is my first morning at a new school My teacher reads a short story to the class We sit in a small room with wide windows",
        true,
        0,
      );
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const saved = await getReadingAttempt(story.id);
    expect(saved).not.toBeNull();
    expect(saved!.transcript).toContain("first morning at");
    expect(onCompleteStep).toHaveBeenCalledTimes(1);
    expect(harness.trackStop).toHaveBeenCalledTimes(1);
  });

  it("7) re-recording via Keep/Redo appends to reading history and Header Restart preserves reading history", async () => {
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const sampleTranscript =
      "My name is Sam I live in a small town Today is my first morning at a new school My teacher reads a short story to the class We sit in a small room with wide windows";

    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={6} />
      </SimpleShell>,
      "/learn",
    );

    const circle = await screen.findByTestId("step6-record-circle");
    vi.useFakeTimers();

    // Attempt 1
    await act(async () => {
      fireEvent.click(circle);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    act(() => {
      harness.recognitionInstances[0]!.emitTranscript(sampleTranscript, true, 0);
    });
    await act(async () => {
      fireEvent.click(circle);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await getReadingHistory(story.id)).toHaveLength(1);

    // Clicking success circle shows Keep/Redo -> click Redo to record Attempt 2
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
    });
    expect(screen.getByTestId("step6-choice-keep")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-choice-redo"));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(22_000);
    });
    act(() => {
      harness.recognitionInstances[1]!.emitTranscript(`${sampleTranscript} red kite`, true, 0);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await getReadingHistory(story.id)).toHaveLength(2);

    vi.useRealTimers();

    // Header Restart -> Restart this step preserves stored reading history
    fireEvent.click(screen.getByRole("button", { name: /^Restart$/i }));
    const restartStepBtn = await screen.findByRole("button", { name: /Restart this step/i });
    await act(async () => {
      fireEvent.click(restartStepBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(await getReadingHistory(story.id)).toHaveLength(2);
  });

  it("8) auto-stops and saves cleanly at the 10-minute (MAX_RECORDING_MS) cap", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-timer-pill")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(MAX_RECORDING_MS);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "success");
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("10:00");
    await act(async () => {
      vi.advanceTimersByTime(3700);
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();
    expect(harness.trackStop).toHaveBeenCalledTimes(1);
    const saved = await getReadingAttempt(story.id);
    expect(saved).not.toBeNull();
    expect(saved!.durationMs).toBe(MAX_RECORDING_MS);
  });

  it("9) Header Pause freezes elapsed timer, pauses MediaRecorder & SpeechRecognition, and Resume continues", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    const { rerender } = render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read
              story={story}
              sessionPaused={false}
              onBackStep={vi.fn()}
              onCompleteStep={vi.fn()}
            />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(3100);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:03");

    rerender(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read
              story={story}
              sessionPaused={true}
              onBackStep={vi.fn()}
              onCompleteStep={vi.fn()}
            />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(harness.mediaRecorderInstances[0]!.pause).toHaveBeenCalledTimes(1);
    expect(harness.recognitionInstances[0]!.stop).toHaveBeenCalled();
    expect(screen.getByTestId("step6-pulse-ring-1")).toHaveAttribute("data-paused", "true");

    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    // Still frozen at 00:03 while paused
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:03");

    rerender(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read
              story={story}
              sessionPaused={false}
              onBackStep={vi.fn()}
              onCompleteStep={vi.fn()}
            />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(harness.mediaRecorderInstances[0]!.resume).toHaveBeenCalledTimes(1);
    expect(harness.recognitionInstances.length).toBe(2);
    expect(screen.getByTestId("step6-pulse-ring-1")).toHaveAttribute("data-paused", "false");

    await act(async () => {
      vi.advanceTimersByTime(2200);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:05");
  });

  it("10) disables circle silently when mic unavailable/denied, Next stays active, and falls back to audio-only without SpeechRecognition", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();
    const onCompleteDenied = vi.fn();

    // Case A: mic permission denied on click -> disabled circle, zero extra messages, Next works
    installMediaHarness({ denyGetUserMedia: true });
    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={onCompleteDenied} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    const circle = screen.getByTestId("step6-record-circle");
    expect(circle).toBeDisabled();
    expect(circle.className).toContain("opacity-40");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));
    expect(onCompleteDenied).toHaveBeenCalledTimes(1);

    cleanup();
    clearMemoryReadingAttempts();

    // Case B: SpeechRecognition absent -> audio-only recording meeting duration threshold still saves cleanly
    vi.useFakeTimers();
    const audioOnlyHarness = installMediaHarness({ withSpeechRecognition: false });
    render(
      <StageRoot motion="always" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("step6-timer-pill")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(audioOnlyHarness.trackStop).toHaveBeenCalledTimes(1);
    const savedAudioOnly = await getReadingAttempt(story.id);
    expect(savedAudioOnly).not.toBeNull();
    expect(savedAudioOnly!.audioBlob).toBeInstanceOf(Blob);
    expect(savedAudioOnly!.transcript).toBe("");
  });

  it("11) unmount cancels speechSynthesis, disposes active recorder with 0 leaks, and honors reducedMotion + RTL header", async () => {
    const speechCancel = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: vi.fn(),
      cancel: speechCancel,
    });

    const harness = installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    const footerStore = createSessionFooterStore();

    // Warm up React delegation listeners
    const warmup = render(<div />);
    warmup.unmount();

    const activeListeners: Array<{ target: string; type: string; listener: unknown }> = [];
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRem = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRem = document.removeEventListener.bind(document);

    const addWinSpy = vi
      .spyOn(window, "addEventListener")
      .mockImplementation((type, listener, opts) => {
        activeListeners.push({ target: "window", type, listener });
        return origWinAdd(type, listener, opts);
      });
    const remWinSpy = vi
      .spyOn(window, "removeEventListener")
      .mockImplementation((type, listener, opts) => {
        const idx = activeListeners.findIndex(
          (x) => x.target === "window" && x.type === type && x.listener === listener,
        );
        if (idx >= 0) activeListeners.splice(idx, 1);
        return origWinRem(type, listener, opts);
      });
    const addDocSpy = vi
      .spyOn(document, "addEventListener")
      .mockImplementation((type, listener, opts) => {
        activeListeners.push({ target: "document", type, listener });
        return origDocAdd(type, listener, opts);
      });
    const remDocSpy = vi
      .spyOn(document, "removeEventListener")
      .mockImplementation((type, listener, opts) => {
        const idx = activeListeners.findIndex(
          (x) => x.target === "document" && x.type === type && x.listener === listener,
        );
        if (idx >= 0) activeListeners.splice(idx, 1);
        return origDocRem(type, listener, opts);
      });

    vi.useFakeTimers();

    const view = render(
      <StageRoot motion="reduce" stepKey="read">
        <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
          <StageHeader
            progressFraction={0.6}
            stepBadge="الخطوة 6 من 10"
            stepTitle="اقرأ"
            uiLang="ar"
          />
          <StageBody>
            <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
          </StageBody>
          <StageFooter footerStore={footerStore} remainingSec={3311} uiLang="ar" />
        </SessionWorkspaceProvider>
      </StageRoot>,
    );

    expect(screen.getByTestId("step6-read-text-surface")).toHaveAttribute("dir", "ltr");
    expect(document.querySelector(".dh-stage-root")).toHaveAttribute("data-motion", "reduce");

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    view.unmount();

    addWinSpy.mockRestore();
    remWinSpy.mockRestore();
    addDocSpy.mockRestore();
    remDocSpy.mockRestore();

    expect(speechCancel).toHaveBeenCalled();
    expect(harness.trackStop).toHaveBeenCalled();
    expect(harness.recognitionInstances[0]!.abort).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(activeListeners).toEqual([]);

    // Reduced motion CSS overrides for Step 6 must use 150ms opacity / static halo
    const motionCss = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-motion.css"),
      "utf8",
    );
    expect(motionCss).toContain('.dh-simple[data-motion="reduce"] .dh-read-pulse-ring');
    expect(motionCss).toContain('.dh-simple[data-motion="device"] .dh-read-pulse-ring');
  });
});
