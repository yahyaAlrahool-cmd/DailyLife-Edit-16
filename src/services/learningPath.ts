/**
 * Typed Learning Path service layer.
 * Follows AGENTS.md: components call this service, never database clients directly.
 * Currently backed by the local MOCK provider when VITE_ENABLE_LEARNING_PATH_MOCK=true.
 * No secrets live in client code; live AI tutor calls will move to server functions once DB/backend steps begin.
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  buildAiCacheKey,
  DEFAULT_AI_DAILY_LIMIT,
  getOrInitQuotaState,
  runWithAiQuota,
  type AiQuotaStorage,
} from "@/lib/path/ai-quota";
import { A1_STAGES } from "@/content/a1";
import { A2_STAGES } from "@/content/a2";
import { B1_STAGES } from "@/content/b1";
import { B2_STAGES } from "@/content/b2";
import { isCardDue, reviewPathFsrsCard, type FsrsRatingLabel } from "@/lib/path/fsrs";
import { buildA1ProfileSummary, deriveWeakestSkills, type A1ProfileSummary } from "@/lib/path/a1-profile";
import { scheduleLearningDay } from "@/lib/path/scheduler";
import { getRegisteredStoriesByStage } from "@/content/stories";
import { applyStoryPackageToStage } from "@/lib/path/stories-pipeline";
import { getApprovedGeneratedStages } from "@/lib/path-content-loader";
import { MOCK_INITIAL_FSRS_CARDS, MOCK_STAGES } from "@/lib/path-mock";
import {
  aiQuotaStateSchema,
  boardCardSchema,
  fsrsCardRecordSchema,
  learnerSummaryForAiSchema,
  placementAttemptSchema,
  type AiQuotaState,
  type BoardCard,
  type FsrsCardRecord,
  type LearnerSummaryForAi,
  type PlacementAttempt,
  type SchedulerOutput,
  type SkillKey,
  type StageDefinition,
  type StageUnit,
} from "./learningPath.schemas";

const MOCK_STORAGE_KEY = "dh-learning-path-mock-v1";
const MOCK_AI_CACHE_KEY = "dh-learning-path-ai-cache-v1";

export function resolveLearningPathEnabled(env: {
  DEV?: unknown;
  VITE_ENABLE_LEARNING_PATH_MOCK?: unknown;
}): boolean {
  if (env.DEV === true) return true;
  const flag = env.VITE_ENABLE_LEARNING_PATH_MOCK;
  return flag === "true" || flag === true;
}

export function isLearningPathEnabled(): boolean {
  return resolveLearningPathEnabled({
    DEV: import.meta.env.DEV,
    VITE_ENABLE_LEARNING_PATH_MOCK: import.meta.env["VITE_ENABLE_LEARNING_PATH_MOCK"],
  });
}

const learningPathStateSchema = z.object({
  activeStageId: z.string().default("A1-1"),
  dailyBudgetMin: z.number().int().min(30).max(360).default(60),
  minutesStudiedToday: z.number().int().nonnegative().default(0),
  completedTodayUnitIds: z.array(z.string()).default([]),
  completedUnitIds: z.array(z.string()).default([]),
  unitScores: z.record(z.string(), z.number().min(0).max(100)).default({}),
  personalWordIds: z.array(z.string()).max(3).default([]),
  practiceQueueWordIds: z.array(z.string()).default([]),
  showArabicHints: z.boolean().default(true),
  missedDaysSinceLastStudy: z.number().int().nonnegative().default(0),
  placementAttempt: placementAttemptSchema.nullable().default(null),
  fsrsCards: z.array(fsrsCardRecordSchema).default([]),
  lastStudyUtcDay: z.string().default(() => new Date().toISOString().slice(0, 10)),
  aiQuota: aiQuotaStateSchema.nullable().default(null),
  devUnlockAllStages: z.boolean().default(false),
});

export type LearningPathState = z.infer<typeof learningPathStateSchema>;

function defaultMockState(): LearningPathState {
  const today = new Date().toISOString().slice(0, 10);
  return learningPathStateSchema.parse({
    activeStageId: "A1-1",
    dailyBudgetMin: 60,
    minutesStudiedToday: 0,
    completedTodayUnitIds: [],
    completedUnitIds: [],
    unitScores: {},
    personalWordIds: [],
    practiceQueueWordIds: [],
    showArabicHints: true,
    missedDaysSinceLastStudy: 0,
    placementAttempt: null,
    fsrsCards: MOCK_INITIAL_FSRS_CARDS,
    lastStudyUtcDay: today,
    aiQuota: null,
    devUnlockAllStages: false,
  });
}

let memoryFallbackState: LearningPathState | null = null;
const memoryAiCache = new Map<string, unknown>();

function loadState(): LearningPathState {
  if (typeof window === "undefined") {
    memoryFallbackState ??= defaultMockState();
    return memoryFallbackState;
  }
  try {
    const raw = window.localStorage.getItem(MOCK_STORAGE_KEY);
    if (!raw) {
      const fresh = defaultMockState();
      window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = learningPathStateSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      const today = new Date().toISOString().slice(0, 10);
      if (parsed.data.lastStudyUtcDay !== today) {
        const rolled = {
          ...parsed.data,
          minutesStudiedToday: 0,
          completedTodayUnitIds: [],
          lastStudyUtcDay: today,
        };
        saveState(rolled);
        return rolled;
      }
      return parsed.data;
    }
  } catch {
    // ignore corrupted localStorage in mock mode
  }
  const fresh = defaultMockState();
  saveState(fresh);
  return fresh;
}

function saveState(next: LearningPathState): LearningPathState {
  const validated = learningPathStateSchema.parse(next);
  memoryFallbackState = validated;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(validated));
    } catch {
      // ignore quota exceeded on localStorage
    }
  }
  return validated;
}

function createLocalAiStorage(): AiQuotaStorage {
  const readCacheMap = (): Record<string, unknown> => {
    if (typeof window === "undefined") {
      return Object.fromEntries(memoryAiCache.entries());
    }
    try {
      const raw = window.localStorage.getItem(MOCK_AI_CACHE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  return {
    getQuotaState: () => loadState().aiQuota,
    saveQuotaState: (quota) => {
      const cur = loadState();
      saveState({ ...cur, aiQuota: quota });
    },
    getCachedResponse: <T>(key: string) => {
      if (typeof window === "undefined") {
        return (memoryAiCache.get(key) as T | undefined) ?? null;
      }
      const map = readCacheMap();
      return (map[key] as T | undefined) ?? null;
    },
    setCachedResponse: <T>(key: string, value: T) => {
      if (typeof window === "undefined") {
        memoryAiCache.set(key, value);
        return;
      }
      try {
        const map = readCacheMap();
        map[key] = value;
        window.localStorage.setItem(MOCK_AI_CACHE_KEY, JSON.stringify(map));
      } catch {
        // ignore
      }
    },
  };
}

export const LEARNING_PATH_QUERY_KEY = ["learning-path", "state"] as const;

export function learningPathQueryOptions() {
  return queryOptions({
    queryKey: LEARNING_PATH_QUERY_KEY,
    queryFn: () => loadState(),
    staleTime: Infinity,
  });
}

export function syncLearningPathCache(
  queryClient: QueryClient,
  next: LearningPathState,
): LearningPathState {
  queryClient.setQueryData(LEARNING_PATH_QUERY_KEY, next);
  return next;
}

export function getLearningPathState(): LearningPathState {
  return loadState();
}

export function getStages(): StageDefinition[] {
  const state = loadState();
  const completed = new Set(state.completedUnitIds);
  const generatedById = getApprovedGeneratedStages();
  const storyByStage = getRegisteredStoriesByStage();
  const baseCatalog: StageDefinition[] = [
    ...A1_STAGES,
    ...A2_STAGES,
    ...B1_STAGES,
    ...B2_STAGES,
    ...MOCK_STAGES.filter(
      (s) => s.level !== "A1" && s.level !== "A2" && s.level !== "B1" && s.level !== "B2",
    ),
  ];
  const merged = baseCatalog.map((stage) => generatedById.get(stage.id) ?? stage);
  for (const [id, stage] of generatedById.entries()) {
    if (!merged.some((m) => m.id === id)) {
      merged.push(stage);
    }
  }
  return merged.map((stage) => {
    const storyPkg = storyByStage.get(stage.id);
    const resolvedStage = storyPkg ? applyStoryPackageToStage(stage, storyPkg) : stage;
    return {
      ...resolvedStage,
      units: resolvedStage.units.map((u) => ({
        ...u,
        completed: completed.has(u.id),
      })),
    };
  });
}

export function getStageById(stageId: string): StageDefinition | null {
  return getStages().find((s) => s.id === stageId) ?? null;
}

export function getUnitById(unitId: string): { stage: StageDefinition; unit: StageUnit } | null {
  for (const stage of getStages()) {
    const unit = stage.units.find((u) => u.id === unitId);
    if (unit) return { stage, unit };
  }
  return null;
}

export function computeTodaySchedule(state: LearningPathState = loadState()): SchedulerOutput {
  const stage = getStageById(state.activeStageId) ?? getStages()[0];
  if (!stage) {
    return scheduleLearningDay({
      dailyBudgetMin: state.dailyBudgetMin,
      minutesStudiedToday: state.minutesStudiedToday,
      completedTodayUnitIds: state.completedTodayUnitIds,
      weakestSkills: ["listening", "speaking"],
      dueReviewUnits: [],
      coreStageUnits: [],
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: state.missedDaysSinceLastStudy,
    });
  }

  const dueCount = state.fsrsCards.filter((c) => isCardDue(c)).length;
  const hasCompletedUnit = state.completedUnitIds.length > 0;
  const dueReviewUnits: StageUnit[] =
    hasCompletedUnit && dueCount > 0 && !state.completedTodayUnitIds.includes("daily-fsrs-review")
      ? [
          {
            id: "daily-fsrs-review",
            stageId: stage.id,
            orderIndex: 0,
            prerequisiteUnitIds: [],
            kind: "fsrs_review",
            priorityBucket: "due_review",
            skillFocus: "vocabulary",
            title: `FSRS Review (${dueCount} due)`,
            estimatedMin: Math.min(15, Math.max(5, dueCount * 5)),
            completed: false,
            dueCount,
            payload: {
              kind: "fsrs_review",
              itemTypes: ["word", "phrase", "block"],
              targetCount: dueCount,
            },
          },
        ]
      : [];

  const weakestSkills: SkillKey[] = deriveWeakestSkills(
    {
      unitScores: state.unitScores,
      placementAttempt: state.placementAttempt,
    },
    getStages(),
  );

  const coreStageUnits = stage.units.filter((u) => u.priorityBucket === "core_stage");
  const enrichmentUnits = stage.units.filter((u) => u.priorityBucket !== "core_stage");

  return scheduleLearningDay({
    dailyBudgetMin: state.dailyBudgetMin,
    minutesStudiedToday: state.minutesStudiedToday,
    completedTodayUnitIds: state.completedTodayUnitIds,
    weakestSkills,
    dueReviewUnits,
    coreStageUnits,
    enrichmentUnits,
    breakEveryMin: 75,
    breakDurationMin: 10,
    missedDaysSinceLastStudy: state.missedDaysSinceLastStudy,
  });
}

export function updateDailyBudget(minutes: number): LearningPathState {
  const clamped = Math.max(30, Math.min(360, Math.round(minutes)));
  const cur = loadState();
  return saveState({ ...cur, dailyBudgetMin: clamped });
}

export function toggleArabicHints(show: boolean): LearningPathState {
  const cur = loadState();
  return saveState({ ...cur, showArabicHints: show });
}

export function setActiveStage(stageId: string): LearningPathState {
  const cur = loadState();
  return saveState({ ...cur, activeStageId: stageId });
}

export function setMissedDaysSimulation(days: number): LearningPathState {
  const cur = loadState();
  return saveState({ ...cur, missedDaysSinceLastStudy: Math.max(0, Math.round(days)) });
}

export function savePlacementAttempt(attempt: PlacementAttempt): LearningPathState {
  const cur = loadState();
  const parsed = placementAttemptSchema.parse(attempt);
  const nextStage = getStageById(parsed.overallStartStage)
    ? parsed.overallStartStage
    : cur.activeStageId;
  return saveState({
    ...cur,
    placementAttempt: parsed,
    activeStageId: nextStage,
  });
}

export function completeStageUnit(
  unitId: string,
  estimatedMin: number,
  scorePct?: number,
): LearningPathState {
  const cur = loadState();
  const completedSet = new Set(cur.completedUnitIds);
  const isCoreUnit = unitId !== "daily-fsrs-review";
  if (isCoreUnit) completedSet.add(unitId);

  const todaySet = new Set(cur.completedTodayUnitIds);
  const addedMinutes = todaySet.has(unitId) ? 0 : estimatedMin;
  todaySet.add(unitId);

  const unitScores = { ...cur.unitScores };
  if (scorePct !== undefined) {
    unitScores[unitId] = Math.max(0, Math.min(100, Math.round(scorePct)));
  }

  return saveState({
    ...cur,
    completedUnitIds: [...completedSet],
    completedTodayUnitIds: [...todaySet],
    minutesStudiedToday: cur.minutesStudiedToday + addedMinutes,
    unitScores,
    missedDaysSinceLastStudy: 0,
  });
}

export function addPersonalWord(
  wordId: string,
  alsoPractice = false,
): {
  ok: boolean;
  reason?: "limit_reached";
  state: LearningPathState;
} {
  const cur = loadState();
  const personalSet = new Set(cur.personalWordIds);
  const practiceSet = new Set(cur.practiceQueueWordIds);

  if (!personalSet.has(wordId) && personalSet.size >= 3) {
    return { ok: false, reason: "limit_reached", state: cur };
  }
  personalSet.add(wordId);
  if (alsoPractice) practiceSet.add(wordId);

  const next = saveState({
    ...cur,
    personalWordIds: [...personalSet],
    practiceQueueWordIds: [...practiceSet],
  });
  return { ok: true, state: next };
}

export function queueWordForPractice(wordId: string): LearningPathState {
  const cur = loadState();
  const practiceSet = new Set(cur.practiceQueueWordIds);
  practiceSet.add(wordId);
  return saveState({ ...cur, practiceQueueWordIds: [...practiceSet] });
}

export function reviewFsrsItem(cardId: string, rating: FsrsRatingLabel): LearningPathState {
  const cur = loadState();
  const nextCards = cur.fsrsCards.map((c) =>
    c.id === cardId ? reviewPathFsrsCard(c, rating, new Date()) : c,
  );
  return saveState({ ...cur, fsrsCards: nextCards });
}

export function resetMockLearningPath(): LearningPathState {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(MOCK_STORAGE_KEY);
    window.localStorage.removeItem(MOCK_AI_CACHE_KEY);
  }
  memoryAiCache.clear();
  return saveState(defaultMockState());
}

export function unlockAllMockStages(): LearningPathState {
  const cur = loadState();
  if (import.meta.env.DEV !== true) return cur;
  return saveState({ ...cur, devUnlockAllStages: true });
}

export function getAiQuotaSnapshot(dailyLimit = DEFAULT_AI_DAILY_LIMIT): AiQuotaState {
  const storage = createLocalAiStorage();
  const today = new Date().toISOString().slice(0, 10);
  return getOrInitQuotaState(storage, today, dailyLimit);
}

export function getLearningPathProfileSummary(
  state: LearningPathState = loadState(),
): A1ProfileSummary {
  return buildA1ProfileSummary(
    {
      completedUnitIds: state.completedUnitIds,
      unitScores: state.unitScores,
      placementAttempt: state.placementAttempt,
    },
    getStages(),
  );
}

export function buildCompactLearnerSummary(
  state: LearningPathState = loadState(),
): LearnerSummaryForAi {
  const profileSummary = getLearningPathProfileSummary(state);
  const skillLevels: LearnerSummaryForAi["skillLevels"] = {};
  if (state.placementAttempt) {
    const p = state.placementAttempt.skillProfile;
    if (p.reading) skillLevels.reading = p.reading.band;
    if (p.listening) skillLevels.listening = p.listening.band;
    if (p.grammar) skillLevels.grammar = p.grammar.band;
    if (p.vocabulary) skillLevels.vocabulary = p.vocabulary.band;
    if (p.speaking) skillLevels.speaking = p.speaking.band;
    if (p.writing) skillLevels.writing = p.writing.band;
  }
  // Override or supplement skillLevels with observed stage-test performance
  for (const [skill, score] of Object.entries(profileSummary.perSkillScores)) {
    if (score) {
      skillLevels[skill as SkillKey] = score.band;
    }
  }

  const weakSkills: SkillKey[] = profileSummary.weakestSkills.slice(0, 2);

  return learnerSummaryForAiSchema.parse({
    stageCode: state.activeStageId,
    skillLevels,
    weakSkills,
    topErrorTypes: ["polite request word order", "article a/the"],
    targetWords: ["market", "bread", "fresh", "looking for"],
    interests: ["everyday shopping", "short stories"],
  });
}

export function simulateAi429Cooldown(): AiQuotaState {
  const storage = createLocalAiStorage();
  const today = new Date().toISOString().slice(0, 10);
  const cur = getOrInitQuotaState(storage, today, DEFAULT_AI_DAILY_LIMIT);
  const next = aiQuotaStateSchema.parse({
    ...cur,
    restingUntilIso: new Date(Date.now() + 15 * 60_000).toISOString(),
    lastErrorKind: "rate_limit_429",
  });
  storage.saveQuotaState(next);
  return next;
}

/**
 * Mock AI Tutor whiteboard response (runs through real quota + cache gate).
 * In production after DB/server setup, execute() calls a server function invoking Gemini Flash-Lite.
 */
export async function askMockTutorWhiteboard(
  prompt: string,
): Promise<
  | { status: "ok"; replyText: string; cards: BoardCard[]; fromCache: boolean; quota: AiQuotaState }
  | { status: "resting"; fallbackMessage: string; quota: AiQuotaState }
> {
  const state = loadState();
  const summary = buildCompactLearnerSummary(state);
  const storage = createLocalAiStorage();
  const cacheKey = buildAiCacheKey({
    kind: "tutor_whiteboard",
    stageCode: summary.stageCode,
    promptOrInput: prompt,
    summaryHash: summary.weakSkills.join(","),
  });

  const res = await runWithAiQuota<{ replyText: string; cards: BoardCard[] }>({
    storage,
    cacheKey,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
    execute: async () => {
      const lower = prompt.toLowerCase();
      const card: BoardCard =
        lower.includes("want") || lower.includes("polite")
          ? {
              id: `ai-card-${Date.now()}`,
              kind: "comparison",
              title: "Polite vs. Direct (Tutor Whiteboard)",
              leftLabel: "Polite in a Shop",
              rightLabel: "Casual / Direct",
              rows: [
                {
                  left: "Can I have warm bread, please?",
                  right: "I want bread.",
                  difference: "Use 'Can I have' with shopkeepers.",
                },
                {
                  left: "I'd like a small cup of tea.",
                  right: "Give me tea.",
                  difference: "'I'd like' is polite and clear.",
                },
              ],
            }
          : {
              id: `ai-card-${Date.now()}`,
              kind: "explanation",
              title: `Stage ${summary.stageCode} Tip`,
              ruleSummary:
                "Keep sentences short: Subject + Verb + Object, and add 'please' at the end of a request.",
              examples: [
                {
                  en: "I'm looking for fresh bread.",
                  highlight: "looking for",
                  note: "Searching in a store",
                },
                {
                  en: "Can I have cold water, please?",
                  highlight: "Can I have",
                  note: "Polite request",
                },
              ],
              arabicHint: null,
            };

      const validated = boardCardSchema.parse(card);
      return {
        ok: true,
        data: {
          replyText: `Here is a quick whiteboard card for "${prompt.trim()}" grounded in Stage ${summary.stageCode}.`,
          cards: [validated],
        },
      };
    },
  });

  if (res.status === "resting") return res;
  return {
    status: "ok",
    replyText: res.data.replyText,
    cards: res.data.cards,
    fromCache: res.fromCache,
    quota: res.quota,
  };
}

export type WritingCorrectionResult = {
  correctedText: string;
  issues: Array<{ span: string; fix: string; reason: string }>;
  praise: string;
  passedRubric: boolean;
};

/**
 * Mock Writing Corrector routed through the same quota + cache gate.
 * Uses deterministic plain-code checks so zero hallucinations are introduced.
 */
export async function correctWritingMock(input: {
  draft: string;
  targetBlocks: readonly string[];
  minWords: number;
}): Promise<
  | { status: "ok"; correction: WritingCorrectionResult; fromCache: boolean; quota: AiQuotaState }
  | { status: "resting"; fallbackMessage: string; quota: AiQuotaState }
> {
  const state = loadState();
  const summary = buildCompactLearnerSummary(state);
  const storage = createLocalAiStorage();
  const cacheKey = buildAiCacheKey({
    kind: "writing_correction",
    stageCode: summary.stageCode,
    promptOrInput: input.draft,
  });

  const res = await runWithAiQuota<WritingCorrectionResult>({
    storage,
    cacheKey,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
    execute: async () => {
      const trimmed = input.draft.trim();
      const words = trimmed.split(/\s+/).filter(Boolean);
      const issues: WritingCorrectionResult["issues"] = [];

      let corrected = trimmed;
      if (/\bi\b/.test(corrected)) {
        issues.push({
          span: "lowercase 'i'",
          fix: "Capitalize 'I'",
          reason: "The pronoun 'I' is always capitalized in English.",
        });
        corrected = corrected.replace(/\bi\b/g, "I");
      }
      if (corrected.length > 0 && !/[.!?]$/.test(corrected)) {
        issues.push({
          span: "missing ending punctuation",
          fix: "Add '.' or '?' at the end",
          reason: "Every sentence needs ending punctuation so readers know where it stops.",
        });
        corrected = `${corrected}.`;
      }
      if (corrected.length > 0 && /^[a-z]/.test(corrected)) {
        issues.push({
          span: "lowercase start",
          fix: "Start with a capital letter",
          reason: "Begin the first sentence with an uppercase letter.",
        });
        corrected = corrected.charAt(0).toUpperCase() + corrected.slice(1);
      }
      if (words.length < input.minWords) {
        issues.push({
          span: `${words.length} words`,
          fix: `Write at least ${input.minWords} words`,
          reason: `Add one more detail (for example what you buy or drink) to reach ${input.minWords} words.`,
        });
      }
      const usedBlock = input.targetBlocks.some((b) =>
        trimmed.toLowerCase().includes(b.toLowerCase()),
      );
      if (!usedBlock && input.targetBlocks.length > 0) {
        issues.push({
          span: "missing sentence block",
          fix: `Include one target block such as "${input.targetBlocks[0]}"`,
          reason: "Practicing today's sentence blocks helps make requests natural.",
        });
      }

      return {
        ok: true,
        data: {
          correctedText: corrected || "I walk to the small market. Can I have fresh bread, please?",
          issues,
          praise:
            issues.length === 0
              ? "Clean capitalization, punctuation, length, and block usage!"
              : "Good effort — fix the items below and rewrite cleanly.",
          passedRubric: issues.length === 0,
        },
      };
    },
  });

  if (res.status === "resting") return res;
  return {
    status: "ok",
    correction: res.data,
    fromCache: res.fromCache,
    quota: res.quota,
  };
}

export function evaluateStageTestPass(unitScores: Record<string, number>, stage: StageDefinition) {
  const testParts = stage.units.filter((u) => u.kind.startsWith("stage_test_"));
  const scores = testParts.map((u) => ({
    unitId: u.id,
    title: u.title,
    skill: u.skillFocus,
    scorePct: unitScores[u.id] ?? null,
  }));
  const completedAll = scores.every((s) => s.scorePct !== null);
  const numericScores = scores.map((s) => s.scorePct ?? 0);
  const overallPct =
    numericScores.length > 0
      ? Math.round(numericScores.reduce((a, b) => a + b, 0) / numericScores.length)
      : 0;
  const minSkillOk = scores.every((s) => (s.scorePct ?? 0) >= 60);
  const passed = completedAll && overallPct >= 80 && minSkillOk;

  return {
    completedAll,
    overallPct,
    minOverallRequired: 80,
    minSkillRequired: 60,
    minSkillOk,
    passed,
    parts: scores,
  };
}
