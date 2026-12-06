import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import { extractPromptSentence, findDifferingWord } from "@/lib/simple/explain/types";

/* ---------------- Rule 16: Question words ---------------- */
const QUESTION_WORD_MEANINGS: Record<string, { asksFor: string; tag: string }> = {
  who: { asksFor: "a person", tag: "qword-who" },
  what: { asksFor: "a thing, action, or idea", tag: "qword-what" },
  where: { asksFor: "a place", tag: "qword-where" },
  when: { asksFor: "a time", tag: "qword-when" },
  why: { asksFor: "a reason", tag: "qword-why" },
  how: { asksFor: "the way something happens", tag: "qword-how" },
  which: { asksFor: "one choice from a known set", tag: "qword-which" },
  whose: { asksFor: "the owner (who it belongs to)", tag: "qword-whose" },
  "how many": { asksFor: "a countable plural number", tag: "qword-how-many" },
  "how much": { asksFor: "an uncountable amount or price", tag: "qword-how-much" },
};

function detectMultiWordQWord(text: string): string | null {
  const lower = text.toLowerCase().trim();
  if (lower.startsWith("how many") || lower === "how many") return "how many";
  if (lower.startsWith("how much") || lower === "how much") return "how much";
  const first = lower.split(/\s+/)[0] ?? "";
  return QUESTION_WORD_MEANINGS[first] ? first : null;
}

export function explainRule16QuestionWords(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your question word order ("${user}") is mixed up. Put the question word FIRST, then the helping verb, then the subject: "${correct}".`,
      tip: "Pattern: Question word + helping verb + Subject + base verb?",
      patternTag: "qword-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uKey = detectMultiWordQWord(user) ?? (diff?.userWord || user).toLowerCase();
  const cKey = detectMultiWordQWord(correct) ?? (diff?.correctWord || correct).toLowerCase();

  const uInfo = QUESTION_WORD_MEANINGS[uKey];
  const cInfo = QUESTION_WORD_MEANINGS[cKey];

  if (cInfo) {
    const userPart = uInfo
      ? `"${uKey}" asks for ${uInfo.asksFor}`
      : `"${diff?.userWord || user}" does not ask for the missing information here`;
    return {
      why: `${userPart}, not ${cInfo.asksFor}. Use "${cKey}" to ask for ${cInfo.asksFor}.`,
      tip: "who = person · what = thing · where = place · when = time · why = reason · how = way · which = choice · whose = owner · how many/much = number/amount.",
      patternTag: cInfo.tag,
    };
  }

  const sentence = extractPromptSentence(ctx.prompt);
  if (/\b(how many|how much)\b/i.test(sentence)) {
    return {
      why: `"${user}" does not match countable vs uncountable nouns here. Use "how many" for plural countable things and "how much" for uncountable amounts or prices ("${correct}").`,
      tip: "how many + plural countable noun · how much + uncountable noun or price.",
      patternTag: "qword-how-many-much",
    };
  }

  return {
    why: `"${diff?.userWord || user}" does not fit this question. Use "${diff?.correctWord || correct}" to ask for the right kind of answer.`,
    tip: "Pick the question word that matches the answer: person (who), thing (what), place (where), time (when), reason (why), way (how).",
    patternTag: "qword-general",
  };
}

/* ---------------- Rule 17: Making questions ---------------- */
export function explainRule17MakingQuestions(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order" || ctx.itemType === "fix_error") {
    return {
      why: `Your question order ("${user}") looks like a statement or puts the verb in the wrong place. In questions, put the helping verb BEFORE the subject + base verb: "${correct}".`,
      tip: "Pattern: Helping verb (Do/Does/Did or Am/Is/Are) + Subject + base verb?",
      patternTag: "making-questions-order",
    };
  }

  const uLower = user.toLowerCase();
  const cLower = correct.toLowerCase();
  const sentence = extractPromptSentence(ctx.prompt);

  if (cLower === "is" || cLower === "am" || cLower === "are") {
    return {
      why: `"${user}" does not match the subject or verb "be" at the start of this question. Start with "${correct}" before the subject.`,
      tip: 'With "be", swap the order: Am / Is / Are + Subject ... ?',
      patternTag: "making-questions-be",
    };
  }

  if (cLower === "do" || cLower === "does" || cLower === "did") {
    return {
      why: `To make a question with an action verb, start with "${correct}" before the subject, not "${user}".`,
      tip: "Pattern: Do / Does / Did + Subject + base verb?",
      patternTag: `making-questions-${cLower}`,
    };
  }

  if (/\b(do|does|did)\b/i.test(sentence) && (uLower.endsWith("s") || uLower.endsWith("ed"))) {
    return {
      why: `In a question with do / does / did, the helping verb already shows tense and person. Keep the main verb in its base form: "${correct}" (not "${user}").`,
      tip: "Do / Does / Did + Subject + base verb (no -s or -ed on the main verb).",
      patternTag: "making-questions-base-verb",
    };
  }

  return {
    why: `Your answer "${user}" does not form a correct English question. Put the helping verb before the subject and use the base verb: "${correct}".`,
    tip: "Question order: Helping verb + Subject + base verb?",
    patternTag: "making-questions-general",
  };
}
