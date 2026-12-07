import {
  simpleStoreSnapshotSchema,
  stageSessionStateSchema,
  type ActivityEvent,
  type DailyActivityAggregate,
  type GrammarProgressState,
  type MistakeRecord,
  type MyWordRecord,
  type SimpleProgress,
  type SimpleSettings,
  type SimpleStoreSnapshot,
  type StageReportRecord,
  type StageSessionState,
} from "@/lib/simple/schemas";
import { logPerfEvent } from "@/lib/simple/perf-logger";
import { mergeMistakeRecord } from "@/lib/simple/mistakes-bank";
import {
  createActivityEvent,
  pruneActivityEvents,
  pruneDailyAggregates,
} from "@/lib/simple/activity/prune";
import type { RecordMistakeInput, SimpleStore } from "@/lib/simple/store/types";

export const SIMPLE_STORE_KEY = "dh-simple-mode-v2";

export function createDefaultSnapshot(): SimpleStoreSnapshot {
  return simpleStoreSnapshotSchema.parse({
    version: 2,
    settings: {
      dailyGoalMinutes: 120,
      dayStartHour: 4,
      uiLang: "en",
      showArabic: true,
      showDraftArabic: true,
      showVerifiedArabic: true,
      autoAdvance: true,
      fullscreenSessions: true,
      motion: "always",
      reduceMotion: false,
      audioSpeed: 1,
      skipIntervalSec: 5,
      textSizeLevel: 5,
      pickWordsLayout: "pages",
    },
    progress: {
      currentLevel: "A1",
      currentStageNumber: 1,
      activeStageId: "my-first-day-p1",
      completedStageIds: [],
      streakDays: 0,
      lastStudyUtcDay: null,
      minutesByDay: {},
      completedPlanDays: [],
      dismissedReportDayKey: null,
      devUnlockAllStages: false,
      devFpsOverlay: false,
    },
    myWords: [],
    stageStates: {},
    reports: [],
    grammar: {
      completedGrammarStageIds: [],
      ruleAccuracy: {},
      ruleAttempts: {},
      ruleFsrsCards: {},
      ruleLessons: {},
    },
    mistakes: [],
    activityEvents: [],
    dailyAggregates: {},
  });
}

let memorySnapshot: SimpleStoreSnapshot | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushIdleId: number | null = null;
let hasPendingStorageWrite = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((cb) => cb());
}

function clearPendingFlush(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (
    flushIdleId !== null &&
    typeof window !== "undefined" &&
    typeof window.cancelIdleCallback === "function"
  ) {
    window.cancelIdleCallback(flushIdleId);
    flushIdleId = null;
  }
}

function writeSnapshotToStorageNow(snapshot: SimpleStoreSnapshot): void {
  hasPendingStorageWrite = false;
  if (typeof window === "undefined") return;
  const startedAt =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : 0;
  try {
    window.localStorage.setItem(SIMPLE_STORE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or security errors cleanly
  }
  if (startedAt > 0 && typeof performance !== "undefined") {
    const dur = performance.now() - startedAt;
    if (dur >= 12) {
      logPerfEvent("store:localStorageWrite", `${Math.round(dur)}ms`, dur);
    }
  }
}

export function readSnapshotSync(): SimpleStoreSnapshot {
  if (memorySnapshot) return memorySnapshot;
  if (typeof window === "undefined") {
    memorySnapshot = createDefaultSnapshot();
    return memorySnapshot;
  }
  try {
    const raw = window.localStorage.getItem(SIMPLE_STORE_KEY);
    if (!raw) {
      memorySnapshot = createDefaultSnapshot();
      return memorySnapshot;
    }
    const rawObj = JSON.parse(raw) as Record<string, unknown> | null;
    if (
      rawObj &&
      typeof rawObj === "object" &&
      rawObj["settings"] &&
      typeof rawObj["settings"] === "object"
    ) {
      const s = rawObj["settings"] as Record<string, unknown>;
      if (s["showArabic"] === undefined && typeof s["showVerifiedArabic"] === "boolean") {
        s["showArabic"] = s["showVerifiedArabic"];
      }
    }
    const parsed = simpleStoreSnapshotSchema.safeParse(rawObj);
    if (parsed.success) {
      const nowMs = Date.now();
      const dayStartHour = parsed.data.settings.dayStartHour;
      const prunedEvents = pruneActivityEvents(parsed.data.activityEvents, nowMs, dayStartHour);
      const prunedAggregates = pruneDailyAggregates(
        parsed.data.dailyAggregates,
        nowMs,
        dayStartHour,
      );
      const didPrune =
        prunedEvents.length !== parsed.data.activityEvents.length ||
        Object.keys(prunedAggregates).length !== Object.keys(parsed.data.dailyAggregates).length;

      memorySnapshot = didPrune
        ? {
            ...parsed.data,
            activityEvents: prunedEvents,
            dailyAggregates: prunedAggregates,
          }
        : parsed.data;
      if (didPrune) {
        scheduleFlush();
      }
      return memorySnapshot;
    }
  } catch {
    // Corrupted or unavailable localStorage; fall back safely
  }
  memorySnapshot = createDefaultSnapshot();
  return memorySnapshot;
}

function scheduleFlush(): void {
  clearPendingFlush();
  hasPendingStorageWrite = true;
  if (typeof window === "undefined") return;
  if (typeof window.requestIdleCallback === "function") {
    flushIdleId = window.requestIdleCallback(
      () => {
        flushIdleId = null;
        if (memorySnapshot) writeSnapshotToStorageNow(memorySnapshot);
      },
      { timeout: 600 },
    );
  } else {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (memorySnapshot) writeSnapshotToStorageNow(memorySnapshot);
    }, 300);
  }
}

function commitSnapshot(next: SimpleStoreSnapshot, immediate = false): SimpleStoreSnapshot {
  const startedAt =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : 0;
  const validated = simpleStoreSnapshotSchema.parse(next);
  memorySnapshot = validated;
  if (immediate || typeof window === "undefined") {
    clearPendingFlush();
    writeSnapshotToStorageNow(validated);
  } else {
    scheduleFlush();
  }
  if (startedAt > 0 && typeof performance !== "undefined") {
    logPerfEvent(
      "store:commitSnapshot",
      immediate ? "immediate" : "deferred",
      performance.now() - startedAt,
    );
  }
  notifyListeners();
  return validated;
}

export function flushSimpleStoreNow(): void {
  clearPendingFlush();
  if (memorySnapshot && hasPendingStorageWrite) {
    writeSnapshotToStorageNow(memorySnapshot);
  }
}

export function appendActivityImmediateSync(batch: readonly ActivityEvent[]): void {
  clearPendingFlush();
  if (batch.length === 0) {
    if (memorySnapshot && hasPendingStorageWrite) {
      writeSnapshotToStorageNow(memorySnapshot);
    }
    return;
  }
  const cur = readSnapshotSync();
  const nowMs = Date.now();
  const merged = pruneActivityEvents(
    [...cur.activityEvents, ...batch],
    nowMs,
    cur.settings.dayStartHour,
  );
  memorySnapshot = {
    ...cur,
    activityEvents: merged,
  };
  writeSnapshotToStorageNow(memorySnapshot);
  notifyListeners();
}

export const localSimpleStore: SimpleStore = {
  async getSettings(): Promise<SimpleSettings> {
    return readSnapshotSync().settings;
  },

  async saveSettings(settings: SimpleSettings): Promise<SimpleSettings> {
    const cur = readSnapshotSync();
    const updated = commitSnapshot({ ...cur, settings }, true);
    return updated.settings;
  },

  async getProgress(): Promise<SimpleProgress> {
    return readSnapshotSync().progress;
  },

  async saveProgress(progress: SimpleProgress): Promise<SimpleProgress> {
    const cur = readSnapshotSync();
    const updated = commitSnapshot({ ...cur, progress }, false);
    return updated.progress;
  },

  async listMyWords(): Promise<MyWordRecord[]> {
    return readSnapshotSync().myWords;
  },

  async upsertMyWord(word: MyWordRecord): Promise<MyWordRecord> {
    const cur = readSnapshotSync();
    const idx = cur.myWords.findIndex(
      (w) => w.id === word.id || w.word.toLowerCase() === word.word.toLowerCase(),
    );
    const nextWords =
      idx >= 0 ? cur.myWords.map((w, i) => (i === idx ? word : w)) : [word, ...cur.myWords];
    commitSnapshot({ ...cur, myWords: nextWords }, false);
    return word;
  },

  async removeMyWord(id: string): Promise<void> {
    const cur = readSnapshotSync();
    const nextWords = cur.myWords.filter((w) => w.id !== id);
    commitSnapshot({ ...cur, myWords: nextWords }, true);
  },

  async getStageState(stageId: string): Promise<StageSessionState | null> {
    return readSnapshotSync().stageStates[stageId] ?? null;
  },

  async saveStageState(state: StageSessionState): Promise<StageSessionState> {
    const startedAt =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : 0;
    const validState = stageSessionStateSchema.parse(state);
    const cur = readSnapshotSync();
    memorySnapshot = {
      ...cur,
      stageStates: {
        ...cur.stageStates,
        [validState.stageId]: validState,
      },
    };
    scheduleFlush();
    if (startedAt > 0 && typeof performance !== "undefined") {
      logPerfEvent(
        "store:saveStageState",
        `step ${validState.currentStep}`,
        performance.now() - startedAt,
      );
    }
    notifyListeners();
    return validState;
  },

  async saveReport(report: StageReportRecord): Promise<StageReportRecord> {
    const cur = readSnapshotSync();
    const filtered = cur.reports.filter((r) => r.sessionId !== report.sessionId);
    commitSnapshot({ ...cur, reports: [report, ...filtered].slice(0, 50) }, true);
    return report;
  },

  async getReport(sessionId: string): Promise<StageReportRecord | null> {
    return readSnapshotSync().reports.find((r) => r.sessionId === sessionId) ?? null;
  },

  async listReports(): Promise<StageReportRecord[]> {
    return readSnapshotSync().reports;
  },

  async getGrammarState(): Promise<GrammarProgressState> {
    return readSnapshotSync().grammar;
  },

  async saveGrammarState(grammar: GrammarProgressState): Promise<GrammarProgressState> {
    const cur = readSnapshotSync();
    const updated = commitSnapshot({ ...cur, grammar }, false);
    return updated.grammar;
  },

  async listMistakes(): Promise<MistakeRecord[]> {
    return readSnapshotSync().mistakes;
  },

  async recordMistake(input: RecordMistakeInput): Promise<MistakeRecord> {
    const cur = readSnapshotSync();
    const now = new Date();
    const { record, nextMistakes } = mergeMistakeRecord(cur.mistakes, input, now);
    const ev = createActivityEvent({
      type: "mistake_created",
      area: "mistakes",
      mistakeId: record.id,
      mistakeKind: record.kind,
      ruleId: record.ruleId,
      word: record.word,
      prompt: record.prompt,
      ...(record.stageId ? { stageId: record.stageId } : {}),
      ts: now.getTime(),
      dayStartHour: cur.settings.dayStartHour,
    });
    const nextEvents = pruneActivityEvents(
      [...cur.activityEvents, ev],
      now.getTime(),
      cur.settings.dayStartHour,
    );
    commitSnapshot({ ...cur, mistakes: nextMistakes, activityEvents: nextEvents }, true);
    return record;
  },

  async upsertMistake(mistake: MistakeRecord): Promise<MistakeRecord> {
    const cur = readSnapshotSync();
    const idx = cur.mistakes.findIndex((m) => m.id === mistake.id);
    const prevStatus = idx >= 0 ? cur.mistakes[idx]?.status : undefined;
    const synced: MistakeRecord = {
      ...mistake,
      timesWrong: Math.max(mistake.timesWrong ?? 1, mistake.count ?? 1),
      count: Math.max(mistake.timesWrong ?? 1, mistake.count ?? 1),
    };
    const nextMistakes =
      idx >= 0
        ? cur.mistakes.map((m, i) => (i === idx ? synced : m))
        : [synced, ...cur.mistakes].slice(0, 300);

    let nextEvents = cur.activityEvents;
    if (prevStatus && prevStatus !== synced.status) {
      const lifecycleType =
        synced.status === "Fixed"
          ? "mistake_fixed"
          : synced.status === "Improving"
            ? "mistake_improved"
            : null;
      if (lifecycleType) {
        const nowMs = Date.now();
        const ev = createActivityEvent({
          type: lifecycleType,
          area: "mistakes",
          mistakeId: synced.id,
          mistakeKind: synced.kind,
          ruleId: synced.ruleId,
          word: synced.word,
          prompt: synced.prompt,
          ...(synced.stageId ? { stageId: synced.stageId } : {}),
          ts: nowMs,
          dayStartHour: cur.settings.dayStartHour,
        });
        nextEvents = pruneActivityEvents(
          [...cur.activityEvents, ev],
          nowMs,
          cur.settings.dayStartHour,
        );
      }
    }

    commitSnapshot({ ...cur, mistakes: nextMistakes, activityEvents: nextEvents }, true);
    return synced;
  },

  async removeMistake(id: string): Promise<void> {
    const cur = readSnapshotSync();
    const nextMistakes = cur.mistakes.filter((m) => m.id !== id);
    commitSnapshot({ ...cur, mistakes: nextMistakes }, true);
  },

  async clearMistakes(): Promise<void> {
    const cur = readSnapshotSync();
    commitSnapshot({ ...cur, mistakes: [] }, true);
  },

  async appendActivity(events: ActivityEvent | readonly ActivityEvent[]): Promise<void> {
    const batch = Array.isArray(events) ? events : [events];
    if (batch.length === 0) return;
    const cur = readSnapshotSync();
    const nowMs = Date.now();
    const merged = pruneActivityEvents(
      [...cur.activityEvents, ...batch],
      nowMs,
      cur.settings.dayStartHour,
    );
    memorySnapshot = {
      ...cur,
      activityEvents: merged,
    };
    scheduleFlush();
    notifyListeners();
  },

  async listActivity(dayKey?: string): Promise<ActivityEvent[]> {
    const all = readSnapshotSync().activityEvents;
    if (!dayKey) return all;
    return all.filter((ev) => ev.dayKey === dayKey);
  },

  async saveDailyAggregate(aggregate: DailyActivityAggregate): Promise<DailyActivityAggregate> {
    const cur = readSnapshotSync();
    const nowMs = Date.now();
    const pruned = pruneDailyAggregates(
      {
        ...cur.dailyAggregates,
        [aggregate.dayKey]: aggregate,
      },
      nowMs,
      cur.settings.dayStartHour,
    );
    const updated = commitSnapshot({ ...cur, dailyAggregates: pruned }, true);
    return updated.dailyAggregates[aggregate.dayKey] ?? aggregate;
  },

  async getDailyAggregate(dayKey: string): Promise<DailyActivityAggregate | null> {
    return readSnapshotSync().dailyAggregates[dayKey] ?? null;
  },

  async listDailyAggregates(): Promise<DailyActivityAggregate[]> {
    return Object.values(readSnapshotSync().dailyAggregates).sort((a, b) =>
      b.dayKey.localeCompare(a.dayKey),
    );
  },

  async clearActivityHistory(): Promise<void> {
    const cur = readSnapshotSync();
    commitSnapshot(
      {
        ...cur,
        progress: {
          ...cur.progress,
          minutesByDay: {},
          lastStudyUtcDay: null,
          streakDays: 0,
          dismissedReportDayKey: null,
        },
        activityEvents: [],
        dailyAggregates: {},
      },
      true,
    );
    const { clearAllReadingHistory } = await import("@/lib/simple/reading-recorder");
    await clearAllReadingHistory();
  },

  async getSnapshot(): Promise<SimpleStoreSnapshot> {
    return readSnapshotSync();
  },

  async resetAll(): Promise<SimpleStoreSnapshot> {
    clearPendingFlush();
    hasPendingStorageWrite = false;
    const fresh = createDefaultSnapshot();
    memorySnapshot = fresh;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(SIMPLE_STORE_KEY);
      } catch {
        // ignore
      }
    }
    notifyListeners();
    return fresh;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
