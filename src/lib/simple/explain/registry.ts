import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import { logPerfEvent } from "@/lib/simple/perf-logger";
import {
  logMissingExplanationInDev,
  MISSING_EXPLANATION_TEXT,
} from "@/lib/simple/practice-feedback";
import { evaluateExamWritingLocal, type ExamQuestionItem } from "@/lib/simple/exam-builder";
import type { GrammarRule } from "@/lib/simple/schemas";
import {
  explainRule1PartsOfSpeech,
  explainRule2SubjectPronouns,
  explainRule4SingularPlural,
  explainRule5Articles,
} from "@/lib/simple/explain/group1-words-nouns";
import {
  explainRule3Prepositions,
  explainRule6Adjectives,
  explainRule7Adverbs,
} from "@/lib/simple/explain/group2-prepositions-modifiers";
import {
  explainRule8SentenceStructure,
  explainRule9PresentSimple,
  explainRule10PastSimple,
  explainRule11FutureSimple,
} from "@/lib/simple/explain/group3-structure-simple-tenses";
import {
  explainRule12PresentContinuous,
  explainRule13PastContinuous,
  explainRule14FutureContinuous,
  explainRule15HelpingVerbs,
} from "@/lib/simple/explain/group4-continuous-helping";
import {
  explainRule16QuestionWords,
  explainRule17MakingQuestions,
} from "@/lib/simple/explain/group5-questions";
import { explainScrambleWrong } from "@/lib/simple/explain/scramble";
import { explainWordQuizChoice } from "@/lib/simple/explain/word-quiz";
import type {
  ExplainContext,
  ExplanationResult,
  RuleExplainerFn,
} from "@/lib/simple/explain/types";

export const CHECK_THE_RULE_FALLBACK_TEXT = "Check the rule";

export const SUPPORTED_GRAMMAR_ITEM_TYPES = new Set([
  "fill_gap",
  "fix_error",
  "word_order",
  "scramble",
  "grammar",
]);

export const RULE_EXPLAINER_REGISTRY: Record<number, RuleExplainerFn> = {
  1: explainRule1PartsOfSpeech,
  2: explainRule2SubjectPronouns,
  3: explainRule3Prepositions,
  4: explainRule4SingularPlural,
  5: explainRule5Articles,
  6: explainRule6Adjectives,
  7: explainRule7Adverbs,
  8: explainRule8SentenceStructure,
  9: explainRule9PresentSimple,
  10: explainRule10PastSimple,
  11: explainRule11FutureSimple,
  12: explainRule12PresentContinuous,
  13: explainRule13PastContinuous,
  14: explainRule14FutureContinuous,
  15: explainRule15HelpingVerbs,
  16: explainRule16QuestionWords,
  17: explainRule17MakingQuestions,
};

const loggedNoMatchKeys = new Set<string>();

export function clearExplainerDevWarningsForTest(): void {
  loggedNoMatchKeys.clear();
}

function logExplainerFallbackWarning(ruleId: number | null, itemType: string): void {
  const key = `${String(ruleId)}:${itemType}`;
  logPerfEvent("explain:noMatch", `ruleId=${String(ruleId)} itemType=${itemType}`);
  if (import.meta.env.DEV && !loggedNoMatchKeys.has(key)) {
    loggedNoMatchKeys.add(key);
    console.warn("[explain] No explainer matched; showing 'Check the rule' fallback:", {
      ruleId,
      itemType,
    });
  }
}

function attachVerifiedOrDraftSentenceArabic(
  result: ExplanationResult,
  correctAnswer: string,
): ExplanationResult {
  if (result.arWhy) return result;
  const clean = correctAnswer.trim();
  const draftSentenceAr = AR_DRAFT.sentences[clean] ?? AR_DRAFT.sentences[`${clean}.`] ?? null;
  if (draftSentenceAr) {
    return {
      ...result,
      arWhy: draftSentenceAr,
      arWhySource: "draft",
    };
  }
  const lower = clean.toLowerCase();
  const draftWordAr = AR_DRAFT.words[lower] ?? null;
  if (draftWordAr) {
    return {
      ...result,
      arWhy: `${clean} = ${draftWordAr}`,
      arWhySource: "draft",
    };
  }
  return result;
}

/**
 * Central PART 3A wrong-answer explainer registry.
 * - Authored distractors use their own validated `whyWrong`.
 * - Scramble & Word Quiz route to their specialized explainers.
 * - Rules 1..17 dispatch through RULE_EXPLAINER_REGISTRY.
 * - Unmatched ruleId + itemType NEVER dump generic `rule.usage`: returns "Check the rule" + DEV warning.
 */
export function explainWrongAnswer(ctx: ExplainContext): ExplanationResult {
  // 1. Authored distractor-specific whyWrong always wins when supplied
  const authoredReason = ctx.context?.distractorReasons?.[ctx.userAnswer]?.trim();
  if (authoredReason) {
    return attachVerifiedOrDraftSentenceArabic(
      {
        why: authoredReason,
        tip: ctx.context?.ruleTitle
          ? `Pattern: ${ctx.context.ruleTitle}.`
          : "Compare your option with the correct form above.",
        patternTag: ctx.ruleId ? `authored-rule-${ctx.ruleId}` : "authored-item",
      },
      ctx.correctAnswer,
    );
  }

  // 2. Specialized item types
  if (ctx.itemType === "scramble") {
    return explainScrambleWrong(ctx);
  }

  if (ctx.itemType === "word_quiz") {
    return explainWordQuizChoice(ctx);
  }

  // 3. Grammar rule explainers (Rules 1..17)
  if (
    ctx.ruleId !== null &&
    SUPPORTED_GRAMMAR_ITEM_TYPES.has(ctx.itemType) &&
    RULE_EXPLAINER_REGISTRY[ctx.ruleId]
  ) {
    const fn = RULE_EXPLAINER_REGISTRY[ctx.ruleId]!;
    const out = fn(ctx);
    if (out) {
      return attachVerifiedOrDraftSentenceArabic(out, ctx.correctAnswer);
    }
  }

  // 4. Fallback: NEVER show generic rule summary; show "Check the rule" + DEV warning
  logExplainerFallbackWarning(ctx.ruleId, ctx.itemType);
  return {
    why: CHECK_THE_RULE_FALLBACK_TEXT,
    tip: "Open Review the rule to check this pattern.",
    patternTag: "check-the-rule",
    arWhy: null,
    isFallback: true,
  };
}

export interface ExamQuestionExplanation extends ExplanationResult {
  whyWrong: string;
  whyRight: string;
}

function withExamWhy(
  base: ExplanationResult,
  whyWrong: string,
  whyRight: string,
  correctAnswer: string,
): ExamQuestionExplanation {
  const withAr = attachVerifiedOrDraftSentenceArabic(base, correctAnswer);
  return {
    ...withAr,
    whyWrong,
    whyRight,
  };
}

/**
 * Plain-English explainer for any Final Exam Result question (right, wrong, or skipped).
 * Never invents missing explanations: returns "No explanation yet" and logs in DEV when missing.
 */
export function explainExamQuestion(input: {
  question: ExamQuestionItem;
  userAnswer: string;
  status: "correct" | "wrong" | "skipped";
  grammarRule: GrammarRule;
  words350?: ExplainContext["context"] extends infer C
    ? C extends { words350?: infer W }
      ? W
      : undefined
    : never;
  oxford?: ExplainContext["context"] extends infer C
    ? C extends { oxford?: infer O }
      ? O
      : undefined
    : never;
}): ExamQuestionExplanation {
  const { question, userAnswer, status, grammarRule } = input;
  const correctAnswer = (
    question.correctAnswer ||
    question.options[question.correctIndex] ||
    ""
  ).trim();

  const missingResult = (field: "whyRight" | "whyWrong"): ExamQuestionExplanation => {
    logMissingExplanationInDev({
      source: `exam-${question.skill}`,
      itemId: question.id,
      field,
      prompt: question.prompt,
    });
    return {
      why: MISSING_EXPLANATION_TEXT,
      whyWrong: MISSING_EXPLANATION_TEXT,
      whyRight: MISSING_EXPLANATION_TEXT,
      tip: "Open Review the rule to study this item.",
      patternTag: "missing-explanation",
      arWhy: null,
      isFallback: true,
    };
  };

  if (status === "skipped") {
    const whyRight = correctAnswer
      ? `Example clear spoken answer: "${correctAnswer}".`
      : MISSING_EXPLANATION_TEXT;
    return withExamWhy(
      {
        why: "Microphone was unavailable, so Speaking was skipped and not counted wrong.",
        tip: "Check microphone permission in browser settings when you want to practice Speaking.",
        patternTag: "exam-speaking-skipped",
      },
      "Skipped because microphone input was unavailable.",
      whyRight,
      correctAnswer,
    );
  }

  if (question.skill === "grammar") {
    const itemType =
      question.questionKind === "grammar_order"
        ? "word_order"
        : question.questionKind === "grammar_fill"
          ? "fill_gap"
          : "fix_error";
    const ruleRight = grammarRule.formula
      ? `Follows Rule ${grammarRule.id} (${grammarRule.titleEn}): ${grammarRule.formula}.`
      : correctAnswer
        ? `Matches the Rule ${grammarRule.id} sentence "${correctAnswer}".`
        : MISSING_EXPLANATION_TEXT;

    if (status === "correct") {
      if (!grammarRule.formula && !correctAnswer) return missingResult("whyRight");
      return withExamWhy(
        {
          why: ruleRight,
          tip: grammarRule.formula
            ? `Pattern: ${grammarRule.formula}`
            : `Review Rule ${grammarRule.id}.`,
          patternTag: `exam-grammar-rule-${grammarRule.id}`,
        },
        "",
        ruleRight,
        correctAnswer,
      );
    }

    const res = explainWrongAnswer({
      ruleId: question.ruleId ?? grammarRule.id,
      prompt: question.prompt,
      userAnswer,
      correctAnswer,
      itemType,
      context: {
        ruleTitle: grammarRule.titleEn,
        formula: grammarRule.formula,
        ...(question.storySentence ? { sentence: question.storySentence } : {}),
      },
    });

    if (res.isFallback) {
      return missingResult("whyWrong");
    }

    return {
      ...res,
      whyWrong: res.why,
      whyRight: ruleRight,
      why: `${res.why} ${ruleRight}`.trim(),
    };
  }

  if (question.skill === "words") {
    const w350Match = input.words350?.find(
      (w) => w.word.toLowerCase() === correctAnswer.toLowerCase(),
    );
    const hasStoryCtx = Boolean(question.storySentence || w350Match);
    if (!correctAnswer) return missingResult(status === "wrong" ? "whyWrong" : "whyRight");

    if (status === "correct") {
      const rightWhy = hasStoryCtx
        ? `"${correctAnswer}"${w350Match?.pos ? ` (${w350Match.pos})` : ""} completes the sentence meaning accurately in "${question.storySentence ?? w350Match?.exampleEn ?? correctAnswer}".`
        : MISSING_EXPLANATION_TEXT;
      if (rightWhy === MISSING_EXPLANATION_TEXT) return missingResult("whyRight");
      return withExamWhy(
        {
          why: rightWhy,
          tip: `Keep using "${correctAnswer}" in short sentences.`,
          patternTag: "exam-words-correct",
        },
        "",
        rightWhy,
        correctAnswer,
      );
    }

    if (userAnswer === "(not answered)") {
      if (!hasStoryCtx) return missingResult("whyWrong");
      const whyWrong = `You left this word question blank.`;
      const whyRight = `"${correctAnswer}" completes the meaning in "${question.storySentence ?? correctAnswer}".`;
      return withExamWhy(
        {
          why: `${whyWrong} ${whyRight}`,
          tip: `Remember "${correctAnswer}" in this stage sentence.`,
          patternTag: "exam-words-blank",
        },
        whyWrong,
        whyRight,
        correctAnswer,
      );
    }

    const res = explainWrongAnswer({
      ruleId: null,
      prompt: question.prompt,
      userAnswer,
      correctAnswer,
      itemType: "word_quiz",
      context: {
        sentence: question.storySentence ?? question.prompt,
        ...(input.words350 ? { words350: input.words350 } : {}),
        ...(input.oxford ? { oxford: input.oxford } : {}),
      },
    });

    if (res.isFallback) return missingResult("whyWrong");
    const whyRight = question.storySentence
      ? `"${correctAnswer}" matches the meaning in "${question.storySentence}".`
      : res.tip;
    return {
      ...res,
      whyWrong: res.why,
      whyRight,
    };
  }

  if (question.skill === "listening") {
    if (!question.audioText && !correctAnswer) {
      return missingResult(status === "wrong" ? "whyWrong" : "whyRight");
    }
    const whyRight = `The spoken audio says every word in "${correctAnswer}".`;
    if (status === "correct") {
      return withExamWhy(
        {
          why: whyRight,
          tip: "Listen for word endings and small helper words (a, the, in, is).",
          patternTag: "exam-listening-match",
        },
        "",
        whyRight,
        correctAnswer,
      );
    }
    const whyWrong =
      userAnswer === "(not answered)"
        ? "You did not finish typing what the audio said."
        : `You typed "${userAnswer}", which differs from the spoken words in the audio.`;
    return withExamWhy(
      {
        why: `${whyWrong} ${whyRight}`,
        tip: "Replay the audio and listen for key nouns, verbs, and small helper words.",
        patternTag: "exam-listening-match",
      },
      whyWrong,
      whyRight,
      correctAnswer,
    );
  }

  if (question.skill === "reading") {
    if (!question.storySentence && !question.passageText) {
      return missingResult(status === "wrong" ? "whyWrong" : "whyRight");
    }
    const whyRight = `The reading passage directly states: "${correctAnswer}".`;
    if (status === "correct") {
      return withExamWhy(
        {
          why: whyRight,
          tip: "Match exact facts from the passage before selecting an option.",
          patternTag: "exam-reading-detail",
        },
        "",
        whyRight,
        correctAnswer,
      );
    }
    const whyWrong =
      userAnswer === "(not answered)"
        ? "You left this reading question unanswered."
        : `"${userAnswer}" is not stated in the story passage.`;
    return withExamWhy(
      {
        why: `${whyWrong} ${whyRight}`,
        tip: "Check who did the action and the exact details in the passage.",
        patternTag: "exam-reading-detail",
      },
      whyWrong,
      whyRight,
      correctAnswer,
    );
  }

  if (question.skill === "writing") {
    if (!correctAnswer) return missingResult(status === "wrong" ? "whyWrong" : "whyRight");
    const check = evaluateExamWritingLocal(
      userAnswer === "(not answered)" ? "" : userAnswer,
      question.targetWords ?? [],
    );
    const whyRight = `A clean sentence starts with a capital letter, uses a target word, and ends with punctuation (example: "${correctAnswer}").`;
    if (status === "correct") {
      return withExamWhy(
        {
          why: "Your sentence meets all local writing checks (length, capitalization, punctuation, and target vocabulary).",
          tip: "Clear Subject + Verb + Object makes writing easy to read.",
          patternTag: "exam-writing-sentence",
        },
        "",
        whyRight,
        correctAnswer,
      );
    }
    const whyWrong =
      userAnswer === "(not answered)"
        ? "You did not submit a written answer."
        : check.issues.join(" ");
    return withExamWhy(
      {
        why: `${whyWrong} ${whyRight}`,
        tip: "Start with a capital letter, write at least 4 words, include a target word, and end with punctuation.",
        patternTag: "exam-writing-sentence",
      },
      whyWrong,
      whyRight,
      correctAnswer,
    );
  }

  if (question.skill === "speaking") {
    if (!correctAnswer) return missingResult(status === "wrong" ? "whyWrong" : "whyRight");
    const whyRight = `Saying the full target sentence clearly covers key words like "${(question.targetWords ?? []).slice(0, 3).join(", ") || correctAnswer}".`;
    if (status === "correct") {
      return withExamWhy(
        {
          why: "Your spoken response included the key target words clearly.",
          tip: "Keep speaking in full, natural sentences at a steady pace.",
          patternTag: "exam-speaking-response",
        },
        "",
        whyRight,
        correctAnswer,
      );
    }
    const whyWrong =
      userAnswer === "(not answered)" || userAnswer === "(no speech captured)"
        ? "No speech was captured for this prompt."
        : `Your transcript ("${userAnswer}") missed key target words from the expected sentence.`;
    return withExamWhy(
      {
        why: `${whyWrong} ${whyRight}`,
        tip: "Listen to the prompt audio once, then speak the whole sentence steadily.",
        patternTag: "exam-speaking-response",
      },
      whyWrong,
      whyRight,
      correctAnswer,
    );
  }

  return missingResult(status === "wrong" ? "whyWrong" : "whyRight");
}

/**
 * Backwards-compatible wrapper for wrong Final Exam questions.
 */
export function explainExamWrongQuestion(input: {
  question: ExamQuestionItem;
  userAnswer: string;
  grammarRule: GrammarRule;
  words350?: ExplainContext["context"] extends infer C
    ? C extends { words350?: infer W }
      ? W
      : undefined
    : never;
  oxford?: ExplainContext["context"] extends infer C
    ? C extends { oxford?: infer O }
      ? O
      : undefined
    : never;
}): ExamQuestionExplanation {
  return explainExamQuestion({
    ...input,
    status: "wrong",
  });
}
