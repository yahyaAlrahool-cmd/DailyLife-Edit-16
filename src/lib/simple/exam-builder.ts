import type {
  ExamAnswerRecord,
  GrammarRule,
  SkillAccuracy,
  StoryPart,
  Word350Entry,
} from "@/lib/simple/schemas";
import { scoreSpokenWordMatch } from "@/lib/simple/typing-matcher";

export type ExamSkillKey = keyof SkillAccuracy;

export type ExamQuestionKind =
  | "listening_type"
  | "words_pick"
  | "words_type"
  | "reading_mcq"
  | "grammar_mcq"
  | "grammar_order"
  | "grammar_fill"
  | "writing_text"
  | "speaking_mic";

export type ExamAnswerInput = number | ExamAnswerRecord;

export interface ExamQuestionItem {
  id: string;
  skill: ExamSkillKey;
  skillLabel: string;
  questionKind: ExamQuestionKind;
  prompt: string;
  correctAnswer: string;
  options: string[];
  correctIndex: number;
  audioText?: string | undefined;
  passageText?: string | undefined;
  orderedTokens?: string[] | undefined;
  blankedSentence?: string | undefined;
  targetWords?: string[] | undefined;
  ruleId?: number | undefined;
  targetWord?: string | undefined;
  storySentence?: string | undefined;
  hint?: string | undefined;
}

export interface LocalWritingCheck {
  passed: boolean;
  score: 0 | 100;
  hasMinWords: boolean;
  startsCapital: boolean;
  endsPunctuation: boolean;
  usesTargetWord: boolean;
  issues: string[];
  usedTargets: string[];
}

export interface ExamQuestionGrade {
  questionId: string;
  skill: ExamSkillKey;
  status: "correct" | "wrong" | "skipped";
  isCorrect: boolean;
  isSkipped: boolean;
  score: 0 | 100 | null;
  userAnswer: string;
  correctAnswer: string;
  writingCheck?: LocalWritingCheck | undefined;
}

export interface ExamGradeResult {
  overallPct: number;
  bySkill: SkillAccuracy;
  speakingSkipped: boolean;
  skippedCount: number;
  questionResults: ExamQuestionGrade[];
}

const SKILL_LABELS: Record<ExamSkillKey, string> = {
  listening: "Listening",
  words: "Words",
  reading: "Reading",
  grammar: "Grammar",
  writing: "Writing",
  speaking: "Speaking",
};

const GRAMMAR_FILL_CANDIDATES = new Set([
  "is",
  "are",
  "am",
  "was",
  "were",
  "in",
  "on",
  "at",
  "a",
  "an",
  "the",
  "will",
  "do",
  "does",
  "did",
  "reads",
  "read",
  "lives",
  "live",
  "goes",
  "go",
  "she",
  "he",
  "they",
  "we",
]);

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

function cleanTokens(sentence: string): string[] {
  return sentence
    .trim()
    .replace(/[.!?]+$/, "")
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeSentence(text: string): string {
  return text
    .trim()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function normalizeTokenWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z']/g, "");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Plain-code local check for Exam Writing items (AI tutor off).
 * Checks minimum length, capitalization, end punctuation, pronoun "I", and target words.
 */
export function evaluateExamWritingLocal(
  textRaw: string,
  targetWords: readonly string[] = [],
): LocalWritingCheck {
  const trimmed = textRaw.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const hasMinWords = words.length >= 4;
  const startsCapital = /^[A-Z]/.test(trimmed);
  const endsPunctuation = /[.!?]$/.test(trimmed);
  const hasLowercasePronounI = /\bi\b/.test(trimmed);

  const usedTargets = targetWords.filter((w) =>
    new RegExp(`\\b${escapeRegExp(w)}\\b`, "i").test(trimmed),
  );
  const usesTargetWord = targetWords.length === 0 || usedTargets.length > 0;

  const issues: string[] = [];
  if (!hasMinWords) issues.push("Write at least 4 words to make a full sentence.");
  if (!startsCapital) issues.push("Start with a capital letter.");
  if (!endsPunctuation)
    issues.push("End with a period (.), question mark (?), or exclamation mark (!).");
  if (hasLowercasePronounI) issues.push('Capitalize the word "I".');
  if (!usesTargetWord && targetWords.length > 0) {
    issues.push(`Use at least one target word (${targetWords.slice(0, 3).join(", ")}).`);
  }

  const passed = issues.length === 0;
  return {
    passed,
    score: passed ? 100 : 0,
    hasMinWords,
    startsCapital,
    endsPunctuation,
    usesTargetWord,
    issues,
    usedTargets,
  };
}

/**
 * Generates a 20-item final exam spanning all 6 skill areas in plain code.
 * - Listening (4): inline dictation typing (`listening_type`)
 * - Words (4): 2 pick (`words_pick`) + 2 type (`words_type`)
 * - Reading (4): silent passage comprehension (`reading_mcq`, no audio)
 * - Grammar (4): 2 MCQ (`grammar_mcq`) + 1 word order (`grammar_order`) + 1 fill blank (`grammar_fill`)
 * - Writing (2): typed sentence checked locally (`writing_text`, no AI)
 * - Speaking (2): live mic check (`speaking_mic`, skipped gracefully if mic unavailable)
 */
export function buildStageFinalExam(input: {
  story: StoryPart;
  pickedWords: readonly string[];
  words350: readonly Word350Entry[];
  grammarRule: GrammarRule;
}): ExamQuestionItem[] {
  const items: ExamQuestionItem[] = [];
  const sentences = input.story.sentences;
  const wordPool = Array.from(
    new Set([
      ...input.pickedWords,
      ...sentences.flatMap((s) => s.newWords),
      ...input.words350.slice(0, 12).map((w) => w.word),
    ]),
  ).filter((w) => w.length >= 3);

  // 1. Listening (4 items — type what you hear with InlineTextTypist)
  for (let i = 0; i < 4; i++) {
    const s = sentences[i % sentences.length]!;
    const otherA = sentences[(i + 2) % sentences.length]?.text ?? "It rained all afternoon.";
    const otherB = sentences[(i + 4) % sentences.length]?.text ?? "He forgot his red bicycle.";
    const otherC = "We waited at the train station until sunset.";
    const correctIndex = i % 4;
    const options = [otherA, otherB, otherC];
    options.splice(correctIndex, 0, s.text);

    items.push({
      id: `exam-listen-${i}`,
      skill: "listening",
      skillLabel: SKILL_LABELS.listening,
      questionKind: "listening_type",
      prompt: "Listen and type what you hear:",
      audioText: s.text,
      correctAnswer: s.text,
      options,
      correctIndex,
      storySentence: s.text,
    });
  }

  // 2. Words (4 items — 2 pick + 2 type)
  for (let i = 0; i < 4; i++) {
    const targetWord = wordPool[i % Math.max(1, wordPool.length)] ?? "story";
    const ctxSentence =
      sentences.find((s) => new RegExp(`\\b${escapeRegExp(targetWord)}\\b`, "i").test(s.text))
        ?.text ?? sentences[i % sentences.length]!.text;
    const hasWordInSentence = new RegExp(`\\b${escapeRegExp(targetWord)}\\b`, "i").test(
      ctxSentence,
    );
    const blanked = hasWordInSentence
      ? ctxSentence.replace(new RegExp(`\\b${escapeRegExp(targetWord)}\\b`, "i"), "____")
      : `${ctxSentence} (____)`;

    const distractors = wordPool
      .filter((w) => w.toLowerCase() !== targetWord.toLowerCase())
      .slice(0, 3);
    while (distractors.length < 3) {
      distractors.push(["window", "paper", "music"][distractors.length] ?? "table");
    }
    const correctIndex = (i + 1) % 4;
    const options = [...distractors];
    options.splice(correctIndex, 0, targetWord);

    const isTypeItem = i === 1 || i === 3;
    items.push({
      id: `exam-words-${i}`,
      skill: "words",
      skillLabel: SKILL_LABELS.words,
      questionKind: isTypeItem ? "words_type" : "words_pick",
      prompt: isTypeItem
        ? `Type the missing word: "${blanked}"`
        : hasWordInSentence
          ? `Choose the missing word: "${blanked}"`
          : `Which word appeared in this part of "${input.story.title}"?`,
      correctAnswer: targetWord,
      blankedSentence: blanked,
      hint: `Starts with "${targetWord[0]?.toUpperCase() ?? ""}" (${targetWord.length} letters)`,
      options,
      correctIndex,
      targetWord,
      storySentence: ctxSentence,
    });
  }

  // 3. Reading (4 items — silent comprehension from passage excerpt, no audio)
  for (let i = 0; i < 4; i++) {
    const baseIdx = (i + 2) % sentences.length;
    const s = sentences[(i + 3) % sentences.length]!;
    const excerptParts = [
      sentences[baseIdx]?.text,
      sentences[(baseIdx + 1) % sentences.length]?.text,
      s.text,
    ].filter((t, idx, arr): t is string => Boolean(t) && arr.indexOf(t) === idx);
    const passageText = excerptParts.join(" ");

    const correctIndex = (i + 2) % 4;
    const d1 = "Everyone left the building before morning.";
    const d2 = "Nobody brought a notebook or a pen.";
    const d3 = "The class went to a museum far away.";
    const options = [d1, d2, d3];
    options.splice(correctIndex, 0, s.text);

    items.push({
      id: `exam-reading-${i}`,
      skill: "reading",
      skillLabel: SKILL_LABELS.reading,
      questionKind: "reading_mcq",
      prompt: `Read silently: according to "${input.story.title}", which statement is true?`,
      passageText,
      correctAnswer: s.text,
      options,
      correctIndex,
      storySentence: s.text,
    });
  }

  // 4. Grammar (4 items — 2 MCQ, 1 word_order, 1 fill_blank)
  for (let i = 0; i < 2; i++) {
    const ex =
      input.grammarRule.examples[i % input.grammarRule.examples.length]?.en ??
      "My teacher reads a short story.";
    const words = cleanTokens(ex);
    const wrong1 =
      words.length > 1 ? `${words[0]} ${words[1]}s ${words.slice(2).join(" ")}.` : "He going now.";
    const wrong2 = "They was sit in room.";
    const wrong3 = "Yesterday she will reads tomorrow.";
    const correctIndex = (i + 3) % 4;
    const options = [wrong1 === ex ? "He don't likes reading." : wrong1, wrong2, wrong3];
    options.splice(correctIndex, 0, ex);

    items.push({
      id: `exam-grammar-${i}`,
      skill: "grammar",
      skillLabel: SKILL_LABELS.grammar,
      questionKind: "grammar_mcq",
      prompt: `${input.grammarRule.titleEn}: Choose the grammatically correct sentence.`,
      correctAnswer: ex,
      options,
      correctIndex,
      ruleId: input.grammarRule.id,
      storySentence: ex,
    });
  }

  // Grammar item 2: word_order
  const orderEx =
    input.grammarRule.examples[2 % input.grammarRule.examples.length]?.en ??
    input.grammarRule.examples[0]?.en ??
    "My teacher reads a short story.";
  const orderedTokens = cleanTokens(orderEx);
  const shuffledOrder = deterministicShuffle(orderedTokens, input.grammarRule.id * 97 + 11);
  const orderSentence = orderedTokens.join(" ");
  items.push({
    id: "exam-grammar-2",
    skill: "grammar",
    skillLabel: SKILL_LABELS.grammar,
    questionKind: "grammar_order",
    prompt: `${input.grammarRule.titleEn}: Arrange the words into a correct sentence.`,
    correctAnswer: orderSentence,
    orderedTokens,
    options: shuffledOrder,
    correctIndex: 0,
    ruleId: input.grammarRule.id,
    hint: input.grammarRule.formula,
    storySentence: orderEx,
  });

  // Grammar item 3: fill_blank
  const fillEx =
    input.grammarRule.examples[3 % input.grammarRule.examples.length]?.en ??
    input.grammarRule.examples[0]?.en ??
    "She reads every morning.";
  const fillTokens = cleanTokens(fillEx);
  let fillTargetIdx = fillTokens.findIndex((w) => GRAMMAR_FILL_CANDIDATES.has(w.toLowerCase()));
  if (fillTargetIdx < 0) fillTargetIdx = Math.min(1, Math.max(0, fillTokens.length - 1));
  const fillTargetWord = fillTokens[fillTargetIdx] ?? "is";
  const fillBlanked =
    fillTokens.map((w, idx) => (idx === fillTargetIdx ? "____" : w)).join(" ") + ".";
  const fillDistractors = ["is", "are", "was", "do"].filter(
    (d) => d.toLowerCase() !== fillTargetWord.toLowerCase(),
  );
  const fillOptions = [
    fillTargetWord,
    fillDistractors[0] ?? "not",
    fillDistractors[1] ?? "did",
    fillDistractors[2] ?? "am",
  ];
  items.push({
    id: "exam-grammar-3",
    skill: "grammar",
    skillLabel: SKILL_LABELS.grammar,
    questionKind: "grammar_fill",
    prompt: `${input.grammarRule.titleEn}: Type the missing word to complete "${fillBlanked}"`,
    blankedSentence: fillBlanked,
    correctAnswer: fillTargetWord,
    options: fillOptions,
    correctIndex: 0,
    ruleId: input.grammarRule.id,
    hint: input.grammarRule.formula,
    storySentence: fillEx,
  });

  // 5. Writing (2 items — local plain-code check)
  const wq0 =
    input.story.writingQuestions[0] ?? `Write a complete sentence about "${input.story.title}".`;
  const wTargets0 = wordPool.slice(0, 3);
  const wModel0 = sentences[1]?.text ?? sentences[0]!.text;
  items.push({
    id: "exam-writing-0",
    skill: "writing",
    skillLabel: SKILL_LABELS.writing,
    questionKind: "writing_text",
    prompt: `Write 1–2 clear sentences to answer: "${wq0}"`,
    correctAnswer: wModel0,
    targetWords: wTargets0,
    hint:
      wTargets0.length > 0
        ? `Try using: ${wTargets0.join(", ")}`
        : "Start with a capital letter and end with a period.",
    options: [
      wModel0,
      "yes town small live.",
      "because morning school not.",
      "story teacher maybe.",
    ],
    correctIndex: 0,
    storySentence: wModel0,
  });

  const wTargets1 = wordPool.slice(1, 4);
  const wModel1 = sentences.at(-1)?.text ?? "I feel ready to learn every single day.";
  items.push({
    id: "exam-writing-1",
    skill: "writing",
    skillLabel: SKILL_LABELS.writing,
    questionKind: "writing_text",
    prompt:
      wTargets1.length > 0
        ? `Write a closing sentence using one of these words (${wTargets1.join(", ")}):`
        : "Write a clear closing sentence about what you learned in this stage:",
    correctAnswer: wModel1,
    targetWords: wTargets1,
    hint: "Use at least 4 words, start with a capital letter, and end punctuation.",
    options: ["feel ready learn.", wModel1, "ready to learning day every", "i feeling ready"],
    correctIndex: 1,
    storySentence: wModel1,
  });

  // 6. Speaking (2 items — live mic when supported, skipped if unavailable)
  const spSentence0 = sentences[0]?.text ?? "Sam lives in a small town.";
  const spTargets0 = cleanTokens(spSentence0)
    .map(normalizeTokenWord)
    .filter((w) => w.length >= 3)
    .slice(0, 4);
  items.push({
    id: "exam-speaking-0",
    skill: "speaking",
    skillLabel: SKILL_LABELS.speaking,
    questionKind: "speaking_mic",
    prompt: `Say this sentence aloud: "${spSentence0}"`,
    audioText: spSentence0,
    correctAnswer: spSentence0,
    targetWords: spTargets0,
    options: [
      spSentence0,
      "Window table morning chair.",
      "Yesterday tomorrow blue.",
      "No words please wait.",
    ],
    correctIndex: 0,
    storySentence: spSentence0,
  });

  const spSentence1 =
    sentences[Math.min(3, sentences.length - 1)]?.text ?? "My teacher reads a short story.";
  const spTargets1 = Array.from(
    new Set([
      ...cleanTokens(spSentence1)
        .map(normalizeTokenWord)
        .filter((w) => w.length >= 3),
      ...wordPool.map(normalizeTokenWord).filter((w) => w.length >= 3),
    ]),
  ).slice(0, 5);
  items.push({
    id: "exam-speaking-1",
    skill: "speaking",
    skillLabel: SKILL_LABELS.speaking,
    questionKind: "speaking_mic",
    prompt: `Answer aloud in a full sentence: What happens in "${input.story.title}"?`,
    audioText: spSentence1,
    correctAnswer: spSentence1,
    targetWords: spTargets1,
    options: ["Fast more!", "Stop talking now.", spSentence1, "Repeat word only."],
    correctIndex: 2,
    storySentence: spSentence1,
  });

  return items;
}

function gradeSpeakingAnswer(question: ExamQuestionItem, transcript: string): boolean {
  const clean = transcript.trim();
  if (!clean) return false;
  const spokenTokens = clean.split(/\s+/).map(normalizeTokenWord).filter(Boolean);
  if (spokenTokens.length < 2) return false;

  const targets =
    question.targetWords && question.targetWords.length > 0
      ? question.targetWords
      : cleanTokens(question.correctAnswer)
          .map(normalizeTokenWord)
          .filter((w) => w.length >= 3);

  if (targets.length === 0) return spokenTokens.length >= 3;

  let hits = 0;
  for (const t of targets) {
    if (scoreSpokenWordMatch(t, clean) >= 75) {
      hits += 1;
    }
  }
  return hits >= Math.max(1, Math.ceil(targets.length * 0.5));
}

export function gradeFinalExam(
  questions: readonly ExamQuestionItem[],
  rawAnswers: Record<string, ExamAnswerInput>,
): ExamGradeResult {
  const totals: Record<ExamSkillKey, { right: number; total: number }> = {
    listening: { right: 0, total: 0 },
    words: { right: 0, total: 0 },
    reading: { right: 0, total: 0 },
    grammar: { right: 0, total: 0 },
    writing: { right: 0, total: 0 },
    speaking: { right: 0, total: 0 },
  };

  let allRight = 0;
  let allGraded = 0;
  let skippedCount = 0;
  const questionResults: ExamQuestionGrade[] = [];

  for (const q of questions) {
    const raw = rawAnswers[q.id];

    // Backward-compatible numeric index path (legacy tests & persisted legacy answers)
    if (typeof raw === "number") {
      const isCorrect = raw === q.correctIndex;
      totals[q.skill].total += 1;
      allGraded += 1;
      if (isCorrect) {
        totals[q.skill].right += 1;
        allRight += 1;
      }
      questionResults.push({
        questionId: q.id,
        skill: q.skill,
        status: isCorrect ? "correct" : "wrong",
        isCorrect,
        isSkipped: false,
        score: isCorrect ? 100 : 0,
        userAnswer: q.options[raw] ?? "(not answered)",
        correctAnswer: q.correctAnswer,
      });
      continue;
    }

    // Skipped speaking (mic unavailable) — never counted wrong, excluded from denominator
    if (raw?.kind === "speaking" && raw.skipped) {
      skippedCount += 1;
      questionResults.push({
        questionId: q.id,
        skill: q.skill,
        status: "skipped",
        isCorrect: false,
        isSkipped: true,
        score: null,
        userAnswer: "Skipped (microphone unavailable)",
        correctAnswer: q.correctAnswer,
      });
      continue;
    }

    if (raw === undefined) {
      totals[q.skill].total += 1;
      allGraded += 1;
      questionResults.push({
        questionId: q.id,
        skill: q.skill,
        status: "wrong",
        isCorrect: false,
        isSkipped: false,
        score: 0,
        userAnswer: "(not answered)",
        correctAnswer: q.correctAnswer,
      });
      continue;
    }

    totals[q.skill].total += 1;
    allGraded += 1;

    let isCorrect = false;
    let userAnswer = "(not answered)";
    let writingCheck: LocalWritingCheck | undefined;

    if (raw.kind === "mcq") {
      isCorrect = raw.index === q.correctIndex;
      userAnswer = q.options[raw.index] ?? "(not answered)";
    } else if (raw.kind === "typed") {
      userAnswer = raw.text.trim() || "(not answered)";
      if (q.questionKind === "listening_type") {
        const matchesSentence = normalizeSentence(raw.text) === normalizeSentence(q.correctAnswer);
        isCorrect = raw.complete !== false && matchesSentence;
      } else {
        isCorrect = normalizeSentence(raw.text) === normalizeSentence(q.correctAnswer);
      }
    } else if (raw.kind === "order") {
      const joined = raw.text.trim() || raw.tokens.join(" ").trim();
      userAnswer = joined || "(not answered)";
      isCorrect = normalizeSentence(joined) === normalizeSentence(q.correctAnswer);
    } else if (raw.kind === "writing") {
      userAnswer = raw.text.trim() || "(not answered)";
      writingCheck = evaluateExamWritingLocal(raw.text, q.targetWords ?? []);
      isCorrect = writingCheck.passed;
    } else if (raw.kind === "speaking") {
      userAnswer = raw.transcript.trim() || "(no speech captured)";
      isCorrect = gradeSpeakingAnswer(q, raw.transcript);
    }

    if (isCorrect) {
      totals[q.skill].right += 1;
      allRight += 1;
    }

    questionResults.push({
      questionId: q.id,
      skill: q.skill,
      status: isCorrect ? "correct" : "wrong",
      isCorrect,
      isSkipped: false,
      score: isCorrect ? 100 : 0,
      userAnswer,
      correctAnswer: q.correctAnswer,
      ...(writingCheck ? { writingCheck } : {}),
    });
  }

  const speakingQuestionsCount = questions.filter((q) => q.skill === "speaking").length;
  const speakingSkipped = speakingQuestionsCount > 0 && totals.speaking.total === 0;

  const pct = (b: { right: number; total: number }) =>
    b.total === 0 ? 100 : Math.round((b.right / b.total) * 100);

  return {
    overallPct: allGraded === 0 ? 100 : Math.round((allRight / allGraded) * 100),
    bySkill: {
      listening: pct(totals.listening),
      words: pct(totals.words),
      reading: pct(totals.reading),
      grammar: pct(totals.grammar),
      writing: pct(totals.writing),
      speaking: speakingSkipped ? 0 : pct(totals.speaking),
    },
    speakingSkipped,
    skippedCount,
    questionResults,
  };
}
