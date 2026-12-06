import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import {
  cleanSentenceTokens,
  extractPromptSentence,
  findDifferingWord,
  phraseAfterBlank,
  wordAfterBlank,
} from "@/lib/simple/explain/types";

/* ---------------- Rule 3: Prepositions (time in/on/at, place, general) ---------------- */
function classifyPrepositionTarget(afterText: string): {
  prep: "in" | "on" | "at";
  category: string;
} | null {
  const s = afterText.toLowerCase();
  if (!s) return null;

  // Time: at (clock times, night, noon, midnight)
  if (
    /\b(\d{1,2}(:\d{2})?|o'clock|eight|nine|ten|seven|noon|midnight|night|lunchtime)\b/.test(s)
  ) {
    return { prep: "at", category: 'a clock time or exact point like "at night"' };
  }

  // Time: on (days of week, dates)
  if (
    /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|birthday|may \d+|june \d+|july \d+|\d+(st|nd|rd|th))\b/.test(
      s,
    )
  ) {
    return { prep: "on", category: "a day or date" };
  }

  // Time: in (months, years, seasons, parts of day)
  if (
    /\b(january|february|march|april|may|june|july|august|september|october|november|december|20\d{2}|19\d{2}|spring|summer|autumn|fall|winter|the morning|the afternoon|the evening)\b/.test(
      s,
    )
  ) {
    return { prep: "in", category: "a month, year, season, or part of the day" };
  }

  // Place: on (surfaces, streets)
  if (/\b(table|desk|wall|floor|board|chair|bed|page|street|road|avenue)\b/.test(s)) {
    return { prep: "on", category: "a surface or street" };
  }

  // Place: in (enclosed spaces, cities, countries)
  if (
    /\b(bag|box|room|classroom|house|car|pocket|book|city|town|country|london|cairo|paris|school bag)\b/.test(
      s,
    )
  ) {
    return { prep: "in", category: "an enclosed space, city, or country" };
  }

  // Place: at (specific place / point)
  if (/\b(school|home|work|door|station|stop|airport|entrance|corner)\b/.test(s)) {
    return { prep: "at", category: "a specific place or point" };
  }

  return null;
}

export function explainRule3Prepositions(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") separates the preposition from its noun. Put the preposition right before its time or place noun: "${correct}".`,
      tip: "Pattern: at + clock time · on + day/surface · in + month/room.",
      patternTag: "prep-word-order",
    };
  }

  const diff =
    ctx.itemType === "fix_error"
      ? findDifferingWord(user, correct)
      : { userWord: user, correctWord: correct };

  const uLower = (diff?.userWord || user).toLowerCase();
  const cLower = (diff?.correctWord || correct).toLowerCase();

  const fullSentence = extractPromptSentence(ctx.prompt);
  const after = phraseAfterBlank(ctx.prompt) || fullSentence;
  const target = classifyPrepositionTarget(after);

  if (target) {
    return {
      why: `"${uLower}" is wrong before this phrase. Use "${target.prep}" for ${target.category} (so "${correct}" is right).`,
      tip: "in = months/years/seasons/inside · on = days/dates/surfaces · at = clock times/at night/places.",
      patternTag: `prep-${target.prep}`,
    };
  }

  if (cLower === "in" || cLower === "on" || cLower === "at") {
    const desc =
      cLower === "at"
        ? 'clock times, points, "at night", or a specific place'
        : cLower === "on"
          ? "days, dates, streets, or surfaces"
          : "months, years, seasons, parts of the day, cities, or inside a space";
    return {
      why: `"${diff?.userWord || user}" does not fit this time or place phrase. Use "${cLower}" for ${desc}.`,
      tip: "in (inside / months / morning) · on (days / dates / surfaces) · at (clock times / at night / places).",
      patternTag: `prep-${cLower}`,
    };
  }

  return {
    why: `"${diff?.userWord || user}" is the wrong preposition here. Use "${diff?.correctWord || correct}" to show the right time or place.`,
    tip: "Check if the noun is a time (at 8:00, on Monday, in May) or place (in a room, on a table, at school).",
    patternTag: "prep-general",
  };
}

/* ---------------- Rule 6: Adjectives ---------------- */
export function explainRule6Adjectives(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();
  const sentence = extractPromptSentence(ctx.prompt);
  const nextWord = wordAfterBlank(ctx.prompt);

  if (ctx.itemType === "word_order") {
    return {
      why: `In English, the adjective comes BEFORE the noun ("short story", not "story short"). Change your order to "${correct}".`,
      tip: "Pattern: Adjective + Noun  OR  Subject + is/are + Adjective.",
      patternTag: "adj-before-noun",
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

  // Pluralized adjective error e.g. "smalls" vs "small"
  if (uLower === `${cLower}s` || uLower === `${cLower}es`) {
    return {
      why: `"${uWord}" adds -s, but English adjectives NEVER take plural -s even with plural nouns. Use "${cWord}".`,
      tip: "Adjectives have no plural -s: two small rooms (not smalls).",
      patternTag: "adj-no-plural-s",
    };
  }

  // Adverb chosen instead of adjective after "be" or before noun
  if (uLower.endsWith("ly") && !cLower.endsWith("ly")) {
    return {
      why: `"${uWord}" is an adverb (-ly), not an adjective. Use the adjective "${cWord}" to describe a noun or right after "is / are / feels".`,
      tip: "Use an adjective before a noun (short story) or after be (is bright).",
      patternTag: "adj-vs-adverb",
    };
  }

  if (/\b(is|are|am|was|were|feels|looks)\s+____/i.test(sentence)) {
    return {
      why: `"${uWord}" does not describe the subject after the linking verb. Use the adjective "${cWord}" after "be / feel / look".`,
      tip: "Pattern: Subject + is/are/feel + Adjective (e.g. The room is bright).",
      patternTag: "adj-after-be",
    };
  }

  return {
    why: `"${uWord}" does not fit here to describe ${nextWord ? `"${nextWord}"` : "the noun"}. Use the adjective "${cWord}".`,
    tip: "Adjectives go before a noun or after be, and never take -s.",
    patternTag: "adj-position",
  };
}

/* ---------------- Rule 7: Adverbs ---------------- */
export function explainRule7Adverbs(ctx: ExplainContext): ExplanationResult {
  const user = ctx.userAnswer.trim();
  const correct = ctx.correctAnswer.trim();

  if (ctx.itemType === "word_order") {
    return {
      why: `Your word order ("${user}") puts the adverb in an unnatural place. Usually put how-adverbs after the verb: "${correct}".`,
      tip: "Pattern: Subject + Verb + Adverb (-ly), or Subject + always/often + Verb.",
      patternTag: "adv-word-order",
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

  // good vs well
  if ((uLower === "good" && cLower === "well") || (uLower === "well" && cLower === "good")) {
    return cLower === "well"
      ? {
          why: `"good" is an adjective for nouns, so it cannot describe how someone does an action. Use the adverb "well" after the verb.`,
          tip: "good + noun (a good student) · verb + well (speaks well).",
          patternTag: "adv-good-vs-well",
        }
      : {
          why: `"well" is normally an adverb for actions. Here you are describing a noun or using "be", so use the adjective "good".`,
          tip: "good describes a noun; well describes how you do an action.",
          patternTag: "adv-good-vs-well",
        };
  }

  // fast / hard irregular adverbs (never fastly / hardly for effort)
  if (
    (uLower === "fastly" && cLower === "fast") ||
    (uLower === "hardly" && cLower === "hard") ||
    cLower === "fast" ||
    cLower === "hard"
  ) {
    return {
      why: `"${uWord}" is wrong because "${cWord}" is an irregular adverb that never adds -ly to show how fast or how much effort. Use "${cWord}".`,
      tip: 'Remember: "fast" and "hard" stay the same as adverbs (run fast, study hard).',
      patternTag: "adv-fast-hard",
    };
  }

  if (cLower.endsWith("ly") && !uLower.endsWith("ly")) {
    return {
      why: `"${uWord}" is an adjective, not an adverb. To describe how the verb action happens, add -ly and use "${cWord}".`,
      tip: "Verb + Adverb (-ly): speaks slowly, listens carefully.",
      patternTag: "adv-ly-after-verb",
    };
  }

  const tokens = cleanSentenceTokens(extractPromptSentence(ctx.prompt));
  const verbHint = tokens.find((t) => /^(speak|speaks|listen|write|work|study|run)/i.test(t));
  return {
    why: `"${uWord}" does not describe the action ${verbHint ? `"${verbHint}"` : "here"} properly. Use "${cWord}" to tell how, when, or how often.`,
    tip: "Adverbs describe actions (Verb + -ly, good → well, fast/hard stay unchanged).",
    patternTag: "adv-general",
  };
}
