import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  GRAMMAR_RULE_1_PARTS_OF_SPEECH,
  getGrammarRuleLesson,
} from "@/content/simple/grammar/rule-01-parts-of-speech";
import { GrammarRule1Lesson } from "@/components/simple/GrammarRule1Lesson";
import { GrammarRulePage } from "@/components/simple/GrammarRulePage";
import { simpleStoreSnapshotSchema } from "@/lib/simple/schemas";
import { createDefaultSnapshot, localSimpleStore } from "@/lib/simple/store/local";
import { Route as GrammarRuleRoute } from "@/routes/_authenticated/grammar.rule.$id";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    Link: ({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) => (
      <a href={String(props["to"] ?? "#")}>{children}</a>
    ),
  };
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const val of Object.values(value)) collectStrings(val, out);
  }
  return out;
}

describe("Grammar Rule 1: Parts of Speech (A1)", () => {
  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    window.localStorage.clear();
    await localSimpleStore.resetAll();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1. exposes bilingual registry content and teaches nouns ONLY (no other POS terms)", () => {
    expect(getGrammarRuleLesson(1)).toBe(GRAMMAR_RULE_1_PARTS_OF_SPEECH);
    expect(getGrammarRuleLesson(99)).toBeNull();
    expect(GrammarRuleRoute).toBeDefined();

    const strings = collectStrings(GRAMMAR_RULE_1_PARTS_OF_SPEECH);
    strings.push(
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.formatWrongWordReason("new", "en"),
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.formatWrongWordReason("new", "ar"),
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.formatNotPassedSummary(3, 5, "en"),
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.formatNotPassedSummary(3, 5, "ar"),
    );
    const joined = strings.join("\n").toLowerCase();

    const forbiddenTerms = [
      "pronoun",
      "verb",
      "adjective",
      "adverb",
      "preposition",
      "conjunction",
      "interjection",
      "ضمير",
      "فعل",
      "صفة",
      "ظرف",
      "حرف جر",
      "عطف",
    ];
    for (const term of forbiddenTerms) {
      expect(joined, `Rule 1 must not mention "${term}"`).not.toContain(term);
    }

    expect(GRAMMAR_RULE_1_PARTS_OF_SPEECH.stages.reduce((s, x) => s + x.durationMin, 0)).toBe(12);
    expect(GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items).toHaveLength(4);
    expect(GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions).toHaveLength(5);
  });

  it("2. opens in EN by default, toggles [AR | EN] instantly preserving page/state, and persists settings.uiLang", async () => {
    render(<GrammarRule1Lesson />);

    expect(screen.getByText("Grammar 1 of 17")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Parts of Speech" })).toBeInTheDocument();
    expect(screen.getByText("A1 · Rule 1")).toBeInTheDocument();
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "en");
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "overview");

    // Navigate to discover, then categories, then practice
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "discover");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "categories");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");

    // Select a word before toggling AR so we verify state preservation
    fireEvent.click(screen.getByTestId("practice-word-1")); // "boy"
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");

    // Toggle AR
    fireEvent.click(screen.getByTestId("grammar-lang-ar"));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "ar");
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");

    // Header & footer stay dir="ltr", Arabic text uses dir="rtl" and dh-ar
    expect(screen.getByRole("banner").parentElement).toHaveAttribute("dir", "ltr");
    expect(screen.getByRole("contentinfo")).toHaveAttribute("dir", "ltr");
    expect(screen.getByTestId("practice-sentence")).toHaveAttribute("dir", "ltr");
    const arInstruction = screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.instruction.ar);
    expect(arInstruction).toHaveAttribute("dir", "rtl");
    expect(arInstruction.className).toContain("dh-ar");

    const persistedSettings = await localSimpleStore.getSettings();
    expect(persistedSettings.uiLang).toBe("ar");

    // Toggle back to EN
    fireEvent.click(screen.getByTestId("grammar-lang-en"));
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-lang", "en");
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");
  });

  it("3. renders Overview (4 cards summing to 12 min), Discover boxes, and Noun Categories EN/AR behavior", () => {
    render(<GrammarRule1Lesson />);

    // Overview cards
    expect(screen.getByTestId("overview-stage-card-discover")).toHaveTextContent("2 min");
    expect(screen.getByTestId("overview-stage-card-categories")).toHaveTextContent("4 min");
    expect(screen.getByTestId("overview-stage-card-practice")).toHaveTextContent("3 min");
    expect(screen.getByTestId("overview-stage-card-quick_check")).toHaveTextContent("3 min");
    expect(screen.getByText("12:00 left")).toBeInTheDocument();

    // Stage 1: Discover
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByText("1 · Discover")).toBeInTheDocument();
    const discoverBoxes = screen.getAllByTestId("discover-noun-box");
    expect(discoverBoxes.map((el) => el.textContent)).toEqual(["student", "book"]);
    expect(screen.getAllByText("Noun")).toHaveLength(2);

    // Toggle AR on Discover -> tag shows "اسم · Noun"
    fireEvent.click(screen.getByTestId("grammar-lang-ar"));
    expect(screen.getByText("١ · اكتشف")).toBeInTheDocument();
    expect(screen.getAllByText("اسم")).toHaveLength(2);

    // Switch back to EN then go to Categories
    fireEvent.click(screen.getByTestId("grammar-lang-en"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByTestId("grammar-page-categories")).toBeInTheDocument();
    expect(
      screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.categories.definitionEn),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("categories-ar-definition")).not.toBeInTheDocument();
    for (const cat of GRAMMAR_RULE_1_PARTS_OF_SPEECH.categories.items) {
      expect(screen.getByTestId(`noun-category-${cat.id}`)).toHaveTextContent(cat.title.en);
      expect(screen.getByTestId(`noun-category-${cat.id}`)).toHaveTextContent(cat.examplesEn);
    }

    // Toggle AR on Categories -> EN line remains AND AR definition + AR tile labels appear
    fireEvent.click(screen.getByTestId("grammar-lang-ar"));
    expect(
      screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.categories.definitionEn),
    ).toBeInTheDocument();
    expect(screen.getByTestId("categories-ar-definition")).toHaveTextContent(
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.categories.definitionAr,
    );
    for (const cat of GRAMMAR_RULE_1_PARTS_OF_SPEECH.categories.items) {
      expect(screen.getByTestId(`noun-category-${cat.id}`)).toHaveTextContent(cat.title.ar);
    }
  });

  it("4. handles Practice (Find the noun): zero-shift fixed border, wrong word, missing noun, Try again, and 4/4 completion", () => {
    render(<GrammarRule1Lesson />);

    // Jump straight to Practice from overview card
    fireEvent.click(screen.getByTestId("overview-stage-card-practice"));
    expect(screen.getByTestId("grammar-page-practice")).toBeInTheDocument();

    // Fixed border-[1.5px] check on idle vs selected vs wrong
    const w0 = screen.getByTestId("practice-word-0");
    const w1 = screen.getByTestId("practice-word-1");
    expect(w0.className).toContain("border-[1.5px]");
    expect(w1.className).toContain("border-[1.5px]");

    // Item 1: "The boy plays football." -> missing noun first (select only "boy")
    fireEvent.click(w1);
    expect(w1.className).toContain("border-[1.5px]");
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("practice-wrong-reason")).toHaveTextContent(
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.missingNounReason.en,
    );
    // Does not reveal "football"
    expect(screen.getByTestId("practice-wrong-reason").textContent?.toLowerCase()).not.toContain(
      "football",
    );

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    // Keeps valid selection "boy", add "football."
    expect(screen.getByTestId("practice-word-1")).toHaveAttribute("data-word-state", "selected");
    fireEvent.click(screen.getByTestId("practice-word-3")); // football.
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("practice-feedback")).toHaveTextContent("Correct! Well done.");

    // Item 2: "Sara has a new phone." -> select "Sara" + wrong "new"
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByTestId("practice-word-0")); // Sara
    fireEvent.click(screen.getByTestId("practice-word-3")); // new
    fireEvent.click(screen.getByRole("button", { name: "Check" }));

    expect(screen.getByTestId("practice-word-0")).toHaveAttribute("data-word-state", "selected");
    expect(screen.getByTestId("practice-word-3")).toHaveAttribute("data-word-state", "wrong");
    expect(screen.getByTestId("practice-word-3").className).toContain("border-[1.5px]");
    expect(screen.getByTestId("practice-wrong-reason")).toHaveTextContent(
      "The word new does not name a person or a thing. Look for words that name something.",
    );
    expect(screen.getByTestId("practice-wrong-reason").textContent?.toLowerCase()).not.toContain(
      "phone",
    );

    // Try again preserves "Sara" and clears "new", then select "phone."
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByTestId("practice-word-0")).toHaveAttribute("data-word-state", "selected");
    expect(screen.getByTestId("practice-word-3")).toHaveAttribute("data-word-state", "idle");
    fireEvent.click(screen.getByTestId("practice-word-4")); // phone.
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("practice-feedback")).toHaveTextContent("Correct! Well done.");

    // Item 3: "My brother loves music." -> nouns indices 1, 3
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByTestId("practice-word-1"));
    fireEvent.click(screen.getByTestId("practice-word-3"));
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("practice-feedback")).toHaveTextContent("Correct! Well done.");

    // Item 4: "The school is big." -> noun index 1
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByTestId("practice-word-1"));
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByTestId("grammar-lesson-complete-msg")).toHaveTextContent(
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.lessonCompleteFeedback.en,
    );

    // Check Arabic lesson complete message as well
    fireEvent.click(screen.getByTestId("grammar-lang-ar"));
    expect(screen.getByTestId("grammar-lesson-complete-msg")).toHaveTextContent(
      GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.lessonCompleteFeedback.ar,
    );
  });

  it("5. runs Quick check (5 MCQs): shows wrong reason without revealing answer, blocks <4/5 with retry, and passes >=4/5 after practice", () => {
    render(<GrammarRule1Lesson />);

    // Complete all 4 practice items first
    fireEvent.click(screen.getByTestId("overview-stage-card-practice"));
    for (const item of GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items) {
      for (const idx of item.nounIndices) {
        fireEvent.click(screen.getByTestId(`practice-word-${idx}`));
      }
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }

    expect(screen.getByTestId("grammar-page-quick-check")).toBeInTheDocument();

    // First attempt: intentionally get 2 wrong (3/5 -> fail)
    const questions = GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions;
    questions.forEach((q, idx) => {
      const pick = idx < 2 ? q.options.find((o) => o !== q.correctAnswer)! : q.correctAnswer;
      fireEvent.click(screen.getByTestId(`qc-option-${pick}`));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      if (idx < 2) {
        expect(screen.getByTestId("quick-check-wrong-reason")).toHaveTextContent(
          GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.wrongReason.en,
        );
        expect(
          screen.getByTestId("quick-check-wrong-reason").textContent?.toLowerCase(),
        ).not.toContain(q.correctAnswer.toLowerCase());
      }
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    });

    // Retry summary shown (< 4/5)
    expect(screen.getByTestId("quick-check-retry-summary")).toHaveTextContent("3 / 5");
    expect(screen.getByTestId("quick-check-retry-summary")).toHaveTextContent(
      "You scored 3 of 5. You need 4 of 5 to complete this rule.",
    );

    // Retry and get 4/5 (pass)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    questions.forEach((q, idx) => {
      const pick = idx === 0 ? q.options.find((o) => o !== q.correctAnswer)! : q.correctAnswer;
      fireEvent.click(screen.getByTestId(`qc-option-${pick}`));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    });

    expect(screen.getByTestId("grammar-page-complete")).toBeInTheDocument();
  });

  it("6. renders Complete screen (EN/AR + elapsed + Next rule), freezes timer on Pause, and leaves 0 leaked timers/listeners on unmount", () => {
    const onNextRule = vi.fn();

    // Track window/document listeners and fake timers
    const warmup = render(<div />);
    warmup.unmount();

    const activeListeners: Array<{ target: string; type: string; listener: unknown }> = [];
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRemove = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRemove = document.removeEventListener.bind(document);

    vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
      activeListeners.push({ target: "window", type, listener });
      return origWinAdd(type, listener, options);
    });
    vi.spyOn(window, "removeEventListener").mockImplementation((type, listener, options) => {
      const idx = activeListeners.findIndex(
        (e) => e.target === "window" && e.type === type && e.listener === listener,
      );
      if (idx >= 0) activeListeners.splice(idx, 1);
      return origWinRemove(type, listener, options);
    });
    vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
      activeListeners.push({ target: "document", type, listener });
      return origDocAdd(type, listener, options);
    });
    vi.spyOn(document, "removeEventListener").mockImplementation((type, listener, options) => {
      const idx = activeListeners.findIndex(
        (e) => e.target === "document" && e.type === type && e.listener === listener,
      );
      if (idx >= 0) activeListeners.splice(idx, 1);
      return origDocRemove(type, listener, options);
    });

    vi.useFakeTimers();

    const view = render(<GrammarRule1Lesson onNextRule={onNextRule} />);

    expect(screen.getByText("12:00 left")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("11:55 left")).toBeInTheDocument();

    // Pause stops countdown
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByTestId("grammar-rule1-paused-overlay")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("11:55 left")).toBeInTheDocument();

    // Resume via overlay button
    const overlay = screen.getByTestId("grammar-rule1-paused-overlay");
    fireEvent.click(within(overlay).getByRole("button", { name: "Resume" }));
    expect(screen.queryByTestId("grammar-rule1-paused-overlay")).not.toBeInTheDocument();

    // Complete Practice + Quick Check to reach Complete screen
    fireEvent.click(screen.getByTestId("overview-stage-card-practice"));
    for (const item of GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items) {
      for (const idx of item.nounIndices) {
        fireEvent.click(screen.getByTestId(`practice-word-${idx}`));
      }
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    for (const q of GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions) {
      fireEvent.click(screen.getByTestId(`qc-option-${q.correctAnswer}`));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }

    expect(screen.getByTestId("grammar-page-complete")).toBeInTheDocument();
    expect(
      screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.complete.headline.en),
    ).toBeInTheDocument();
    expect(screen.getByTestId("grammar-complete-elapsed")).toHaveTextContent("0:05");

    // Check AR Complete screen & Next rule CTA
    fireEvent.click(screen.getByTestId("grammar-lang-ar"));
    expect(
      screen.getByText(GRAMMAR_RULE_1_PARTS_OF_SPEECH.complete.headline.ar),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "القاعدة التالية" }));
    expect(onNextRule).toHaveBeenCalledTimes(1);

    // Unmount leaves zero timers and zero leaked listeners
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(activeListeners).toEqual([]);
  });

  it("7. persists ruleLessons progress, resumes at first unfinished stage, enforces strict ruleCompleted, and handles legacy snapshots", async () => {
    // Legacy snapshot without grammar.ruleLessons parses cleanly
    const legacySnapshot = createDefaultSnapshot();
    const rawWithoutRuleLessons = JSON.parse(JSON.stringify(legacySnapshot)) as {
      grammar: Record<string, unknown>;
    };
    delete rawWithoutRuleLessons.grammar["ruleLessons"];
    const parsedLegacy = simpleStoreSnapshotSchema.parse(rawWithoutRuleLessons);
    expect(parsedLegacy.grammar.ruleLessons).toBeUndefined();
    await localSimpleStore.saveGrammarState(parsedLegacy.grammar);
    expect((await localSimpleStore.getGrammarState()).ruleLessons).toBeUndefined();

    // Run through Discover + Categories, then unmount and remount -> should resume on Practice
    const firstMount = render(<GrammarRule1Lesson />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" })); // completes discover -> categories
    fireEvent.click(screen.getByRole("button", { name: "Next" })); // completes categories -> practice
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");
    firstMount.unmount();

    const savedAfterCat = (await localSimpleStore.getGrammarState()).ruleLessons?.["1"];
    expect(savedAfterCat?.completedStages).toEqual(["discover", "categories"]);
    expect(savedAfterCat?.ruleCompleted).toBe(false);

    // Remount -> resumes straight at Practice!
    const resumedMount = render(<GrammarRule1Lesson />);
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");

    // Jump to Quick check WITHOUT finishing Practice and pass 5/5 -> ruleCompleted must STAY false
    fireEvent.click(screen.getByRole("button", { name: "Back" })); // categories
    fireEvent.click(screen.getByRole("button", { name: "Back" })); // discover
    fireEvent.click(screen.getByRole("button", { name: "Back" })); // overview
    fireEvent.click(screen.getByTestId("overview-stage-card-quick_check"));

    for (const q of GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions) {
      fireEvent.click(screen.getByTestId(`qc-option-${q.correctAnswer}`));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }

    const afterQcOnly = (await localSimpleStore.getGrammarState()).ruleLessons?.["1"];
    expect(afterQcOnly?.quickCheckPassed).toBe(true);
    expect(afterQcOnly?.ruleCompleted).toBe(false);
    // Routed back to unfinished Practice instead of Complete
    expect(screen.getByTestId("grammar-rule1-body")).toHaveAttribute("data-page", "practice");

    // Now finish Practice -> Quick Check >= 4/5 completes rule
    for (const item of GRAMMAR_RULE_1_PARTS_OF_SPEECH.practice.items) {
      for (const idx of item.nounIndices) {
        fireEvent.click(screen.getByTestId(`practice-word-${idx}`));
      }
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    for (const q of GRAMMAR_RULE_1_PARTS_OF_SPEECH.quickCheck.questions) {
      fireEvent.click(screen.getByTestId(`qc-option-${q.correctAnswer}`));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }

    expect(screen.getByTestId("grammar-page-complete")).toBeInTheDocument();
    const completedRecord = (await localSimpleStore.getGrammarState()).ruleLessons?.["1"];
    expect(completedRecord?.ruleCompleted).toBe(true);
    expect(completedRecord?.quickCheckPassed).toBe(true);
    expect(completedRecord?.practiceCompletedIndices).toHaveLength(4);
    resumedMount.unmount();

    // Also verify GrammarRulePage routes ruleId="1" directly to GrammarRule1Lesson
    const pageView = render(<GrammarRulePage ruleId="1" />);
    expect(screen.getByText("Grammar 1 of 17")).toBeInTheDocument();
    pageView.unmount();
  });
});
