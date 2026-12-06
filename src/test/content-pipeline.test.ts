import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseApprovedStageDefinition } from "@/lib/path-content-loader";
import { stageDefinitionSchema } from "@/services/learningPath.schemas";
import {
  buildApprovedWordSet,
  buildReviewMarkdown,
  checkNoInventedTranslations,
  checkReadingCoverage95to98,
  checkSentenceSanityA1,
  detectCrossUnitDuplicates,
  findUnapprovedWords,
  validateStageDirectory,
  validateStageSpec,
  validateUnitFile,
} from "../../tools/content/lib/validators.mjs";
import {
  buildStageSeedSql,
  convertStageFilesToStageDefinition,
} from "../../tools/content/lib/loader.mjs";
import type { StageSpec } from "../../tools/content/index.d.mts";

function loadA1Spec(): StageSpec {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "content", "a1-1", "spec.json"), "utf8"),
  );
  const res = validateStageSpec(raw);
  if (!res.ok || !res.spec) {
    throw new Error(`Expected content/a1-1/spec.json to be valid: ${res.errors.join("; ")}`);
  }
  return res.spec;
}

function makeValidGrammarUnit(reviewStatus: "draft" | "approved" = "draft") {
  return {
    unitId: "a1-1-u1-grammar",
    stageId: "A1-1",
    orderIndex: 0,
    prerequisiteUnitIds: [],
    kind: "grammar_rule",
    priorityBucket: "core_stage",
    skillFocus: "grammar",
    title: "1. Grammar & Whiteboard: Polite Requests",
    estimatedMin: 10,
    reviewStatus,
    payload: {
      kind: "grammar_rule",
      grammarTopic: "Polite Requests & Simple Present",
      boardCards: [
        {
          id: "wb-1",
          kind: "explanation",
          title: "Polite shop requests",
          ruleSummary: "Use Can I have and please in a shop.",
          examples: [{ en: "Can I have warm bread, please?", highlight: "Can I have" }],
          arabicHint: null,
        },
      ],
      quizItems: [
        {
          id: "gq-1",
          prompt: "Choose the polite request:",
          options: ["Can I have water, please?", "Give me water.", "Water want I."],
          correctAnswer: "Can I have water, please?",
          explanation: "Start with Can I have and end with please.",
        },
      ],
    },
  };
}

function makeValidReadingUnit(
  spec: StageSpec,
  reviewStatus: "draft" | "approved" = "draft",
  textOverride?: string,
) {
  // ~40 words with 2 stretch tokens ("baker", "happily") -> ~95.3% coverage against known+core
  const text =
    textOverride ??
    "Today is a warm morning. Sami and Nadia walk to the small market on the quiet street. The shop is open now. Nadia says, Good morning! Can I have a cup of tea and fresh bread, please? Sami wants water and sweet fruit. He looks for a small notebook in his bag and asks the price. The baker smiles and gives them warm bread. They walk home happily.";
  const cov = checkReadingCoverage95to98(text, spec);
  return {
    unitId: "a1-1-u7-reading",
    stageId: "A1-1",
    orderIndex: 6,
    prerequisiteUnitIds: ["a1-1-u6-blocks"],
    kind: "reading",
    priorityBucket: "core_stage",
    skillFocus: "reading",
    title: "7. Reading: Morning at the Market",
    estimatedMin: 10,
    reviewStatus,
    payload: {
      kind: "reading",
      title: "Morning at the Market",
      text,
      tokens: cov.tokens,
      coverageMetadata: {
        targetMinPct: 95,
        targetMaxPct: 98,
        verifiedPct: cov.coveragePct,
        unknownWords: cov.unknownWords,
      },
      glossary: spec.coreWords.map((w) => ({
        word: w.word,
        normalized: w.word.toLowerCase(),
        englishDefinition: `Simple A1 definition for ${w.word}.`,
        synonyms: [],
        arabicHint: w.arabicHint,
        sentence: `I see the ${w.word} today.`,
        wordAudioRef: null,
        sentenceAudioRef: null,
      })),
      comprehensionQuestions: [
        {
          id: "rq-1",
          prompt: "Where do Sami and Nadia walk?",
          options: ["The small market", "The station", "The park"],
          correctAnswer: "The small market",
          explanation: "They walk to the small market.",
        },
      ],
    },
  };
}

describe("Offline Content Pipeline — Spec & Validators", () => {
  it("validates the editable content/a1-1/spec.json fixture", () => {
    const spec = loadA1Spec();
    expect(spec.stageId).toBe("A1-1");
    expect(spec.coreWords.length).toBeGreaterThanOrEqual(12);
    expect(spec.coreWords.length).toBeLessThanOrEqual(20);
    expect(spec.blocks.length).toBe(6);
    expect(spec.coreWords.every((w) => w.arabicHint === null)).toBe(true);
  });

  it("enforces reading readability coverage strictly between 95% and 98%", () => {
    const spec = loadA1Spec();

    const good = checkReadingCoverage95to98(
      "Today is a warm morning. Sami and Nadia walk to the small market on the quiet street. The shop is open now. Nadia says, Good morning! Can I have a cup of tea and fresh bread, please? Sami wants water and sweet fruit. He looks for a small notebook in his bag and asks the price. The baker smiles and gives them warm bread. They walk home happily.",
      spec,
    );
    expect(good.coveragePct).toBeGreaterThanOrEqual(95);
    expect(good.coveragePct).toBeLessThanOrEqual(98);
    expect(good.passed).toBe(true);

    const tooEasy = checkReadingCoverage95to98(
      "Today is a good morning. Sami walks to the small market. The shop is open now. He wants warm bread and fresh fruit.",
      spec,
    );
    expect(tooEasy.coveragePct).toBeGreaterThan(98);
    expect(tooEasy.passed).toBe(false);

    const tooHard = checkReadingCoverage95to98(
      "Magnificent merchants negotiate astronomical tariffs across bustling metropolitan avenues before sunrise.",
      spec,
    );
    expect(tooHard.coveragePct).toBeLessThan(95);
    expect(tooHard.passed).toBe(false);
  });

  it("detects unapproved words without silently mutating text", () => {
    const spec = loadA1Spec();
    const approved = buildApprovedWordSet(spec);
    const original = "Sami buys fresh bread and a telescope at the market.";
    const unapproved = findUnapprovedWords([original], approved, spec.properNouns);
    expect(unapproved).toEqual(["telescope"]);
    expect(original).toContain("telescope");
  });

  it("rejects invented Arabic translations when spec arabicHint is null, and allows spec-provided hints", () => {
    const spec = loadA1Spec();
    const badUnit = makeValidGrammarUnit("draft");
    if (badUnit.payload.boardCards[0]) {
      (badUnit.payload.boardCards[0] as { arabicHint: string | null }).arabicHint = "سوق";
    }
    expect(checkNoInventedTranslations(badUnit, spec).length).toBeGreaterThan(0);
    expect(validateUnitFile(badUnit, spec).status).toBe("failed");

    const customSpec: StageSpec = {
      ...spec,
      coreWords: spec.coreWords.map((w) => (w.word === "market" ? { ...w, arabicHint: "سوق" } : w)),
    };
    const readingWithSpecHint = makeValidReadingUnit(customSpec, "draft");
    expect(checkNoInventedTranslations(readingWithSpecHint, customSpec)).toEqual([]);
  });

  it("flags overly long A1 sentences, duplicate options/IDs, and generates REVIEW.md", () => {
    const spec = loadA1Spec();
    const sanity = checkSentenceSanityA1([
      "This single sentence has way too many words for an early beginner at A1 level to process comfortably in one go.",
    ]);
    expect(sanity.errors.length).toBeGreaterThan(0);

    const dupUnit = makeValidGrammarUnit("draft");
    dupUnit.payload.quizItems.push({
      id: "gq-2",
      prompt: "Choose the polite request:",
      options: ["Yes", "Yes", "No"],
      correctAnswer: "MissingOption",
      explanation: "Invalid options.",
    });

    const dupReport = validateUnitFile(dupUnit, spec);
    expect(dupReport.status).toBe("failed");
    expect(dupReport.errors.some((e) => e.includes("Duplicate question prompt"))).toBe(true);
    expect(dupReport.errors.some((e) => e.includes("Duplicate answer options"))).toBe(true);
    expect(dupReport.errors.some((e) => e.includes("correctAnswer"))).toBe(true);

    const crossDups = detectCrossUnitDuplicates([
      makeValidGrammarUnit("draft"),
      makeValidGrammarUnit("draft"),
    ]);
    expect(crossDups.some((e) => e.includes("Duplicate unitId"))).toBe(true);

    const okGrammar = makeValidGrammarUnit("draft");
    const okReading = makeValidReadingUnit(spec, "draft");
    const stageValidation = validateStageDirectory([okGrammar, okReading], spec);
    const md = buildReviewMarkdown({
      stageId: spec.stageId,
      validationResult: stageValidation,
      apiCalls: 2,
      cacheHits: 1,
    });
    expect(md).toContain("# Content Review Report — A1-1");
    expect(md).toContain('`reviewStatus: "draft"`');
    expect(md).toContain("**ok**");
  });
});

describe("Offline Content Loader & Draft SQL Export", () => {
  it("skips draft units by default and converts approved units into StageDefinition matching path-mock schemas", () => {
    const spec = loadA1Spec();
    const draftGrammar = makeValidGrammarUnit("draft");
    const approvedReading = makeValidReadingUnit(spec, "approved");

    const strictResult = convertStageFilesToStageDefinition({
      spec,
      unitFiles: [draftGrammar, approvedReading],
      includeDrafts: false,
    });
    expect(strictResult.skipped).toHaveLength(1);
    expect(strictResult.skipped[0]?.unitId).toBe("a1-1-u1-grammar");
    expect(strictResult.stageDefinition?.units).toHaveLength(1);
    expect(strictResult.stageDefinition?.units[0]?.id).toBe("a1-1-u7-reading");

    const approvedGrammar = makeValidGrammarUnit("approved");
    const bothApproved = convertStageFilesToStageDefinition({
      spec,
      unitFiles: [approvedReading, approvedGrammar], // out-of-order input should canonicalize
      includeDrafts: false,
    });

    expect(bothApproved.skipped).toHaveLength(0);
    expect(bothApproved.stageDefinition).not.toBeNull();
    const validated = stageDefinitionSchema.parse(bothApproved.stageDefinition);
    expect(validated.units.map((u) => u.kind)).toEqual(["grammar_rule", "reading"]);
    expect(validated.units[0]?.orderIndex).toBe(0);
    expect(validated.units[0]?.prerequisiteUnitIds).toEqual([]);
    expect(validated.units[1]?.orderIndex).toBe(1);
    expect(validated.units[1]?.prerequisiteUnitIds).toEqual(["a1-1-u1-grammar"]);

    expect(parseApprovedStageDefinition(validated)?.id).toBe("A1-1");
  });

  it("generates safe dollar-quoted draft-only DRY-RUN and APPLY SQL without modifying drizzle", () => {
    const spec = loadA1Spec();
    const unit = makeValidGrammarUnit("draft");

    const drySql = buildStageSeedSql({ spec, unitFiles: [unit], dryRun: true });
    expect(drySql).toContain("DRY-RUN");
    expect(drySql).toContain("$dh_content$");
    expect(drySql).toContain("'draft'::text AS review_status");
    expect(drySql).toContain("ROLLBACK;");

    const applySql = buildStageSeedSql({ spec, unitFiles: [unit], dryRun: false });
    expect(applySql).toContain("APPLY");
    expect(applySql).toContain("'draft'::text AS review_status");
  });
});
