import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyTypistBackspace,
  applyTypistChar,
  applyTypistText,
  createTypistState,
  formatWrongTailDisplay,
  isAllowedEnglishTypingChar,
} from "@/lib/simple/inline-typist";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
import { InlineTextTypist } from "@/components/simple/stage/InlineTextTypist";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { MOCK_STORY_PARTS, MOCK_OXFORD_WORDS, MOCK_WORDS_350 } from "@/content/simple/mock/data";

describe("Part 2A: Pure inline typist engine & inline text component", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("turns correct chars green, accepts wrong chars as red tail including subsequent matches, and recovers via Backspace", () => {
    let s = createTypistState("teacher.");
    s = applyTypistText(s, "tea").state;
    expect(s.matchedLength).toBe(3);
    expect(s.wrongTail).toBe("");
    expect(s.isComplete).toBe(false);

    // Wrong key 'x' accepted into wrongTail and triggers shake once
    const wrong1 = applyTypistChar(s, "x");
    expect(wrong1.event).toBe("first_wrong");
    s = wrong1.state;
    expect(s.wrongTail).toBe("x");
    expect(s.shakeNonce).toBe(1);

    // Subsequent keys match target 'c','h','e','r' YET stay in red wrongTail until Backspace clears error
    const cont = applyTypistText(s, "cher");
    s = cont.state;
    expect(s.matchedLength).toBe(3);
    expect(s.wrongTail).toBe("xcher");
    expect(s.shakeNonce).toBe(1);
    expect(s.isComplete).toBe(false);

    // Delete 5 chars with Backspace back to index 3
    for (let i = 0; i < 5; i++) {
      s = applyTypistBackspace(s);
    }
    expect(s.matchedLength).toBe(3);
    expect(s.wrongTail).toBe("");

    // Now finish typing 'cher' cleanly (optional trailing '.' completes!)
    s = applyTypistText(s, "cher").state;
    expect(s.matchedLength).toBe(7);
    expect(s.isComplete).toBe(true);
  });

  it("handles 1000 wrong keys without limit, caps inline view to last 30 + '+970', and recovers completely", () => {
    let s = createTypistState("story");
    s = applyTypistText(s, "st").state;

    for (let i = 0; i < 1000; i++) {
      s = applyTypistChar(s, i % 2 === 0 ? "z" : " ").state;
    }

    expect(s.wrongTail.length).toBe(1000);
    expect(s.errorCount).toBe(1000);
    expect(s.isComplete).toBe(false);

    const display = formatWrongTailDisplay(s.wrongTail);
    expect(display.visibleText.length).toBe(30);
    expect(display.overflowCount).toBe(970);
    expect(display.totalWrongChars).toBe(1000);

    for (let i = 0; i < 1000; i++) {
      s = applyTypistBackspace(s);
    }
    expect(s.wrongTail).toBe("");
    expect(s.matchedLength).toBe(2);

    s = applyTypistText(s, "ory").state;
    expect(s.isComplete).toBe(true);
  });

  it("supports lenient case, optional end punctuation, apostrophe variants, and collapsing multiple spaces", () => {
    // Apostrophe variants + case + optional end punctuation
    const res1 = applyTypistText(createTypistState("It’s Sam's kite!"), "it's sam’s kite");
    expect(res1.state.wrongTail).toBe("");
    expect(res1.state.isComplete).toBe(true);

    // Multiple spaces typed after a space collapse in lenient mode
    const res2 = applyTypistText(createTypistState("my teacher"), "my   teacher");
    expect(res2.state.wrongTail).toBe("");
    expect(res2.state.isComplete).toBe(true);

    // Strict mode rejects lowercase and requires end punctuation
    const strictFirst = applyTypistChar(
      createTypistState("My teacher.", { lenientPunctuation: false }),
      "m",
    );
    expect(strictFirst.event).toBe("first_wrong");
  });

  it("ignores non-English characters completely without counting errors or freezing", () => {
    expect(isAllowedEnglishTypingChar("a")).toBe(true);
    expect(isAllowedEnglishTypingChar("’")).toBe(true);
    expect(isAllowedEnglishTypingChar("!")).toBe(true);
    expect(isAllowedEnglishTypingChar("ش")).toBe(false);
    expect(isAllowedEnglishTypingChar("ة")).toBe(false);
    expect(isAllowedEnglishTypingChar("д")).toBe(false);

    let s = createTypistState("book");
    s = applyTypistText(s, "bo").state;

    const arabicRes = applyTypistChar(s, "ب");
    expect(arabicRes.event).toBe("non_english");
    expect(arabicRes.state).toBe(s);
    expect(arabicRes.state.errorCount).toBe(0);

    // Switch back to English and finish cleanly
    s = applyTypistText(arabicRes.state, "ok").state;
    expect(s.isComplete).toBe(true);
  });

  it("renders NO visible input box, responds immediately to window keydown, updates caret color without toast, handles blur/tap hint, and advances after 500ms", () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    const { container } = render(
      <InlineTextTypist targetText="pen" autoAdvanceDelayMs={500} onComplete={onComplete} />,
    );

    // Only the hidden 1px opacity:0 proxy input exists and is auto-focused on mount
    const inputs = container.querySelectorAll("input");
    expect(inputs).toHaveLength(1);
    const proxy = inputs[0]!;
    expect(proxy).toHaveAttribute("data-dh-typist-proxy", "true");
    expect(proxy.style.opacity).toBe("0");

    // Touch hint appears when keyboard proxy is unfocused, disappears on tap
    act(() => {
      proxy.blur();
    });
    expect(screen.getByText("Tap the text to open the keyboard")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("region"));
    expect(screen.queryByText("Tap the text to open the keyboard")).not.toBeInTheDocument();

    // Non-English Arabic keystroke turns caret orange (#ff9f43) with NO yellow toast and adds nothing
    const caret = screen.getByTestId("typist-caret");
    expect(caret).toHaveAttribute("data-keyboard-lang", "en");
    expect(caret.className).toContain("bg-[#2fd37a]");

    fireEvent.keyDown(window, { key: "ق" });
    expect(screen.queryByTestId("typist-english-toast")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Type in English\. Switch your keyboard language\./i),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("typist-wrong-tail")).not.toBeInTheDocument();
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "non-en");
    expect(screen.getByTestId("typist-caret").className).toContain("bg-[#ff9f43]");

    // Wrong English key 'z' turns caret back to green (#2fd37a) and shows red tail, Backspace removes it, typing 'pen' completes
    fireEvent.keyDown(window, { key: "z" });
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "en");
    expect(screen.getByTestId("typist-caret").className).toContain("bg-[#2fd37a]");
    expect(screen.getByTestId("typist-wrong-tail")).toHaveTextContent("z");

    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.queryByTestId("typist-wrong-tail")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "p" });
    fireEvent.keyDown(window, { key: "e" });
    fireEvent.keyDown(window, { key: "n" });

    expect(onComplete).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("detects non-English layout pre-typing via navigator.keyboard.getLayoutMap, updates on layoutchange, and falls back cleanly when rejected", async () => {
    const arabicSample = new Map<string, string>([
      ["KeyQ", "ض"],
      ["KeyW", "ص"],
      ["KeyE", "ث"],
      ["KeyA", "ش"],
      ["KeyS", "س"],
      ["KeyD", "ي"],
      ["KeyZ", "ئ"],
      ["KeyX", "ء"],
      ["KeyC", "ؤ"],
    ]);
    const englishSample = new Map<string, string>([
      ["KeyQ", "q"],
      ["KeyW", "w"],
      ["KeyE", "e"],
      ["KeyA", "a"],
      ["KeyS", "s"],
      ["KeyD", "d"],
      ["KeyZ", "z"],
      ["KeyX", "x"],
      ["KeyC", "c"],
    ]);

    let activeMap = arabicSample;
    const listeners = new Map<string, Set<EventListener>>();
    const mockKeyboard = {
      getLayoutMap: vi.fn(async () => activeMap),
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      }),
    };
    vi.stubGlobal("navigator", {
      ...navigator,
      keyboard: mockKeyboard,
    });

    const view = render(<InlineTextTypist targetText="pen" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Orange caret immediately BEFORE any keypress
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "non-en");
    expect(screen.getByTestId("typist-caret").className).toContain("bg-[#ff9f43]");

    // Simulate OS keyboard switch to English layout -> layoutchange updates caret back to green
    activeMap = englishSample;
    await act(async () => {
      for (const cb of listeners.get("layoutchange") ?? []) {
        cb(new Event("layoutchange"));
      }
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "en");
    expect(screen.getByTestId("typist-caret").className).toContain("bg-[#2fd37a]");
    view.unmount();

    // Fallback when getLayoutMap rejects (e.g., restricted iframe): real beforeinput / keydown toggles caret cleanly
    const rejectedKeyboard = {
      getLayoutMap: vi.fn(async () => {
        throw new DOMException("Restricted", "SecurityError");
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("navigator", {
      ...navigator,
      keyboard: rejectedKeyboard,
    });

    render(<InlineTextTypist targetText="cat" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "en");

    fireEvent(window, Object.assign(new Event("beforeinput"), { data: "ب" }));
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "non-en");

    fireEvent(window, Object.assign(new Event("beforeinput"), { data: "c" }));
    expect(screen.getByTestId("typist-caret")).toHaveAttribute("data-keyboard-lang", "en");
    vi.unstubAllGlobals();
  });

  it("handles virtual mobile proxy input and composition events cleanly", () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    const { container } = render(
      <InlineTextTypist targetText="cat" autoAdvanceDelayMs={500} onComplete={onComplete} />,
    );
    const proxy = container.querySelector("input[data-dh-typist-proxy='true']") as HTMLInputElement;

    // Simulated Android soft-keyboard composition + input
    fireEvent.compositionStart(proxy);
    proxy.value = "\u200Bca";
    fireEvent.compositionEnd(proxy);

    proxy.value = "\u200Bt";
    fireEvent.input(proxy);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("works directly in StageStep4PracticeWords and Step 5B without any visible input boxes", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const onMarkPracticed = vi.fn();

    const step4 = render(
      <StageStep4PracticeWords
        story={story}
        pickedWords={["kite"]}
        words350={MOCK_WORDS_350}
        oxford={MOCK_OXFORD_WORDS}
        existingMyWords={[]}
        showArabic={false}
        onSaveWord={async () => {}}
        onMarkPracticed={onMarkPracticed}
        onCompleteStep={() => {}}
      />,
    );

    const visibleInputs4 = Array.from(step4.container.querySelectorAll("input")).filter(
      (el) => !el.hasAttribute("data-dh-typist-proxy"),
    );
    expect(visibleInputs4).toHaveLength(0);

    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(window, { key: "i" });
    fireEvent.keyDown(window, { key: "t" });
    fireEvent.keyDown(window, { key: "e" });
    expect(onMarkPracticed).toHaveBeenCalledWith("kite");
    step4.unmount();

    const step5 = render(
      <StageStep5ReadAndType
        story={story}
        words350={MOCK_WORDS_350}
        oxford={MOCK_OXFORD_WORDS}
        myWords={[]}
        pickedWords={["kite"]}
        audioSpeed={1}
        showArabic={false}
        initialResume={{ step5Mode: "type" }}
        onChangeSpeed={() => {}}
        onUpsertWord={async () => {}}
        onRecordMetrics={() => {}}
        onCompleteStep={() => {}}
      />,
    );

    const visibleInputs5 = Array.from(step5.container.querySelectorAll("input")).filter(
      (el) => !el.hasAttribute("data-dh-typist-proxy"),
    );
    expect(visibleInputs5).toHaveLength(0);
    expect(step5.container.querySelector("input[data-dh-typist-proxy='true']")).toBeInTheDocument();
  });

  it("allows page arrows on typist proxy when idle and blocks them when grabbed in DnD", () => {
    expect(
      evaluatePageArrowKey({
        key: "ArrowRight",
        targetTagName: "INPUT",
        isTypistProxyInput: true,
        typingInProgress: false,
      }),
    ).toBe("next");

    expect(
      evaluatePageArrowKey({
        key: "ArrowLeft",
        targetTagName: "BUTTON",
        isDndGrabbed: true,
      }),
    ).toBeNull();
  });
});
