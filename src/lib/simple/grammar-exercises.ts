import type { GrammarRule } from "@/lib/simple/schemas";
import {
  validateAuthoredGrammarItems,
  type AuthoredValidationOutput,
} from "@/lib/simple/explain/types";

export type GrammarExerciseType = "fill_gap" | "word_order" | "scramble" | "fix_error";

export interface GrammarExerciseItem {
  id: string;
  ruleId: number;
  ruleTitle: string;
  type: GrammarExerciseType;
  prompt: string;
  hint: string;
  options: string[];
  correctAnswer: string;
  orderedTokens?: string[];
  scrambledLetters?: string[];
  sentence?: string;
  formula?: string;
  explanation: string;
  whyWrong?: string | null;
  wrongReasons?: Record<string, string>;
}

const GAP_DISTRACTORS: Record<string, string[]> = {
  is: ["are", "am", "be"],
  are: ["is", "am", "was"],
  was: ["were", "is", "are"],
  were: ["was", "is", "be"],
  reads: ["read", "reading", "to read"],
  read: ["reads", "reading", "to read"],
  live: ["lives", "living", "lived"],
  lives: ["live", "living", "lived"],
  goes: ["go", "going", "gone"],
  go: ["goes", "going", "went"],
  in: ["on", "at", "by"],
  on: ["in", "at", "for"],
  at: ["in", "on", "to"],
  a: ["an", "the", "some"],
  an: ["a", "the", "one"],
  the: ["a", "an", "any"],
  will: ["did", "is", "are"],
  do: ["does", "is", "has"],
  does: ["do", "are", "have"],
  did: ["do", "does", "was"],
  she: ["her", "they", "we"],
  they: ["them", "she", "it"],
};

function cleanTokens(sentence: string): string[] {
  return sentence
    .trim()
    .replace(/[.!?]+$/, "")
    .split(/\s+/)
    .filter(Boolean);
}

function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  if (arr.length > 1 && arr.every((v, idx) => v === items[idx])) {
    const first = arr.shift()!;
    arr.push(first);
  }
  return arr;
}

function makeFillGap(rule: GrammarRule, exampleEn: string, idx: number): GrammarExerciseItem {
  const words = cleanTokens(exampleEn);
  let targetIdx = words.findIndex((w) => GAP_DISTRACTORS[w.toLowerCase()] !== undefined);
  if (targetIdx < 0) targetIdx = Math.min(1, Math.max(0, words.length - 1));

  const targetWord = words[targetIdx] ?? words[0] ?? "is";
  const blanked = words.map((w, i) => (i === targetIdx ? "____" : w)).join(" ") + ".";

  const baseDistractors = GAP_DISTRACTORS[targetWord.toLowerCase()] ?? [
    `${targetWord}s`,
    `${targetWord}ing`,
    "not",
  ];
  const uniqueOpts = new Set<string>([targetWord]);
  for (const d of baseDistractors) {
    if (d.toLowerCase() !== targetWord.toLowerCase()) uniqueOpts.add(d);
    if (uniqueOpts.size >= 4) break;
  }
  while (uniqueOpts.size < 4) {
    uniqueOpts.add(["every", "today", "never", "very"][uniqueOpts.size] ?? "more");
  }

  return {
    id: `gr-${rule.id}-gap-${idx}`,
    ruleId: rule.id,
    ruleTitle: rule.titleEn,
    type: "fill_gap",
    prompt: `Fill the gap: "${blanked}"`,
    hint: rule.formula,
    options: deterministicShuffle(Array.from(uniqueOpts), rule.id * 31 + idx),
    correctAnswer: targetWord,
    sentence: exampleEn,
    formula: rule.formula,
    explanation: "",
  };
}

function makeWordOrder(rule: GrammarRule, exampleEn: string, idx: number): GrammarExerciseItem {
  const words = cleanTokens(exampleEn);
  const cleanSentence = words.join(" ");
  const shuffled = deterministicShuffle(words, rule.id * 97 + idx + 7);
  return {
    id: `gr-${rule.id}-order-${idx}`,
    ruleId: rule.id,
    ruleTitle: rule.titleEn,
    type: "word_order",
    prompt: "Arrange the words into a correct English sentence:",
    hint: rule.formula,
    options: shuffled,
    orderedTokens: words,
    correctAnswer: cleanSentence,
    sentence: exampleEn,
    formula: rule.formula,
    explanation: "",
  };
}

function makeScramble(rule: GrammarRule, exampleEn: string, idx: number): GrammarExerciseItem {
  const words = cleanTokens(exampleEn).filter((w) => w.length >= 4);
  const focus = (words[0] ?? "teacher").toLowerCase().replace(/[^a-z]/g, "");
  const letters = deterministicShuffle(focus.split(""), rule.id * 53 + idx + 3);
  return {
    id: `gr-${rule.id}-scramble-${idx}`,
    ruleId: rule.id,
    ruleTitle: rule.titleEn,
    type: "scramble",
    prompt: `Unscramble the letters to complete: "${exampleEn.replace(new RegExp(focus, "i"), "____")}"`,
    hint: `Letters (${focus.length}): ${letters.join(" · ")}`,
    options: [focus],
    scrambledLetters: letters,
    correctAnswer: focus,
    sentence: exampleEn,
    formula: rule.formula,
    explanation: "",
  };
}

function makeFixError(rule: GrammarRule, exampleEn: string, idx: number): GrammarExerciseItem {
  const correct = exampleEn.trim();
  const words = cleanTokens(correct);
  let mutated1 = [...words];
  let mutated2 = [...words];

  if (words.length >= 2) {
    mutated1[1] = words[1]!.endsWith("s") ? words[1]!.slice(0, -1) : `${words[1]!}ing`;
    mutated2[0] = words[0]!.toLowerCase() === "we" ? "He" : "Them";
    if (mutated2.join(" ") === words.join(" ")) {
      mutated2[1] = "not";
    }
  } else {
    mutated1 = ["No", ...words];
    mutated2 = [...words, "yesterday"];
  }

  const wrongA = `${mutated1.join(" ")}.`;
  const wrongB = `${mutated2.join(" ")}.`;
  const options = deterministicShuffle(
    Array.from(new Set([correct, wrongA, wrongB])),
    rule.id * 41 + idx,
  );

  return {
    id: `gr-${rule.id}-fix-${idx}`,
    ruleId: rule.id,
    ruleTitle: rule.titleEn,
    type: "fix_error",
    prompt: "Choose the correct sentence:",
    hint: rule.formula,
    options,
    correctAnswer: correct,
    sentence: exampleEn,
    formula: rule.formula,
    explanation: "",
  };
}

/**
 * Validates authored grammar items with Zod, rejecting any item where a distractor
 * lacks its own whyWrong explanation (with a DEV warning).
 */
export function loadValidatedAuthoredGrammarItems(
  rawItems: readonly unknown[],
  grammarRules: readonly GrammarRule[],
): { items: GrammarExerciseItem[]; validation: AuthoredValidationOutput } {
  const validation = validateAuthoredGrammarItems(rawItems);
  const ruleMap = new Map(grammarRules.map((r) => [r.id, r]));
  const items: GrammarExerciseItem[] = validation.validItems.map((valid) => {
    const rule = ruleMap.get(valid.ruleId);
    return {
      id: valid.id,
      ruleId: valid.ruleId,
      ruleTitle: valid.ruleTitle ?? rule?.titleEn ?? `Rule ${valid.ruleId}`,
      type: valid.type,
      prompt: valid.prompt,
      hint: valid.hint ?? rule?.formula ?? "",
      options: valid.options,
      correctAnswer: valid.correctAnswer,
      ...(rule?.formula ? { formula: rule.formula } : {}),
      explanation: valid.explanation ?? "",
      wrongReasons: valid.wrongReasons,
    };
  });
  return { items, validation };
}

/**
 * Generates plain-code grammar exercises directly from rule examples and formulas.
 */
export function buildGrammarExercises(input: {
  rules: readonly GrammarRule[];
  allowedTypes?: readonly GrammarExerciseType[];
  count?: number;
}): GrammarExerciseItem[] {
  const types: readonly GrammarExerciseType[] =
    input.allowedTypes && input.allowedTypes.length > 0
      ? input.allowedTypes
      : ["fill_gap", "word_order", "scramble", "fix_error"];
  const count = Math.max(1, input.count ?? 5);
  const rules = input.rules;
  if (rules.length === 0) return [];

  const result: GrammarExerciseItem[] = [];
  for (let i = 0; i < count; i++) {
    const rule = rules[i % rules.length]!;
    const example = rule.examples[i % rule.examples.length]?.en ?? "Students practice daily.";
    const type = types[i % types.length]!;

    switch (type) {
      case "fill_gap":
        result.push(makeFillGap(rule, example, i));
        break;
      case "word_order":
        result.push(makeWordOrder(rule, example, i));
        break;
      case "scramble":
        result.push(makeScramble(rule, example, i));
        break;
      case "fix_error":
        result.push(makeFixError(rule, example, i));
        break;
    }
  }
  return result;
}
