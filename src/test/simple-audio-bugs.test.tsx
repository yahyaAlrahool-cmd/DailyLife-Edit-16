import { StrictMode, useMemo, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { toast } from "sonner";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { getRouter } from "@/router";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  SessionWorkspaceProvider,
  type SessionFooterState,
} from "@/components/simple/SessionWorkspaceContext";
import { StageStep1Listen } from "@/components/simple/stage/StageStep1Listen";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { FitText } from "@/components/simple/stage/FitText";

class ResizeObserverMock {
  private readonly cb: ResizeObserverCallback;

  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }

  observe() {}
  unobserve() {}
  disconnect() {}

  trigger() {
    this.cb([], this as unknown as ResizeObserver);
  }
}

class MockUtterance {
  text: string;
  lang = "en-US";
  rate = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((evt?: { error?: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function installSpeechMock(opts?: { autoStart?: boolean; voicesCount?: number }) {
  const spoken: MockUtterance[] = [];
  const cancel = vi.fn(() => {
    synth.speaking = false;
  });
  const speak = vi.fn((u: MockUtterance) => {
    spoken.push(u);
    synth.speaking = true;
    if (opts?.autoStart) {
      u.onstart?.();
    }
  });
  const voices =
    opts?.voicesCount === 0 ? [] : [{ name: "Mock English", lang: "en-US", default: true }];

  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: vi.fn(() => voices),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    speak,
    cancel,
    pause: vi.fn(),
    resume: vi.fn(),
  };

  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: synth,
  });

  return { synth, spoken, speak, cancel };
}

function SessionFooterHarness({ children }: { children: ReactNode }) {
  const [footer, setFooter] = useState<SessionFooterState>({});
  const ctxValue = useMemo(() => ({ setFooterState: setFooter }), []);
  return (
    <SessionWorkspaceProvider value={ctxValue}>
      {children}
      {!footer.hidePrimary && (
        <button
          type="button"
          data-testid="session-footer-primary"
          disabled={footer.primaryDisabled}
          onClick={() => footer.onPrimary?.()}
        >
          {footer.primaryLabel ?? "Continue"}
        </button>
      )}
    </SessionWorkspaceProvider>
  );
}

describe("BUG FIX regressions: audio playback, route cancellation, Step 2 progress, FitText fullscreen", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  afterEach(() => {
    audioManager.stop();
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("play() calls window.speechSynthesis.speak once in Step 1, Step 2, and Step 5 Read Along even under StrictMode", () => {
    const story = { ...MOCK_STORY_PARTS[0]!, audioUrl: null };
    const { speak, cancel } = installSpeechMock({ autoStart: true });

    // Step 1 wrapped in StrictMode (double mount/unmount in dev)
    const { unmount: unmountStep1 } = render(
      <StrictMode>
        <SessionFooterHarness>
          <StageStep1Listen
            story={story}
            audioSpeed={1}
            onChangeSpeed={() => {}}
            onCompleteStep={() => {}}
          />
        </SessionFooterHarness>
      </StrictMode>,
    );

    expect(cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Play story audio/i }));
    expect(speak).toHaveBeenCalledTimes(1);
    unmountStep1();

    // Reset speech mock for Step 2 under StrictMode
    const step2Speech = installSpeechMock({ autoStart: true });
    const { unmount: unmountStep2 } = render(
      <StrictMode>
        <SessionFooterHarness>
          <StageStep2Subtitles
            story={story}
            audioSpeed={1}
            onChangeSpeed={() => {}}
            onCompleteStep={() => {}}
          />
        </SessionFooterHarness>
      </StrictMode>,
    );

    expect(step2Speech.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Play story/i }));
    expect(step2Speech.speak).toHaveBeenCalledTimes(1);
    unmountStep2();

    // Reset speech mock for Step 5 Read Along under StrictMode
    const step5Speech = installSpeechMock({ autoStart: true });
    render(
      <StrictMode>
        <SessionFooterHarness>
          <StageStep5ReadAndType
            story={story}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            myWords={[]}
            pickedWords={[]}
            audioSpeed={1}
            showArabic={false}
            initialResume={{ step5Mode: "readAlong" }}
            onChangeSpeed={() => {}}
            onUpsertWord={async () => {}}
            onRecordMetrics={() => {}}
            onCompleteStep={() => {}}
          />
        </SessionFooterHarness>
      </StrictMode>,
    );

    expect(step5Speech.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Play all/i }));
    expect(step5Speech.speak).toHaveBeenCalledTimes(1);
  });

  it("route change cancels speechSynthesis, while initial mount does NOT", async () => {
    const { cancel, synth } = installSpeechMock({ autoStart: true });
    const stopSpy = vi.spyOn(audioManager, "stop");

    const router = getRouter();
    router.update({
      history: createMemoryHistory({ initialEntries: ["/learn"] }),
      context: router.options.context,
    });

    await router.load();
    expect(cancel).not.toHaveBeenCalled();
    expect(stopSpy).not.toHaveBeenCalled();

    // Start speaking while on /learn
    audioManager.speakText("First sentence while learning.");
    expect(synth.speaking).toBe(true);
    cancel.mockClear();
    stopSpy.mockClear();

    // Same-pathname search update should NOT cancel active audio
    await router.navigate({ to: "/learn", search: { ref: "stay" } as never });
    expect(cancel).not.toHaveBeenCalled();
    expect(stopSpy).not.toHaveBeenCalled();

    // Actual route navigation to /library MUST stop audio and cancel speechSynthesis
    await router.navigate({ to: "/library" });
    expect(stopSpy).toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
  });

  it("Step 2 Next footer button advances immediately with no audio, and silent fallback advances timer & highlight", () => {
    vi.useFakeTimers();
    // Completely remove speechSynthesis to simulate unavailable audio environment
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: undefined,
    });
    const toastSpy = vi.spyOn(toast, "info").mockImplementation(() => "toast-id");
    const onCompleteStep = vi.fn();
    const story = { ...MOCK_STORY_PARTS[0]!, audioUrl: null };

    render(
      <SessionFooterHarness>
        <StageStep2Subtitles
          story={story}
          audioSpeed={1}
          onChangeSpeed={() => {}}
          onCompleteStep={onCompleteStep}
        />
      </SessionFooterHarness>,
    );

    const footerPrimary = screen.getByTestId("session-footer-primary");
    expect(footerPrimary).toHaveTextContent("Next");
    expect(footerPrimary).not.toHaveTextContent("Next sentence");

    // Start playing without speechSynthesis -> silent timed fallback must run & toast once
    fireEvent.click(screen.getByRole("button", { name: /Play story/i }));
    expect(toastSpy).toHaveBeenCalledWith("Audio unavailable");
    expect(screen.getByRole("status")).toHaveTextContent(/Audio unavailable/i);

    const initialCounter = screen.getByText(/Sentence 1 of/i).textContent;
    act(() => {
      vi.advanceTimersByTime(6500);
    });
    const updatedCounter = screen.getByText(/Sentence \d+ of/i).textContent;
    expect(updatedCounter).not.toBe(initialCounter);

    // User can advance to the next step at any time via footer Next button
    fireEvent.click(footerPrimary);
    expect(onCompleteStep).toHaveBeenCalledTimes(1);
  });

  it("FitText re-measures via rAF and stays within maxFontPx (<= 56px) after exiting and re-entering fullscreen", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    let boxWidth = 1400;
    let boxHeight = 900;

    // Intercept clientWidth/clientHeight & scrollWidth/scrollHeight on the DOM containers
    const origClientW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const origClientH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    const origScrollW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const origScrollH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return boxWidth;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get() {
        return boxHeight;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get() {
        return 400;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get() {
        const fontPx = Number.parseInt(this.style?.fontSize || "24", 10) || 24;
        return fontPx * 6;
      },
    });

    try {
      const { container } = render(
        <FitText
          minFontPx={24}
          maxFontPx={56}
          textKey="fullscreen-clamp"
          paragraphs={[{ id: "p1", text: "Today is a bright morning in the classroom." }]}
        />,
      );

      const getMeasuredFontPx = () => {
        const measureEl = container.querySelector('[style*="font-size"]') as HTMLElement | null;
        return Number.parseInt(measureEl?.style.fontSize || "0", 10);
      };

      expect(getMeasuredFontPx()).toBe(56);

      // Exit fullscreen to a smaller viewport (900x260 -> fits smaller than 56px)
      boxWidth = 900;
      boxHeight = 260;
      act(() => {
        document.dispatchEvent(new Event("fullscreenchange"));
        window.dispatchEvent(new Event("resize"));
        while (rafQueue.length > 0) {
          const cb = rafQueue.shift();
          cb?.(performance.now());
        }
      });

      const exitedFont = getMeasuredFontPx();
      expect(exitedFont).toBeGreaterThanOrEqual(24);
      expect(exitedFont).toBeLessThanOrEqual(56);

      // Re-enter fullscreen with an ultra-large viewport (2560x1440): font must clamp strictly <= 56px
      boxWidth = 2560;
      boxHeight = 1440;
      act(() => {
        document.dispatchEvent(new Event("fullscreenchange"));
        window.dispatchEvent(new Event("resize"));
        while (rafQueue.length > 0) {
          const cb = rafQueue.shift();
          cb?.(performance.now());
        }
      });

      const reenteredFont = getMeasuredFontPx();
      expect(reenteredFont).toBe(56);
      expect(reenteredFont).toBeLessThanOrEqual(56);
    } finally {
      if (origClientW) Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientW);
      if (origClientH) Object.defineProperty(HTMLElement.prototype, "clientHeight", origClientH);
      if (origScrollW) Object.defineProperty(HTMLElement.prototype, "scrollWidth", origScrollW);
      if (origScrollH) Object.defineProperty(HTMLElement.prototype, "scrollHeight", origScrollH);
    }
  });
});
