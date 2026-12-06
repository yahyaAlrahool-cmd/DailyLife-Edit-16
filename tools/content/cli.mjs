#!/usr/bin/env node
/**
 * Daily Hour — Offline Stage Content Generation Pipeline (Node 20+, Windows cmd friendly).
 *
 * Commands:
 *   node tools/content/cli.mjs spec --stage a1-1
 *   node tools/content/cli.mjs generate --stage a1-1 [--model flash|lite] [--force] [--only reading] [--max-regen 4] [--no-cache]
 *   node tools/content/cli.mjs validate --stage a1-1
 *   node tools/content/cli.mjs load --stage a1-1 [--include-drafts]
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveGeminiApiKey } from "./lib/env.mjs";
import { createGeminiRunner } from "./lib/gemini.mjs";
import { buildUnitPromptAndSchema, normalizeGeneratedPayload } from "./lib/prompts.mjs";
import {
  buildReviewMarkdown,
  checkReadingCoverage95to98,
  validateStageDirectory,
  validateStageSpec,
  validateUnitFile,
} from "./lib/validators.mjs";
import {
  buildStageSeedSql,
  CANONICAL_STAGE_UNIT_ORDER,
  convertStageFilesToStageDefinition,
} from "./lib/loader.mjs";

function parseArgs(argv) {
  const args = {
    command: argv[0] && !argv[0].startsWith("-") ? argv[0] : "help",
    stage: "a1-1",
    model: "flash",
    force: false,
    noCache: false,
    includeDrafts: false,
    only: null,
    maxRegen: 4,
  };
  for (let i = args.command === "help" ? 0 : 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--stage" && argv[i + 1]) args.stage = argv[++i].toLowerCase();
    else if (a === "--model" && argv[i + 1]) args.model = argv[++i];
    else if (a === "--only" && argv[i + 1]) args.only = argv[++i];
    else if (a === "--max-regen" && argv[i + 1])
      args.maxRegen = Math.max(1, Number(argv[++i]) || 4);
    else if (a === "--force") args.force = true;
    else if (a === "--no-cache") args.noCache = true;
    else if (a === "--include-drafts") args.includeDrafts = true;
  }
  return args;
}

function readExtraDictionaryWords() {
  const dictPath = path.join(process.cwd(), "data", "dictionary", "dictionary-dev-sample.json");
  if (!fs.existsSync(dictPath)) return [];
  try {
    const entries = JSON.parse(fs.readFileSync(dictPath, "utf8"));
    return Array.isArray(entries) ? entries.map((e) => String(e.word ?? "")) : [];
  } catch {
    return [];
  }
}

function loadSpecOrThrow(stageDir) {
  const specPath = path.join(stageDir, "spec.json");
  if (!fs.existsSync(specPath)) {
    throw new Error(`Missing spec file: ${specPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const res = validateStageSpec(raw);
  if (!res.ok || !res.spec) {
    throw new Error(`Invalid spec.json:\n- ${res.errors.join("\n- ")}`);
  }
  return res.spec;
}

function readExistingUnitFiles(stageDir) {
  const out = [];
  for (const slot of CANONICAL_STAGE_UNIT_ORDER) {
    const p = path.join(stageDir, slot.file);
    if (!fs.existsSync(p)) continue;
    try {
      out.push(JSON.parse(fs.readFileSync(p, "utf8")));
    } catch (err) {
      console.error(`[validate] Failed to parse JSON in ${p}: ${err.message}`);
    }
  }
  return out;
}

function buildUnitEnvelope(spec, slot, idx, prevUnitId, payload, meta = {}) {
  const stagePrefix = spec.stageId.toLowerCase();
  const titleDetail =
    slot.kind === "grammar_rule"
      ? `${slot.titlePrefix}: ${spec.grammarTopic}`
      : slot.kind === "reading" && payload.title
        ? `${slot.titlePrefix}: ${payload.title}`
        : slot.kind === "listening_guided" && payload.storyTitle
          ? `${slot.titlePrefix}: ${payload.storyTitle}`
          : slot.titlePrefix;

  return {
    unitId: `${stagePrefix}-${slot.unitIdSuffix}`,
    stageId: spec.stageId,
    orderIndex: idx,
    prerequisiteUnitIds: prevUnitId ? [prevUnitId] : [],
    kind: slot.kind,
    priorityBucket: "core_stage",
    skillFocus: slot.skillFocus,
    title: titleDetail,
    estimatedMin: slot.estimatedMin,
    reviewStatus: "draft",
    generatedAt: new Date().toISOString(),
    model: meta.model ?? undefined,
    promptHash: meta.promptHash ?? undefined,
    payload,
  };
}

async function runGenerate(args, stageDir) {
  const spec = loadSpecOrThrow(stageDir);
  const extraDict = readExtraDictionaryWords();
  const apiKey = resolveGeminiApiKey();
  const runner = createGeminiRunner({
    apiKey,
    model: args.model,
    cacheDir: path.join(stageDir, ".cache"),
    useCache: !args.noCache,
  });

  // Collect shared context (words & listening story) across resume / fresh runs
  let personalWordsContext = [];
  let storyTitleContext = spec.title;
  let storySegmentsContext = [];

  const personalPath = path.join(stageDir, "personal_words.json");
  if (fs.existsSync(personalPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(personalPath, "utf8"));
      personalWordsContext = existing?.payload?.coreStageWords ?? [];
    } catch {
      // ignore
    }
  }
  const guidedPath = path.join(stageDir, "listening_guided.json");
  if (fs.existsSync(guidedPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(guidedPath, "utf8"));
      storyTitleContext = existing?.payload?.storyTitle ?? storyTitleContext;
      storySegmentsContext = existing?.payload?.segments ?? [];
    } catch {
      // ignore
    }
  }

  let prevUnitId = null;
  for (let idx = 0; idx < CANONICAL_STAGE_UNIT_ORDER.length; idx++) {
    const slot = CANONICAL_STAGE_UNIT_ORDER[idx];
    const unitId = `${spec.stageId.toLowerCase()}-${slot.unitIdSuffix}`;
    const targetPath = path.join(stageDir, slot.file);

    if (args.only && args.only !== slot.kind) {
      prevUnitId = unitId;
      continue;
    }

    if (!args.force && fs.existsSync(targetPath)) {
      console.log(`[resume] Skipping existing ${slot.file} (use --force to regenerate).`);
      prevUnitId = unitId;
      continue;
    }

    console.log(`[generate] ${slot.kind} (${slot.file})...`);

    let finalEnvelope = null;
    if (slot.kind === "reading") {
      let feedback = "";
      for (let attempt = 1; attempt <= args.maxRegen; attempt++) {
        const promptCfg = buildUnitPromptAndSchema("reading", spec, {
          previousAttemptFeedback: feedback || undefined,
        });
        const res = await runner.generateJson({
          ...promptCfg,
          cacheExtra: `reading-attempt-${attempt}`,
        });
        const coverageReport = checkReadingCoverage95to98(res.data.text ?? "", spec);
        const payload = normalizeGeneratedPayload("reading", res.data, spec, {
          personalWords: personalWordsContext,
          coverageReport,
        });
        const candidate = buildUnitEnvelope(spec, slot, idx, prevUnitId, payload, {
          model: res.model,
          promptHash: res.promptHash,
        });
        const report = validateUnitFile(candidate, spec, extraDict);
        finalEnvelope = candidate;
        if (coverageReport.passed && report.status !== "failed") {
          console.log(
            `[reading] Attempt ${attempt}: ${coverageReport.coveragePct}% coverage passed.`,
          );
          break;
        }
        feedback = `${coverageReport.reason} ${report.errors.join(" ")}`.trim();
        console.warn(
          `[reading] Attempt ${attempt}/${args.maxRegen} failed validation: ${feedback}`,
        );
      }
    } else {
      const promptCfg = buildUnitPromptAndSchema(slot.kind, spec, {
        storySegments: storySegmentsContext,
        storyTitle: storyTitleContext,
        storyText: storySegmentsContext.map((s) => s.text).join(" "),
      });
      const res = await runner.generateJson(promptCfg);
      const payload = normalizeGeneratedPayload(slot.kind, res.data, spec, {
        personalWords: personalWordsContext,
        storySegments: storySegmentsContext,
        storyTitle: storyTitleContext,
      });
      if (slot.kind === "personal_words") {
        personalWordsContext = payload.coreStageWords ?? [];
      }
      if (slot.kind === "listening_guided") {
        storyTitleContext = payload.storyTitle ?? storyTitleContext;
        storySegmentsContext = payload.segments ?? [];
      }
      finalEnvelope = buildUnitEnvelope(spec, slot, idx, prevUnitId, payload, {
        model: res.model,
        promptHash: res.promptHash,
      });
    }

    if (finalEnvelope) {
      fs.mkdirSync(stageDir, { recursive: true });
      fs.writeFileSync(targetPath, JSON.stringify(finalEnvelope, null, 2), "utf8");
      console.log(`[write] ${path.relative(process.cwd(), targetPath)} (reviewStatus: "draft")`);
    }

    prevUnitId = unitId;
  }

  await runValidate(args, stageDir, {
    apiCalls: runner.stats.liveCalls,
    cacheHits: runner.stats.cacheHits,
  });
}

async function runValidate(_args, stageDir, telemetry = { apiCalls: 0, cacheHits: 0 }) {
  const spec = loadSpecOrThrow(stageDir);
  const extraDict = readExtraDictionaryWords();
  const unitFiles = readExistingUnitFiles(stageDir);
  const validationResult = validateStageDirectory(unitFiles, spec, extraDict);
  const reviewMd = buildReviewMarkdown({
    stageId: spec.stageId,
    validationResult,
    apiCalls: telemetry.apiCalls,
    cacheHits: telemetry.cacheHits,
  });

  const reviewPath = path.join(stageDir, "REVIEW.md");
  fs.writeFileSync(reviewPath, reviewMd, "utf8");

  const manifestPath = path.join(stageDir, "manifest.json");
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        stageId: spec.stageId,
        updatedAt: new Date().toISOString(),
        summary: validationResult.summary,
        units: validationResult.unitReports,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log(
    `[validate] ${spec.stageId}: ${validationResult.summary.ok} ok, ${validationResult.summary.needsReview} needs_review, ${validationResult.summary.failed} failed -> ${path.relative(process.cwd(), reviewPath)}`,
  );
  return validationResult.summary.failed > 0 ? 1 : 0;
}

function runLoad(args, stageDir) {
  const spec = loadSpecOrThrow(stageDir);
  const unitFiles = readExistingUnitFiles(stageDir);
  const { stageDefinition, skipped } = convertStageFilesToStageDefinition({
    spec,
    unitFiles,
    includeDrafts: args.includeDrafts,
  });

  const drySql = buildStageSeedSql({ spec, unitFiles, dryRun: true });
  const applySql = buildStageSeedSql({ spec, unitFiles, dryRun: false });
  fs.writeFileSync(path.join(stageDir, "seed-DRY-RUN.sql"), drySql, "utf8");
  fs.writeFileSync(path.join(stageDir, "seed-APPLY.sql"), applySql, "utf8");
  console.log(
    `[sql] Wrote draft-only templates seed-DRY-RUN.sql and seed-APPLY.sql in ${path.relative(process.cwd(), stageDir)}`,
  );

  if (!stageDefinition) {
    console.warn(
      `[load] No ${args.includeDrafts ? "approved/draft" : "approved"} units found to emit into src/content/generated/${args.stage}.json. Skipped: ${skipped.length}`,
    );
    return 0;
  }

  const outDir = path.join(process.cwd(), "src", "content", "generated");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${args.stage}.json`);
  fs.writeFileSync(outFile, JSON.stringify(stageDefinition, null, 2), "utf8");
  console.log(
    `[load] Wrote ${stageDefinition.units.length} units to ${path.relative(process.cwd(), outFile)} (skipped ${skipped.length}).`,
  );
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const stageDir = path.join(process.cwd(), "content", args.stage);

  switch (args.command) {
    case "spec": {
      const spec = loadSpecOrThrow(stageDir);
      console.log(
        `[spec] ${spec.stageId} valid (${spec.coreWords.length} coreWords, ${spec.blocks.length} blocks).`,
      );
      return 0;
    }
    case "generate":
      await runGenerate(args, stageDir);
      return 0;
    case "validate":
      return await runValidate(args, stageDir);
    case "load":
      return runLoad(args, stageDir);
    default:
      console.log(
        [
          "Usage:",
          "  node tools/content/cli.mjs spec --stage a1-1",
          "  node tools/content/cli.mjs generate --stage a1-1 [--model flash|lite] [--force] [--only <kind>] [--max-regen 4] [--no-cache]",
          "  node tools/content/cli.mjs validate --stage a1-1",
          "  node tools/content/cli.mjs load --stage a1-1 [--include-drafts]",
        ].join("\n"),
      );
      return 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code ?? 0),
    (err) => {
      console.error(`[error] ${err?.message ?? err}`);
      process.exit(1);
    },
  );
}
