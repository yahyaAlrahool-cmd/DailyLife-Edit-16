import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  audioManager,
  selectPreferredEnglishVoice,
  splitSentencesForTts,
} from "@/lib/simple/audio/audio-manager";

class MockUtterance {
  text: string;
  lang = "en-US";
  rate = 1;
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: ((evt: { error?: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

describe("SimpleAudioManager singleton & helpers", () => {
  const spoken: MockUtterance[] = [];
  let cancelCalls = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    spoken.length = 0;
    cancelCalls = 0;

    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speaking: false,
        paused: false,
        getVoices: () => [{ name: "Aria", lang: "en-US", default: true }],
        speak: (u: MockUtterance) => {
          spoken.push(u);
        },
        cancel: () => {
          cancelCalls += 1;
        },
        pause: () => {},
        resume: () => {},
      },
    });
  });

  afterEach(() => {
    audioManager.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("splits text cleanly and prefers default en-US English voice", () => {
    expect(splitSentencesForTts("Hello world. How are you? Great!")).toEqual([
      "Hello world.",
      "How are you?",
      "Great!",
    ]);

    const picked = selectPreferredEnglishVoice([
      { name: "Arabic", lang: "ar-SA", default: false },
      { name: "UK", lang: "en-GB", default: false },
      { name: "US", lang: "en-US", default: true },
    ]);
    expect(picked?.name).toBe("US");
  });

  it("chains multi-sentence playback in order and fires onSentenceChange + onEnded", () => {
    const changes: number[] = [];
    const onEnded = vi.fn();

    audioManager.speakSentences(
      [{ text: "First sentence." }, { text: "Second sentence." }, { text: "Third sentence." }],
      {
        startIndex: 0,
        rate: 1,
        onSentenceChange: (idx) => changes.push(idx),
        onEnded,
      },
    );

    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.text).toBe("First sentence.");
    expect(changes).toEqual([0]);

    spoken[0]?.onend?.();
    expect(spoken).toHaveLength(2);
    expect(spoken[1]?.text).toBe("Second sentence.");
    expect(changes).toEqual([0, 1]);

    spoken[1]?.onend?.();
    expect(spoken).toHaveLength(3);
    expect(changes).toEqual([0, 1, 2]);

    spoken[2]?.onend?.();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("enforces single active source by canceling previous speech when starting a new one or stopping", () => {
    const firstEnded = vi.fn();
    audioManager.speakSentences([{ text: "Old track line 1." }, { text: "Old track line 2." }], {
      onEnded: firstEnded,
    });
    expect(spoken).toHaveLength(1);

    // Starting a new track cancels the old track and invalidates stale onend callbacks
    audioManager.speakText("Replacement line.");
    expect(cancelCalls).toBeGreaterThanOrEqual(1);
    expect(spoken).toHaveLength(2);
    expect(spoken[1]?.text).toBe("Replacement line.");

    // Late onend on superseded utterance must NOT advance old track or call old callback
    spoken[0]?.onend?.();
    expect(spoken).toHaveLength(2);
    expect(firstEnded).not.toHaveBeenCalled();

    audioManager.stop();
    const cancelCountBefore = cancelCalls;
    expect(cancelCountBefore).toBeGreaterThanOrEqual(2);
  });

  it("emits warning and skips to next sentence after 1s on non-canceled synthesis error", () => {
    const onWarning = vi.fn();
    const onEnded = vi.fn();

    audioManager.speakSentences([{ text: "Broken line." }, { text: "Next healthy line." }], {
      onWarning,
      onEnded,
    });

    expect(spoken).toHaveLength(1);
    spoken[0]?.onerror?.({ error: "synthesis-failed" });

    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(1);

    vi.advanceTimersByTime(1000);
    expect(spoken).toHaveLength(2);
    expect(spoken[1]?.text).toBe("Next healthy line.");

    spoken[1]?.onend?.();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});
