import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import {
  extractPromptSentence,
  findDifferingWord,
  wordBeforeBlank,
} from "@/lib/simple/explain/types";

/* ---------------- Rule 12: Present continuous ---------------- */
export function explainRule12PresentContinuous(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") splits up the continuous verb. Put am/is/are right before verb-ing: "${correct}".`,
      tip: "Pattern: Subject + am / is / are + verb-ing.",
      patternTag: "pres-cont-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;
  const cLower = cWord.toLowerCase();
  const before = wordBeforeBlank(ctx.prompt);

  if (cLower === "am" || cLower === "is" || cLower === "are") {
    const subjHint =
      cLower === "am"
        ? 'Use "am" with I'
        : cLower === "is"
          ? "Use \"is\" with he, she, it, or one person/thing"
          : 'Use "are" with you, we, they, or more than one';
    return {
      why: `"${uWord}" does not agree with the subject${before ? ` "${before}"` : ""}. ${subjHint}, followed by verb-ing.`,
      tip: "I am + -ing · He/She/It is + -ing · You/We/They are + -ing.",
      patternTag: `pres-cont-${cLower}`,
    };
  }

  if (cLower.endsWith("ing") && !uWord.toLowerCase().endsWith("ing")) {
    return {
      why: `After am / is / are for an action happening right now, the verb must end in -ing. "${uWord}" misses -ing — use "${cWord}".`,
      tip: "am / is / are + verb-ing (happening now).",
      patternTag: "pres-cont-ing",
    };
  }

  return {
    why: `"${uWord}" does not match Present continuous (happening now). Use "${cWord}" to complete am/is/are + verb-ing.`,
    tip: "Present continuous = am / is / are + verb-ing.",
    patternTag: "pres-cont-general",
  };
}

/* ---------------- Rule 13: Past continuous ---------------- */
export function explainRule13PastContinuous(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") breaks the Past continuous form. Keep "was/were + verb-ing" right after the subject: "${correct}".`,
      tip: "Pattern: Subject + was/were + verb-ing.",
      patternTag: "past-cont-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;
  const uLower = uWord.toLowerCase();
  const cLower = cWord.toLowerCase();
  const before = wordBeforeBlank(ctx.prompt);

  if (cLower === "was") {
    return {
      why: `"${uWord}" is wrong with "${before || "this singular subject"}". Use "was" for I, he, she, it, or one person/thing in the past.`,
      tip: "was + verb-ing → I / he / she / it · were + verb-ing → you / we / they.",
      patternTag: "past-cont-was",
    };
  }

  if (cLower === "were") {
    return {
      why: `"${uWord}" does not fit "${before || "you / we / they"}". Use "were" for you, we, they, or plural subjects.`,
      tip: "was → I / he / she / it · were → you / we / they.",
      patternTag: "past-cont-were",
    };
  }

  if (/\b(was|were)\b/i.test(sentence) && cLower.endsWith("ing") && !uLower.endsWith("ing")) {
    return {
      why: `After "was" or "were" for an ongoing past action, add -ing to the verb. Change "${uWord}" to "${cWord}".`,
      tip: "was / were + verb-ing.",
      patternTag: "past-cont-ing",
    };
  }

  return {
    why: `"${uWord}" is wrong for Past continuous. Use "${cWord}" (was for I/he/she/it, were for you/we/they + verb-ing).`,
    tip: "was (I/he/she/it) / were (you/we/they) + verb-ing.",
    patternTag: "past-cont-general",
  };
}

/* ---------------- Rule 14: Future continuous ---------------- */
export function explainRule14FutureContinuous(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") splits "will be + verb-ing". Keep them together after the subject: "${correct}".`,
      tip: "Pattern: Subject + will be + verb-ing.",
      patternTag: "future-cont-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;
  const uLower = uWord.toLowerCase();
  const cLower = cWord.toLowerCase();

  if (cLower === "will" || cLower === "be") {
    return {
      why: `Future continuous needs both "will" and "be" before verb-ing. "${uWord}" leaves out part of "will be" — use "${cWord}".`,
      tip: "Future continuous always has 3 parts: will + be + verb-ing.",
      patternTag: "future-cont-will-be",
    };
  }

  if (/\bwill\s+be\b/i.test(sentence) && cLower.endsWith("ing") && !uLower.endsWith("ing")) {
    return {
      why: `After "will be", the action in progress needs -ing. "${uWord}" has no -ing — use "${cWord}".`,
      tip: "will be + verb-ing (an action in progress at a future time).",
      patternTag: "future-cont-ing",
    };
  }

  return {
    why: `"${uWord}" does not match Future continuous here. Use "${cWord}" to complete "will be + verb-ing".`,
    tip: "Pattern: Subject + will be + verb-ing.",
    patternTag: "future-cont-general",
  };
}

/* ---------------- Rule 15: Helping verbs (be, do, have) ---------------- */
export function explainRule15HelpingVerbs(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your order ("${user}") puts the helping verb in the wrong place. Put be / do / have before the main verb (or before the subject in questions): "${correct}".`,
      tip: "do/does/did + base verb · am/is/are + -ing · have/has + past participle.",
      patternTag: "helping-verb-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;
  const uLower = uWord.toLowerCase();
  const cLower = cWord.toLowerCase();

  if (cLower === "do" || cLower === "does" || cLower === "did") {
    return {
      why: `Questions and negatives with a base action verb need helping verb "do / does / did", not "${uWord}". Use "${cWord}" here to match the subject and time.`,
      tip: "do (I/you/we/they) · does (he/she/it) · did (past) + base verb.",
      patternTag: `helping-${cLower}`,
    };
  }

  if (cLower === "have" || cLower === "has") {
    const subjRule =
      cLower === "has" ? '"has" goes with he / she / it' : '"have" goes with I / you / we / they';
    return {
      why: `"${uWord}" does not fit a completed action with a past participle here. ${subjRule}, so use "${cWord}".`,
      tip: "have (I/you/we/they) / has (he/she/it) + past participle (e.g. has learned).",
      patternTag: `helping-${cLower}`,
    };
  }

  if (cLower === "am" || cLower === "is" || cLower === "are" || cLower === "was" || cLower === "were") {
    return {
      why: `Here you need a form of "be" to match the subject and verb/adjective, not "${uWord}". Use "${cWord}".`,
      tip: "Use be (am/is/are/was/were) with -ing verbs or adjectives, never do/have.",
      patternTag: "helping-be",
    };
  }

  if (/\b(do|does|did)\b/i.test(sentence) && uLower !== cLower) {
    return {
      why: `With helping verb do / does / did, the main verb must stay in its base form. Change "${uWord}" to "${cWord}".`,
      tip: "do / does / did + base verb · be + -ing · have / has + past participle.",
      patternTag: "helping-main-verb",
    };
  }

  return {
    why: `"${uWord}" is the wrong helping verb or verb form here. Use "${cWord}" to match the helper rule (be, do, or have).`,
    tip: "do/does/did + base · be + -ing · have/has + past participle.",
    patternTag: "helping-general",
  };
}
