import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import {
  cleanSentenceTokens,
  extractPromptSentence,
  findDifferingWord,
  wordAfterBlank,
  wordBeforeBlank,
} from "@/lib/simple/explain/types";

const NOUN_WORDS = new Set([
  "teacher",
  "story",
  "room",
  "student",
  "students",
  "book",
  "books",
  "notebook",
  "desk",
  "morning",
  "school",
  "class",
  "classmate",
  "boy",
  "girl",
  "man",
  "woman",
  "child",
  "children",
  "person",
  "people",
  "foot",
  "feet",
  "kite",
  "pen",
  "coffee",
  "water",
  "apple",
  "hour",
  "university",
]);

const VERB_WORDS = new Set([
  "read",
  "reads",
  "listen",
  "listens",
  "write",
  "writes",
  "speak",
  "speaks",
  "feel",
  "feels",
  "is",
  "are",
  "am",
  "was",
  "were",
  "smile",
  "smiles",
  "share",
  "shares",
  "learn",
  "learns",
  "go",
  "goes",
  "live",
  "lives",
  "walk",
  "walks",
  "ask",
  "asks",
]);

const ADJ_WORDS = new Set([
  "short",
  "small",
  "bright",
  "calm",
  "red",
  "new",
  "fresh",
  "friendly",
  "wide",
  "simple",
  "clear",
  "good",
  "happy",
  "quiet",
  "big",
  "first",
]);

const ADV_WORDS = new Set([
  "slowly",
  "clearly",
  "carefully",
  "closely",
  "today",
  "always",
  "well",
  "fast",
  "hard",
  "yesterday",
  "tomorrow",
  "loudly",
]);

function classifyPartOfSpeech(wordRaw: string): string {
  const clean = wordRaw.toLowerCase().trim();
  if (!clean) return "word";
  if (clean.startsWith("to ")) return "infinitive verb (to + base verb)";
  if (ADV_WORDS.has(clean) || (clean.endsWith("ly") && clean.length > 4 && clean !== "friendly")) {
    return "adverb";
  }
  if (ADJ_WORDS.has(clean)) return "adjective";
  if (NOUN_WORDS.has(clean)) return "noun";
  if (VERB_WORDS.has(clean)) return "verb";
  if (clean.endsWith("ing")) return "-ing form";
  if (clean.endsWith("s")) return "verb/plural form";
  return "word";
}

/* ---------------- Rule 1: Parts of speech ---------------- */
export function explainRule1PartsOfSpeech(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") mixes up the parts of speech. English puts the noun subject before the verb and adjectives before nouns: "${correct}".`,
      tip: "Pattern: Subject (noun) + Verb + Adjective + Noun.",
      patternTag: "pos-word-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uWord = diff?.userWord || user;
  const cWord = diff?.correctWord || correct;
  const uPos = classifyPartOfSpeech(uWord);
  const cPos = classifyPartOfSpeech(cWord);

  if (cPos === "verb" && (uPos === "-ing form" || uPos.startsWith("infinitive"))) {
    return {
      why: `"${uWord}" (${uPos}) cannot act as the main verb here without a helping verb. The sentence needs the main verb "${cWord}".`,
      tip: "Every simple sentence needs a main verb right after the subject.",
      patternTag: "pos-main-verb",
    };
  }

  if (uWord.toLowerCase() !== cWord.toLowerCase() && uPos === cPos && cPos === "verb") {
    return {
      why: `Both words are verbs, but "${cWord}" fits this subject while "${uWord}" does not match it. Use "${cWord}" as the main verb here.`,
      tip: "Match the verb form to the subject: singular nouns take -s in present simple.",
      patternTag: "pos-verb-match",
    };
  }

  return {
    why: `You chose "${uWord}" (${uPos}), which does not fit this spot. This sentence needs "${cWord}", which is a ${cPos}.`,
    tip: "Check the job of the missing word: noun = thing/person, verb = action, adjective = describes a noun, adverb = describes an action.",
    patternTag: `pos-${cPos.replace(/\s+/g, "-")}`,
  };
}

/* ---------------- Rule 2: Subject pronouns ---------------- */
const SUBJECT_PRONOUN_ROLES: Record<string, string> = {
  i: '"I" is used when you talk about yourself.',
  you: '"You" is used for the person you are talking to.',
  he: '"He" replaces one man or boy.',
  she: '"She" replaces one woman or girl.',
  it: '"It" replaces one thing, place, or animal.',
  we: '"We" means you plus at least one other person.',
  they: '"They" is used for more than one person, animal, or thing.',
};

const OBJECT_TO_SUBJECT: Record<string, string> = {
  me: "I",
  him: "he",
  her: "she",
  us: "we",
  them: "they",
};

export function explainRule2SubjectPronouns(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `In "${user}", the subject pronoun is in the wrong place. Put the subject pronoun at the start before the verb: "${correct}".`,
      tip: "Pattern: Subject pronoun (I/You/He/She/It/We/They) + Verb.",
      patternTag: "pronoun-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uLower = (diff?.userWord || user).toLowerCase();
  const cLower = (diff?.correctWord || correct).toLowerCase();

  if (OBJECT_TO_SUBJECT[uLower]) {
    return {
      why: `"${diff?.userWord || user}" is an object pronoun used after a verb or preposition, not as the subject. Use the subject pronoun "${diff?.correctWord || correct}" before the verb.`,
      tip: "Before the verb use: I, you, he, she, it, we, they (not me, him, her, us, them).",
      patternTag: "pronoun-subject-vs-object",
    };
  }

  const userDesc = SUBJECT_PRONOUN_ROLES[uLower]
    ? SUBJECT_PRONOUN_ROLES[uLower]!
    : `"${diff?.userWord || user}" does not match who does the action here.`;
  const correctDesc =
    SUBJECT_PRONOUN_ROLES[cLower] ??
    `"${diff?.correctWord || correct}" matches the subject of this sentence.`;

  return {
    why: `${userDesc} ${correctDesc}`,
    tip: "he = 1 man/boy · she = 1 woman/girl · it = 1 thing/animal · they = more than 1.",
    patternTag: `pronoun-${cLower}`,
  };
}

/* ---------------- Rule 4: Singular and plural ---------------- */
const IRREGULAR_PLURALS: Record<string, { singular: string; plural: string }> = {
  men: { singular: "man", plural: "men" },
  man: { singular: "man", plural: "men" },
  women: { singular: "woman", plural: "women" },
  woman: { singular: "woman", plural: "women" },
  children: { singular: "child", plural: "children" },
  child: { singular: "child", plural: "children" },
  feet: { singular: "foot", plural: "feet" },
  foot: { singular: "foot", plural: "feet" },
  people: { singular: "person", plural: "people" },
  person: { singular: "person", plural: "people" },
  teeth: { singular: "tooth", plural: "teeth" },
  tooth: { singular: "tooth", plural: "teeth" },
};

function getPluralSuffixRule(singularOrPlural: string): { ruleText: string; tag: string } {
  const w = singularOrPlural.toLowerCase();
  const irreg = IRREGULAR_PLURALS[w];
  if (irreg) {
    return {
      ruleText: `"${irreg.singular}" is irregular, so its plural is "${irreg.plural}" (not "${irreg.singular}s").`,
      tag: `plural-irregular-${irreg.singular}`,
    };
  }
  if (/(?:s|x|z|ch|sh)es$/.test(w) || /(?:s|x|z|ch|sh)$/.test(w)) {
    return {
      ruleText: `Words ending in s, x, z, ch, or sh add -es to make the plural.`,
      tag: "plural-es",
    };
  }
  if (/[^aeiou]ies$/.test(w) || /[^aeiou]y$/.test(w)) {
    return {
      ruleText: `Words ending in a consonant + y change y to -ies in the plural (like story → stories).`,
      tag: "plural-ies",
    };
  }
  return {
    ruleText: `Regular nouns add -s when there is more than one, and stay without -s for one.`,
    tag: "plural-regular-s",
  };
}

export function explainRule4SingularPlural(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your sentence order ("${user}") puts the number or noun in the wrong spot. Put the number before the plural noun: "${correct}".`,
      tip: "Pattern: number (two, three) + plural noun (-s / -es / -ies / irregular).",
      patternTag: "plural-order",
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

  // Check irregular plural explicitly naming the specific word
  const irregC = IRREGULAR_PLURALS[cLower];
  const irregU = IRREGULAR_PLURALS[uLower.replace(/s$/, "")];
  const irregMatch = irregC ?? irregU;
  if (irregMatch) {
    return {
      why: `"${uWord}" is wrong because "${irregMatch.singular}" has an irregular plural. Use "${cWord}" here.`,
      tip: `Irregular plural to remember: one ${irregMatch.singular} → two ${irregMatch.plural}.`,
      patternTag: `plural-irregular-${irregMatch.singular}`,
    };
  }

  // Check -es / -ies / regular -s
  const sentence = extractPromptSentence(ctx.prompt).toLowerCase();
  const hasPluralCue = /\b(two|three|four|five|many|several|all|these|those|2|3|4|5)\b/.test(
    sentence,
  );
  const hasSingularCue = /\b(one|a|an|this|that|1)\b/.test(sentence);
  const detail = getPluralSuffixRule(cLower.length >= uLower.length ? cLower : uLower);

  if (hasPluralCue) {
    return {
      why: `"${uWord}" does not match a plural count (more than one). ${detail.ruleText} Use "${cWord}".`,
      tip: "Add -s · add -es after s/x/z/ch/sh · consonant + y → -ies.",
      patternTag: detail.tag,
    };
  }

  if (hasSingularCue) {
    return {
      why: `"${uWord}" does not fit a singular count (only one). Use the singular form "${cWord}".`,
      tip: "With one / a / an, keep the noun singular with no -s.",
      patternTag: "plural-singular-one",
    };
  }

  return {
    why: `"${uWord}" has the wrong singular/plural or agreement form here. ${detail.ruleText} Use "${cWord}".`,
    tip: "One = singular (no -s) · More than one = -s / -es / -ies or irregular.",
    patternTag: detail.tag,
  };
}

/* ---------------- Rule 5: a / an / the ---------------- */
function startsWithVowelSound(nextWordRaw: string): { isVowelSound: boolean; note?: string } {
  const w = nextWordRaw.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return { isVowelSound: false };
  if (/^(hour|honest|honor|honour|heir)/.test(w)) {
    return {
      isVowelSound: true,
      note: `"${w}" starts with a silent "h", so you hear a vowel sound first`,
    };
  }
  if (/^(university|uniform|unit|user|useful|european|one)/.test(w)) {
    return {
      isVowelSound: false,
      note: `"${w}" starts with a "y" or "w" consonant sound, not a vowel sound`,
    };
  }
  return { isVowelSound: /^[aeiou]/.test(w) };
}

export function explainRule5Articles(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") separates the article (a/an/the) from its noun. Put a/an/the before the noun (and its adjective): "${correct}".`,
      tip: "Pattern: a/an/the (+ adjective) + noun.",
      patternTag: "article-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uLower = (diff?.userWord || user).toLowerCase();
  const cLower = (diff?.correctWord || correct).toLowerCase();
  const sentenceTokens = cleanSentenceTokens(extractPromptSentence(ctx.prompt));
  const nextWord =
    wordAfterBlank(ctx.prompt) ||
    (() => {
      const idx = sentenceTokens.findIndex((t) => t.toLowerCase() === cLower);
      return idx >= 0 ? (sentenceTokens[idx + 1]?.toLowerCase() ?? "") : "";
    })();
  const soundInfo = startsWithVowelSound(nextWord);

  if (cLower === "an") {
    const reason = soundInfo.note
      ? `${soundInfo.note}.`
      : `"${nextWord || "the next word"}" starts with a vowel sound (a, e, i, o, u).`;
    return {
      why: `"${user}" is wrong here because ${reason} Use "an" before a vowel sound.`,
      tip: "Use a + consonant sound · an + vowel sound (think about the SOUND, like an hour).",
      patternTag: "article-an-vowel-sound",
    };
  }

  if (cLower === "a") {
    const reason = soundInfo.note
      ? `${soundInfo.note}.`
      : `"${nextWord || "the next word"}" starts with a consonant sound.`;
    return {
      why: `"${user}" does not fit here because ${reason} Use "a" before one general thing with a consonant sound.`,
      tip: "Use a + consonant sound (even a university = /y/ sound) · an + vowel sound.",
      patternTag: "article-a-consonant-sound",
    };
  }

  if (cLower === "the") {
    return {
      why: `"${uLower === "a" || uLower === "an" ? `"${user}" means any unspecific one` : `"${user}" is not right`}", but here both speaker and listener know the exact ${nextWord || "thing"} (or there is only one). Use "the".`,
      tip: 'Use "the" for a known, specific, or unique item (the sun, the teacher).',
      patternTag: "article-the-specific",
    };
  }

  const prev = wordBeforeBlank(ctx.prompt);
  return {
    why: `"${user}" is wrong after "${prev || "this start"}". Choose "${correct}" to match the sound and meaning of the noun.`,
    tip: "a = general + consonant sound · an = general + vowel sound · the = specific/unique.",
    patternTag: "article-choice",
  };
}
