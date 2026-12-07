import { createElement } from "react";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import {
  SubtitlePlayerController,
  type SubtitleAudioLike,
  type SubtitleSpeechSynthesisLike,
  type SubtitleUtteranceLike,
} from "@/lib/simple/subtitle-player";
import { CANCEL_TO_SPEAK_DELAY_MS } from "@/lib/simple/audio/safe-start";
import { PAUSE_BETWEEN_SENTENCES_MS } from "@/lib/simple/subtitle-timing";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";

class MockAudio implements SubtitleAudioLike {
  src: string;
  playbackRate = 1;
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

function makeMockSpeech() {
  const spoken: SubtitleUtteranceLike[] = [];
  const cancel = vi.fn();
  const speak = vi.fn((u: SubtitleUtteranceLike) => {
    spoken.push(u);
  });
  const synth: SubtitleSpeechSynthesisLike = { speak, cancel };
  const createUtterance = (text: string): SubtitleUtteranceLike => ({
    text,
    lang: "en-US",
    rate: 1,
    onstart: null,
    onend: null,
    onerror: null,
  });
  return { spoken, synth, cancel, createUtterance };
}

describe("SubtitlePlayerController & dynamic sentence timings", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("computes realistic TTS duration (~35-65s, never 180s) for my-first-day-p1 and refines from measured utterances", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const { spoken, synth, createUtterance } = makeMockSpeech();

    const ctrl = new SubtitlePlayerController({
      sentences: story.sentences,
      audioUrl: null,
      explicitDurationSec: story.durationSec ?? null,
      rate: 1,
      now: () => Date.now(),
      getSpeechSynthesis: () => synth,
      createUtterance,
    });

    const initial = ctrl.getSnapshot();
    expect(initial.status).toBe("idle");
    expect(initial.totalDurationSec).not.toBe(180);
    expect(initial.totalDurationSec).toBeGreaterThanOrEqual(35);
    expect(initial.totalDurationSec).toBeLessThanOrEqual(75);
    expect(initial.timedSentences).toHaveLength(story.sentences.length);

    ctrl.play();
    expect(spoken).toHaveLength(1);
    spoken[0]!.onstart?.();
    vi.advanceTimersByTime(4200);
    spoken[0]!.onend?.();

    const afterFirst = ctrl.getSnapshot();
    expect(afterFirst.totalDurationSec).toBeGreaterThan(initial.totalDurationSec);
    expect(afterFirst.progressRatio).toBeLessThanOrEqual(1);

    ctrl.destroy();
  });

  it("tracks real wall clock elapsedMs accurately (25,000ms playing -> 25s ± 300ms) and caps progress <= 1", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const { spoken, synth, createUtterance } = makeMockSpeech();

    const ctrl = new SubtitlePlayerController({
      sentences: story.sentences,
      audioUrl: null,
      explicitDurationSec: null,
      rate: 1.25,
      now: () => Date.now(),
      getSpeechSynthesis: () => synth,
      createUtterance,
    });

    ctrl.play();
    // Play 5 sentences of 4700ms speech + 300ms gap = 5000ms each = 25000ms total
    for (let i = 0; i < 5; i += 1) {
      const utt = spoken[spoken.length - 1]!;
      expect(utt.rate).toBe(1.25);
      utt.onstart?.();
      vi.advanceTimersByTime(4700);
      utt.onend?.();
      vi.advanceTimersByTime(300);
    }

    const snap = ctrl.getSnapshot();
    expect(Math.abs(snap.elapsedMs - 25_000)).toBeLessThanOrEqual(300);
    expect(snap.progressRatio).toBeLessThanOrEqual(1);
    expect(snap.activeIndex).toBeGreaterThanOrEqual(0);
    expect(snap.activeIndex).toBeLessThan(story.sentences.length);

    // Even if an utterance runs far longer than estimate, progressRatio never exceeds 1
    const longUtt = spoken[spoken.length - 1]!;
    longUtt.onstart?.();
    vi.advanceTimersByTime(120_000);
    const overSnap = ctrl.getSnapshot();
    expect(overSnap.progressRatio).toBeLessThanOrEqual(1);
    expect(overSnap.elapsedMs).toBeLessThanOrEqual(overSnap.totalDurationSec * 1000);

    ctrl.destroy();
  });

  it("changes speed immediately mid-playback, canceling synth and restarting current sentence at new rate while keeping index", () => {
    const sentences = MOCK_STORY_PARTS[0]!.sentences.slice(0, 4);
    const { spoken, synth, cancel, createUtterance } = makeMockSpeech();

    const ctrl = new SubtitlePlayerController({
      sentences,
      audioUrl: null,
      rate: 1,
      now: () => Date.now(),
      getSpeechSynthesis: () => synth,
      createUtterance,
    });

    ctrl.play();
    spoken[0]!.onstart?.();
    vi.advanceTimersByTime(1000);
    spoken[0]!.onend?.();
    vi.advanceTimersByTime(PAUSE_BETWEEN_SENTENCES_MS);

    expect(ctrl.getSnapshot().activeIndex).toBe(1);
    expect(spoken).toHaveLength(2);
    expect(spoken[1]!.rate).toBe(1);

    spoken[1]!.onstart?.();
    vi.advanceTimersByTime(600);
    ctrl.setRate(1.25);

    expect(cancel).toHaveBeenCalled();
    expect(ctrl.getSnapshot().status).toBe("playing");
    expect(ctrl.getSnapshot().activeIndex).toBe(1);
    vi.advanceTimersByTime(CANCEL_TO_SPEAK_DELAY_MS);
    expect(spoken).toHaveLength(3);
    expect(spoken[2]!.text).toBe(sentences[1]!.text);
    expect(spoken[2]!.rate).toBe(1.25);

    ctrl.destroy();
  });

  it("handles play, pause preserving index, playSingleSentence, jumpToSentence, 300ms gap, and finished transition", () => {
    const sentences = MOCK_STORY_PARTS[0]!.sentences.slice(0, 3);
    const { spoken, synth, createUtterance } = makeMockSpeech();

    const ctrl = new SubtitlePlayerController({
      sentences,
      audioUrl: null,
      rate: 1,
      initialIndex: 99,
      now: () => Date.now(),
      getSpeechSynthesis: () => synth,
      createUtterance,
    });

    // Clamped initial index
    expect(ctrl.getSnapshot().activeIndex).toBe(2);

    // Jump back to 0 and start
    ctrl.jumpToSentence(0);
    expect(ctrl.getSnapshot().activeIndex).toBe(0);
    expect(ctrl.getSnapshot().status).toBe("idle");

    // Play single sentence stops after finishing without advancing to sentence 1
    ctrl.playSingleSentence(0);
    expect(spoken).toHaveLength(1);
    spoken[0]!.onstart?.();
    vi.advanceTimersByTime(900);
    spoken[0]!.onend?.();
    vi.advanceTimersByTime(500);
    expect(ctrl.getSnapshot().status).toBe("paused");
    expect(ctrl.getSnapshot().activeIndex).toBe(0);
    expect(spoken).toHaveLength(1);

    // Continuous play
    ctrl.play(0);
    expect(ctrl.getSnapshot().status).toBe("playing");
    expect(spoken).toHaveLength(2);

    spoken[1]!.onstart?.();
    vi.advanceTimersByTime(1200);
    spoken[1]!.onend?.();

    // Gap must be PAUSE_BETWEEN_SENTENCES_MS (300ms <= 400ms)
    expect(PAUSE_BETWEEN_SENTENCES_MS).toBe(300);
    vi.advanceTimersByTime(299);
    expect(spoken).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(spoken).toHaveLength(3);
    expect(ctrl.getSnapshot().activeIndex).toBe(1);

    // Pause preserves exact index and resume continues from it
    ctrl.pause();
    expect(ctrl.getSnapshot().status).toBe("paused");
    expect(ctrl.getSnapshot().activeIndex).toBe(1);

    ctrl.play();
    expect(ctrl.getSnapshot().status).toBe("playing");
    expect(ctrl.getSnapshot().activeIndex).toBe(1);
    vi.advanceTimersByTime(CANCEL_TO_SPEAK_DELAY_MS);
    expect(spoken).toHaveLength(4);

    // Jump directly to final sentence while playing
    ctrl.jumpToSentence(2);
    expect(ctrl.getSnapshot().activeIndex).toBe(2);
    expect(ctrl.getSnapshot().status).toBe("playing");
    vi.advanceTimersByTime(CANCEL_TO_SPEAK_DELAY_MS);
    expect(spoken).toHaveLength(5);

    // Finish last sentence -> finished state keeping last index
    spoken[4]!.onstart?.();
    vi.advanceTimersByTime(1500);
    spoken[4]!.onend?.();
    expect(ctrl.getSnapshot().status).toBe("finished");
    expect(ctrl.getSnapshot().activeIndex).toBe(2);

    ctrl.destroy();
  });

  it("uses real audio loadedmetadata duration and timeupdate events when audioUrl is provided", () => {
    const sentences = MOCK_STORY_PARTS[0]!.sentences.slice(0, 3);
    let mockAudio: MockAudio | null = null;

    const ctrl = new SubtitlePlayerController({
      sentences,
      audioUrl: "/media/test-story.mp3",
      explicitDurationSec: null,
      rate: 1,
      createAudio: (url) => {
        mockAudio = new MockAudio(url);
        return mockAudio;
      },
      getSpeechSynthesis: () => null,
    });

    expect(mockAudio).not.toBeNull();
    mockAudio!.duration = 24;
    mockAudio!.emit("loadedmetadata");

    expect(ctrl.getSnapshot().totalDurationSec).toBe(24);
    expect(ctrl.getSnapshot().usingRealAudio).toBe(true);

    ctrl.play();
    expect(mockAudio!.play).toHaveBeenCalledTimes(1);

    mockAudio!.currentTime = 18;
    mockAudio!.emit("timeupdate");
    expect(ctrl.getSnapshot().activeIndex).toBe(2);

    mockAudio!.emit("ended");
    expect(ctrl.getSnapshot().status).toBe("finished");

    ctrl.destroy();
  });

  it("renders StageStep2Subtitles in English only with full story visible in every state", () => {
    vi.useRealTimers();
    const story = MOCK_STORY_PARTS[0]!;
    const setFooterState = vi.fn();

    render(
      createElement(
        SessionWorkspaceProvider,
        { value: { setFooterState } },
        createElement(StageStep2Subtitles, {
          story,
          audioSpeed: 1,
          onChangeSpeed: vi.fn(),
          onCompleteStep: vi.fn(),
        }),
      ),
    );

    // Full story sentences remain visible in idle, Play story, sentence jump, and Previous interactions
    for (const s of story.sentences) {
      expect(screen.getByText(s.text)).toBeInTheDocument();
    }
    expect(screen.queryByText(/Words here/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next sentence/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Play sentence/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Previous/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /^Play story$/i }));
    for (const s of story.sentences) {
      expect(screen.getByText(s.text)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: story.sentences[2]!.text }));
    expect(screen.getByRole("button", { name: /Previous/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Previous/i }));
    expect(screen.getByRole("button", { name: story.sentences[1]!.text })).toHaveAttribute(
      "aria-current",
      "true",
    );
    for (const s of story.sentences) {
      expect(screen.getByText(s.text)).toBeInTheDocument();
    }
  });
});
