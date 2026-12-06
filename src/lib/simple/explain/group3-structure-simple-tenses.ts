import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import {
  cleanSentenceTokens,
  extractPromptSentence,
  findDifferingWord,
  wordBeforeBlank,
} from "@/lib/simple/explain/types";

/* ---------------- Rule 8: Sentence structure ---------------- */
export function explainRule8SentenceStructure(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order" || ctx.itemType === "fix_error") {
    return {
      why: `Your order: "${user}". Right order (Subject + Verb + Object): "${correct}".`,
      tip: "Keep the order: Who (Subject) + Action (Verb) + What (Object) + Place + Time.",
      patternTag: "svo-word-order",
    };
  }

  const diff = findDifferingWord(user, correct);
  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;

  return {
    why: `"${uWord}" breaks the Subject + Verb + Object structure here. Use "${cWord}" so the subject and verb connect cleanly.`,
    tip: "Always build: Subject + Verb + Object (+ Place + Time).",
    patternTag: "svo-slot",
  };
}

/* ---------------- Rule 9: Present simple ---------------- */
function isThirdPersonSingularSubject(subjectLower: string): boolean {
  return /^(he|she|it|sam|teacher|student|boy|girl|friend|class|room|story|my\s+teacher|every\s+student)$/.test(
    subjectLower,
  );
}

export function explainRule9PresentSimple(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your order ("${user}") does not follow Present simple order. Put the subject before the present verb: "${correct}".`,
      tip: "I/You/We/They + base verb · He/She/It + verb-s/-es.",
      patternTag: "present-simple-order",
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
  const firstTwo = cleanSentenceTokens(sentence).slice(0, 2).join(" ").toLowerCase();

  // After do / does / don't / doesn't -> must use base verb
  if (/\b(do|does|don't|doesn't|do not|does not)\b/i.test(sentence)) {
    return {
      why: `After do / does (or don't / doesn't), always use the base verb without -s or -ing. "${uWord}" is wrong here — use "${cWord}".`,
      tip: "Pattern: do / does + base verb (Does she read? She doesn't read).",
      patternTag: "present-simple-do-base",
    };
  }

  // he/she/it needs -s / -es
  if (
    cLower.endsWith("s") &&
    !uLower.endsWith("s") &&
    (isThirdPersonSingularSubject(before) ||
      isThirdPersonSingularSubject(firstTwo) ||
      /\b(he|she|it|my teacher|sam)\b/i.test(sentence))
  ) {
    return {
      why: `The subject is he / she / it (or one person/thing), so Present simple needs -s or -es on the verb. "${uWord}" has no -s — use "${cWord}".`,
      tip: "Present simple + he / she / it / 1 noun → verb + -s / -es.",
      patternTag: "present-simple-3sg-s",
    };
  }

  // I/you/we/they needs base verb (no -s)
  if (!cLower.endsWith("s") && uLower.endsWith("s")) {
    return {
      why: `With I / you / we / they (or plural subjects), Present simple uses the base verb with NO -s. "${uWord}" adds -s by mistake — use "${cWord}".`,
      tip: "I / You / We / They + base verb (no -s).",
      patternTag: "present-simple-base",
    };
  }

  if (uLower.startsWith("to ") || uLower.endsWith("ing")) {
    return {
      why: `"${uWord}" is not a Present simple main verb. Use "${cWord}" for a daily habit or general truth.`,
      tip: "Present simple uses the base verb (or verb-s for he/she/it), not to-verb or -ing.",
      patternTag: "present-simple-form",
    };
  }

  return {
    why: `"${uWord}" does not match Present simple here. Use "${cWord}" for a regular habit or fact.`,
    tip: "I/You/We/They + base verb · He/She/It + verb-s/-es · do/does + base verb.",
    patternTag: "present-simple-general",
  };
}

/* ---------------- Rule 10: Past simple ---------------- */
const IRREGULAR_PAST_TABLE: Record<string, { base: string; past: string }> = {
  went: { base: "go", past: "went" },
  go: { base: "go", past: "went" },
  wrote: { base: "write", past: "wrote" },
  write: { base: "write", past: "wrote" },
  saw: { base: "see", past: "saw" },
  see: { base: "see", past: "saw" },
  came: { base: "come", past: "came" },
  come: { base: "come", past: "came" },
  took: { base: "take", past: "took" },
  take: { base: "take", past: "took" },
  gave: { base: "give", past: "gave" },
  give: { base: "give", past: "gave" },
  made: { base: "make", past: "made" },
  make: { base: "make", past: "made" },
  ate: { base: "eat", past: "ate" },
  eat: { base: "eat", past: "ate" },
  drank: { base: "drink", past: "drank" },
  drink: { base: "drink", past: "drank" },
  sat: { base: "sit", past: "sat" },
  sit: { base: "sit", past: "sat" },
  felt: { base: "feel", past: "felt" },
  feel: { base: "feel", past: "felt" },
  rang: { base: "ring", past: "rang" },
  ring: { base: "ring", past: "rang" },
  began: { base: "begin", past: "began" },
  begin: { base: "begin", past: "began" },
  had: { base: "have", past: "had" },
  have: { base: "have", past: "had" },
  did: { base: "do", past: "did" },
  do: { base: "do", past: "did" },
  said: { base: "say", past: "said" },
  say: { base: "say", past: "said" },
  knew: { base: "know", past: "knew" },
  know: { base: "know", past: "knew" },
  thought: { base: "think", past: "thought" },
  think: { base: "think", past: "thought" },
  found: { base: "find", past: "found" },
  found_: { base: "find", past: "found" },
  was: { base: "be", past: "was" },
  were: { base: "be", past: "were" },
};

export function explainRule10PastSimple(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") mixes up the Past simple sentence. Put the subject before the past verb: "${correct}".`,
      tip: "Pattern: Subject + past verb (-ed or irregular), or Subject + did not + base verb.",
      patternTag: "past-simple-order",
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

  // did + base verb rule
  if (/\bdid\b|\bdidn't\b|\bdid not\b/i.test(sentence)) {
    if (cLower === "did") {
      return {
        why: `"${uWord}" is present or wrong tense, but this is a finished past event. Use "did" + base verb.`,
        tip: "Past questions & negatives use did + base verb (never -ed after did).",
        patternTag: "past-simple-did",
      };
    }
    return {
      why: `After "did" or "didn't", always use the base verb — do not put past -ed on the main verb. Change "${uWord}" to "${cWord}".`,
      tip: "did / didn't + base verb (Did you go? NOT Did you went?).",
      patternTag: "past-simple-did-base",
    };
  }

  // Irregular table lookup
  const irreg =
    IRREGULAR_PAST_TABLE[cLower] ?? IRREGULAR_PAST_TABLE[uLower.replace(/ed$/, "")];
  if (irreg && cLower === irreg.past && irreg.base !== "do") {
    return {
      why: `"${uWord}" is not the right past form of "${irreg.base}". "${irreg.base}" is irregular in the past, so use "${irreg.past}".`,
      tip: `Irregular past: ${irreg.base} → ${irreg.past} (no -ed).`,
      patternTag: `past-irregular-${irreg.base}`,
    };
  }

  if (cLower.endsWith("ed") && !uLower.endsWith("ed")) {
    return {
      why: `This happened in the finished past (like yesterday or earlier), so "${uWord}" is wrong. Add -ed to the regular verb: "${cWord}".`,
      tip: "Regular Past simple = verb + -ed (arrived, talked, walked).",
      patternTag: "past-simple-ed",
    };
  }

  return {
    why: `"${uWord}" does not show a finished past action cleanly. Use "${cWord}" for Past simple.`,
    tip: "Past simple uses verb-ed or an irregular past form, and did + base verb.",
    patternTag: "past-simple-general",
  };
}

/* ---------------- Rule 11: Future simple ---------------- */
export function explainRule11FutureSimple(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") splits up the future verb. Put "will" right before the base verb: "${correct}".`,
      tip: "Pattern: Subject + will + base verb.",
      patternTag: "future-simple-order",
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

  if (cLower === "will") {
    return {
      why: `"${uWord}" talks about the past or present, not tomorrow or the future. Use "will" + base verb for a future plan or promise.`,
      tip: "Future simple = Subject + will + base verb (never did / is for future will).",
      patternTag: "future-simple-will",
    };
  }

  if (/\bwill\b/i.test(sentence) || uLower.startsWith("to ") || uLower.endsWith("ing") || uLower.endsWith("ed")) {
    return {
      why: `After "will", always use the plain base verb (no -s, no -ed, no -ing, and no "to"). Replace "${uWord}" with "${cWord}".`,
      tip: "Always: will + base verb (will practice, NOT will practicing / will practiced).",
      patternTag: "future-simple-base-verb",
    };
  }

  return {
    why: `"${uWord}" does not form Future simple here. Use "will" + base verb ("${cWord}").`,
    tip: "Future simple = will + base verb for decisions, promises, and tomorrow.",
    patternTag: "future-simple-general",
  };
}
