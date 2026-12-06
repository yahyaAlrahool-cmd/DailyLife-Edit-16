import { createPathFsrsCard, isCardDue, reviewPathFsrsCard } from "@/lib/path/fsrs";
import { buildGrammarExercises, type GrammarExerciseItem } from "@/lib/simple/grammar-exercises";
import { findGrammarRule } from "@/lib/simple/grammar-path";
import type {
  GrammarRule,
  MistakeItemSnapshot,
  MistakeKind,
  MistakeRecord,
  MistakeStatus,
} from "@/lib/simple/schemas";
import type { RecordMistakeInput } from "@/lib/simple/store/types";
import type { FsrsCardRecord } from "@/services/learningPath.schemas";

export function toMistakeDayKey(date: Date | string = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export function normalizeMistakeKindForFsrs(kind: MistakeKind): "word" | "phrase" | "block" {
  switch (kind) {
    case "word":
    case "wordQuiz":
    case "typing":
    case "pronunciation":
      return "word";
    case "grammar":
    case "order":
    case "scramble":
    case "exam":
    case "listening":
    case "reading":
    case "block":
      return "block";
  }
}

export function formatMistakeKindLabel(kind: MistakeKind): string {
  switch (kind) {
    case "grammar":
      return "Grammar";
    case "wordQuiz":
    case "word":
      return "Word quiz";
    case "exam":
      return "Final exam";
    case "listening":
      return "Listening";
    case "order":
      return "Word order";
    case "scramble":
      return "Scramble";
    case "typing":
      return "Typing";
    case "pronunciation":
      return "Pronunciation";
    case "reading":
      return "Reading";
    case "block":
      return "Sentence block";
  }
}

export function createMistakeFsrsCard(
  id: string,
  kind: MistakeKind,
  label: string,
  correctAnswer: string,
  now: Date = new Date(),
): FsrsCardRecord {
  const empty = createPathFsrsCard({
    id: `mistake-card-${id}`,
    itemType: normalizeMistakeKindForFsrs(kind),
    itemId: id,
    label: label.slice(0, 80) || "Mistake item",
    promptHint: correctAnswer.slice(0, 80),
    now,
  });
  return reviewPathFsrsCard(empty, "Again", now);
}

export function ensureMistakeFsrsCard(
  record: MistakeRecord,
  now: Date = new Date(),
): FsrsCardRecord {
  if (record.fsrsCard) return record.fsrsCard;
  return createMistakeFsrsCard(record.id, record.kind, record.prompt, record.correctAnswer, now);
}

export function getMistakeTimesWrong(record: MistakeRecord): number {
  return Math.max(record.timesWrong ?? 1, record.count ?? 1);
}

export function getMistakeExplanationSummary(record: MistakeRecord): string {
  const parts = [record.why?.trim(), record.whyWrong?.trim(), record.tip?.trim()].filter(
    (v): v is string => Boolean(v),
  );
  if (parts.length > 0) return parts[0]!;
  if (record.whyRight?.trim()) return record.whyRight.trim();
  return "No explanation yet";
}

function normKey(text: string | null | undefined): string {
  return (text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function mergeMistakeRecord(
  existingMistakes: readonly MistakeRecord[],
  input: RecordMistakeInput,
  now: Date = new Date(),
): { record: MistakeRecord; nextMistakes: MistakeRecord[]; isNew: boolean } {
  const nowIso = now.toISOString();
  const normPrompt = normKey(input.prompt);
  const normCorrect = normKey(input.correctAnswer);
  const normWord = normKey(input.word);

  const existingIdx = existingMistakes.findIndex((m) => {
    if (input.id && m.id === input.id) return true;
    if (m.kind !== input.kind) return false;
    if (normKey(m.prompt) === normPrompt && normKey(m.correctAnswer) === normCorrect) {
      return true;
    }
    if (
      (input.kind === "typing" || input.kind === "pronunciation") &&
      normWord.length > 0 &&
      normKey(m.word) === normWord &&
      normKey(m.correctAnswer) === normCorrect
    ) {
      return true;
    }
    return false;
  });

  const existing = existingIdx >= 0 ? existingMistakes[existingIdx] : undefined;
  const id =
    existing?.id ??
    input.id ??
    `mistake-${input.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const nextTimesWrong = existing ? getMistakeTimesWrong(existing) + 1 : 1;
  const baseCard = existing
    ? ensureMistakeFsrsCard(existing, now)
    : (input.fsrsCard ??
      createPathFsrsCard({
        id: `mistake-card-${id}`,
        itemType: normalizeMistakeKindForFsrs(input.kind),
        itemId: id,
        label: input.prompt.slice(0, 80) || "Mistake item",
        promptHint: input.correctAnswer.slice(0, 80),
        now,
      }));
  const nextCard = reviewPathFsrsCard(baseCard, "Again", now);

  const record: MistakeRecord = {
    id,
    kind: input.kind,
    prompt: input.prompt,
    userAnswer: input.userAnswer,
    correctAnswer: input.correctAnswer,
    whyWrong: input.whyWrong !== undefined ? input.whyWrong : (existing?.whyWrong ?? null),
    whyRight: input.whyRight !== undefined ? input.whyRight : (existing?.whyRight ?? null),
    why: input.why !== undefined ? input.why : (existing?.why ?? input.whyWrong ?? null),
    tip: input.tip !== undefined ? input.tip : (existing?.tip ?? null),
    patternTag: input.patternTag !== undefined ? input.patternTag : (existing?.patternTag ?? null),
    arWhy: input.arWhy !== undefined ? input.arWhy : (existing?.arWhy ?? null),
    ruleId: input.ruleId !== undefined ? input.ruleId : (existing?.ruleId ?? null),
    wordId: input.wordId !== undefined ? input.wordId : (existing?.wordId ?? null),
    word:
      input.word !== undefined
        ? input.word
        : (existing?.word ?? input.itemSnapshot?.word ?? null),
    stageId: input.stageId !== undefined ? input.stageId : (existing?.stageId ?? null),
    sourceLabel: input.sourceLabel,
    itemSnapshot:
      input.itemSnapshot !== undefined ? input.itemSnapshot : (existing?.itemSnapshot ?? null),
    count: nextTimesWrong,
    timesWrong: nextTimesWrong,
    lastWrongDate: nowIso,
    status: "Open",
    correctStreakDays: [],
    fsrsCard: nextCard,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  const others = existingMistakes.filter((_, idx) => idx !== existingIdx);
  const nextMistakes = [record, ...others].slice(0, 300);

  return { record, nextMistakes, isNew: !existing };
}

/**
 * Transitions mistake status and FSRS state after practicing an item:
 * - Wrong -> status = "Open", timesWrong + 1, resets streak, FSRS "Again"
 * - Correct from "Open" -> status = "Improving", streak = [dayKey], FSRS "Good"
 * - Correct from "Improving" on a DIFFERENT day -> status = "Fixed", streak = [...prev, dayKey], FSRS "Good"
 * - Correct from "Improving" on the SAME day -> stays "Improving", FSRS "Good"
 */
export function applyMistakePracticeOutcome(
  record: MistakeRecord,
  isCorrect: boolean,
  now: Date = new Date(),
  userWrongAnswer?: string,
): MistakeRecord {
  const nowIso = now.toISOString();
  const dayKey = toMistakeDayKey(now);
  const baseCard = ensureMistakeFsrsCard(record, now);
  const lastMs = baseCard.lastReviewAt ? Date.parse(baseCard.lastReviewAt) : NaN;
  const reviewAt = Number.isFinite(lastMs) && lastMs > now.getTime() ? new Date(lastMs) : now;

  if (!isCorrect) {
    const nextTimesWrong = getMistakeTimesWrong(record) + 1;
    return {
      ...record,
      ...(userWrongAnswer ? { userAnswer: userWrongAnswer } : {}),
      count: nextTimesWrong,
      timesWrong: nextTimesWrong,
      lastWrongDate: nowIso,
      status: "Open",
      correctStreakDays: [],
      fsrsCard: reviewPathFsrsCard(baseCard, "Again", reviewAt),
      updatedAt: nowIso,
    };
  }

  const nextCard = reviewPathFsrsCard(baseCard, "Good", reviewAt);
  const prevDays = record.correctStreakDays ?? [];

  let nextStatus: MistakeStatus = record.status;
  let nextDays = prevDays;

  if (record.status === "Fixed") {
    nextStatus = "Fixed";
    nextDays = prevDays.includes(dayKey) ? prevDays : [...prevDays, dayKey];
  } else if (record.status === "Open") {
    nextStatus = "Improving";
    nextDays = [dayKey];
  } else {
    // status === "Improving"
    if (prevDays.length === 0) {
      nextDays = [dayKey];
      nextStatus = "Improving";
    } else if (prevDays.includes(dayKey)) {
      // Same-day repeat correct does not yet graduate to Fixed
      nextDays = prevDays;
      nextStatus = prevDays.length >= 2 ? "Fixed" : "Improving";
    } else {
      nextDays = [...prevDays, dayKey];
      nextStatus = nextDays.length >= 2 ? "Fixed" : "Improving";
    }
  }

  return {
    ...record,
    status: nextStatus,
    correctStreakDays: nextDays,
    fsrsCard: nextCard,
    updatedAt: nowIso,
  };
}

/**
 * Priority weighting for "Practice my mistakes":
 * 1. Open and Improving strictly precede Fixed.
 * 2. Weighted by FSRS due urgency and timesWrong.
 */
export function computeMistakePriorityWeight(
  record: MistakeRecord,
  now: Date = new Date(),
): number {
  const isActive = record.status !== "Fixed";
  const activeTier = isActive ? 100_000 : 0;
  const openBonus = record.status === "Open" ? 25 : 0;

  const timesWrong = getMistakeTimesWrong(record);
  const wrongWeight = timesWrong * 120;

  let fsrsDueWeight = 0;
  const card = record.fsrsCard;
  if (!card) {
    fsrsDueWeight = 500;
  } else if (isCardDue(card, now)) {
    const overdueMs = Math.max(0, now.getTime() - Date.parse(card.dueAt));
    const overdueHours = Math.min(240, Math.floor(overdueMs / 3_600_000));
    fsrsDueWeight = 500 + overdueHours;
  }

  return activeTier + openBonus + fsrsDueWeight + wrongWeight;
}

export function selectMistakePracticeQueue(
  mistakes: readonly MistakeRecord[],
  sessionSize: 10 | 20 | 30,
  now: Date = new Date(),
): MistakeRecord[] {
  if (mistakes.length === 0) return [];
  const cap = Math.max(1, sessionSize);
  return [...mistakes]
    .sort((a, b) => {
      const diff = computeMistakePriorityWeight(b, now) - computeMistakePriorityWeight(a, now);
      if (diff !== 0) return diff;
      const lastB = Date.parse(b.lastWrongDate ?? b.updatedAt) || 0;
      const lastA = Date.parse(a.lastWrongDate ?? a.updatedAt) || 0;
      return lastB - lastA;
    })
    .slice(0, cap);
}

export interface WeakestRuleSummary {
  key: string;
  ruleId: number | null;
  title: string;
  openCount: number;
  totalCount: number;
  timesWrongSum: number;
}

export function summarizeWeakestRules(
  mistakes: readonly MistakeRecord[],
  grammarRules: readonly GrammarRule[],
): WeakestRuleSummary[] {
  const ruleMap = new Map(grammarRules.map((r) => [r.id, r]));
  const buckets = new Map<string, WeakestRuleSummary>();

  for (const m of mistakes) {
    const key = m.ruleId !== null ? `rule-${m.ruleId}` : `kind-${m.kind}`;
    const existing = buckets.get(key);
    const openInc = m.status === "Fixed" ? 0 : 1;
    const wrongInc = getMistakeTimesWrong(m);
    if (existing) {
      existing.openCount += openInc;
      existing.totalCount += 1;
      existing.timesWrongSum += wrongInc;
    } else {
      const rule = m.ruleId !== null ? ruleMap.get(m.ruleId) : undefined;
      buckets.set(key, {
        key,
        ruleId: m.ruleId,
        title: rule
          ? `Rule ${rule.id} · ${rule.titleEn}`
          : m.ruleId !== null
            ? `Rule ${m.ruleId}`
            : formatMistakeKindLabel(m.kind),
        openCount: openInc,
        totalCount: 1,
        timesWrongSum: wrongInc,
      });
    }
  }

  return Array.from(buckets.values()).sort((a, b) => {
    if (b.openCount !== a.openCount) return b.openCount - a.openCount;
    if (b.timesWrongSum !== a.timesWrongSum) return b.timesWrongSum - a.timesWrongSum;
    return b.totalCount - a.totalCount;
  });
}

export interface MistakeGroup {
  key: string;
  label: string;
  ruleId: number | null;
  items: MistakeRecord[];
}

export function groupMistakes(
  mistakes: readonly MistakeRecord[],
  groupBy: "rule" | "kind",
  grammarRules: readonly GrammarRule[],
): MistakeGroup[] {
  const ruleMap = new Map(grammarRules.map((r) => [r.id, r]));
  const groups = new Map<string, MistakeGroup>();

  for (const m of mistakes) {
    const key =
      groupBy === "rule"
        ? m.ruleId !== null
          ? `rule-${m.ruleId}`
          : "no-rule"
        : `kind-${m.kind === "word" ? "wordQuiz" : m.kind}`;
    const label =
      groupBy === "rule"
        ? m.ruleId !== null
          ? (() => {
              const r = ruleMap.get(m.ruleId);
              return r ? `Rule ${r.id} · ${r.titleEn}` : `Rule ${m.ruleId}`;
            })()
          : "Vocabulary, Typing & Speaking"
        : formatMistakeKindLabel(m.kind);

    const existing = groups.get(key);
    if (existing) {
      existing.items.push(m);
    } else {
      groups.set(key, {
        key,
        label,
        ruleId: groupBy === "rule" ? m.ruleId : null,
        items: [m],
      });
    }
  }

  return Array.from(groups.values()).sort((a, b) => b.items.length - a.items.length);
}

/**
 * Plain-code generator creating 5 to 8 similar practice items from the same rule.
 */
export function buildSimilarRulePracticeItems(
  mistake: MistakeRecord,
  grammarRules: readonly GrammarRule[],
  count = 6,
): GrammarExerciseItem[] {
  const clampedCount = Math.min(8, Math.max(5, count));
  if (grammarRules.length === 0) return [];

  const targetRuleId = mistake.ruleId ?? inferRuleIdFromMistake(mistake);
  const rule = findGrammarRule(grammarRules, targetRuleId);

  return buildGrammarExercises({
    rules: [rule],
    count: clampedCount,
  });
}

export function inferRuleIdFromMistake(mistake: MistakeRecord): number {
  if (mistake.ruleId !== null) return mistake.ruleId;
  const hay = `${mistake.prompt} ${mistake.correctAnswer} ${mistake.sourceLabel}`.toLowerCase();
  if (/\b(will|won't|going to)\b/.test(hay)) return 11;
  if (/\b(was|were)\b.*\bing\b/.test(hay)) return 13;
  if (/\b(am|is|are)\b.*\bing\b/.test(hay)) return 12;
  if (/\b(yesterday|ago|did|went|lived|watched|worked)\b/.test(hay)) return 10;
  if (/\b(who|what|where|when|why|how|which|whose)\b/.test(hay)) return 16;
  if (/\b(in|on|at)\b/.test(hay)) return 3;
  if (/\b(a|an|the)\b/.test(hay)) return 5;
  if (/\b(he|she|it|they|we)\b/.test(hay)) return 9;
  return 1;
}

function shuffleWordsDeterministic(words: readonly string[], seed: number): string[] {
  const arr = [...words];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  if (arr.length > 1 && arr.every((w, i) => w === words[i])) {
    const first = arr.shift()!;
    arr.push(first);
  }
  return arr;
}

export function extractSentenceBuilderData(mistake: MistakeRecord): {
  mode: "words" | "letters";
  prompt: string;
  tokens: string[];
  expectedTokens: string[];
  correctText: string;
  sentence: string;
} {
  const snapshot = mistake.itemSnapshot;
  const candidateSentence =
    (snapshot?.orderedTokens && snapshot.orderedTokens.length >= 2
      ? snapshot.orderedTokens.join(" ")
      : undefined) ??
    snapshot?.sentence ??
    mistake.correctAnswer;

  const cleanedWords = candidateSentence
    .trim()
    .replace(/[.!?]+$/, "")
    .split(/\s+/)
    .filter(Boolean);

  if (cleanedWords.length >= 2) {
    const seed = mistake.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 7);
    const tokens =
      snapshot?.orderedTokens && snapshot.options.length >= cleanedWords.length
        ? snapshot.options
        : shuffleWordsDeterministic(cleanedWords, seed);

    return {
      mode: "words",
      prompt: "Build the sentence in the right order:",
      tokens,
      expectedTokens: cleanedWords,
      correctText: cleanedWords.join(" "),
      sentence: candidateSentence,
    };
  }

  // Fallback for single-word mistakes without a multi-word sentence: letter builder
  const letters = mistake.correctAnswer
    .trim()
    .replace(/[^a-zA-Z]/g, "")
    .split("");
  const safeLetters = letters.length >= 2 ? letters : ["w", "o", "r", "d"];
  const seed = mistake.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 19);

  return {
    mode: "letters",
    prompt: `Build the word for "${mistake.prompt}":`,
    tokens: shuffleWordsDeterministic(safeLetters, seed),
    expectedTokens: safeLetters,
    correctText: safeLetters.join(""),
    sentence: candidateSentence,
  };
}

export function extractFocusWordFromMistake(mistake: MistakeRecord): string {
  if (mistake.word?.trim()) return mistake.word.trim();
  if (mistake.itemSnapshot?.word?.trim()) return mistake.itemSnapshot.word.trim();
  if (mistake.wordId?.startsWith("word-")) {
    return mistake.wordId.replace(/^word-/, "").replace(/-/g, " ");
  }
  const cleanCorrect = mistake.correctAnswer.trim().replace(/[.!?,"]+/g, "");
  const tokens = cleanCorrect.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) return tokens[0]!.toLowerCase();
  const longest = tokens.find((t) => t.length >= 4) ?? tokens[0] ?? "word";
  return longest.toLowerCase();
}

export type ReplayMistakeModel =
  | {
      kind: "mcq";
      prompt: string;
      options: string[];
      correctAnswer: string;
      ruleId: number | null;
      audioText?: string;
      sentence?: string;
      wrongReasons?: Record<string, string>;
    }
  | {
      kind: "word_order" | "scramble";
      prompt: string;
      tokens: string[];
      expectedTokens: string[];
      correctAnswer: string;
      ruleId: number | null;
      audioText?: string;
      sentence?: string;
    }
  | {
      kind: "typing" | "pronunciation";
      prompt: string;
      targetText: string;
      correctAnswer: string;
      ruleId: number | null;
      audioText?: string;
      sentence?: string;
    };

export function buildReplayItemForMistake(
  mistake: MistakeRecord,
  grammarRules: readonly GrammarRule[],
): ReplayMistakeModel {
  const snap: MistakeItemSnapshot | null = mistake.itemSnapshot;

  if (mistake.kind === "order" || snap?.exerciseType === "word_order") {
    const builder = extractSentenceBuilderData(mistake);
    return {
      kind: "word_order",
      prompt: mistake.prompt,
      tokens: builder.tokens,
      expectedTokens: builder.expectedTokens,
      correctAnswer: builder.correctText,
      ruleId: mistake.ruleId,
      ...(snap?.sentence ? { sentence: snap.sentence } : {}),
    };
  }

  if (mistake.kind === "scramble" || snap?.exerciseType === "scramble") {
    const expected = mistake.correctAnswer.trim().split("");
    const seed = mistake.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 23);
    const letters =
      snap?.scrambledLetters && snap.scrambledLetters.length > 0
        ? snap.scrambledLetters
        : shuffleWordsDeterministic(expected, seed);
    return {
      kind: "scramble",
      prompt: mistake.prompt,
      tokens: letters,
      expectedTokens: expected,
      correctAnswer: mistake.correctAnswer,
      ruleId: mistake.ruleId,
      ...(snap?.sentence ? { sentence: snap.sentence } : {}),
    };
  }

  if (mistake.kind === "typing" || snap?.exerciseType === "typing") {
    return {
      kind: "typing",
      prompt: mistake.prompt,
      targetText: mistake.correctAnswer,
      correctAnswer: mistake.correctAnswer,
      ruleId: mistake.ruleId,
      audioText: snap?.audioText ?? mistake.correctAnswer,
      sentence: snap?.sentence ?? mistake.correctAnswer,
    };
  }

  if (mistake.kind === "pronunciation" || snap?.exerciseType === "pronunciation") {
    const target = extractFocusWordFromMistake(mistake);
    return {
      kind: "pronunciation",
      prompt: mistake.prompt,
      targetText: target,
      correctAnswer: mistake.correctAnswer,
      ruleId: mistake.ruleId,
      audioText: snap?.audioText ?? target,
      ...(snap?.sentence ? { sentence: snap.sentence } : {}),
    };
  }

  if (snap && snap.options.length >= 2) {
    return {
      kind: "mcq",
      prompt: snap.prompt || mistake.prompt,
      options: snap.options,
      correctAnswer: snap.correctAnswer || mistake.correctAnswer,
      ruleId: mistake.ruleId,
      ...(snap.audioText ? { audioText: snap.audioText } : {}),
      ...(snap.sentence ? { sentence: snap.sentence } : {}),
      ...(snap.wrongReasons ? { wrongReasons: snap.wrongReasons } : {}),
    };
  }

  // Fallback for legacy MistakeRecords saved without itemSnapshot:
  const rule =
    mistake.ruleId !== null
      ? findGrammarRule(grammarRules, mistake.ruleId)
      : findGrammarRule(grammarRules, inferRuleIdFromMistake(mistake));
  const distractors = new Set<string>([mistake.correctAnswer]);
  if (mistake.userAnswer && mistake.userAnswer !== mistake.correctAnswer) {
    distractors.add(mistake.userAnswer);
  }
  for (const ex of rule.examples) {
    if (distractors.size >= 4) break;
    if (ex.en !== mistake.correctAnswer) distractors.add(ex.en);
  }
  const fallbackFillers = ["They goes to school.", "She are happy.", "I am play today."];
  for (const f of fallbackFillers) {
    if (distractors.size >= 4) break;
    distractors.add(f);
  }

  const seed = mistake.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 13);
  return {
    kind: "mcq",
    prompt: mistake.prompt,
    options: shuffleWordsDeterministic(Array.from(distractors), seed),
    correctAnswer: mistake.correctAnswer,
    ruleId: mistake.ruleId,
  };
}
