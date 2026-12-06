/**
 * Draft Supabase Learning Path provider implementing the exact same contract as the mock provider.
 * Controlled by LEARNING_PATH_PROVIDER_MODE (default = "mock").
 * DO NOT enable "supabase" mode until db-drafts/path-schema.sql has been reviewed and applied.
 */
import { reviewPathFsrsCard, type FsrsRatingLabel } from "@/lib/path/fsrs";
import { MOCK_INITIAL_FSRS_CARDS } from "@/lib/path-mock";
import type { LearningPathState } from "@/services/learningPath";
import {
  placementAttemptSchema,
  type FsrsCardRecord,
  type PlacementAttempt,
} from "@/services/learningPath.schemas";

export type LearningPathProviderMode = "mock" | "supabase";

/** Single config switch — intentionally fixed to "mock" until DB drafts are approved and applied. */
export const LEARNING_PATH_PROVIDER_MODE: LearningPathProviderMode = "mock";

export function resolveLearningPathProviderMode(env?: {
  VITE_LEARNING_PATH_PROVIDER?: unknown;
}): LearningPathProviderMode {
  return env?.VITE_LEARNING_PATH_PROVIDER === "supabase" ? "supabase" : "mock";
}

export type SupabaseQueryResult<T> = {
  data: T | null;
  error: { message: string } | null;
};

export interface SupabaseTableQuery<Row extends Record<string, unknown>>
  extends PromiseLike<SupabaseQueryResult<Row[]>> {
  select(columns?: string): SupabaseTableQuery<Row>;
  insert(values: Partial<Row> | Partial<Row>[]): SupabaseTableQuery<Row>;
  upsert(
    values: Partial<Row> | Partial<Row>[],
    options?: { onConflict?: string },
  ): SupabaseTableQuery<Row>;
  update(values: Partial<Row>): SupabaseTableQuery<Row>;
  delete(): SupabaseTableQuery<Row>;
  eq(column: string, value: unknown): SupabaseTableQuery<Row>;
  order(column: string, options?: { ascending?: boolean }): SupabaseTableQuery<Row>;
  limit(count: number): SupabaseTableQuery<Row>;
  maybeSingle(): Promise<SupabaseQueryResult<Row>>;
}

export interface SupabaseLikeClient {
  from<Row extends Record<string, unknown> = Record<string, unknown>>(
    table: string,
  ): SupabaseTableQuery<Row>;
}

export interface LearningPathProvider {
  getState(): Promise<LearningPathState>;
  savePlacementAttempt(attempt: PlacementAttempt): Promise<LearningPathState>;
  completeStageUnit(
    unitId: string,
    stageId: string,
    estimatedMin: number,
    scorePct?: number,
  ): Promise<LearningPathState>;
  updateDailyBudget(minutes: number): Promise<LearningPathState>;
  toggleArabicHints(show: boolean): Promise<LearningPathState>;
  setActiveStage(stageId: string): Promise<LearningPathState>;
  addPersonalWord(
    wordId: string,
    alsoPractice?: boolean,
  ): Promise<{ ok: boolean; reason?: "limit_reached"; state: LearningPathState }>;
  queueWordForPractice(wordId: string): Promise<LearningPathState>;
  reviewFsrsItem(cardId: string, rating: FsrsRatingLabel): Promise<LearningPathState>;
  reset(): Promise<LearningPathState>;
}

type LearnerProfileRow = {
  user_id: string;
  active_stage_id: string;
  daily_budget_min: number;
  minutes_studied_today: number;
  last_study_utc_day: string;
  show_arabic_hints: boolean;
  personal_word_ids: string[];
  practice_queue_word_ids: string[];
  missed_days_since_last_study: number;
};

type UnitProgressRow = {
  user_id: string;
  unit_id: string;
  stage_id: string;
  completed: boolean;
  score_pct: number | null;
  completed_utc_day: string | null;
};

type PlacementRow = {
  id: string;
  user_id: string;
  completed_at: string;
  overall_start_stage: string;
  reinforcement_skill: PlacementAttempt["reinforcementSkill"];
  skill_profile: PlacementAttempt["skillProfile"];
  advisory_notes: string[];
};

type FsrsCardDbRow = {
  id: string;
  user_id: string;
  item_type: FsrsCardRecord["itemType"];
  item_id: string;
  label: string;
  prompt_hint: string | null;
  due_at: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: FsrsCardRecord["state"];
  last_review_at: string | null;
};

function assertNoError<T>(res: SupabaseQueryResult<T>, context: string): T | null {
  if (res.error) {
    throw new Error(`[LearningPath Supabase:${context}] ${res.error.message}`);
  }
  return res.data;
}

function toFsrsRecord(row: FsrsCardDbRow): FsrsCardRecord {
  return {
    id: row.id,
    itemType: row.item_type,
    itemId: row.item_id,
    label: row.label,
    promptHint: row.prompt_hint ?? undefined,
    dueAt: row.due_at,
    stability: row.stability,
    difficulty: row.difficulty,
    scheduledDays: row.scheduled_days,
    learningSteps: row.learning_steps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state,
    lastReviewAt: row.last_review_at,
  };
}

function toFsrsDbRow(userId: string, card: FsrsCardRecord): FsrsCardDbRow {
  return {
    id: card.id,
    user_id: userId,
    item_type: card.itemType,
    item_id: card.itemId,
    label: card.label,
    prompt_hint: card.promptHint ?? null,
    due_at: card.dueAt,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: Math.round(card.scheduledDays),
    learning_steps: card.learningSteps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review_at: card.lastReviewAt,
  };
}

export function createSupabaseLearningPathProvider(
  client: SupabaseLikeClient,
  userId: string,
  nowFn: () => Date = () => new Date(),
): LearningPathProvider {
  const utcDay = () => nowFn().toISOString().slice(0, 10);

  async function ensureProfile(): Promise<LearnerProfileRow> {
    const existingRes = await client
      .from<LearnerProfileRow>("learner_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    const existing = assertNoError(existingRes, "load_profile");
    const today = utcDay();

    if (existing) {
      if (existing.last_study_utc_day !== today) {
        const rolled: Partial<LearnerProfileRow> = {
          user_id: userId,
          minutes_studied_today: 0,
          last_study_utc_day: today,
        };
        const updRes = await client
          .from<LearnerProfileRow>("learner_profiles")
          .upsert(rolled, { onConflict: "user_id" })
          .eq("user_id", userId)
          .maybeSingle();
        return assertNoError(updRes, "rollover_profile") ?? { ...existing, ...rolled };
      }
      return existing;
    }

    const fresh: LearnerProfileRow = {
      user_id: userId,
      active_stage_id: "A1-1",
      daily_budget_min: 60,
      minutes_studied_today: 0,
      last_study_utc_day: today,
      show_arabic_hints: true,
      personal_word_ids: [],
      practice_queue_word_ids: [],
      missed_days_since_last_study: 0,
    };
    const insRes = await client
      .from<LearnerProfileRow>("learner_profiles")
      .upsert(fresh, { onConflict: "user_id" })
      .eq("user_id", userId)
      .maybeSingle();
    return assertNoError(insRes, "init_profile") ?? fresh;
  }

  async function loadFullState(): Promise<LearningPathState> {
    const today = utcDay();
    const profile = await ensureProfile();

    const [progressRes, placementRes, fsrsRes] = await Promise.all([
      client.from<UnitProgressRow>("learning_unit_progress").select("*").eq("user_id", userId),
      client
        .from<PlacementRow>("placement_attempts")
        .select("*")
        .eq("user_id", userId)
        .order("completed_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      client.from<FsrsCardDbRow>("fsrs_cards").select("*").eq("user_id", userId),
    ]);

    const progressRows = assertNoError(progressRes, "load_progress") ?? [];
    const placementRow = assertNoError(placementRes, "load_placement");
    const fsrsRows = assertNoError(fsrsRes, "load_fsrs") ?? [];

    const completedUnitIds = progressRows
      .filter((r) => r.completed && r.unit_id !== "daily-fsrs-review")
      .map((r) => r.unit_id);
    const completedTodayUnitIds = progressRows
      .filter((r) => r.completed && r.completed_utc_day === today)
      .map((r) => r.unit_id);
    const unitScores: Record<string, number> = {};
    for (const r of progressRows) {
      if (r.score_pct !== null) {
        unitScores[r.unit_id] = r.score_pct;
      }
    }

    const placementAttempt = placementRow
      ? placementAttemptSchema.parse({
          id: placementRow.id,
          completedAt: placementRow.completed_at,
          overallStartStage: placementRow.overall_start_stage,
          reinforcementSkill: placementRow.reinforcement_skill,
          skillProfile: placementRow.skill_profile,
          advisoryNotes: placementRow.advisory_notes,
        })
      : null;

    return {
      activeStageId: profile.active_stage_id,
      dailyBudgetMin: profile.daily_budget_min,
      minutesStudiedToday: profile.minutes_studied_today,
      completedTodayUnitIds,
      completedUnitIds,
      unitScores,
      personalWordIds: profile.personal_word_ids,
      practiceQueueWordIds: profile.practice_queue_word_ids,
      showArabicHints: profile.show_arabic_hints,
      missedDaysSinceLastStudy: profile.missed_days_since_last_study,
      placementAttempt,
      fsrsCards: fsrsRows.map(toFsrsRecord),
      lastStudyUtcDay: profile.last_study_utc_day,
      aiQuota: null,
      devUnlockAllStages: false,
    };
  }

  return {
    getState: () => loadFullState(),

    async savePlacementAttempt(attempt) {
      const parsed = placementAttemptSchema.parse(attempt);
      await ensureProfile();

      const row: PlacementRow = {
        id: parsed.id,
        user_id: userId,
        completed_at: parsed.completedAt,
        overall_start_stage: parsed.overallStartStage,
        reinforcement_skill: parsed.reinforcementSkill,
        skill_profile: parsed.skillProfile,
        advisory_notes: parsed.advisoryNotes,
      };
      assertNoError(
        await client
          .from<PlacementRow>("placement_attempts")
          .upsert(row, { onConflict: "id" }),
        "save_placement",
      );
      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({ active_stage_id: parsed.overallStartStage })
          .eq("user_id", userId),
        "update_stage_from_placement",
      );
      return loadFullState();
    },

    async completeStageUnit(unitId, stageId, estimatedMin, scorePct) {
      const today = utcDay();
      const profile = await ensureProfile();
      const existingProgressRes = await client
        .from<UnitProgressRow>("learning_unit_progress")
        .select("*")
        .eq("user_id", userId)
        .eq("unit_id", unitId)
        .maybeSingle();
      const existingProgress = assertNoError(existingProgressRes, "check_unit_progress");
      const alreadyCompletedToday =
        existingProgress?.completed === true && existingProgress.completed_utc_day === today;

      const clampedScore =
        scorePct === undefined ? null : Math.max(0, Math.min(100, Math.round(scorePct)));

      assertNoError(
        await client.from<UnitProgressRow>("learning_unit_progress").upsert(
          {
            user_id: userId,
            unit_id: unitId,
            stage_id: stageId,
            completed: true,
            score_pct: clampedScore,
            completed_utc_day: today,
          },
          { onConflict: "user_id,unit_id" },
        ),
        "complete_unit",
      );

      if (!alreadyCompletedToday) {
        assertNoError(
          await client
            .from<LearnerProfileRow>("learner_profiles")
            .update({
              minutes_studied_today: profile.minutes_studied_today + estimatedMin,
              missed_days_since_last_study: 0,
            })
            .eq("user_id", userId),
          "add_studied_minutes",
        );
      }

      return loadFullState();
    },

    async updateDailyBudget(minutes) {
      await ensureProfile();
      const clamped = Math.max(30, Math.min(360, Math.round(minutes)));
      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({ daily_budget_min: clamped })
          .eq("user_id", userId),
        "update_budget",
      );
      return loadFullState();
    },

    async toggleArabicHints(show) {
      await ensureProfile();
      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({ show_arabic_hints: show })
          .eq("user_id", userId),
        "toggle_arabic_hints",
      );
      return loadFullState();
    },

    async setActiveStage(stageId) {
      await ensureProfile();
      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({ active_stage_id: stageId })
          .eq("user_id", userId),
        "set_active_stage",
      );
      return loadFullState();
    },

    async addPersonalWord(wordId, alsoPractice = false) {
      const profile = await ensureProfile();
      const personalSet = new Set(profile.personal_word_ids);
      const practiceSet = new Set(profile.practice_queue_word_ids);

      if (!personalSet.has(wordId) && personalSet.size >= 3) {
        return { ok: false, reason: "limit_reached", state: await loadFullState() };
      }
      personalSet.add(wordId);
      if (alsoPractice) practiceSet.add(wordId);

      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({
            personal_word_ids: [...personalSet],
            practice_queue_word_ids: [...practiceSet],
          })
          .eq("user_id", userId),
        "add_personal_word",
      );
      return { ok: true, state: await loadFullState() };
    },

    async queueWordForPractice(wordId) {
      const profile = await ensureProfile();
      const practiceSet = new Set(profile.practice_queue_word_ids);
      practiceSet.add(wordId);
      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .update({ practice_queue_word_ids: [...practiceSet] })
          .eq("user_id", userId),
        "queue_word",
      );
      return loadFullState();
    },

    async reviewFsrsItem(cardId, rating) {
      const cardRes = await client
        .from<FsrsCardDbRow>("fsrs_cards")
        .select("*")
        .eq("user_id", userId)
        .eq("id", cardId)
        .maybeSingle();
      const existing = assertNoError(cardRes, "load_fsrs_card");
      if (existing) {
        const updated = reviewPathFsrsCard(toFsrsRecord(existing), rating, nowFn());
        assertNoError(
          await client
            .from<FsrsCardDbRow>("fsrs_cards")
            .upsert(toFsrsDbRow(userId, updated), { onConflict: "id" }),
          "save_fsrs_card",
        );
      }
      return loadFullState();
    },

    async reset() {
      const today = utcDay();
      await client.from("learning_unit_progress").delete().eq("user_id", userId);
      await client.from("placement_attempts").delete().eq("user_id", userId);
      await client.from("fsrs_cards").delete().eq("user_id", userId);

      assertNoError(
        await client
          .from<LearnerProfileRow>("learner_profiles")
          .upsert(
            {
              user_id: userId,
              active_stage_id: "A1-1",
              daily_budget_min: 60,
              minutes_studied_today: 0,
              last_study_utc_day: today,
              show_arabic_hints: true,
              personal_word_ids: [],
              practice_queue_word_ids: [],
              missed_days_since_last_study: 0,
            },
            { onConflict: "user_id" },
          ),
        "reset_profile",
      );

      if (MOCK_INITIAL_FSRS_CARDS.length > 0) {
        await client
          .from<FsrsCardDbRow>("fsrs_cards")
          .upsert(
            MOCK_INITIAL_FSRS_CARDS.map((c) => toFsrsDbRow(userId, c)),
            { onConflict: "id" },
          );
      }
      return loadFullState();
    },
  };
}
