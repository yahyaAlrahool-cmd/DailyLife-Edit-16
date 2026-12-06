import { aggregateDayActivity } from "@/lib/simple/activity/aggregator";
import { getStudyDayKey } from "@/lib/simple/activity/day-boundary";
import { createActivityEvent, type CreateActivityEventInput } from "@/lib/simple/activity/prune";
import type { ActivityEvent, DailyActivityAggregate } from "@/lib/simple/activity/schemas";
import type { GrammarRule } from "@/lib/simple/schemas";
import {
  appendActivityImmediateSync,
  flushSimpleStoreNow,
  localSimpleStore,
  readSnapshotSync,
} from "@/lib/simple/store/local";
import type { SimpleStore } from "@/lib/simple/store/types";

export const ACTIVITY_FLUSH_DEBOUNCE_MS = 500;

let pendingQueue: ActivityEvent[] = [];
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let idleCallbackId: number | null = null;
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
let activeStore: SimpleStore = localSimpleStore;

function clearScheduledTimers(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (
    idleCallbackId !== null &&
    typeof window !== "undefined" &&
    typeof window.cancelIdleCallback === "function"
  ) {
    window.cancelIdleCallback(idleCallbackId);
    idleCallbackId = null;
  }
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function drainQueueSync(store: SimpleStore = activeStore): Promise<void> {
  if (pendingQueue.length === 0) return Promise.resolve();
  const batch = pendingQueue;
  pendingQueue = [];
  if (store === localSimpleStore) {
    appendActivityImmediateSync(batch);
    return Promise.resolve();
  }
  return store.appendActivity(batch);
}

function scheduleIdleDrain(): void {
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    idleCallbackId = window.requestIdleCallback(
      () => {
        idleCallbackId = null;
        void drainQueueSync();
      },
      { timeout: 1000 },
    );
  } else {
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      void drainQueueSync();
    }, 0);
  }
}

export function setActivityLoggerStore(store: SimpleStore): void {
  activeStore = store;
}

/**
 * Queues a meaningful activity event without blocking typing, animations, or frame rendering.
 * Drained in ~500ms debounced batches inside requestIdleCallback (or setTimeout fallback).
 */
export function logActivity(input: CreateActivityEventInput): ActivityEvent {
  const snap = readSnapshotSync();
  const event = createActivityEvent({
    ...input,
    dayStartHour: input.dayStartHour ?? snap.settings.dayStartHour,
  });
  pendingQueue.push(event);

  if (typeof window !== "undefined") {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      scheduleIdleDrain();
    }, ACTIVITY_FLUSH_DEBOUNCE_MS);
  }

  return event;
}

export function logActivityBatch(inputs: readonly CreateActivityEventInput[]): ActivityEvent[] {
  return inputs.map((input) => logActivity(input));
}

export function getPendingActivityQueueLength(): number {
  return pendingQueue.length;
}

export function flushActivityQueueSync(store: SimpleStore = activeStore): void {
  clearScheduledTimers();
  if (pendingQueue.length > 0) {
    const batch = pendingQueue;
    pendingQueue = [];
    if (store === localSimpleStore) {
      appendActivityImmediateSync(batch);
      return;
    }
    void store.appendActivity(batch);
  }
  flushSimpleStoreNow();
}

export async function flushActivityQueueNow(store: SimpleStore = activeStore): Promise<void> {
  clearScheduledTimers();
  await drainQueueSync(store);
  flushSimpleStoreNow();
}

export async function buildAndSaveDailyAggregate(options?: {
  dayKey?: string;
  finishedByUser?: boolean;
  grammarRules?: readonly GrammarRule[];
  store?: SimpleStore;
}): Promise<DailyActivityAggregate> {
  const store = options?.store ?? activeStore;
  await flushActivityQueueNow(store);
  const snap = readSnapshotSync();
  const dayKey = options?.dayKey ?? getStudyDayKey(Date.now(), snap.settings.dayStartHour);
  const existing = snap.dailyAggregates[dayKey];
  const aggregate = aggregateDayActivity({
    dayKey,
    events: snap.activityEvents,
    settings: snap.settings,
    progress: snap.progress,
    myWords: snap.myWords,
    mistakes: snap.mistakes,
    reports: snap.reports,
    grammarRules: options?.grammarRules ?? [],
    previousAggregates: snap.dailyAggregates,
    finishedByUser: options?.finishedByUser ?? existing?.finishedByUser ?? false,
  });
  return store.saveDailyAggregate(aggregate);
}

export function resetActivityLoggerForTests(): void {
  clearScheduledTimers();
  pendingQueue = [];
  activeStore = localSimpleStore;
}
