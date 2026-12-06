import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECK_THE_RULE_FALLBACK_TEXT,
  RULE_EXPLAINER_REGISTRY,
  clearExplainerDevWarningsForTest,
  explainWrongAnswer,
} from "@/lib/simple/explain/registry";
import { validateAuthoredGrammarItems } from "@/lib/simple/explain/types";
import { analyzeLowPronunciation, analyzeTypingMistakes } from "@/lib/simple/explain/typing-speech";
import {
  buildGrammarExercises,
  loadValidatedAuthoredGrammarItems,
} from "@/lib/simple/grammar-exercises";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import {
  clearFreezeLogs,
  getFreezeLogs,
  setFreezeLoggerArmed,
  type FreezeLogEntry,
} from "@/lib/simple/perf-logger";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { StageStep8FreeSpeaking } from "@/components/simple/stage/StageStep8FreeSpeaking";
import { StageStep9FinalExam } from "@/components/simple/stage/StageStep9FinalExam";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderWithRouter(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const wordsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words",
    component: () => null,
  });
  const grammarPathRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/learn/grammar-path",
    component: () => null,
  });
  const grammarRuleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/grammar/rule/$id",
    component: () => null,
  });
  const routeTree = rootRoute.addChildren([
    indexRoute,
    wordsRoute,
    grammarPathRoute,
    grammarRuleRoute,
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("PART 3A: Plain-code explainers for every rule group, scramble, word quiz, typing & speech", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    setFreezeLoggerArmed(true);
    clearFreezeLogs();
    clearExplainerDevWarningsForTest();
  });

  afterEach(() => {
    cleanup();
    setFreezeLoggerArmed(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Group 1 (Rules 1, 2, 4, 5): explains at least 3 wrong/right pairs per rule in plain A1/A2 English", () => {
    const group1Cases: Array<{
      ruleId: number;
      pairs: Array<{
        prompt: string;
        userAnswer: string;
        correctAnswer: string;
        itemType: string;
        expectSubstr: RegExp;
      }>;
    }> = [
      {
        ruleId: 1,
        pairs: [
          {
            prompt: 'Fill the gap: "My teacher ____ a short story."',
            userAnswer: "reading",
            correctAnswer: "reads",
            itemType: "fill_gap",
            expectSubstr: /main verb/i,
          },
          {
            prompt: 'Fill the gap: "Students listen ____."',
            userAnswer: "teacher",
            correctAnswer: "carefully",
            itemType: "fill_gap",
            expectSubstr: /adverb/i,
          },
          {
            prompt: "Arrange the words into a correct English sentence:",
            userAnswer: "story short a reads teacher My",
            correctAnswer: "My teacher reads a short story",
            itemType: "word_order",
            expectSubstr: /word order|parts of speech/i,
          },
        ],
      },
      {
        ruleId: 2,
        pairs: [
          {
            prompt: 'Fill the gap: "____ opens her notebook."',
            userAnswer: "Her",
            correctAnswer: "She",
            itemType: "fill_gap",
            expectSubstr: /object pronoun|subject pronoun/i,
          },
          {
            prompt: 'Fill the gap: "____ walk into the classroom."',
            userAnswer: "He",
            correctAnswer: "They",
            itemType: "fill_gap",
            expectSubstr: /more than one/i,
          },
          {
            prompt: 'Fill the gap: "____ practice together every day."',
            userAnswer: "Us",
            correctAnswer: "We",
            itemType: "fill_gap",
            expectSubstr: /subject pronoun/i,
          },
        ],
      },
      {
        ruleId: 4,
        pairs: [
          {
            prompt: 'Fill the gap: "Two ____ share three books."',
            userAnswer: "student",
            correctAnswer: "students",
            itemType: "fill_gap",
            expectSubstr: /plural/i,
          },
          {
            prompt: 'Fill the gap: "Three ____ play in the yard."',
            userAnswer: "childs",
            correctAnswer: "children",
            itemType: "fill_gap",
            expectSubstr: /irregular/i,
          },
          {
            prompt: 'Fill the gap: "One ____ asks a question."',
            userAnswer: "students",
            correctAnswer: "student",
            itemType: "fill_gap",
            expectSubstr: /singular/i,
          },
        ],
      },
      {
        ruleId: 5,
        pairs: [
          {
            prompt: 'Fill the gap: "I carry a red notebook and ____ apple."',
            userAnswer: "a",
            correctAnswer: "an",
            itemType: "fill_gap",
            expectSubstr: /vowel sound/i,
          },
          {
            prompt: 'Fill the gap: "We waited ____ hour before lunch."',
            userAnswer: "a",
            correctAnswer: "an",
            itemType: "fill_gap",
            expectSubstr: /silent "h"/i,
          },
          {
            prompt: 'Fill the gap: "____ teacher writes on the board."',
            userAnswer: "a",
            correctAnswer: "the",
            itemType: "fill_gap",
            expectSubstr: /exact|know/i,
          },
        ],
      },
    ];

    for (const group of group1Cases) {
      expect(RULE_EXPLAINER_REGISTRY[group.ruleId]).toBeDefined();
      const ruleUsage = MOCK_GRAMMAR_RULES.find((r) => r.id === group.ruleId)?.usage ?? "";
      for (const pair of group.pairs) {
        const res = explainWrongAnswer({
          ruleId: group.ruleId,
          prompt: pair.prompt,
          userAnswer: pair.userAnswer,
          correctAnswer: pair.correctAnswer,
          itemType: pair.itemType,
        });
        expect(res.isFallback).not.toBe(true);
        expect(res.why).toMatch(pair.expectSubstr);
        expect(res.why).not.toBe(ruleUsage);
        expect(res.tip.length).toBeGreaterThan(5);
        expect(res.patternTag.length).toBeGreaterThan(2);
      }
    }
  });

  it("Group 2 (Rules 3, 6, 7): explains at least 3 wrong/right pairs per rule in plain A1/A2 English", () => {
    const group2Cases = [
      {
        ruleId: 3,
        pairs: [
          {
            prompt: 'Fill the gap: "Class begins ____ eight o\'clock."',
            userAnswer: "in",
            correctAnswer: "at",
            itemType: "fill_gap",
            expectSubstr: /clock time/i,
          },
          {
            prompt: 'Fill the gap: "We meet ____ Monday morning."',
            userAnswer: "at",
            correctAnswer: "on",
            itemType: "fill_gap",
            expectSubstr: /day or date/i,
          },
          {
            prompt: 'Fill the gap: "The books are ____ the bag."',
            userAnswer: "on",
            correctAnswer: "in",
            itemType: "fill_gap",
            expectSubstr: /enclosed space/i,
          },
        ],
      },
      {
        ruleId: 6,
        pairs: [
          {
            prompt: "Choose the right order:",
            userAnswer: "story short",
            correctAnswer: "short story",
            itemType: "word_order",
            expectSubstr: /BEFORE the noun/i,
          },
          {
            prompt: 'Fill the gap: "We sit in ____ rooms."',
            userAnswer: "smalls",
            correctAnswer: "small",
            itemType: "fill_gap",
            expectSubstr: /NEVER take plural -s/i,
          },
          {
            prompt: 'Fill the gap: "The hallway is ____."',
            userAnswer: "brightly",
            correctAnswer: "bright",
            itemType: "fill_gap",
            expectSubstr: /adverb/i,
          },
        ],
      },
      {
        ruleId: 7,
        pairs: [
          {
            prompt: 'Fill the gap: "He speaks ____."',
            userAnswer: "good",
            correctAnswer: "well",
            itemType: "fill_gap",
            expectSubstr: /well/i,
          },
          {
            prompt: 'Fill the gap: "They run ____."',
            userAnswer: "fastly",
            correctAnswer: "fast",
            itemType: "fill_gap",
            expectSubstr: /irregular adverb/i,
          },
          {
            prompt: 'Fill the gap: "Students listen ____."',
            userAnswer: "careful",
            correctAnswer: "carefully",
            itemType: "fill_gap",
            expectSubstr: /-ly/i,
          },
        ],
      },
    ];

    for (const group of group2Cases) {
      for (const pair of group.pairs) {
        const res = explainWrongAnswer({
          ruleId: group.ruleId,
          prompt: pair.prompt,
          userAnswer: pair.userAnswer,
          correctAnswer: pair.correctAnswer,
          itemType: pair.itemType,
        });
        expect(res.isFallback).not.toBe(true);
        expect(res.why).toMatch(pair.expectSubstr);
        expect(res.tip.length).toBeGreaterThan(5);
      }
    }
  });

  it("Group 3 (Rules 8, 9, 10, 11): explains at least 3 wrong/right pairs per rule in plain A1/A2 English", () => {
    const group3Cases = [
      {
        ruleId: 8,
        pairs: [
          {
            prompt: "Arrange the words:",
            userAnswer: "reads Sam book a",
            correctAnswer: "Sam reads a book",
            itemType: "word_order",
            expectSubstr: /Subject \+ Verb \+ Object/i,
          },
          {
            prompt: "Choose the correct sentence:",
            userAnswer: "Finishes our class the lesson.",
            correctAnswer: "Our class finishes the lesson.",
            itemType: "fix_error",
            expectSubstr: /Subject \+ Verb \+ Object/i,
          },
          {
            prompt: 'Fill the gap: "Sam ____ a book every morning."',
            userAnswer: "book",
            correctAnswer: "reads",
            itemType: "fill_gap",
            expectSubstr: /Subject \+ Verb \+ Object/i,
          },
        ],
      },
      {
        ruleId: 9,
        pairs: [
          {
            prompt: 'Fill the gap: "My teacher ____ aloud every day."',
            userAnswer: "read",
            correctAnswer: "reads",
            itemType: "fill_gap",
            expectSubstr: /he \/ she \/ it/i,
          },
          {
            prompt: 'Fill the gap: "I ____ in a small town."',
            userAnswer: "lives",
            correctAnswer: "live",
            itemType: "fill_gap",
            expectSubstr: /NO -s/i,
          },
          {
            prompt: 'Fill the gap: "She doesn\'t ____ fast."',
            userAnswer: "reads",
            correctAnswer: "read",
            itemType: "fill_gap",
            expectSubstr: /base verb/i,
          },
        ],
      },
      {
        ruleId: 10,
        pairs: [
          {
            prompt: 'Fill the gap: "Yesterday we ____ to school."',
            userAnswer: "goed",
            correctAnswer: "went",
            itemType: "fill_gap",
            expectSubstr: /irregular/i,
          },
          {
            prompt: 'Fill the gap: "Did you ____ the story?"',
            userAnswer: "wrote",
            correctAnswer: "write",
            itemType: "fill_gap",
            expectSubstr: /After "did"/i,
          },
          {
            prompt: 'Fill the gap: "Yesterday I ____ early."',
            userAnswer: "arrive",
            correctAnswer: "arrived",
            itemType: "fill_gap",
            expectSubstr: /-ed/i,
          },
        ],
      },
      {
        ruleId: 11,
        pairs: [
          {
            prompt: 'Fill the gap: "I ____ practice ten words tonight."',
            userAnswer: "did",
            correctAnswer: "will",
            itemType: "fill_gap",
            expectSubstr: /will/i,
          },
          {
            prompt: 'Fill the gap: "We will ____ part two tomorrow."',
            userAnswer: "reading",
            correctAnswer: "read",
            itemType: "fill_gap",
            expectSubstr: /base verb/i,
          },
          {
            prompt: "Arrange the words:",
            userAnswer: "practice will I tonight",
            correctAnswer: "I will practice tonight",
            itemType: "word_order",
            expectSubstr: /future verb/i,
          },
        ],
      },
    ];

    for (const group of group3Cases) {
      for (const pair of group.pairs) {
        const res = explainWrongAnswer({
          ruleId: group.ruleId,
          prompt: pair.prompt,
          userAnswer: pair.userAnswer,
          correctAnswer: pair.correctAnswer,
          itemType: pair.itemType,
        });
        expect(res.isFallback).not.toBe(true);
        expect(res.why).toMatch(pair.expectSubstr);
      }
    }
  });

  it("Group 4 (Rules 12, 13, 14, 15): explains at least 3 wrong/right pairs per rule in plain A1/A2 English", () => {
    const group4Cases = [
      {
        ruleId: 12,
        pairs: [
          {
            prompt: 'Fill the gap: "The teacher ____ writing on the board."',
            userAnswer: "are",
            correctAnswer: "is",
            itemType: "fill_gap",
            expectSubstr: /"is"/i,
          },
          {
            prompt: 'Fill the gap: "We ____ listening to the recording now."',
            userAnswer: "is",
            correctAnswer: "are",
            itemType: "fill_gap",
            expectSubstr: /"are"/i,
          },
          {
            prompt: 'Fill the gap: "We are ____ to the recording now."',
            userAnswer: "listen",
            correctAnswer: "listening",
            itemType: "fill_gap",
            expectSubstr: /-ing/i,
          },
        ],
      },
      {
        ruleId: 13,
        pairs: [
          {
            prompt: 'Fill the gap: "I ____ reading my notes when the bell rang."',
            userAnswer: "were",
            correctAnswer: "was",
            itemType: "fill_gap",
            expectSubstr: /"was"/i,
          },
          {
            prompt: 'Fill the gap: "They ____ sitting by the window."',
            userAnswer: "was",
            correctAnswer: "were",
            itemType: "fill_gap",
            expectSubstr: /"were"/i,
          },
          {
            prompt: 'Fill the gap: "They were ____ by the window."',
            userAnswer: "sit",
            correctAnswer: "sitting",
            itemType: "fill_gap",
            expectSubstr: /-ing/i,
          },
        ],
      },
      {
        ruleId: 14,
        pairs: [
          {
            prompt: 'Fill the gap: "We ____ be practicing speaking."',
            userAnswer: "did",
            correctAnswer: "will",
            itemType: "fill_gap",
            expectSubstr: /will.*be/i,
          },
          {
            prompt: 'Fill the gap: "She will ____ reading chapter two."',
            userAnswer: "is",
            correctAnswer: "be",
            itemType: "fill_gap",
            expectSubstr: /will.*be/i,
          },
          {
            prompt: 'Fill the gap: "She will be ____ chapter two."',
            userAnswer: "read",
            correctAnswer: "reading",
            itemType: "fill_gap",
            expectSubstr: /-ing/i,
          },
        ],
      },
      {
        ruleId: 15,
        pairs: [
          {
            prompt: 'Fill the gap: "____ you understand the main idea?"',
            userAnswer: "Are",
            correctAnswer: "Do",
            itemType: "fill_gap",
            expectSubstr: /do \/ does \/ did/i,
          },
          {
            prompt: 'Fill the gap: "She ____ learned twelve new words today."',
            userAnswer: "have",
            correctAnswer: "has",
            itemType: "fill_gap",
            expectSubstr: /"has" goes with he \/ she \/ it/i,
          },
          {
            prompt: 'Fill the gap: "Did you ____ the short story?"',
            userAnswer: "finished",
            correctAnswer: "finish",
            itemType: "fill_gap",
            expectSubstr: /base form/i,
          },
        ],
      },
    ];

    for (const group of group4Cases) {
      for (const pair of group.pairs) {
        const res = explainWrongAnswer({
          ruleId: group.ruleId,
          prompt: pair.prompt,
          userAnswer: pair.userAnswer,
          correctAnswer: pair.correctAnswer,
          itemType: pair.itemType,
        });
        expect(res.isFallback).not.toBe(true);
        expect(res.why).toMatch(pair.expectSubstr);
      }
    }
  });

  it("Group 5 (Rules 16, 17): explains at least 3 wrong/right pairs per rule in plain A1/A2 English", () => {
    const group5Cases = [
      {
        ruleId: 16,
        pairs: [
          {
            prompt: 'Fill the gap: "____ do you study after class?"',
            userAnswer: "Who",
            correctAnswer: "Where",
            itemType: "fill_gap",
            expectSubstr: /a person.*a place/i,
          },
          {
            prompt: 'Fill the gap: "____ did Sam smile at the end?"',
            userAnswer: "When",
            correctAnswer: "Why",
            itemType: "fill_gap",
            expectSubstr: /a time.*a reason/i,
          },
          {
            prompt: 'Fill the gap: "____ books are on the desk?"',
            userAnswer: "How much",
            correctAnswer: "How many",
            itemType: "fill_gap",
            expectSubstr: /countable plural/i,
          },
        ],
      },
      {
        ruleId: 17,
        pairs: [
          {
            prompt: 'Fill the gap: "____ the classroom quiet today?"',
            userAnswer: "Does",
            correctAnswer: "Is",
            itemType: "fill_gap",
            expectSubstr: /"be"/i,
          },
          {
            prompt: 'Fill the gap: "____ you finish the short story?"',
            userAnswer: "Were",
            correctAnswer: "Did",
            itemType: "fill_gap",
            expectSubstr: /"Did"/i,
          },
          {
            prompt: "Arrange the words:",
            userAnswer: "You did finish the story?",
            correctAnswer: "Did you finish the story?",
            itemType: "word_order",
            expectSubstr: /BEFORE the subject/i,
          },
        ],
      },
    ];

    for (const group of group5Cases) {
      for (const pair of group.pairs) {
        const res = explainWrongAnswer({
          ruleId: group.ruleId,
          prompt: pair.prompt,
          userAnswer: pair.userAnswer,
          correctAnswer: pair.correctAnswer,
          itemType: pair.itemType,
        });
        expect(res.isFallback).not.toBe(true);
        expect(res.why).toMatch(pair.expectSubstr);
      }
    }
  });

  it("Scramble explainer: detects missing letters, extra letters, and wrong letter order (>= 3 pairs)", () => {
    const missing = explainWrongAnswer({
      ruleId: 1,
      prompt: 'Unscramble: "My ____ reads."',
      userAnswer: "teachr",
      correctAnswer: "teacher",
      itemType: "scramble",
      context: { words350: MOCK_WORDS_350 },
    });
    expect(missing.patternTag).toBe("scramble-missing-letters");
    expect(missing.why).toMatch(/missed the letter "e"/i);

    const extra = explainWrongAnswer({
      ruleId: 1,
      prompt: 'Unscramble: "A short ____."',
      userAnswer: "storry",
      correctAnswer: "story",
      itemType: "scramble",
      context: { words350: MOCK_WORDS_350 },
    });
    expect(extra.patternTag).toBe("scramble-extra-letters");
    expect(extra.why).toMatch(/extra letter.*"r"/i);

    const swapped = explainWrongAnswer({
      ruleId: 1,
      prompt: 'Unscramble: "First ____."',
      userAnswer: "mornign",
      correctAnswer: "morning",
      itemType: "scramble",
      context: { words350: MOCK_WORDS_350 },
    });
    expect(swapped.patternTag).toBe("scramble-letter-order");
    expect(swapped.why).toMatch(/right letters.*wrong order/i);
  });

  it("Word Quiz explainer: contrasts chosen word vs correct word in plain English (>= 3 pairs)", () => {
    const pairs = [
      { userAnswer: "kite", correctAnswer: "teacher", sentence: "My teacher reads a short story." },
      {
        userAnswer: "desk",
        correctAnswer: "morning",
        sentence: "Today is my first morning at a new school.",
      },
      {
        userAnswer: "calm",
        correctAnswer: "smile",
        sentence: "My teacher smiles and gives a clear answer.",
      },
    ];
    for (const pair of pairs) {
      const res = explainWrongAnswer({
        ruleId: null,
        prompt: "Choose the missing word:",
        userAnswer: pair.userAnswer,
        correctAnswer: pair.correctAnswer,
        itemType: "word_quiz",
        context: {
          sentence: pair.sentence,
          words350: MOCK_WORDS_350,
          oxford: MOCK_OXFORD_WORDS,
        },
      });
      expect(res.isFallback).not.toBe(true);
      expect(res.why).toContain(pair.userAnswer);
      expect(res.why).toContain(pair.correctAnswer);
      expect(res.tip).toContain(pair.correctAnswer);
    }
  });

  it("validates authored grammar items with Zod, rejecting missing distractor whyWrong with a DEV warning", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rawItems = [
      {
        id: "auth-valid-1",
        ruleId: 9,
        type: "fill_gap",
        prompt: 'Fill the gap: "He ____ coffee."',
        options: ["drinks", "drink", "drinking"],
        correctAnswer: "drinks",
        wrongReasons: {
          drink: 'Use -s with "He" in Present simple.',
          drinking: "Need a helping verb (is) before -ing.",
        },
      },
      {
        id: "auth-invalid-missing-whywrong",
        ruleId: 9,
        type: "fill_gap",
        prompt: 'Fill the gap: "She ____ tea."',
        options: ["drinks", "drink", "drank"],
        correctAnswer: "drinks",
        wrongReasons: {
          drink: 'Use -s with "She".',
          // missing "drank"
        },
      },
    ];

    const validation = validateAuthoredGrammarItems(rawItems);
    expect(validation.validItems).toHaveLength(1);
    expect(validation.rejectedCount).toBe(1);
    expect(warnSpy).toHaveBeenCalled();
    expect(getFreezeLogs().some((e: FreezeLogEntry) => e.kind === "explain:authoredRejected")).toBe(
      true,
    );

    const loaded = loadValidatedAuthoredGrammarItems(rawItems, MOCK_GRAMMAR_RULES);
    expect(loaded.items).toHaveLength(1);
    const authoredRes = explainWrongAnswer({
      ruleId: loaded.items[0]!.ruleId,
      prompt: loaded.items[0]!.prompt,
      userAnswer: "drink",
      correctAnswer: "drinks",
      itemType: "fill_gap",
      ...(loaded.items[0]!.wrongReasons
        ? { context: { distractorReasons: loaded.items[0]!.wrongReasons } }
        : {}),
    });
    expect(authoredRes.why).toBe('Use -s with "He" in Present simple.');
  });

  it("logs DEV warning and returns 'Check the rule' without dumping rule.usage when no explainer matches", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rule1 = MOCK_GRAMMAR_RULES[0]!;
    const fallback = explainWrongAnswer({
      ruleId: 999,
      prompt: "Unknown item prompt",
      userAnswer: "foo",
      correctAnswer: "bar",
      itemType: "unknown_type",
    });

    expect(fallback.isFallback).toBe(true);
    expect(fallback.why).toBe(CHECK_THE_RULE_FALLBACK_TEXT);
    expect(fallback.why).not.toContain(rule1.usage);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Check the rule"),
      expect.objectContaining({ ruleId: 999, itemType: "unknown_type" }),
    );
    expect(getFreezeLogs().some((e: FreezeLogEntry) => e.kind === "explain:noMatch")).toBe(true);
  });

  it("omits mistaken keys & typing-errors breakdown banners in Step 5B/5D while keeping pure analyzer working", async () => {
    vi.useFakeTimers();
    const breakdown = analyzeTypingMistakes([
      { expectedChar: "m", wrongChar: "n", word: "morning" },
      { expectedChar: "o", wrongChar: "a", word: "morning" },
      { expectedChar: "m", wrongChar: "n", word: "morning" },
    ]);
    expect(breakdown.hasDetailedBreakdown).toBe(true);
    expect(breakdown.mistakenChars[0]?.label).toBe("m→n");
    expect(breakdown.mostMistypedWords[0]?.word).toBe("morning");

    const story = MOCK_STORY_PARTS[0]!;
    const shortPhrase = "My name is Sam";
    const customStory = {
      ...story,
      sentences: [
        {
          text: shortPhrase,
          startMs: 0,
          endMs: 1200,
          newWords: [],
          arabic: null,
        },
      ],
      pages: [
        {
          pageNumber: 1,
          text: shortPhrase,
          imageUrl: null,
          phrases: [shortPhrase],
        },
      ],
    };
    const footerStore = createSessionFooterStore();

    render(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep5ReadAndType
          story={customStory}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={[]}
          pickedWords={[]}
          audioSpeed={1}
          showArabic={false}
          initialResume={{ step5Mode: "type", typingSource: "phrases", typingPromptIndex: 0 }}
          onChangeSpeed={() => {}}
          onUpsertWord={async () => {}}
          onRecordMetrics={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    // Type 3+ wrong characters before completing "My name is Sam"
    fireEvent.keyDown(window, { key: "x" });
    fireEvent.keyDown(window, { key: "Backspace" });
    fireEvent.keyDown(window, { key: "z" });
    fireEvent.keyDown(window, { key: "Backspace" });
    fireEvent.keyDown(window, { key: "q" });
    fireEvent.keyDown(window, { key: "Backspace" });

    expect(screen.queryByTestId("step5b-typing-errors-live")).not.toBeInTheDocument();
    expect(screen.queryByText(/Mistaken keys:/i)).not.toBeInTheDocument();

    await act(async () => {
      for (const ch of shortPhrase) {
        fireEvent.keyDown(window, { key: ch });
      }
      vi.advanceTimersByTime(600);
    });

    // Advance from read_along -> summary via registered footer action
    await act(async () => {
      footerStore.getSnapshot().onPrimary?.();
    });
    expect(screen.queryByTestId("step5-typing-errors-breakdown")).not.toBeInTheDocument();
    expect(screen.queryByText(/Typing pattern/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Typing errors/i)).not.toBeInTheDocument();
  });

  it("never renders Unrecognised words or Play correct audio feedback bar on low pronunciation (<80%) in Step 4 and Step 8 while still scoring", async () => {
    const lowAnalysis = analyzeLowPronunciation({
      expectedText: "teacher notebook",
      transcript: "teacher",
      scorePct: 50,
    });
    expect(lowAnalysis.isLowScore).toBe(true);
    expect(lowAnalysis.unrecognisedWords).toEqual(["notebook"]);
    expect(lowAnalysis.audioText).toBe("notebook");

    class MockSpeechRecognition {
      lang = "en-US";
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onstart?.();
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [Object.assign([{ transcript: "wrongword" }], { isFinal: true })],
          });
        }, 0);
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", MockSpeechRecognition);
    vi.useFakeTimers();

    const story = MOCK_STORY_PARTS[0]!;
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep4PracticeWords
          story={story}
          pickedWords={["school"]}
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
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-big-word"));
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(50);
    });
    await act(async () => {
      vi.advanceTimersByTime(1050);
    });

    expect(screen.getByTestId("step4-match-pct")).toHaveTextContent("11%");
    expect(screen.queryByTestId("pronunciation-low-feedback")).not.toBeInTheDocument();
    expect(screen.queryByText(/Unrecognised words:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play correct audio/i })).not.toBeInTheDocument();

    cleanup();

    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep8FreeSpeaking
          story={story}
          targetWords={["teacher", "story"]}
          initialTranscript=""
          initialElapsedSec={0}
          onFinishSpeaking={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /Start speaking/i })[0]!);
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(50);
    });
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));

    expect(screen.getByTestId("speaking-post-stop-feedback")).toBeInTheDocument();
    expect(screen.queryByTestId("speaking-unrecognised-words")).not.toBeInTheDocument();
    expect(screen.queryByText(/Unrecognised words:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play correct audio/i })).not.toBeInTheDocument();
  });

  it("renders 4-part PracticeFeedbackPanel with Next/Prev review on StageStep9FinalExam Result while keeping active exam neutral", async () => {
    const footerStore = createSessionFooterStore();
    renderWithRouter(
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageStep9FinalExam
          story={MOCK_STORY_PARTS[0]!}
          pickedWords={["story"]}
          words350={MOCK_WORDS_350}
          grammarRule={MOCK_GRAMMAR_RULES[0]!}
          onFinishExam={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const finishExamBtn = await screen.findByRole("button", { name: /Finish exam/i });
    vi.useFakeTimers();

    // Answer several questions neutrally (always pick option 1 -> will leave wrong/unanswered items)
    for (let i = 0; i < 6; i += 1) {
      const firstOption = screen
        .getAllByRole("button")
        .find(
          (b) =>
            /^1[A-Za-z"]/.test(b.textContent?.trim() ?? "") ||
            /^1\s/.test(b.textContent?.trim() ?? ""),
        );
      if (firstOption) {
        fireEvent.click(firstOption);
      }
      // Confirm active exam never renders PracticeFeedbackPanel
      expect(screen.queryByTestId("practice-feedback-panel")).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(200);
      });
    }

    fireEvent.click(finishExamBtn);

    const wrongReview = screen.queryByTestId("exam-wrong-review");
    expect(wrongReview).toBeInTheDocument();
    const feedbackPanel = screen.getByTestId("practice-feedback-panel");
    expect(feedbackPanel).toHaveAttribute("data-feedback-status", "wrong");
    expect(feedbackPanel).toHaveTextContent(/Your answer:/i);
    expect(feedbackPanel).toHaveTextContent(/Correct answer:/i);
    expect(feedbackPanel).toHaveTextContent(/Why:/i);
    expect(feedbackPanel).toHaveTextContent(/Tip:/i);
  });

  it("builds grammar exercises without dumping generic rule.usage into explanation", () => {
    const rule = MOCK_GRAMMAR_RULES[0]!;
    const items = buildGrammarExercises({
      rules: [rule],
      allowedTypes: ["fill_gap", "word_order", "scramble", "fix_error"],
      count: 4,
    });
    for (const item of items) {
      expect(item.explanation).not.toBe(rule.usage);
    }
  });
});
