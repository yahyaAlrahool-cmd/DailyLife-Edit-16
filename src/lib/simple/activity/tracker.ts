import {
  createActivityClockState,
  drainPendingClockEvents,
  inferAreaFromRouteAndStep,
  recordActivityClockInput,
  setActivityClockContext,
  setActivityClockHidden,
  shouldAutoPromptEndOfDayReport,
  tickActivityClock,
  type ActivityClockContext,
  type ActivityClockState,
} from "@/lib/simple/activity/clock";
import { getStudyDayKey } from "@/lib/simple/activity/day-boundary";
import {
  buildAndSaveDailyAggregate,
  flushActivityQueueSync,
  logActivityBatch,
} from "@/lib/simple/activity/logger";
import { readSnapshotSync } from "@/lib/simple/store/local";

type TrackerListener = () => void;

class GlobalActivityTracker {
  private state: ActivityClockState = createActivityClockState(Date.now(), "/learn", 0);
  private started = false;
  private tickIntervalId: ReturnType<typeof setInterval> | null = null;
  private lastFlushAtMs = Date.now();
  private autoPromptDayKey: string | null = null;
  private currentDayKey: string = getStudyDayKey(Date.now(), 4);
  private listeners = new Set<TrackerListener>();
  private cleanupDom: (() => void) | null = null;

  private seedTodayActiveFromStore(): number {
    const snap = readSnapshotSync();
    const dayKey = getStudyDayKey(Date.now(), snap.settings.dayStartHour);
    this.currentDayKey = dayKey;
    return snap.activityEvents
      .filter((e) => e.dayKey === dayKey && e.type === "active_time")
      .reduce((acc, e) => acc + (e.seconds ?? 0), 0);
  }

  private notify(): void {
    this.listeners.forEach((cb) => cb());
  }

  private flushClockIncrements(nowMs = Date.now()): void {
    const snap = readSnapshotSync();
    const { nextState, events } = drainPendingClockEvents(
      this.state,
      nowMs,
      snap.settings.dayStartHour,
    );
    this.state = nextState;
    if (events.length > 0) {
      logActivityBatch(
        events.map((ev) => ({
          type: ev.type,
          area: ev.area,
          ...(ev.route ? { route: ev.route } : {}),
          ...(ev.seconds !== undefined ? { seconds: ev.seconds } : {}),
          ...(ev.stageId ? { stageId: ev.stageId } : {}),
          ...(ev.step ? { step: ev.step } : {}),
          ts: ev.ts,
          dayKeyOverride: ev.dayKey,
        })),
      );
    }
    this.lastFlushAtMs = nowMs;
  }

  private evaluateAutoPrompt(nowMs = Date.now()): void {
    const snap = readSnapshotSync();
    const dayKey = getStudyDayKey(nowMs, snap.settings.dayStartHour);
    if (dayKey !== this.currentDayKey) {
      this.currentDayKey = dayKey;
      this.state = {
        ...this.state,
        todayActiveSecTotal: this.seedTodayActiveFromStore(),
      };
      this.autoPromptDayKey = null;
    }

    const existing = snap.dailyAggregates[dayKey];
    const alreadyDone =
      snap.progress.dismissedReportDayKey === dayKey ||
      Boolean(existing?.finishedByUser) ||
      this.autoPromptDayKey === dayKey;

    if (
      shouldAutoPromptEndOfDayReport({
        todayActiveSec: this.state.todayActiveSecTotal,
        dailyGoalMinutes: snap.settings.dailyGoalMinutes,
        lastStudiedInputAtMs: this.state.lastStudiedInputAtMs,
        nowMs,
        alreadyFinishedOrDismissedToday: alreadyDone,
      })
    ) {
      this.autoPromptDayKey = dayKey;
      this.flushClockIncrements(nowMs);
      void buildAndSaveDailyAggregate({ dayKey, finishedByUser: false });
      this.notify();
    }
  }

  start(initialPathname: string): void {
    if (this.started) return;
    this.started = true;
    const nowMs = Date.now();
    const initialSec = this.seedTodayActiveFromStore();
    this.state = createActivityClockState(nowMs, initialPathname, initialSec);
    this.lastFlushAtMs = nowMs;

    if (typeof window === "undefined" || typeof document === "undefined") return;

    const onVisibility = () => {
      const now = Date.now();
      const hidden = document.visibilityState === "hidden";
      this.state = tickActivityClock(this.state, now);
      this.state = setActivityClockHidden(this.state, hidden, now);
      if (hidden) {
        this.flushClockIncrements(now);
        flushActivityQueueSync();
      }
    };

    let lastPulseAt = 0;
    const onInput = () => {
      const now = Date.now();
      if (now - lastPulseAt < 500) return;
      lastPulseAt = now;
      this.state = recordActivityClockInput(this.state, now);
    };

    const onUnload = () => {
      const now = Date.now();
      this.state = tickActivityClock(this.state, now);
      this.flushClockIncrements(now);
      flushActivityQueueSync();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointerdown", onInput, { passive: true });
    window.addEventListener("keydown", onInput, { passive: true });
    window.addEventListener("input", onInput, { passive: true });
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);

    this.tickIntervalId = setInterval(() => {
      const now = Date.now();
      this.state = tickActivityClock(this.state, now);
      if (now - this.lastFlushAtMs >= 10_000) {
        this.flushClockIncrements(now);
      }
      this.evaluateAutoPrompt(now);
    }, 1000);

    this.cleanupDom = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onInput);
      window.removeEventListener("keydown", onInput);
      window.removeEventListener("input", onInput);
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
    };
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.flushClockIncrements(Date.now());
    flushActivityQueueSync();
    if (this.tickIntervalId !== null) {
      clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    this.cleanupDom?.();
    this.cleanupDom = null;
  }

  onRouteChange(nextPathname: string): void {
    if (!this.started) return;
    const now = Date.now();
    this.state = tickActivityClock(this.state, now);
    this.flushClockIncrements(now);
    const inSession = nextPathname.startsWith("/learn/session");
    this.state = {
      ...this.state,
      currentRoute: nextPathname,
      currentArea: inferAreaFromRouteAndStep(nextPathname, inSession ? this.state.step : null),
      ...(inSession ? {} : { stageId: null, step: null, sessionPaused: false }),
      lastTickAtMs: now,
    };
  }

  setContext(ctx: ActivityClockContext): void {
    const now = Date.now();
    this.state = tickActivityClock(this.state, now);
    this.state = setActivityClockContext(this.state, ctx, now);
  }

  flushNow(): void {
    this.flushClockIncrements(Date.now());
    flushActivityQueueSync();
  }

  getPromptDayKey(): string | null {
    return this.autoPromptDayKey;
  }

  clearPrompt(): void {
    this.autoPromptDayKey = null;
    this.notify();
  }

  subscribe = (listener: TrackerListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export const globalActivityTracker = new GlobalActivityTracker();
