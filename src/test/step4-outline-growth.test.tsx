import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import {
  computeOutlineLayout,
  STEP4_HORIZONTAL_PADDING_PX,
  STEP4_LINE_HEIGHT_PX,
  trimWordsToLastFittingLines,
} from "@/lib/simple/step4-outline";
import { SPEECH_SILENCE_MS } from "@/lib/simple/useSpeechRecognition";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { StageStep8FreeSpeaking } from "@/components/simple/stage/StageStep8FreeSpeaking";
import { WordPractice } from "@/components/simple/WordPractice";

class ElasticSpeechRecognitionMock {
  static latest: ElasticSpeechRecognitionMock | null = null;
  lang = "en-US";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    ElasticSpeechRecognitionMock.latest = this;
  }

  start() {
    this.onstart?.();
  }

  stop() {
    this.onend?.();
  }

  abort() {}

  emitResult(transcript: string, isFinal: boolean) {
    this.onresult?.({
      resultIndex: 0,
      results: [Object.assign([{ transcript }], { isFinal })],
    });
  }
}

describe("Step 4 elastic outline layout helper & speech fixes", () => {
  const monoMeasure = (text: string) => text.length * 10;

  beforeEach(() => {
    ElasticSpeechRecognitionMock.latest = null;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("grows horizontally with 2 * avgWord headroom before hitting inner edge, enforces monotonic non-shrink, and caps at maxWidthPx", () => {
    const baseInput = {
      initialWidthPx: 260,
      maxWidthPx: 600,
      baseRowHeightPx: 46,
      lineHeightPx: STEP4_LINE_HEIGHT_PX,
      horizontalPaddingPx: STEP4_HORIZONTAL_PADDING_PX,
      freeVerticalSpacePx: 460,
      rightEdgeLimitPx: 586,
      measureTextWidth: monoMeasure,
    };

    // Short text well inside inner width (260 - 28 = 232): does not grow yet
    const short = computeOutlineLayout({
      ...baseInput,
      transcript: "Hello world", // width = 110 < 232 - 25
    });
    expect(short.widthPx).toBe(260);
    expect(short.heightPx).toBe(46);
    expect(short.lineCount).toBe(1);
    expect(short.radiusPx).toBe(23);
    expect(short.pctPosition).toBe("right");

    // Near right edge (>= 232 - 0.5 * avgWordWidth): grows to textWidth + 2 * avgWord + 28
    const longer = computeOutlineLayout({
      ...baseInput,
      transcript: "alpha bravo charlie delta", // 25 chars => 250px, avg word ~55px
      prevWidthPx: short.widthPx,
      prevLines: short.lineCount,
    });
    expect(longer.widthPx).toBeGreaterThan(260);
    expect(longer.widthPx).toBeLessThanOrEqual(600);
    expect(longer.lineCount).toBe(1);

    // Monotonicity: even if an interim result fluctuates shorter, width never shrinks mid-attempt
    const jitter = computeOutlineLayout({
      ...baseInput,
      transcript: "alpha",
      prevWidthPx: longer.widthPx,
      prevLines: longer.lineCount,
    });
    expect(jitter.widthPx).toBe(longer.widthPx);

    // Very long text hits maxWidthPx, wraps onto next lines 1 line at a time, and keeps min(height/2, 24) radius
    const twoLines = computeOutlineLayout({
      ...baseInput,
      transcript: "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike",
      prevWidthPx: longer.widthPx,
      prevLines: longer.lineCount,
    });
    expect(twoLines.widthPx).toBe(600);
    expect(twoLines.lineCount).toBe(2);
    expect(twoLines.heightPx).toBe(46 + STEP4_LINE_HEIGHT_PX);
    expect(twoLines.extraHeightPx).toBe(STEP4_LINE_HEIGHT_PX);
    expect(twoLines.radiusPx).toBe(24);
    expect(twoLines.pctPosition).toBe("under");
    expect(twoLines.displacementBelowPx).toBe(STEP4_LINE_HEIGHT_PX + 30);
  });

  it("caps lines at min(4, maxFittingLines) to protect the footer and trims oldest leading words with …", () => {
    // Enough vertical space for at most 2 lines (30px under-reserve + 35px leftover = only 1 extra line fits)
    const tight = computeOutlineLayout({
      transcript:
        "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen",
      initialWidthPx: 220,
      maxWidthPx: 240,
      baseRowHeightPx: 46,
      lineHeightPx: STEP4_LINE_HEIGHT_PX,
      horizontalPaddingPx: STEP4_HORIZONTAL_PADDING_PX,
      freeVerticalSpacePx: 65,
      rightEdgeLimitPx: 226,
      measureTextWidth: monoMeasure,
    });
    expect(tight.maxLines).toBe(2);
    expect(tight.lineCount).toBe(2);
    expect(tight.truncated).toBe(true);
    expect(tight.visibleTranscript.startsWith("… ")).toBe(true);
    expect(tight.visibleTranscript).toContain("sixteen");

    // Ample vertical space caps strictly at 4 lines
    const roomy = trimWordsToLastFittingLines(
      Array.from({ length: 40 }, (_, i) => `word${i + 1}`),
      212,
      4,
      monoMeasure,
    );
    expect(roomy.truncated).toBe(true);
    expect(roomy.lines.length).toBeLessThanOrEqual(4);
    expect(roomy.visibleTranscript.startsWith("… ")).toBe(true);
    expect(roomy.visibleTranscript).toContain("word40");
  });

  it("applies elastic outline width/height, synchronized bottom-row translateY, under-right % placement, 1000ms silence scoring, and zero leaked timers/rAF on unmount", async () => {
    vi.stubGlobal("SpeechRecognition", ElasticSpeechRecognitionMock);
    vi.useFakeTimers();

    expect(SPEECH_SILENCE_MS).toBe(1000);

    const story = MOCK_STORY_PARTS[0]!;
    const view = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["small"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={false}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      await Promise.resolve();
    });

    // Select word (slot 0 -> sentences start at slot 1 = 46px)
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-big-word"));
      vi.advanceTimersByTime(32);
    });

    const outline = screen.getByTestId("step4-speaking-outline");
    expect(outline.style.width).toBe("460px");
    expect(outline.style.height).toBe("46px");
    expect(outline.style.contain).toBe("layout paint");

    const rec = ElasticSpeechRecognitionMock.latest!;
    const longSpoken =
      "I walked through the bright morning garden to visit my friendly grandmother and talk about all the wonderful stories we read together yesterday afternoon in class";

    await act(async () => {
      rec.emitResult(longSpoken, false);
      vi.advanceTimersByTime(32);
    });

    // Expanded width, grown height, displaced bottom row & sentences below
    expect(parseInt(outline.style.width, 10)).toBeGreaterThan(460);
    expect(parseInt(outline.style.height, 10)).toBeGreaterThan(46);
    expect(screen.getByTestId("step4-bottom-row").style.transform).not.toBe(
      "translate3d(0, 0px, 0)",
    );

    // Still waiting at 500ms and 900ms; scores at 1000ms and renders % under bottom-right corner
    await act(async () => {
      vi.advanceTimersByTime(850);
    });
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    const pct = screen.getByTestId("step4-match-pct");
    expect(pct).toHaveAttribute("data-pct-placement", "under");
    expect(screen.queryByText(/Unrecognised words/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play correct audio/i })).not.toBeInTheDocument();

    // Retry resets outline back to initial 460x46 and 0px bottom-row displacement
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      vi.advanceTimersByTime(32);
    });
    expect(outline.style.width).toBe("460px");
    expect(outline.style.height).toBe("46px");
    expect(screen.getByTestId("step4-bottom-row").style.transform).toBe("translate3d(0, 0px, 0)");

    // Unmount leaves 0 leaked timers / rAF callbacks
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses instant size transitions (transition: none) on outline under data-motion='reduce'", async () => {
    vi.stubGlobal("SpeechRecognition", ElasticSpeechRecognitionMock);
    vi.useFakeTimers();

    const story = MOCK_STORY_PARTS[0]!;
    render(
      <div className="dh-simple" data-motion="reduce">
        <StageStep4PracticeWords
          story={story}
          pickedWords={["small"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={false}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onCompleteStep={() => {}}
        />
      </div>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-big-word"));
      vi.advanceTimersByTime(32);
    });

    const outline = screen.getByTestId("step4-speaking-outline");
    expect(outline.style.transition).toBe("none");
  });

  it("never renders Unrecognised words or Play correct audio in WordPractice Say it or StageStep8FreeSpeaking while keeping recordMistake", async () => {
    vi.stubGlobal("SpeechRecognition", ElasticSpeechRecognitionMock);
    vi.useFakeTimers();

    const story = MOCK_STORY_PARTS[0]!;

    render(
      <WordPractice
        subject={{
          word: "small",
          pos: "adjective",
          source: { stageId: story.id, part: 1, stepName: "Words" },
        }}
        words350={MOCK_WORDS_350}
        oxford={MOCK_OXFORD_WORDS}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Say it/i }));
      await Promise.resolve();
    });
    await act(async () => {
      ElasticSpeechRecognitionMock.latest?.emitResult("wrong", true);
    });

    expect(screen.getByText(/Pronunciation match: 0%/i)).toBeInTheDocument();
    expect(screen.queryByText(/Unrecognised words/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play correct audio/i })).not.toBeInTheDocument();

    cleanup();

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep8FreeSpeaking
          story={story}
          targetWords={["small"]}
          initialTranscript="unrelated"
          initialElapsedSec={10}
          onFinishSpeaking={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    expect(screen.queryByText(/Unrecognised words/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play correct audio/i })).not.toBeInTheDocument();
  });
});
