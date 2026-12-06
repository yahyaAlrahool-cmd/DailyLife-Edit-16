import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

export type PauseReason = "manual" | "hidden" | "idle" | null;

export const IDLE_PAUSE_THRESHOLD_MS = 30_000;
export const SESSION_TIMER_ACTIVITY_EVENT = "dh-session-timer-activity";

let activeMediaHoldCount = 0;

export function notifySessionTimerActivity(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SESSION_TIMER_ACTIVITY_EVENT));
}

export function acquireSessionTimerMediaHold(): () => void {
  activeMediaHoldCount += 1;
  notifySessionTimerActivity();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeMediaHoldCount = Math.max(0, activeMediaHoldCount - 1);
  };
}

export interface ActiveTimerState {
  activeElapsedSec: number;
  paused: boolean;
  pauseReason: PauseReason;
  lastActivityAtMs: number;
}

export function createInitialTimerState(
  initialElapsedSec = 0,
  nowMs = Date.now(),
): ActiveTimerState {
  return {
    activeElapsedSec: Math.max(0, initialElapsedSec),
    paused: false,
    pauseReason: null,
    lastActivityAtMs: nowMs,
  };
}

export function pauseTimerState(
  state: ActiveTimerState,
  reason: Exclude<PauseReason, null>,
): ActiveTimerState {
  return {
    ...state,
    paused: true,
    pauseReason: state.pauseReason === "manual" ? "manual" : reason,
  };
}

export function resumeTimerState(state: ActiveTimerState, nowMs = Date.now()): ActiveTimerState {
  return {
    ...state,
    paused: false,
    pauseReason: null,
    lastActivityAtMs: nowMs,
  };
}

export function recordTimerActivity(state: ActiveTimerState, nowMs = Date.now()): ActiveTimerState {
  // Manual pause stays paused until user clicks Resume
  if (state.paused && state.pauseReason === "manual") {
    return state;
  }
  // Idle auto-pause wakes on explicit activity
  if (state.paused && state.pauseReason === "idle") {
    return {
      ...state,
      paused: false,
      pauseReason: null,
      lastActivityAtMs: nowMs,
    };
  }
  return {
    ...state,
    lastActivityAtMs: nowMs,
  };
}

export function applyVisibilityChange(
  state: ActiveTimerState,
  hidden: boolean,
  nowMs = Date.now(),
): ActiveTimerState {
  if (hidden) {
    return pauseTimerState(state, "hidden");
  }
  if (state.paused && state.pauseReason === "hidden") {
    return resumeTimerState(state, nowMs);
  }
  return state;
}

export function tickTimerSecond(state: ActiveTimerState, nowMs = Date.now()): ActiveTimerState {
  if (state.paused) return state;
  if (nowMs - state.lastActivityAtMs >= IDLE_PAUSE_THRESHOLD_MS) {
    return pauseTimerState(state, "idle");
  }
  return {
    ...state,
    activeElapsedSec: state.activeElapsedSec + 1,
  };
}

export function formatMmSs(totalSec: number): string {
  const finite = Number.isFinite(totalSec) ? totalSec : 0;
  const safe = Math.max(0, Math.floor(finite));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface SessionTimerStatusSnapshot {
  paused: boolean;
  pauseReason: PauseReason;
}

export interface SessionTimerTimeSnapshot {
  activeElapsedSec: number;
  remainingSec: number;
}

export class SessionTimerController {
  private state: ActiveTimerState;
  private totalPlannedSec: number;
  private statusSnapshot: SessionTimerStatusSnapshot;
  private timeSnapshot: SessionTimerTimeSnapshot;
  private statusListeners = new Set<() => void>();
  private timeListeners = new Set<() => void>();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private cleanupEvents: (() => void) | null = null;
  private started = false;

  constructor(totalPlannedSec: number, initialElapsedSec = 0) {
    this.totalPlannedSec = Math.max(0, totalPlannedSec);
    this.state = createInitialTimerState(initialElapsedSec);
    this.statusSnapshot = {
      paused: this.state.paused,
      pauseReason: this.state.pauseReason,
    };
    this.timeSnapshot = {
      activeElapsedSec: this.state.activeElapsedSec,
      remainingSec: Math.max(0, this.totalPlannedSec - this.state.activeElapsedSec),
    };
  }

  private applyState(next: ActiveTimerState): void {
    const prevStatus = this.statusSnapshot;
    const prevTime = this.timeSnapshot;
    this.state = next;

    const statusChanged =
      prevStatus.paused !== next.paused || prevStatus.pauseReason !== next.pauseReason;
    if (statusChanged) {
      this.statusSnapshot = {
        paused: next.paused,
        pauseReason: next.pauseReason,
      };
    }

    const nextRemaining = Math.max(0, this.totalPlannedSec - next.activeElapsedSec);
    const timeChanged =
      prevTime.activeElapsedSec !== next.activeElapsedSec ||
      prevTime.remainingSec !== nextRemaining;
    if (timeChanged) {
      this.timeSnapshot = {
        activeElapsedSec: next.activeElapsedSec,
        remainingSec: nextRemaining,
      };
    }

    if (statusChanged) {
      this.statusListeners.forEach((cb) => cb());
    }
    if (timeChanged) {
      this.timeListeners.forEach((cb) => cb());
    }
  }

  setTotalPlannedSec(nextPlannedSec: number): void {
    const safePlanned = Math.max(0, nextPlannedSec);
    if (this.totalPlannedSec === safePlanned) return;
    this.totalPlannedSec = safePlanned;
    const nextRemaining = Math.max(0, safePlanned - this.state.activeElapsedSec);
    if (this.timeSnapshot.remainingSec !== nextRemaining) {
      this.timeSnapshot = {
        activeElapsedSec: this.state.activeElapsedSec,
        remainingSec: nextRemaining,
      };
      this.timeListeners.forEach((cb) => cb());
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.intervalId = setInterval(() => {
      const now = Date.now();
      if (activeMediaHoldCount > 0 && !(this.state.paused && this.state.pauseReason === "manual")) {
        this.state = recordTimerActivity(this.state, now);
      }
      this.applyState(tickTimerSecond(this.state, now));
    }, 1000);

    if (typeof document !== "undefined" && typeof window !== "undefined") {
      const onVisibility = () => {
        this.applyState(
          applyVisibilityChange(this.state, document.visibilityState === "hidden", Date.now()),
        );
      };
      let lastRecorded = 0;
      const onActivity = () => {
        const now = Date.now();
        if (now - lastRecorded < 500) return;
        lastRecorded = now;
        this.applyState(recordTimerActivity(this.state, now));
      };
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("pointerdown", onActivity, { passive: true });
      window.addEventListener("keydown", onActivity, { passive: true });
      window.addEventListener("input", onActivity, { passive: true });
      window.addEventListener(SESSION_TIMER_ACTIVITY_EVENT, onActivity);
      this.cleanupEvents = () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pointerdown", onActivity);
        window.removeEventListener("keydown", onActivity);
        window.removeEventListener("input", onActivity);
        window.removeEventListener(SESSION_TIMER_ACTIVITY_EVENT, onActivity);
      };
    }
  }

  destroy(): void {
    if (!this.started) return;
    this.started = false;
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.cleanupEvents) {
      this.cleanupEvents();
      this.cleanupEvents = null;
    }
  }

  getActiveElapsedSec(): number {
    return this.state.activeElapsedSec;
  }

  getStatusSnapshot = (): SessionTimerStatusSnapshot => this.statusSnapshot;

  getTimeSnapshot = (): SessionTimerTimeSnapshot => this.timeSnapshot;

  subscribeStatus = (listener: () => void): (() => void) => {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  };

  subscribeTime = (listener: () => void): (() => void) => {
    this.timeListeners.add(listener);
    return () => {
      this.timeListeners.delete(listener);
    };
  };

  toggleManualPause = (): void => {
    this.applyState(
      this.state.paused
        ? resumeTimerState(this.state, Date.now())
        : pauseTimerState(this.state, "manual"),
    );
  };

  resume = (): void => {
    this.applyState(resumeTimerState(this.state, Date.now()));
  };

  reset = (newElapsedSec = 0): void => {
    this.applyState(createInitialTimerState(newElapsedSec, Date.now()));
  };
}

export function useSessionTimerController(
  totalPlannedSec: number,
  initialElapsedSec = 0,
): SessionTimerController {
  const controllerRef = useRef<SessionTimerController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new SessionTimerController(totalPlannedSec, initialElapsedSec);
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.setTotalPlannedSec(totalPlannedSec);
  }, [controller, totalPlannedSec]);

  useEffect(() => {
    controller.start();
    return () => {
      controller.destroy();
    };
  }, [controller]);

  return controller;
}

export function useSessionTimerStatus(
  controller: SessionTimerController,
): SessionTimerStatusSnapshot {
  return useSyncExternalStore(
    controller.subscribeStatus,
    controller.getStatusSnapshot,
    controller.getStatusSnapshot,
  );
}

export function useSessionTimerTime(controller: SessionTimerController): SessionTimerTimeSnapshot {
  return useSyncExternalStore(
    controller.subscribeTime,
    controller.getTimeSnapshot,
    controller.getTimeSnapshot,
  );
}

export function useActiveSessionTimer(totalPlannedSec: number, initialElapsedSec = 0) {
  const controller = useSessionTimerController(totalPlannedSec, initialElapsedSec);
  const status = useSessionTimerStatus(controller);
  const time = useSessionTimerTime(controller);

  return useMemo(
    () => ({
      activeElapsedSec: time.activeElapsedSec,
      remainingSec: time.remainingSec,
      paused: status.paused,
      pauseReason: status.pauseReason,
      toggleManualPause: controller.toggleManualPause,
      resume: controller.resume,
      reset: controller.reset,
    }),
    [time.activeElapsedSec, time.remainingSec, status.paused, status.pauseReason, controller],
  );
}
