import { describe, expect, it } from "vitest";
import { buildDerivedWord, decomposeWord } from "./word-family";

const APPROVED_DICT = new Set([
  "use",
  "usable",
  "care",
  "careful",
  "careless",
  "help",
  "helpful",
  "helpless",
  "helper",
  "teach",
  "teacher",
  "run",
  "runner",
  "happy",
  "unhappy",
  "happiness",
  "happily",
  "write",
  "rewrite",
  "agree",
  "disagree",
  "agreement",
]);

describe("word-family affix engine", () => {
  it("builds valid derived words including spelling changes (use -> usable, happy -> happiness, run -> runner)", () => {
    expect(buildDerivedWord("use", "-able", APPROVED_DICT)).toEqual({
      accepted: true,
      baseWord: "use",
      affix: "-able",
      derivedWord: "usable",
    });

    expect(buildDerivedWord("happy", "-ness", APPROVED_DICT)).toEqual({
      accepted: true,
      baseWord: "happy",
      affix: "-ness",
      derivedWord: "happiness",
    });

    expect(buildDerivedWord("run", "-er", APPROVED_DICT)).toEqual({
      accepted: true,
      baseWord: "run",
      affix: "-er",
      derivedWord: "runner",
    });

    expect(buildDerivedWord("write", "re-", APPROVED_DICT)).toEqual({
      accepted: true,
      baseWord: "write",
      affix: "re-",
      derivedWord: "rewrite",
    });
  });

  it("rejects invented words that do not exist in the approved dictionary set", () => {
    const res1 = buildDerivedWord("teach", "-ful", APPROVED_DICT);
    expect(res1.accepted).toBe(false);
    if (!res1.accepted) expect(res1.reason).toBe("not_in_approved_dictionary");

    const res2 = buildDerivedWord("unhappy", "-ness", APPROVED_DICT);
    expect(res2.accepted).toBe(false);
  });

  it("decomposes approved words back into base + affix and rejects unknown words", () => {
    expect(decomposeWord("careless", APPROVED_DICT)).toEqual({
      accepted: true,
      word: "careless",
      baseWord: "care",
      affix: "-less",
    });
    expect(decomposeWord("usable", APPROVED_DICT)).toEqual({
      accepted: true,
      word: "usable",
      baseWord: "use",
      affix: "-able",
    });
    expect(decomposeWord("disagree", APPROVED_DICT)).toEqual({
      accepted: true,
      word: "disagree",
      baseWord: "agree",
      affix: "dis-",
    });
    expect(decomposeWord("inventedful", APPROVED_DICT)).toEqual({
      accepted: false,
      reason: "not_in_approved_dictionary",
    });
  });
});
