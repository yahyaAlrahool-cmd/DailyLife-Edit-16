import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";

function letterFrequency(str: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const ch of str.toLowerCase().replace(/[^a-z]/g, "")) {
    map.set(ch, (map.get(ch) ?? 0) + 1);
  }
  return map;
}

/**
 * Explains wrong letter-scramble answers by spotting missing letters, extra letters,
 * or swapped letter order. Never fabricates Arabic meanings.
 */
export function explainScrambleWrong(ctx: ExplainContext): ExplanationResult {
  const userRaw = ctx.userAnswer.trim();
  const correctRaw = ctx.correctAnswer.trim();
  const userClean = userRaw.toLowerCase().replace(/[^a-z]/g, "");
  const correctClean = correctRaw.toLowerCase().replace(/[^a-z]/g, "");

  const uCounts = letterFrequency(userClean);
  const cCounts = letterFrequency(correctClean);

  const missing: string[] = [];
  const extra: string[] = [];

  for (const [ch, needCount] of cCounts.entries()) {
    const haveCount = uCounts.get(ch) ?? 0;
    for (let i = 0; i < needCount - haveCount; i += 1) {
      missing.push(ch);
    }
  }
  for (const [ch, haveCount] of uCounts.entries()) {
    const needCount = cCounts.get(ch) ?? 0;
    for (let i = 0; i < haveCount - needCount; i += 1) {
      extra.push(ch);
    }
  }

  const draftAr = AR_DRAFT.words[correctClean] ?? null;
  const word350Ar =
    ctx.context?.words350?.find((w) => w.word.toLowerCase() === correctClean)?.arMeaning ?? null;
  const verifiedOrDraftAr = word350Ar ?? draftAr;
  const arSource = word350Ar ? ("verified" as const) : draftAr ? ("draft" as const) : undefined;

  if (missing.length > 0 && extra.length > 0) {
    return {
      why: `Your spelling "${userRaw}" is missing the letter${missing.length > 1 ? "s" : ""} "${missing.join(", ")}" and has extra "${extra.join(", ")}". The target word is "${correctRaw}".`,
      tip: `Check every tile: "${correctRaw}" has ${correctClean.length} letters (${correctClean[0]}...${correctClean.at(-1)}).`,
      patternTag: "scramble-missing-extra",
      arWhy: verifiedOrDraftAr ? `${correctRaw} = ${verifiedOrDraftAr}` : null,
      ...(arSource ? { arWhySource: arSource } : {}),
    };
  }

  if (missing.length > 0) {
    return {
      why: `Your answer "${userRaw}" is too short — you missed the letter${missing.length > 1 ? "s" : ""} "${missing.join(", ")}". All ${correctClean.length} letters make "${correctRaw}".`,
      tip: `Use all ${correctClean.length} letter tiles to spell "${correctRaw}".`,
      patternTag: "scramble-missing-letters",
      arWhy: verifiedOrDraftAr ? `${correctRaw} = ${verifiedOrDraftAr}` : null,
      ...(arSource ? { arWhySource: arSource } : {}),
    };
  }

  if (extra.length > 0) {
    return {
      why: `Your answer "${userRaw}" has ${extra.length} extra letter${extra.length > 1 ? "s" : ""} ("${extra.join(", ")}"). Remove the extra letter${extra.length > 1 ? "s" : ""} to spell "${correctRaw}".`,
      tip: `"${correctRaw}" uses only ${correctClean.length} letters.`,
      patternTag: "scramble-extra-letters",
      arWhy: verifiedOrDraftAr ? `${correctRaw} = ${verifiedOrDraftAr}` : null,
      ...(arSource ? { arWhySource: arSource } : {}),
    };
  }

  // Same letters in wrong order
  let firstDiff = 0;
  while (
    firstDiff < Math.min(userClean.length, correctClean.length) &&
    userClean[firstDiff] === correctClean[firstDiff]
  ) {
    firstDiff += 1;
  }

  return {
    why: `You used the right letters, but they are in the wrong order in "${userRaw}" (look near letter ${firstDiff + 1}: "${correctClean[firstDiff] ?? ""}"). The right word is "${correctRaw}".`,
    tip: `Start with "${correctClean.slice(0, Math.min(2, correctClean.length))}" and sound out "${correctRaw}".`,
    patternTag: "scramble-letter-order",
    arWhy: verifiedOrDraftAr ? `${correctRaw} = ${verifiedOrDraftAr}` : null,
    ...(arSource ? { arWhySource: arSource } : {}),
  };
}
