import { A1_STAGE_CONTENTS } from "@/content/a1";
import { countWordsInSentence, splitIntoSentences } from "@/lib/path/stage-builder";

export const CONTENT_REVIEW_STORAGE_KEY = "dh-content-review-v1";

export type ReviewStatus = "pending" | "approved" | "needs_fix" | "rejected";
export type StageReviewStatus = "draft" | "approved";

export type ReviewDecision = {
  status: ReviewStatus;
  note: string;
  updatedAt: string;
};

export type ReviewStore = {
  version: 1;
  items: Record<string, ReviewDecision>;
};

export type ReviewMcqLike = {
  id: string;
  prompt: string;
  options: readonly string[];
  correctAnswer: string;
  explanation: string;
  arabicHint?: string | null;
};

export type ReviewableStageContent = {
  id: string;
  title: string;
  arabicHint: string | null;
  grammar: {
    quizItems: readonly ReviewMcqLike[];
  };
  story: {
    comprehensionQuestions: readonly ReviewMcqLike[];
    finalCheckQuestion: ReviewMcqLike;
  };
  reading: {
    comprehensionQuestions: readonly ReviewMcqLike[];
  };
  stageTest: {
    reading: { setA: readonly ReviewMcqLike[]; setB: readonly ReviewMcqLike[] };
    listening: { setA: readonly ReviewMcqLike[]; setB: readonly ReviewMcqLike[] };
    grammar_vocab: { setA: readonly ReviewMcqLike[]; setB: readonly ReviewMcqLike[] };
    writing: { setA: readonly ReviewMcqLike[]; setB: readonly ReviewMcqLike[] };
    speaking: { setA: readonly ReviewMcqLike[]; setB: readonly ReviewMcqLike[] };
  };
};

export type ReviewQuestionItem = {
  itemKey: string;
  stageId: string;
  stageTitle: string;
  area: string;
  areaLabel: string;
  questionId: string;
  prompt: string;
  options: readonly string[];
  correctAnswer: string;
  explanation: string;
  arabicHint: string | null;
};

export type ItemAutoChecks = {
  exactlyOneCorrectOption: boolean;
  noDuplicateOptions: boolean;
  answerInOptions: boolean;
  notDuplicatedElsewhere: boolean;
  sentenceLengthOk: boolean;
  arabicHintNull: boolean;
  allPassed: boolean;
  failures: string[];
};

const registeredExtraStages: ReviewableStageContent[] = [];

export function registerReviewableStages(stages: readonly ReviewableStageContent[]): void {
  for (const st of stages) {
    if (!registeredExtraStages.some((existing) => existing.id === st.id)) {
      registeredExtraStages.push(st);
    }
  }
}

export function getAllReviewableStageContents(): readonly ReviewableStageContent[] {
  const byId = new Map<string, ReviewableStageContent>();
  for (const st of A1_STAGE_CONTENTS) {
    byId.set(st.id, st);
  }
  for (const st of registeredExtraStages) {
    byId.set(st.id, st);
  }
  return [...byId.values()];
}

function normalizePrompt(prompt: string): string {
  return prompt.trim().toLowerCase().replace(/\s+/g, " ");
}

export function extractReviewItems(
  stages: readonly ReviewableStageContent[] = getAllReviewableStageContents(),
): ReviewQuestionItem[] {
  const items: ReviewQuestionItem[] = [];

  for (const st of stages) {
    const pushQ = (area: string, areaLabel: string, q: ReviewMcqLike) => {
      items.push({
        itemKey: `${st.id}:${area}:${q.id}`,
        stageId: st.id,
        stageTitle: st.title,
        area,
        areaLabel,
        questionId: q.id,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        arabicHint: q.arabicHint !== undefined ? q.arabicHint : st.arabicHint,
      });
    };

    for (const q of st.grammar.quizItems) pushQ("grammar", "Grammar Quiz", q);
    for (const q of st.story.comprehensionQuestions) {
      pushQ("listening_guided", "Listening Comprehension", q);
    }
    pushQ("listening_final", "Listening Final Check", st.story.finalCheckQuestion);
    for (const q of st.reading.comprehensionQuestions) {
      pushQ("reading", "Reading Comprehension", q);
    }

    const parts = [
      ["reading", "Stage Test · Reading"],
      ["listening", "Stage Test · Listening"],
      ["grammar_vocab", "Stage Test · Grammar & Vocab"],
      ["writing", "Stage Test · Writing"],
      ["speaking", "Stage Test · Speaking"],
    ] as const;

    for (const [partKey, partLabel] of parts) {
      const part = st.stageTest[partKey];
      for (const q of part.setA) pushQ(`test_${partKey}_A`, `${partLabel} (Set A)`, q);
      for (const q of part.setB) pushQ(`test_${partKey}_B`, `${partLabel} (Set B)`, q);
    }
  }

  return items;
}

export function computePromptCounts(items: readonly ReviewQuestionItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const it of items) {
    const norm = normalizePrompt(it.prompt);
    counts.set(norm, (counts.get(norm) ?? 0) + 1);
  }
  return counts;
}

export function runItemAutoChecks(
  item: ReviewQuestionItem,
  allItems: readonly ReviewQuestionItem[],
  precomputedCounts?: ReadonlyMap<string, number>,
): ItemAutoChecks {
  const counts = precomputedCounts ?? computePromptCounts(allItems);
  const answerInOptions = item.options.includes(item.correctAnswer);
  const exactlyOneCorrectOption =
    item.options.filter((o) => o === item.correctAnswer).length === 1;
  const trimmedOptions = item.options.map((o) => o.trim());
  const noDuplicateOptions = new Set(trimmedOptions).size === trimmedOptions.length;
  const notDuplicatedElsewhere = (counts.get(normalizePrompt(item.prompt)) ?? 0) <= 1;
  const sentences = splitIntoSentences(item.prompt);
  const sentenceLengthOk =
    sentences.length > 0 && sentences.every((s) => countWordsInSentence(s) <= 12);
  const arabicHintNull = item.arabicHint === null;

  const failures: string[] = [];
  if (!exactlyOneCorrectOption) failures.push("Must have exactly one correct option");
  if (!noDuplicateOptions) failures.push("Duplicate options found");
  if (!answerInOptions) failures.push("Correct answer missing from options");
  if (!notDuplicatedElsewhere) failures.push("Question prompt duplicated elsewhere");
  if (!sentenceLengthOk) failures.push("Sentence exceeds 12 words");
  if (!arabicHintNull) failures.push("arabicHint must be null");

  return {
    exactlyOneCorrectOption,
    noDuplicateOptions,
    answerInOptions,
    notDuplicatedElsewhere,
    sentenceLengthOk,
    arabicHintNull,
    allPassed: failures.length === 0,
    failures,
  };
}

let memoryReviewStore: ReviewStore = { version: 1, items: {} };

export function loadReviewStore(): ReviewStore {
  if (typeof window === "undefined") return memoryReviewStore;
  try {
    const raw = window.localStorage.getItem(CONTENT_REVIEW_STORAGE_KEY);
    if (!raw) return { version: 1, items: {} };
    const parsed = JSON.parse(raw) as Partial<ReviewStore>;
    if (parsed && parsed.version === 1 && parsed.items && typeof parsed.items === "object") {
      memoryReviewStore = { version: 1, items: parsed.items };
      return memoryReviewStore;
    }
  } catch {
    // ignore malformed localStorage
  }
  return { version: 1, items: {} };
}

export function saveReviewStore(store: ReviewStore): ReviewStore {
  memoryReviewStore = store;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CONTENT_REVIEW_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // ignore quota errors
    }
  }
  return store;
}

export function clearReviewStore(): ReviewStore {
  memoryReviewStore = { version: 1, items: {} };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(CONTENT_REVIEW_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return memoryReviewStore;
}

export function setReviewDecision(
  itemKey: string,
  status: ReviewStatus,
  note = "",
  nowIso: string = new Date().toISOString(),
): ReviewStore {
  const cur = loadReviewStore();
  const next: ReviewStore = {
    version: 1,
    items: {
      ...cur.items,
      [itemKey]: {
        status,
        note,
        updatedAt: nowIso,
      },
    },
  };
  return saveReviewStore(next);
}

export function approveAllInStage(
  stageId: string,
  items: readonly ReviewQuestionItem[] = extractReviewItems(),
  nowIso: string = new Date().toISOString(),
): ReviewStore {
  const cur = loadReviewStore();
  const nextItems = { ...cur.items };
  for (const it of items) {
    if (it.stageId === stageId) {
      const existing = nextItems[it.itemKey];
      nextItems[it.itemKey] = {
        status: "approved",
        note: existing?.note ?? "",
        updatedAt: nowIso,
      };
    }
  }
  return saveReviewStore({ version: 1, items: nextItems });
}

export function getStageReviewStatus(
  stageId: string,
  store: ReviewStore = loadReviewStore(),
  allItems: readonly ReviewQuestionItem[] = extractReviewItems(),
): StageReviewStatus {
  const stageItems = allItems.filter((it) => it.stageId === stageId);
  if (stageItems.length === 0) return "draft";
  const counts = computePromptCounts(allItems);

  for (const it of stageItems) {
    const decision = store.items[it.itemKey];
    if (!decision || decision.status !== "approved") {
      return "draft";
    }
    const checks = runItemAutoChecks(it, allItems, counts);
    if (!checks.allPassed) {
      return "draft";
    }
  }
  return "approved";
}

export type ReviewReportItem = {
  itemKey: string;
  stageId: string;
  areaLabel: string;
  questionId: string;
  prompt: string;
  correctAnswer: string;
  status: ReviewStatus;
  note: string;
  autoCheckFailures: string[];
};

export type ReviewReportJson = {
  generatedAt: string;
  storageKey: string;
  stageSummary: Array<{
    stageId: string;
    status: StageReviewStatus;
    total: number;
    approved: number;
    needsFix: number;
    rejected: number;
    pending: number;
  }>;
  flaggedItems: ReviewReportItem[];
};

export function buildReviewReportJson(
  items: readonly ReviewQuestionItem[] = extractReviewItems(),
  store: ReviewStore = loadReviewStore(),
  nowIso: string = new Date().toISOString(),
): ReviewReportJson {
  const counts = computePromptCounts(items);
  const stageOrder: string[] = [];
  for (const it of items) {
    if (!stageOrder.includes(it.stageId)) stageOrder.push(it.stageId);
  }

  const stageSummary = stageOrder.map((stageId) => {
    const stageItems = items.filter((it) => it.stageId === stageId);
    let approved = 0;
    let needsFix = 0;
    let rejected = 0;
    let pending = 0;
    for (const it of stageItems) {
      const status = store.items[it.itemKey]?.status ?? "pending";
      if (status === "approved") approved++;
      else if (status === "needs_fix") needsFix++;
      else if (status === "rejected") rejected++;
      else pending++;
    }
    return {
      stageId,
      status: getStageReviewStatus(stageId, store, items),
      total: stageItems.length,
      approved,
      needsFix,
      rejected,
      pending,
    };
  });

  const flaggedItems: ReviewReportItem[] = [];
  for (const it of items) {
    const decision = store.items[it.itemKey];
    const status: ReviewStatus = decision?.status ?? "pending";
    const checks = runItemAutoChecks(it, items, counts);
    if (status === "needs_fix" || status === "rejected" || !checks.allPassed) {
      flaggedItems.push({
        itemKey: it.itemKey,
        stageId: it.stageId,
        areaLabel: it.areaLabel,
        questionId: it.questionId,
        prompt: it.prompt,
        correctAnswer: it.correctAnswer,
        status,
        note: decision?.note ?? "",
        autoCheckFailures: checks.failures,
      });
    }
  }

  return {
    generatedAt: nowIso,
    storageKey: CONTENT_REVIEW_STORAGE_KEY,
    stageSummary,
    flaggedItems,
  };
}

export function buildReviewReportMarkdown(
  items: readonly ReviewQuestionItem[] = extractReviewItems(),
  store: ReviewStore = loadReviewStore(),
  nowIso: string = new Date().toISOString(),
): string {
  const report = buildReviewReportJson(items, store, nowIso);
  const lines: string[] = [
    "# Daily Hour Content Review Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    "## Stage Summary",
    "",
    "| Stage | Status | Approved | Needs Fix | Rejected | Pending | Total |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const s of report.stageSummary) {
    lines.push(
      `| ${s.stageId} | ${s.status} | ${s.approved} | ${s.needsFix} | ${s.rejected} | ${s.pending} | ${s.total} |`,
    );
  }

  lines.push("", "## Items Needing Attention", "");
  if (report.flaggedItems.length === 0) {
    lines.push("None — no items flagged as needs_fix, rejected, or failing auto-checks.");
  } else {
    for (const f of report.flaggedItems) {
      lines.push(`### ${f.stageId} · ${f.areaLabel} (${f.questionId})`);
      lines.push(`- **Status:** ${f.status}`);
      lines.push(`- **Prompt:** ${f.prompt}`);
      lines.push(`- **Correct Answer:** ${f.correctAnswer}`);
      if (f.note.trim()) lines.push(`- **Reviewer Note:** ${f.note.trim()}`);
      if (f.autoCheckFailures.length > 0) {
        lines.push(`- **Auto-check failures:** ${f.autoCheckFailures.join("; ")}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

export type TutorOutputValidationResult = {
  ok: boolean;
  detectedKind: "chat" | "whiteboard" | "writing" | "speaking" | "unknown";
  failures: string[];
};

const SECRET_OR_PII_PATTERN =
  /(GEMINI_API_KEY|AIza[0-9A-Za-z_-]{20,}|password|credit card|passport number|social security)/i;

/**
 * Validates AI-generated tutor responses before display or review archiving.
 * Enforces structured fields, zero leaked secrets/PII prompts, and concise CEFR bounds.
 */
export function validateTutorGeneratedOutput(raw: unknown): TutorOutputValidationResult {
  const failures: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, detectedKind: "unknown", failures: ["Output must be a JSON object."] };
  }

  const obj = raw as Record<string, unknown>;
  const serialized = JSON.stringify(obj);
  if (SECRET_OR_PII_PATTERN.test(serialized)) {
    failures.push("Contains forbidden secret token or personal-data request.");
  }
  if (serialized.length > 8000) {
    failures.push("Response exceeds maximum compact tutor payload size (8000 chars).");
  }

  let detectedKind: TutorOutputValidationResult["detectedKind"] = "unknown";
  if (typeof obj["correctedText"] === "string" && Array.isArray(obj["errors"])) {
    detectedKind = "writing";
    if (!obj["correctedText"].trim()) failures.push("correctedText must be non-empty.");
    if (typeof obj["rewriteTask"] !== "string" || !obj["rewriteTask"].trim()) {
      failures.push("rewriteTask is required for writing corrections.");
    }
  } else if (typeof obj["score"] === "number" && Array.isArray(obj["wordDiffs"])) {
    detectedKind = "speaking";
    if (obj["score"] < 0 || obj["score"] > 100) failures.push("score must be between 0 and 100.");
    if (!Array.isArray(obj["tips"]) || obj["tips"].length === 0) {
      failures.push("tips must include at least one concise coaching tip.");
    }
  } else if (typeof obj["replyText"] === "string" && Array.isArray(obj["cards"])) {
    detectedKind = "followUpQuestion" in obj || "suggestedWords" in obj ? "chat" : "whiteboard";
    if (!obj["replyText"].trim()) failures.push("replyText must be non-empty.");
    if (detectedKind === "whiteboard" && obj["cards"].length === 0) {
      failures.push("whiteboard response must include at least one BoardCard.");
    }
  } else {
    failures.push("Does not match chat, whiteboard, writing correction, or speaking feedback shape.");
  }

  return {
    ok: failures.length === 0,
    detectedKind,
    failures,
  };
}

