import { generatedUnitFileSchema, stageSpecSchema } from "./schemas.mjs";

const IRREGULAR_LEMMAS = {
  am: "be",
  is: "be",
  are: "be",
  was: "be",
  were: "be",
  been: "be",
  has: "have",
  had: "have",
  does: "do",
  did: "do",
  done: "do",
  goes: "go",
  went: "go",
  gone: "go",
  comes: "come",
  came: "come",
  sees: "see",
  saw: "see",
  seen: "see",
  buys: "buy",
  bought: "buy",
  takes: "take",
  took: "take",
  taken: "take",
  makes: "make",
  made: "make",
  gets: "get",
  got: "get",
  says: "say",
  said: "say",
  eats: "eat",
  ate: "eat",
  eaten: "eat",
  drinks: "drink",
  drank: "drink",
  children: "child",
  men: "man",
  women: "woman",
  people: "person",
  carries: "carry",
  carried: "carry",
};

const CONTRACTION_EXPANSIONS = {
  "i'm": ["i", "be"],
  "you're": ["you", "be"],
  "he's": ["he", "be"],
  "she's": ["she", "be"],
  "it's": ["it", "be"],
  "we're": ["we", "be"],
  "they're": ["they", "be"],
  "isn't": ["be", "not"],
  "aren't": ["be", "not"],
  "don't": ["do", "not"],
  "doesn't": ["do", "not"],
  "didn't": ["do", "not"],
  "can't": ["can", "not"],
  "won't": ["will", "not"],
  "i'd": ["i", "would"],
  "i'll": ["i", "will"],
  "i've": ["i", "have"],
  "let's": ["let", "us"],
};

export function lemmatizeToken(rawWord) {
  const clean = String(rawWord ?? "")
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (!clean) return "";
  if (Object.hasOwn(IRREGULAR_LEMMAS, clean)) return IRREGULAR_LEMMAS[clean];
  if (clean.length > 4 && clean.endsWith("ies")) return `${clean.slice(0, -3)}y`;
  if (clean.length > 4 && clean.endsWith("ied")) return `${clean.slice(0, -3)}y`;
  if (clean.length > 4 && clean.endsWith("es") && /(?:sh|ch|x|z|s)es$/.test(clean)) {
    return clean.slice(0, -2);
  }
  if (clean.length > 3 && clean.endsWith("s") && !clean.endsWith("ss")) {
    return clean.slice(0, -1);
  }
  if (clean.length >= 5 && clean.endsWith("ing")) {
    const stem = clean.slice(0, -3);
    if (stem.length >= 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      return stem.slice(0, -1);
    }
    return stem;
  }
  if (clean.length > 4 && clean.endsWith("ed")) {
    const stem = clean.slice(0, -2);
    if (stem.length >= 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      return stem.slice(0, -1);
    }
    return stem;
  }
  return clean;
}

export function tokenizeText(text) {
  const rawTokens = String(text ?? "")
    .replace(/[“”"]/g, " ")
    .replace(/[’]/g, "'")
    .split(/\s+/)
    .map((t) => t.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
    .filter(Boolean);

  const out = [];
  for (const tok of rawTokens) {
    const lower = tok.toLowerCase();
    if (/^\d+$/.test(lower)) continue;
    if (Object.hasOwn(CONTRACTION_EXPANSIONS, lower)) {
      out.push(...CONTRACTION_EXPANSIONS[lower]);
    } else if (lower.includes("-")) {
      out.push(...lower.split("-").filter(Boolean));
    } else {
      out.push(tok);
    }
  }
  return out;
}

function buildLemmaSet(words) {
  const set = new Set();
  for (const raw of words) {
    for (const part of String(raw ?? "")
      .toLowerCase()
      .split(/[\s/-]+/)) {
      const clean = part.replace(/^[^a-z]+|[^a-z]+$/g, "");
      if (!clean) continue;
      set.add(clean);
      const lemma = lemmatizeToken(clean);
      if (lemma) set.add(lemma);
    }
  }
  return set;
}

function matchesLemmaSet(token, knownSet) {
  const lower = token.toLowerCase();
  if (knownSet.has(lower)) return true;
  const lemma = lemmatizeToken(lower);
  if (knownSet.has(lemma)) return true;
  if (lower.endsWith("ing") && knownSet.has(`${lower.slice(0, -3)}e`)) return true;
  if (lower.endsWith("ed") && knownSet.has(lower.slice(0, -1))) return true;
  return false;
}

function detectMidSentenceProperNouns(text, knownSet, explicitProperNouns = []) {
  const detected = new Set(explicitProperNouns.map((p) => p.toLowerCase()));
  const sentenceChunks = String(text ?? "").split(/(?<=[.!?])\s+/);
  for (const chunk of sentenceChunks) {
    const words = chunk.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const clean = (words[i] ?? "").replace(/[^A-Za-z]/g, "");
      if (clean.length > 1 && /^[A-Z][a-z]+$/.test(clean) && !knownSet.has(clean.toLowerCase())) {
        detected.add(clean.toLowerCase());
      }
    }
  }
  return detected;
}

export function validateStageSpec(rawSpec) {
  const parsed = stageSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "spec"}: ${i.message}`),
      spec: null,
    };
  }
  const spec = parsed.data;
  const errors = [];
  const wordSeen = new Set();
  for (const cw of spec.coreWords) {
    const key = cw.word.trim().toLowerCase();
    if (wordSeen.has(key)) errors.push(`Duplicate coreWord in spec: "${cw.word}"`);
    wordSeen.add(key);
  }
  const blockSeen = new Set();
  for (const blk of spec.blocks) {
    const key = blk.frame.trim().toLowerCase();
    if (blockSeen.has(key)) errors.push(`Duplicate block frame in spec: "${blk.frame}"`);
    blockSeen.add(key);
  }
  return { ok: errors.length === 0, errors, spec };
}

/**
 * Checks 95-98% coverage for reading text against spec knownBaseWords + coreWords (+ properNouns).
 * Strictly enforces both minimum (95%) and maximum (98%) so reading passages keep gentle A1 stretch.
 */
export function checkReadingCoverage95to98(text, spec) {
  const knownSet = buildLemmaSet([
    ...spec.knownBaseWords,
    ...spec.coreWords.map((w) => w.word),
    ...(spec.properNouns ?? []),
  ]);
  const properSet = detectMidSentenceProperNouns(text, knownSet, spec.properNouns ?? []);
  const tokens = tokenizeText(text);

  if (tokens.length === 0) {
    return {
      totalTokens: 0,
      knownCount: 0,
      coveragePct: 0,
      targetMinPct: 95,
      targetMaxPct: 98,
      passed: false,
      unknownWords: [],
      tokens: [],
      reason: "Reading text has 0 tokens.",
    };
  }

  let knownCount = 0;
  const unknownSet = new Set();
  for (const tok of tokens) {
    const lower = tok.toLowerCase().replace(/^'+|'+$/g, "");
    if (!lower) continue;
    if (properSet.has(lower) || matchesLemmaSet(lower, knownSet)) {
      knownCount += 1;
    } else {
      unknownSet.add(lower);
    }
  }

  const coveragePct = Number(((knownCount / tokens.length) * 100).toFixed(1));
  const passed = coveragePct >= 95 && coveragePct <= 98;
  let reason = "Coverage within 95-98% target.";
  if (coveragePct < 95) {
    reason = `Coverage ${coveragePct}% is below 95% (unknown: ${[...unknownSet].join(", ")}).`;
  } else if (coveragePct > 98) {
    reason = `Coverage ${coveragePct}% is above 98% (needs 2-5% gentle stretch words from approved list).`;
  }

  return {
    totalTokens: tokens.length,
    knownCount,
    coveragePct,
    targetMinPct: 95,
    targetMaxPct: 98,
    passed,
    unknownWords: [...unknownSet],
    tokens: tokens.map((t) => t.toLowerCase()),
    reason,
  };
}

export function buildApprovedWordSet(spec, extraApprovedWords = []) {
  return buildLemmaSet([
    ...spec.knownBaseWords,
    ...spec.coreWords.map((w) => w.word),
    ...(spec.approvedExtraWords ?? []),
    ...(spec.properNouns ?? []),
    ...extraApprovedWords,
  ]);
}

/**
 * Verifies all English tokens in a list of learner-facing strings belong to the approved word set.
 * Never alters content silently.
 */
export function findUnapprovedWords(texts, approvedSet, properNouns = []) {
  const properSet = new Set(properNouns.map((p) => p.toLowerCase()));
  const unapproved = new Set();
  for (const text of texts) {
    const detectedProper = detectMidSentenceProperNouns(text, approvedSet, properNouns);
    for (const tok of tokenizeText(text)) {
      const lower = tok.toLowerCase().replace(/^'+|'+$/g, "");
      if (!lower) continue;
      if (properSet.has(lower) || detectedProper.has(lower)) continue;
      if (!matchesLemmaSet(lower, approvedSet)) {
        unapproved.add(lower);
      }
    }
  }
  return [...unapproved].sort();
}

export function checkNoInventedTranslations(unitFile, spec) {
  const errors = [];
  const coreMap = new Map(spec.coreWords.map((w) => [w.word.toLowerCase(), w.arabicHint ?? null]));
  const blockMap = new Map(spec.blocks.map((b) => [b.id, b.arabicHint ?? null]));
  const p = unitFile.payload;

  if (p.kind === "grammar_rule") {
    for (const card of p.boardCards) {
      if ("arabicHint" in card && card.arabicHint !== null) {
        errors.push(`Invented arabicHint on boardCard "${card.id}" (must stay null).`);
      }
    }
  } else if (p.kind === "personal_words") {
    for (const w of p.coreStageWords) {
      const expected = coreMap.get(w.word.toLowerCase()) ?? null;
      if ((w.arabicHint ?? null) !== expected) {
        errors.push(
          `Invented or mismatched arabicHint on word "${w.word}": expected ${JSON.stringify(expected)}, got ${JSON.stringify(w.arabicHint)}.`,
        );
      }
    }
  } else if (p.kind === "listening_guided" || p.kind === "reading") {
    for (const entry of p.glossary) {
      const expected = coreMap.get(entry.word.toLowerCase()) ?? null;
      if ((entry.arabicHint ?? null) !== expected) {
        errors.push(
          `Invented or mismatched arabicHint in glossary "${entry.word}": expected ${JSON.stringify(expected)}.`,
        );
      }
    }
  } else if (p.kind === "blocks") {
    for (const blk of p.blocks) {
      const expected = blockMap.get(blk.id) ?? null;
      if ((blk.arabicHint ?? null) !== expected) {
        errors.push(
          `Invented or mismatched arabicHint on block "${blk.id}": expected ${JSON.stringify(expected)}.`,
        );
      }
    }
  } else if (p.kind === "writing") {
    if ((p.arabicHint ?? null) !== null) {
      errors.push("Invented arabicHint on writing unit (must stay null).");
    }
  }

  return errors;
}

export function checkSentenceSanityA1(texts, opts = {}) {
  const maxSentenceWords = opts.maxSentenceWords ?? 16;
  const maxAvgWords = opts.maxAvgWords ?? 12;
  const warnings = [];
  const errors = [];
  let totalWords = 0;
  let sentenceCount = 0;

  for (const text of texts) {
    const trimmed = String(text ?? "").trim();
    if (!trimmed) continue;
    if (/[;:]/.test(trimmed) && trimmed.length > 80) {
      warnings.push(`Complex punctuation in A1 text: "${trimmed.slice(0, 60)}..."`);
    }
    const sentences = trimmed
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of sentences) {
      const words = tokenizeText(s);
      sentenceCount += 1;
      totalWords += words.length;
      if (words.length > maxSentenceWords) {
        errors.push(
          `Sentence too long for A1 (${words.length} words > ${maxSentenceWords}): "${s}"`,
        );
      }
    }
  }

  const avgSentenceWords = sentenceCount > 0 ? Number((totalWords / sentenceCount).toFixed(1)) : 0;
  if (avgSentenceWords > maxAvgWords) {
    warnings.push(
      `Average sentence length (${avgSentenceWords} words) exceeds A1 target (${maxAvgWords}).`,
    );
  }

  return { errors, warnings, sentenceCount, avgSentenceWords };
}

function collectTextsForValidation(payload) {
  const texts = [];
  switch (payload.kind) {
    case "grammar_rule":
      for (const c of payload.boardCards) {
        if (c.kind === "explanation") {
          texts.push(c.ruleSummary, ...c.examples.map((e) => e.en));
        } else if (c.kind === "comparison") {
          texts.push(...c.rows.flatMap((r) => [r.left, r.right, r.difference]));
        } else if (c.kind === "sound_word") {
          texts.push(c.englishDefinition, c.sentence);
        } else if (c.kind === "exercise") {
          texts.push(c.prompt, ...c.options, c.explanation);
        }
      }
      for (const q of payload.quizItems) {
        texts.push(q.prompt, ...q.options, q.explanation);
      }
      break;
    case "personal_words":
      for (const w of payload.coreStageWords) {
        texts.push(w.definition, ...w.exampleSentences);
      }
      break;
    case "listening_guided":
      texts.push(...payload.segments.map((s) => s.text), ...payload.dictationSentences);
      for (const q of payload.comprehensionQuestions) {
        texts.push(q.prompt, ...q.options, q.explanation);
      }
      break;
    case "shadowing":
      texts.push(...payload.sentences.map((s) => s.text));
      break;
    case "listening_final":
      texts.push(
        ...payload.segments.map((s) => s.text),
        payload.summaryPrompt,
        payload.checkQuestion.prompt,
        ...payload.checkQuestion.options,
        payload.checkQuestion.explanation,
      );
      break;
    case "blocks":
      for (const b of payload.blocks) {
        texts.push(b.exampleSentence);
      }
      break;
    case "reading":
      texts.push(payload.text);
      for (const q of payload.comprehensionQuestions) {
        texts.push(q.prompt, ...q.options, q.explanation);
      }
      break;
    case "writing":
      texts.push(payload.prompt, payload.modelAnswer);
      break;
    case "stage_test_reading":
    case "stage_test_listening":
    case "stage_test_grammar_vocab":
    case "stage_test_writing":
    case "stage_test_speaking":
      texts.push(payload.passageOrStimulus);
      for (const q of [...payload.questions, ...payload.retakeQuestions]) {
        texts.push(q.prompt, ...q.options, q.explanation);
      }
      break;
  }
  return texts;
}

function collectMcqs(payload) {
  switch (payload.kind) {
    case "grammar_rule":
      return payload.quizItems;
    case "listening_guided":
      return payload.comprehensionQuestions;
    case "listening_final":
      return [payload.checkQuestion];
    case "reading":
      return payload.comprehensionQuestions;
    case "stage_test_reading":
    case "stage_test_listening":
    case "stage_test_grammar_vocab":
      return [...payload.questions, ...payload.retakeQuestions];
    default:
      return [];
  }
}

export function validateUnitFile(rawUnit, spec, extraApprovedWords = []) {
  const errors = [];
  const warnings = [];
  const metrics = {};

  const parsed = generatedUnitFileSchema.safeParse(rawUnit);
  if (!parsed.success) {
    return {
      unitId: String(rawUnit?.unitId ?? "unknown"),
      kind: String(rawUnit?.kind ?? "unknown"),
      reviewStatus: String(rawUnit?.reviewStatus ?? "draft"),
      status: "failed",
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "unit"}: ${i.message}`),
      warnings,
      metrics,
    };
  }

  const unit = parsed.data;
  const payload = unit.payload;

  // 1. No invented translations
  errors.push(...checkNoInventedTranslations(unit, spec));

  // 2. Approved word list check
  const approvedSet = buildApprovedWordSet(spec, extraApprovedWords);
  const learnerTexts = collectTextsForValidation(payload);
  const unapproved = findUnapprovedWords(learnerTexts, approvedSet, spec.properNouns ?? []);
  if (unapproved.length > 0) {
    metrics.unapprovedWords = unapproved;
    warnings.push(
      `Words outside approved A1 word list (${unapproved.length}): ${unapproved.slice(0, 12).join(", ")}`,
    );
  }

  // 3. Sentence length & A1 sanity
  const sanity = checkSentenceSanityA1(learnerTexts);
  metrics.sentenceCount = sanity.sentenceCount;
  metrics.avgSentenceWords = sanity.avgSentenceWords;
  errors.push(...sanity.errors);
  warnings.push(...sanity.warnings);

  // 4. MCQ integrity + option duplication checks
  const mcqs = collectMcqs(payload);
  const seenPrompts = new Set();
  for (const q of mcqs) {
    const normPrompt = q.prompt.trim().toLowerCase();
    if (seenPrompts.has(normPrompt)) {
      errors.push(`Duplicate question prompt: "${q.prompt}"`);
    }
    seenPrompts.add(normPrompt);

    const optNorm = q.options.map((o) => o.trim().toLowerCase());
    if (new Set(optNorm).size !== optNorm.length) {
      errors.push(`Duplicate answer options in question "${q.id}".`);
    }
    if (!q.options.includes(q.correctAnswer)) {
      errors.push(`correctAnswer "${q.correctAnswer}" not present in options for "${q.id}".`);
    }
  }

  // 5. Unit-specific checks
  if (payload.kind === "reading") {
    const cov = checkReadingCoverage95to98(payload.text, spec);
    metrics.readingCoveragePct = cov.coveragePct;
    metrics.readingTotalTokens = cov.totalTokens;
    metrics.readingUnknownWords = cov.unknownWords;
    if (!cov.passed) {
      errors.push(`Reading coverage validation failed: ${cov.reason}`);
    }
  }

  if (payload.kind === "personal_words") {
    const expectedWords = new Set(spec.coreWords.map((w) => w.word.toLowerCase()));
    const actualWords = new Set(payload.coreStageWords.map((w) => w.word.toLowerCase()));
    for (const w of expectedWords) {
      if (!actualWords.has(w)) {
        errors.push(`Missing spec coreWord "${w}" in personal_words unit.`);
      }
    }
    const seenSentences = new Set();
    for (const w of payload.coreStageWords) {
      for (const ex of w.exampleSentences) {
        const key = ex.trim().toLowerCase();
        if (seenSentences.has(key)) {
          errors.push(`Duplicate example sentence across personal_words: "${ex}"`);
        }
        seenSentences.add(key);
      }
    }
  }

  if (payload.kind === "blocks") {
    const seenFrames = new Set();
    for (const b of payload.blocks) {
      const fk = b.frame.trim().toLowerCase();
      if (seenFrames.has(fk)) errors.push(`Duplicate block frame: "${b.frame}"`);
      seenFrames.add(fk);
    }
  }

  if (
    (payload.kind === "stage_test_reading" ||
      payload.kind === "stage_test_listening" ||
      payload.kind === "stage_test_grammar_vocab") &&
    (payload.questions.length < 2 || payload.retakeQuestions.length < 2)
  ) {
    errors.push(`${payload.kind} needs at least 2 primary questions and 2 retakeQuestions.`);
  }

  const status = errors.length > 0 ? "failed" : warnings.length > 0 ? "needs_review" : "ok";

  return {
    unitId: unit.unitId,
    kind: unit.kind,
    reviewStatus: unit.reviewStatus,
    status,
    errors,
    warnings,
    metrics,
  };
}

export function detectCrossUnitDuplicates(unitFiles) {
  const errors = [];
  const seenUnitIds = new Set();
  const seenQuestionIds = new Set();
  const seenPrompts = new Set();

  for (const unit of unitFiles) {
    if (!unit || typeof unit !== "object") continue;
    if (seenUnitIds.has(unit.unitId)) {
      errors.push(`Duplicate unitId across files: "${unit.unitId}"`);
    }
    seenUnitIds.add(unit.unitId);

    const mcqs = unit.payload ? collectMcqs(unit.payload) : [];
    for (const q of mcqs) {
      if (seenQuestionIds.has(q.id)) {
        errors.push(`Duplicate question id across stage: "${q.id}"`);
      }
      seenQuestionIds.add(q.id);
      const norm = q.prompt.trim().toLowerCase();
      if (seenPrompts.has(norm)) {
        errors.push(`Duplicate question prompt across stage: "${q.prompt}"`);
      }
      seenPrompts.add(norm);
    }
  }

  return errors;
}

export function validateStageDirectory(unitFiles, spec, extraApprovedWords = []) {
  const unitReports = unitFiles.map((u) => validateUnitFile(u, spec, extraApprovedWords));
  const crossErrors = detectCrossUnitDuplicates(unitFiles);
  const summary = {
    total: unitReports.length,
    ok: unitReports.filter((r) => r.status === "ok").length,
    needsReview: unitReports.filter((r) => r.status === "needs_review").length,
    failed:
      unitReports.filter((r) => r.status === "failed").length + (crossErrors.length > 0 ? 1 : 0),
    crossErrors,
  };
  return { summary, unitReports };
}

export function buildReviewMarkdown({ stageId, validationResult, apiCalls = 0, cacheHits = 0 }) {
  const lines = [
    `# Content Review Report — ${stageId}`,
    "",
    `- Generated at: ${new Date().toISOString()}`,
    `- Units checked: ${validationResult.summary.total}`,
    `- Status counts: **${validationResult.summary.ok} ok**, **${validationResult.summary.needsReview} needs_review**, **${validationResult.summary.failed} failed**`,
    `- Gemini calls: ${apiCalls} live | ${cacheHits} cache hits`,
    "",
    "> All generated items start with `reviewStatus: " +
      '"draft"' +
      '`. Manually set `reviewStatus` to `"approved"` before running the production loader.',
    "",
  ];

  if (validationResult.summary.crossErrors.length > 0) {
    lines.push("## Cross-Unit Issues", "");
    for (const err of validationResult.summary.crossErrors) {
      lines.push(`- **failed**: ${err}`);
    }
    lines.push("");
  }

  lines.push(
    "## Unit Summary",
    "",
    "| Unit ID | Kind | Review Status | Validator Status | Details |",
    "| --- | --- | --- | --- | --- |",
  );

  for (const r of validationResult.unitReports) {
    const reasons = [...r.errors, ...r.warnings];
    const detail = reasons.length > 0 ? reasons.join("; ") : "All checks passed";
    lines.push(
      `| \`${r.unitId}\` | \`${r.kind}\` | \`${r.reviewStatus}\` | **${r.status}** | ${detail.replace(/\|/g, "/")} |`,
    );
  }

  lines.push("", "## Detailed Checks", "");
  for (const r of validationResult.unitReports) {
    lines.push(`### ${r.unitId} (\`${r.kind}\`) — \`${r.status}\``);
    lines.push(`- reviewStatus: \`${r.reviewStatus}\``);
    if (r.metrics && Object.keys(r.metrics).length > 0) {
      lines.push(`- metrics: \`${JSON.stringify(r.metrics)}\``);
    }
    if (r.errors.length > 0) {
      for (const e of r.errors) lines.push(`- [FAILED] ${e}`);
    }
    if (r.warnings.length > 0) {
      for (const w of r.warnings) lines.push(`- [NEEDS_REVIEW] ${w}`);
    }
    if (r.errors.length === 0 && r.warnings.length === 0) {
      lines.push(
        "- [OK] Schema, approved vocabulary, A1 sentence length, duplicates, and arabicHint rules passed.",
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
