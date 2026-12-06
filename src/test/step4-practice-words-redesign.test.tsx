import fs from "node:fs";
import path from "node:path";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  clearLoggedMissingSynonymsForTest,
  getLoggedMissingSynonymWords,
  splitHighlightedWordSegments,
} from "@/lib/simple/synonyms";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";

class ControllableMockSpeechRecognition {
  static latest: ControllableMockSpeechRecognition | null = null;
  lang = "en-US";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  stopCount = 0;

  constructor() {
    ControllableMockSpeechRecognition.latest = this;
  }

  start() {
    this.onstart?.();
  }

  stop() {
    this.stopCount += 1;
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

describe("Step 4 Practice Words redesign", () => {
  const story = MOCK_STORY_PARTS[0]!;

  beforeEach(() => {
    ControllableMockSpeechRecognition.latest = null;
    clearLoggedMissingSynonymsForTest();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("removes HelperDock, Type it button, word speaker button, and right-side Arabic while keeping synonyms and Saved pill", () => {
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["small"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={true}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    expect(screen.queryByTestId("helper-dock")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Type it/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Show example sentence/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("step4-word-arabic")).not.toBeInTheDocument();

    expect(screen.getByText(/adjective · word 1 of 1/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Say it" })).toBeInTheDocument();
    expect(screen.getByTestId("step4-example-0")).toHaveTextContent("I live in a small town.");
    expect(screen.getByTestId("step4-example-1")).toHaveTextContent(
      "We sit in a small room with wide windows.",
    );
    expect(screen.getByTestId("step4-example-2")).toHaveTextContent(
      "We study in a small study group.",
    );

    const bottomRow = screen.getByTestId("step4-bottom-row");
    expect(bottomRow).toHaveTextContent("little");
    expect(bottomRow).toHaveTextContent("tiny");
    expect(bottomRow).toHaveTextContent("Saved to My Words");
    expect(bottomRow).not.toHaveTextContent(/Synonyms:/i);

    // Reserved zone for 3 examples + 1 outline row = 4 * 46px = 184px
    expect(screen.getByTestId("step4-sentences-zone").style.height).toBe("184px");
  });

  it("highlights whole-word case-insensitive target occurrences without matching inside unrelated words", () => {
    expect(splitHighlightedWordSegments("Every student opens a fresh pen.", "pen")).toEqual([
      ["Every student opens a fresh ", false],
      ["pen", true],
      [".", false],
    ]);
  });

  it("logs words missing synonyms to the DEV logger report without rendering a fallback label", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["unknownwordxyz"]}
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

    expect(getLoggedMissingSynonymWords()).toContain("unknownwordxyz");
    expect(warnSpy).toHaveBeenCalled();
    expect(screen.getByTestId("step4-bottom-row")).toHaveTextContent("Saved to My Words");
  });

  it("handles outside-mic-mode single taps for audio once under StrictMode and double-tap Arabic toggles gated on AR", () => {
    const speakSpy = vi.spyOn(audioManager, "speakText").mockImplementation(() => {});

    const { rerender } = render(
      <StrictMode>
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
        </SessionWorkspaceProvider>
      </StrictMode>,
    );

    // Single tap plays word / sentence audio once even in StrictMode
    fireEvent.click(screen.getByTestId("step4-big-word"));
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenLastCalledWith("small");

    const ex0 = screen.getByTestId("step4-example-0");
    fireEvent.click(ex0);
    expect(speakSpy).toHaveBeenCalledTimes(2);
    expect(speakSpy).toHaveBeenLastCalledWith("I live in a small town.");

    // AR is OFF -> double-tap does nothing
    fireEvent.dblClick(screen.getByTestId("step4-big-word"));
    fireEvent.dblClick(ex0);
    expect(screen.queryByTestId("step4-word-arabic")).not.toBeInTheDocument();
    expect(ex0).toHaveTextContent("I live in a small town.");

    // Turn AR ON
    rerender(
      <StrictMode>
        <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
          <StageStep4PracticeWords
            story={story}
            pickedWords={["small"]}
            words350={MOCK_WORDS_350}
            oxford={MOCK_OXFORD_WORDS}
            existingMyWords={[]}
            showArabic={true}
            onSaveWord={async () => {}}
            onMarkPracticed={() => {}}
            onCompleteStep={() => {}}
          />
        </SessionWorkspaceProvider>
      </StrictMode>,
    );

    // Double-tap big word reveals Arabic in bottom-left row, second double-tap hides it
    fireEvent.dblClick(screen.getByTestId("step4-big-word"));
    expect(screen.getByTestId("step4-word-arabic")).toHaveTextContent(
      AR_DRAFT.words["small"] ?? "",
    );
    fireEvent.dblClick(screen.getByTestId("step4-big-word"));
    expect(screen.queryByTestId("step4-word-arabic")).not.toBeInTheDocument();

    // Double-tap sentence swaps English to Arabic in the same place, second double-tap swaps back
    fireEvent.dblClick(screen.getByTestId("step4-example-0"));
    expect(screen.getByTestId("step4-example-0")).toHaveTextContent(
      AR_DRAFT.sentences["I live in a small town."]!,
    );
    fireEvent.dblClick(screen.getByTestId("step4-example-0"));
    expect(screen.getByTestId("step4-example-0")).toHaveTextContent("I live in a small town.");
  });

  it("supports full mic mode: white word, halos, ignored pre-selection speech, outline shift, live transcript, 1000ms result, retry, and outside-press exit", async () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    vi.useFakeTimers();

    const speakSpy = vi.spyOn(audioManager, "speakText").mockImplementation(() => {});
    const onPracticed = vi.fn();
    const onBackStep = vi.fn();
    const customStory = {
      ...story,
      sentences: [
        {
          text: "We sit in a small room with wide windows.",
          startMs: null,
          endMs: null,
          newWords: ["small"],
          arabic: null,
        },
        {
          text: "I have a small bag for my books.",
          startMs: null,
          endMs: null,
          newWords: ["small"],
          arabic: null,
        },
        {
          text: "She lives in a small house near the school.",
          startMs: null,
          endMs: null,
          newWords: ["small"],
          arabic: null,
        },
      ],
    };
    const wordsWithoutExtraSmall = MOCK_WORDS_350.filter((w) => w.word !== "small");

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <div data-testid="outside-area">Outside</div>
        <StageStep4PracticeWords
          story={customStory}
          pickedWords={["small"]}
          words350={wordsWithoutExtraSmall}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={true}
          onSaveWord={async () => {}}
          onMarkPracticed={onPracticed}
          onBackStep={onBackStep}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const sayItBtn = screen.getByRole("button", { name: "Say it" });
    await act(async () => {
      fireEvent.click(sayItBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Big word turns #f2eeef white, ripple active, halos shown on word + all sentences
    expect(sayItBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("step4-sayit-ripple")).toBeInTheDocument();
    expect(screen.getByTestId("step4-big-word")).toHaveAttribute("data-halo", "visible");
    expect(screen.getByTestId("step4-big-word").innerHTML).toContain("text-[#f2eeef]");
    expect(screen.getByTestId("step4-example-0")).toHaveAttribute("data-halo", "visible");
    expect(screen.getByTestId("step4-example-1")).toHaveAttribute("data-halo", "visible");
    expect(screen.getByTestId("step4-example-2")).toHaveAttribute("data-halo", "visible");

    // Speech before selecting a target is ignored
    const rec = ControllableMockSpeechRecognition.latest!;
    await act(async () => {
      rec.emitResult("ignored early words", true);
    });
    expect(screen.queryByTestId("step4-speaking-outline")).not.toBeInTheDocument();

    // Taps in mic mode ONLY select (no audio, no Arabic toggle)
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-example-1"));
    });
    expect(speakSpy).not.toHaveBeenCalled();

    expect(screen.getByTestId("step4-big-word")).toHaveAttribute("data-halo", "hidden");
    expect(screen.getByTestId("step4-example-0")).toHaveAttribute("data-halo", "hidden");
    expect(screen.getByTestId("step4-example-1")).toHaveAttribute("data-halo", "visible");
    expect(screen.getByTestId("step4-example-2")).toHaveAttribute("data-halo", "hidden");

    // Outline appears in slot 2 (under sentence 1), and sentence 2 shifts down by 1 row (92px -> slot 3? Wait: slot 0,1,2 -> outline at 2, sentence 2 at slot 3 = 138px!)
    expect(screen.getByTestId("step4-speaking-outline")).toBeInTheDocument();
    const s2Row = screen.getByTestId("step4-example-2").parentElement as HTMLElement;
    expect(s2Row.style.transform).toBe("translate3d(0, 138px, 0)");

    // Live transcript renders before 1000ms silence passes
    await act(async () => {
      rec.emitResult("I have a small back for my books.", false);
    });
    expect(screen.getByTestId("step4-spoken-transcript")).toHaveTextContent(
      "I have a small back for my books.",
    );
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    // Before 1000ms (at 900ms), still no percentage
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    // After 1000ms silence -> shows 88% (7/8 tokens) and stops ripple
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByTestId("step4-match-pct")).toHaveTextContent("88%");
    expect(screen.queryByTestId("step4-sayit-ripple")).not.toBeInTheDocument();
    expect(onPracticed).toHaveBeenCalledWith("small");

    // Pressing Say it again starts retry on same target (clears transcript & pct, keeps outline)
    await act(async () => {
      fireEvent.click(sayItBtn);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId("step4-speaking-outline")).toBeInTheDocument();
    expect(screen.getByTestId("step4-spoken-transcript")).toHaveTextContent("");
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();
    expect(screen.getByTestId("step4-sayit-ripple")).toBeInTheDocument();

    // Keyboard Enter/Space on word switches target to word inside mic mode (220ms switch transition)
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("step4-big-word"), { key: "Enter" });
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "retracting",
    );
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.getByTestId("step4-big-word")).toHaveAttribute("data-selected", "true");
    const s0Row = screen.getByTestId("step4-example-0").parentElement as HTMLElement;
    expect(s0Row.style.transform).toBe("translate3d(0, 46px, 0)");

    // Speak interim result on the new active instance so a 1000ms silence timer starts, then exit via outside press -> cancels timer, starts 220ms exit animation, and stops active recognition
    const activeRecAfterRetry = ControllableMockSpeechRecognition.latest!;
    await act(async () => {
      activeRecAfterRetry.emitResult("small", false);
    });
    const stopsBeforeExit = activeRecAfterRetry.stopCount;
    await act(async () => {
      fireEvent.click(screen.getByTestId("outside-area"));
    });
    expect(sayItBtn).toHaveAttribute("aria-pressed", "false");
    expect(activeRecAfterRetry.stopCount).toBeGreaterThan(stopsBeforeExit);
    expect(screen.getByTestId("step4-big-word")).toHaveAttribute("data-halo", "hidden");
    expect(screen.getByTestId("step4-big-word").innerHTML).toContain("text-[#5b5255]");
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "exiting",
    );

    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    expect(screen.queryByTestId("step4-speaking-outline")).not.toBeInTheDocument();

    // Even after waiting past 1000ms, cancelled silence timer never scores
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("unmounts mid-mic-mode with zero remaining timers and supports 150ms reduced-motion rules in CSS", () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    vi.useFakeTimers();

    const view = render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["small"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={true}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Say it" }));
    fireEvent.click(screen.getByTestId("step4-big-word"));
    ControllableMockSpeechRecognition.latest?.emitResult("small", false);

    // Active 1500ms silence timer exists right now
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    // Unmount clears everything cleanly
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);

    // Verify CSS contains 150ms opacity crossfade reduced-motion rules for Step 4 animations
    const css = fs.readFileSync(path.join(process.cwd(), "src/styles/simple-motion.css"), "utf8");
    expect(css).toContain(".dh-sayit-ripple");
    expect(css).toContain(".dh-outline-draw");
    expect(css).toContain(".dh-outline-retract");
    expect(css).toContain(".dh-ar-reveal");
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-sayit-ripple');
    expect(css).toContain('.dh-simple[data-motion="reduce"] .dh-outline-draw');
    expect(css).toContain("dh-halo-fade-in 150ms ease");
    expect(css).toContain("dh-outline-fade-out 150ms ease");
    expect(css).toContain("transition: opacity 150ms ease");
  });

  it("reserves (examples.length + 1) rows for 1 and 2 sentences, handles Enter/Space keyboard activation, and lets footer Back both exit mic mode and run Back", async () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    const speakSpy = vi.spyOn(audioManager, "speakText").mockImplementation(() => {});
    const onBackStep = vi.fn();

    const { StageFooter } = await import("@/components/simple/stage/StageFooter");
    const { createSessionFooterStore } =
      await import("@/components/simple/SessionWorkspaceContext");
    const footerStore = createSessionFooterStore();

    // "school" has 1 example sentence -> 2 reserved rows = 92px
    const { rerender } = render(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["school", "kite"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={false}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onBackStep={onBackStep}
          onCompleteStep={() => {}}
        />
        <StageFooter footerStore={footerStore} />
      </SessionWorkspaceProvider>,
    );

    expect(screen.getByTestId("step4-sentences-zone").style.height).toBe("92px");

    // Keyboard Enter/Space on word & sentence outside mic mode speaks
    fireEvent.keyDown(screen.getByTestId("step4-big-word"), { key: " " });
    expect(speakSpy).toHaveBeenCalledWith("school");
    fireEvent.keyDown(screen.getByTestId("step4-example-0"), { key: "Enter" });
    expect(speakSpy).toHaveBeenCalledWith("Today is my first morning at a new school.");

    // Enter mic mode, then click Back in footer -> exits mic mode AND runs onBackStep
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Say it" })).toHaveAttribute("aria-pressed", "true");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
    });
    expect(screen.getByRole("button", { name: "Say it" })).toHaveAttribute("aria-pressed", "false");
    expect(onBackStep).toHaveBeenCalledTimes(1);

    // 2 sentences ("kite" -> 2 sentences -> 3 * 46px = 138px)
    rerender(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["kite"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={[]}
          showArabic={false}
          onSaveWord={async () => {}}
          onMarkPracticed={() => {}}
          onBackStep={onBackStep}
          onCompleteStep={() => {}}
        />
        <StageFooter footerStore={footerStore} />
      </SessionWorkspaceProvider>,
    );
    expect(screen.getByTestId("step4-sentences-zone").style.height).toBe("138px");
  });

  it("ignores 0-word speech, resets the 1000ms silence timer on new interim/final results, and auto-restarts continuous listening on onend", async () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    vi.useFakeTimers();

    render(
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
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-example-0"));
    });

    const rec = ControllableMockSpeechRecognition.latest!;
    expect(rec.continuous).toBe(true);

    // 0-word / punctuation-only result never triggers scoring even after > 1500ms
    await act(async () => {
      rec.emitResult("   ...   ", false);
    });
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    // Auto-restarts continuous listening if onend fires while mic mode is active
    await act(async () => {
      rec.onend?.();
    });
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    const restartedRec = ControllableMockSpeechRecognition.latest!;
    expect(restartedRec).not.toBe(rec);
    expect(restartedRec.continuous).toBe(true);

    // First real speech result starts 1000ms countdown
    await act(async () => {
      restartedRec.emitResult("I", false);
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    // Second result at 600ms resets the 1000ms countdown back to 0
    await act(async () => {
      restartedRec.emitResult("I live in a small town.", true);
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    // Total elapsed = 1100ms since first result, only 500ms since latest -> still NOT scored
    expect(screen.queryByTestId("step4-match-pct")).not.toBeInTheDocument();

    // Advance remaining 550ms (1050ms since latest result) -> scores 100%
    await act(async () => {
      vi.advanceTimersByTime(550);
    });
    expect(screen.getByTestId("step4-match-pct")).toHaveTextContent("100%");
  });

  it("removes idle pause banners from StageHeader and keeps SessionTimerController active during mic mode and audio playback", async () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        text = "";
        lang = "en-US";
        rate = 1;
        voice: unknown = null;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        constructor(t: string) {
          this.text = t;
        }
      },
    );
    vi.stubGlobal("speechSynthesis", {
      speaking: true,
      pending: false,
      paused: false,
      getVoices: () => [],
      addEventListener: () => {},
      speak: () => {},
      cancel: () => {},
      pause: () => {},
      resume: () => {},
    });
    vi.useFakeTimers();

    const { StageHeader } = await import("@/components/simple/stage/StageHeader");
    const { IDLE_PAUSE_THRESHOLD_MS, SessionTimerController, acquireSessionTimerMediaHold } =
      await import("@/lib/simple/session-timer");

    // StageHeader renders NO idle notice banner even when paused=true & pauseReason="idle", while Pause/Resume button stays
    const onTogglePause = vi.fn();
    render(
      <StageHeader
        progressFraction={0.4}
        stepBadge="Step 4 of 9"
        stepTitle="Practice words"
        paused={true}
        pauseReason="idle"
        onTogglePause={onTogglePause}
        onResume={onTogglePause}
      />,
    );
    expect(screen.queryByText(/Paused after 30s idle/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Session paused/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();

    // Timer stays active during media hold & during audio playback beyond IDLE_PAUSE_THRESHOLD_MS
    const controller = new SessionTimerController(600, 0);
    controller.start();
    const releaseHold = acquireSessionTimerMediaHold();

    await act(async () => {
      vi.advanceTimersByTime(IDLE_PAUSE_THRESHOLD_MS + 5000);
    });
    expect(controller.getStatusSnapshot().paused).toBe(false);
    expect(controller.getActiveElapsedSec()).toBeGreaterThanOrEqual(35);
    releaseHold();

    // Now test audioManager.speakText holding the timer across IDLE_PAUSE_THRESHOLD_MS + 1s
    audioManager.speakText("small town room books house school story morning teacher smile");
    await act(async () => {
      vi.advanceTimersByTime(IDLE_PAUSE_THRESHOLD_MS + 1000);
    });
    expect(controller.getStatusSnapshot().paused).toBe(false);

    audioManager.stop();
    controller.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("prevents clipping halos/outlines, removes typing-error summary, wraps long wrong tails safely, and enforces 150ms reduced-motion switch/exit", async () => {
    vi.stubGlobal("SpeechRecognition", ControllableMockSpeechRecognition);
    vi.useFakeTimers();

    const { StageBody } = await import("@/components/simple/stage/StageBody");
    render(
      <div className="dh-simple" data-motion="reduce">
        <StageBody centerShort>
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
        </StageBody>
      </div>,
    );

    // Non-clipping containers: px-6 py-6 (24px) & overflow-visible
    const column = screen.getByTestId("step4-content-column");
    expect(column.className).toContain("overflow-visible");
    expect(column.className).toContain("px-6");
    expect(column.className).toContain("py-6");
    const stageMain = column.closest("main");
    expect(stageMain?.className).toContain("overflow-visible");

    // Wrap safety classes around big word & Say it button
    const bigWord = screen.getByTestId("step4-big-word");
    expect(bigWord.parentElement?.className).toContain("min-w-0");
    expect(bigWord.parentElement?.className).toContain("flex-1");
    expect(screen.getByRole("button", { name: "Say it" }).className).toContain("shrink-0");

    // Type >= 5 wrong characters: wrong tail wraps cleanly and NO typing errors summary renders
    for (const ch of ["z", "q", "x", "w", "k", "j"]) {
      fireEvent.keyDown(window, { key: ch });
    }
    expect(screen.getByTestId("typist-wrong-tail")).toHaveTextContent("zqxwkj");
    expect(screen.getByTestId("typist-wrong-tail").className).toContain("[overflow-wrap:anywhere]");
    expect(screen.queryByText(/Typing errors/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mistaken keys/i)).not.toBeInTheDocument();

    // Enter mic mode -> staggered delays 0ms / 40ms / 80ms / 120ms & data-halo-state="enter"
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      await Promise.resolve();
    });
    expect(bigWord).toHaveAttribute("data-halo-state", "enter");
    expect(bigWord.style.getPropertyValue("--dh-halo-delay")).toBe("0ms");
    expect(screen.getByTestId("step4-example-0").style.getPropertyValue("--dh-halo-delay")).toBe(
      "40ms",
    );
    expect(screen.getByTestId("step4-example-1").style.getPropertyValue("--dh-halo-delay")).toBe(
      "80ms",
    );
    expect(screen.getByTestId("step4-example-2").style.getPropertyValue("--dh-halo-delay")).toBe(
      "120ms",
    );

    // Select word, then switch to sentence under data-motion="reduce" -> finishes in 150ms
    await act(async () => {
      fireEvent.click(bigWord);
    });
    expect(bigWord).toHaveAttribute("data-selected", "true");

    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-example-0"));
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "retracting",
    );
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByTestId("step4-example-0")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "drawing",
    );

    // Exit under data-motion="reduce" -> unmounts outline cleanly at 150ms
    await act(async () => {
      fireEvent.click(document.body);
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "exiting",
    );
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByTestId("step4-speaking-outline")).not.toBeInTheDocument();
  });
});
