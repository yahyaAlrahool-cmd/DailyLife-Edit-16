import {
  CANCEL_TO_SPEAK_DELAY_MS,
  HTML_AUDIO_SEEK_TIMEOUT_MS,
  IDLE_WAKEUP_THRESHOLD_MS,
  SEGMENT_FADE_IN_MS,
  SEGMENT_PREROLL_MS,
  WEBAUDIO_WAKEUP_SILENCE_MS,
  primeAudioOnFirstGesture,
  safeStartHtmlAudio,
  scheduleSafeSpeak,
} from "@/lib/simple/audio/safe-start";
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
  volume = 1;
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

  it("enforces single active source by canceling previous speech and waiting 60ms before next speak", () => {
    const firstEnded = vi.fn();
    audioManager.speakSentences([{ text: "Old track line 1." }, { text: "Old track line 2." }], {
      onEnded: firstEnded,
    });
    expect(spoken).toHaveLength(1);

    // Starting a new track cancels the old track, does NOT speak synchronously on the cancel tick,
    // and speaks the replacement line after CANCEL_TO_SPEAK_DELAY_MS (60ms)
    audioManager.speakText("Replacement line.");
    expect(cancelCalls).toBeGreaterThanOrEqual(1);
    expect(spoken).toHaveLength(1);

    vi.advanceTimersByTime(CANCEL_TO_SPEAK_DELAY_MS - 1);
    expect(spoken).toHaveLength(1);
    vi.advanceTimersByTime(1);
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

  it("covers safe-start clipping protections: gesture priming, paused resume, seeked/fallback, clamped pre-roll, fade-in, and WebAudio idle wakeup", () => {
    const resumeSpy = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        paused: true,
        getVoices: () => [{ name: "Aria", lang: "en-US", default: true }],
        speak: (u: MockUtterance) => {
          spoken.push(u);
        },
        cancel: () => {
          cancelCalls += 1;
        },
        pause: () => {},
        resume: resumeSpy,
      },
    });

    // First gesture priming runs once at volume = 0
    expect(primeAudioOnFirstGesture()).toBe(true);
    expect(primeAudioOnFirstGesture()).toBe(false);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]!.volume).toBe(0);

    // Resumes paused synth before speak
    const utt = new MockUtterance("Resumed");
    const cancelSched = scheduleSafeSpeak({
      synth: window.speechSynthesis as unknown as never,
      utterance: utt,
      isActive: () => true,
    });
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(2);
    cancelSched();

    // HTMLAudio pre-roll clamped >= 0, wait for seeked + 300ms timeout fallback + 30ms fade-in
    const listeners: Record<string, Set<() => void>> = {};
    const audioMock = {
      preload: "none",
      currentTime: 0,
      readyState: 1,
      volume: 1,
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      addEventListener: (t: string, cb: () => void) => {
        if (!listeners[t]) listeners[t] = new Set();
        listeners[t]!.add(cb);
      },
      removeEventListener: (t: string, cb: () => void) => {
        listeners[t]?.delete(cb);
      },
    };
    const res1 = safeStartHtmlAudio({
      audio: audioMock,
      startMs: 30,
      preRollMs: SEGMENT_PREROLL_MS,
      fadeInMs: SEGMENT_FADE_IN_MS,
      waitForSeeked: true,
      isActive: () => true,
    });
    expect(audioMock.preload).toBe("auto");
    expect(res1.effectiveStartMs).toBe(0);
    expect(audioMock.currentTime).toBe(0);
    expect(audioMock.play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HTML_AUDIO_SEEK_TIMEOUT_MS);
    expect(audioMock.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SEGMENT_FADE_IN_MS + 10);
    expect(audioMock.volume).toBe(1);
    res1.cleanup();
    expect(vi.getTimerCount()).toBe(0);

    // WebAudio 120ms silent lead-in after > 3s idle
    const sourceStartSpy = vi.fn();
    class MockAudioContext {
      sampleRate = 44100;
      state = "running";
      destination = {};
      createBuffer = () => ({}) as AudioBuffer;
      createBufferSource = () =>
        ({
          buffer: null,
          connect: () => {},
          start: sourceStartSpy,
        }) as unknown as AudioBufferSourceNode;
      createGain = () =>
        ({
          gain: { value: 1 },
          connect: () => {},
        }) as unknown as GainNode;
      close = async () => {};
    }
    vi.stubGlobal("AudioContext", MockAudioContext);
    vi.advanceTimersByTime(IDLE_WAKEUP_THRESHOLD_MS + 100);
    const uttIdle = new MockUtterance("After idle");
    const stopIdle = scheduleSafeSpeak({
      synth: window.speechSynthesis as unknown as never,
      utterance: uttIdle,
      isActive: () => true,
    });
    expect(sourceStartSpy).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(2);
    vi.advanceTimersByTime(WEBAUDIO_WAKEUP_SILENCE_MS - 1);
    expect(spoken).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(spoken).toHaveLength(3);
    stopIdle();
    expect(vi.getTimerCount()).toBe(0);
  });
});
