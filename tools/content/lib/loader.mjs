import { generatedUnitFileSchema, stageSpecSchema } from "./schemas.mjs";

export const CANONICAL_STAGE_UNIT_ORDER = [
  {
    kind: "grammar_rule",
    file: "grammar_rule.json",
    unitIdSuffix: "u1-grammar",
    skillFocus: "grammar",
    titlePrefix: "1. Grammar & Whiteboard",
    estimatedMin: 10,
  },
  {
    kind: "personal_words",
    file: "personal_words.json",
    unitIdSuffix: "u2-words",
    skillFocus: "vocabulary",
    titlePrefix: "2. Core Words (Pick up to 3 Personal Words)",
    estimatedMin: 10,
  },
  {
    kind: "listening_guided",
    file: "listening_guided.json",
    unitIdSuffix: "u3-listening-guided",
    skillFocus: "listening",
    titlePrefix: "3. Listening",
    estimatedMin: 10,
  },
  {
    kind: "shadowing",
    file: "shadowing.json",
    unitIdSuffix: "u4-shadowing",
    skillFocus: "speaking",
    titlePrefix: "4. Shadowing",
    estimatedMin: 5,
  },
  {
    kind: "listening_final",
    file: "listening_final.json",
    unitIdSuffix: "u5-listening-final",
    skillFocus: "listening",
    titlePrefix: "5. Final Listen: Full Story",
    estimatedMin: 5,
  },
  {
    kind: "blocks",
    file: "blocks.json",
    unitIdSuffix: "u6-blocks",
    skillFocus: "speaking",
    titlePrefix: "6. Sentence Blocks: Everyday Frames",
    estimatedMin: 10,
  },
  {
    kind: "reading",
    file: "reading.json",
    unitIdSuffix: "u7-reading",
    skillFocus: "reading",
    titlePrefix: "7. Reading",
    estimatedMin: 10,
  },
  {
    kind: "writing",
    file: "writing.json",
    unitIdSuffix: "u8-writing",
    skillFocus: "writing",
    titlePrefix: "8. Writing",
    estimatedMin: 10,
  },
  {
    kind: "stage_test_reading",
    file: "stage_test_reading.json",
    unitIdSuffix: "t1-reading",
    skillFocus: "reading",
    titlePrefix: "9a. Stage Test: Reading",
    estimatedMin: 5,
  },
  {
    kind: "stage_test_listening",
    file: "stage_test_listening.json",
    unitIdSuffix: "t2-listening",
    skillFocus: "listening",
    titlePrefix: "9b. Stage Test: Listening",
    estimatedMin: 5,
  },
  {
    kind: "stage_test_grammar_vocab",
    file: "stage_test_grammar_vocab.json",
    unitIdSuffix: "t3-grammar-vocab",
    skillFocus: "grammar",
    titlePrefix: "9c. Stage Test: Grammar & Vocabulary",
    estimatedMin: 5,
  },
  {
    kind: "stage_test_writing",
    file: "stage_test_writing.json",
    unitIdSuffix: "t4-writing",
    skillFocus: "writing",
    titlePrefix: "9d. Stage Test: Writing",
    estimatedMin: 5,
  },
  {
    kind: "stage_test_speaking",
    file: "stage_test_speaking.json",
    unitIdSuffix: "t5-speaking",
    skillFocus: "speaking",
    titlePrefix: "9e. Stage Test: Speaking",
    estimatedMin: 5,
  },
];

/**
 * Converts reviewed JSON unit files into the exact StageDefinition shape used by src/lib/path-mock.ts.
 * By default ONLY items with reviewStatus === "approved" are admitted.
 */
export function convertStageFilesToStageDefinition({ spec, unitFiles, includeDrafts = false }) {
  const validSpec = stageSpecSchema.parse(spec);
  const byKind = new Map();
  const skipped = [];

  for (const raw of unitFiles) {
    const parsed = generatedUnitFileSchema.safeParse(raw);
    if (!parsed.success) {
      skipped.push({
        unitId: String(raw?.unitId ?? "unknown"),
        reason: parsed.error.issues[0]?.message ?? "Invalid unit schema",
      });
      continue;
    }
    const unit = parsed.data;
    const admitted =
      unit.reviewStatus === "approved" || (includeDrafts && unit.reviewStatus === "draft");
    if (!admitted) {
      skipped.push({
        unitId: unit.unitId,
        reason: `reviewStatus is "${unit.reviewStatus}" (must be "approved")`,
      });
      continue;
    }
    byKind.set(unit.kind, unit);
  }

  const orderedUnits = [];
  let prevId = null;

  for (const slot of CANONICAL_STAGE_UNIT_ORDER) {
    const file = byKind.get(slot.kind);
    if (!file) continue;
    orderedUnits.push({
      id: file.unitId,
      stageId: validSpec.stageId,
      orderIndex: orderedUnits.length,
      prerequisiteUnitIds: prevId ? [prevId] : [],
      kind: file.kind,
      priorityBucket: file.priorityBucket,
      skillFocus: file.skillFocus,
      title: file.title,
      estimatedMin: file.estimatedMin,
      completed: false,
      payload: file.payload,
    });
    prevId = file.unitId;
  }

  if (orderedUnits.length === 0) {
    return {
      stageDefinition: null,
      skipped,
    };
  }

  return {
    stageDefinition: {
      id: validSpec.stageId,
      level: validSpec.level,
      stageNumber: validSpec.stageNumber,
      title: validSpec.title,
      description: validSpec.goal,
      wordFamilyEnabled: validSpec.level !== "A1",
      units: orderedUnits,
    },
    skipped,
  };
}

function dollarQuote(value) {
  const str = String(value);
  let tag = "dh_content";
  let n = 1;
  while (str.includes(`$${tag}$`)) {
    tag = `dh_content_${n++}`;
  }
  return `$${tag}$${str}$${tag}$`;
}

/**
 * Emits draft-only SQL templates (DRY-RUN rolls back; APPLY writes review_status = 'draft').
 * Never executed automatically and makes zero changes to drizzle/.
 */
export function buildStageSeedSql({ spec, unitFiles, dryRun = true }) {
  const validSpec = stageSpecSchema.parse(spec);
  const specJson = dollarQuote(JSON.stringify(validSpec));
  const stageIdLit = dollarQuote(validSpec.stageId);
  const titleLit = dollarQuote(validSpec.title);

  const lines = [
    `-- Daily Hour offline stage seed template (${dryRun ? "DRY-RUN" : "APPLY"})`,
    `-- Draft template only: review_status stays 'draft' until manually promoted in DB.`,
    `-- Generated at ${new Date().toISOString()}`,
    "BEGIN;",
    "",
    `-- Stage metadata preview (${validSpec.stageId})`,
    `-- Target table: path_stages (review_status = 'draft')`,
    `SELECT ${stageIdLit} AS stage_id, ${titleLit} AS title, 'draft'::text AS review_status, ${specJson}::jsonb AS stage_spec;`,
    "",
  ];

  for (const raw of unitFiles) {
    const parsed = generatedUnitFileSchema.safeParse(raw);
    if (!parsed.success) continue;
    const u = parsed.data;
    const unitJson = dollarQuote(JSON.stringify(u.payload));
    lines.push(
      `-- Unit ${u.unitId} (${u.kind}) [local reviewStatus=${u.reviewStatus}]`,
      `SELECT ${dollarQuote(u.unitId)} AS unit_id, ${stageIdLit} AS stage_id, ${dollarQuote(u.kind)} AS unit_kind, 'draft'::text AS review_status, ${unitJson}::jsonb AS payload;`,
      "",
    );
  }

  lines.push(dryRun ? "ROLLBACK;" : "-- Review statements above before running COMMIT;\nROLLBACK;");
  return lines.join("\n");
}
