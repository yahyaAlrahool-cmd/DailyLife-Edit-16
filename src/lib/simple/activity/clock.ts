import { getStudyDayKey } from "@/lib/simple/activity/day-boundary";
import type { ActivityEvent, StudyArea } from "@/lib/simple/activity/schemas";

export const ACTIVITY_IDLE_THRESHOLD_MS = 30_000;
export const REPORT_INACTIVITY_PROMPT_MS = 45 * 60 * 1000;

export interface ActivityClockContext {
  areaOverride?: StudyArea | null;
  stageId?: string | null;
  step?: number | null;
  paused?: boolean;
}

export interface ActivityClockState {
  currentRoute: string;
  currentArea: StudyArea;
  stageId: string | null;
  step: number | null;
  hidden: boolean;
  sessionPaused: boolean;
  idle: boolean;
  lastTickAtMs: number;
  lastInputAtMs: number;
  lastStudiedInputAtMs: number | null;
  todayActiveSecTotal: number;
  pendingRouteSec: number;
  pendingAreaSec: Partial<Record<StudyArea, number>>;
}

export function inferAreaFromRouteAndStep(pathname: string, step?: number | null): StudyArea {
  if (pathname.startsWith("/learn/session")) {
    switch (step) {
      case 1:
      case 2:
        return "listening";
      case 3:
      case 4:
        return "vocabulary";
      case 5:
        return "typing";
      case 6:
        return "reading";
      case 7:
        return "grammar";
      case 8:
        return "writing";
      case 9:
        return "speaking";
      case 10:
        return "exams";
      default:
        return "listening";
    }
  }
  if (pathname.startsWith("/words")) return "vocabulary";
  if (pathname.startsWith("/grammar")) return "grammar";
  if (pathname.startsWith("/library")) return "reading";
  if (pathname.startsWith("/mistakes")) return "mistakes";
  return "other";
}

export function createActivityClockState(
  nowMs: number,
  pathname: string,
  initialTodayActiveSec = 0,
): ActivityClockState {
  return {
    currentRoute: pathname,
    currentArea: inferAreaFromRouteAndStep(pathname),
    stageId: null,
    step: null,
    hidden: false,
    sessionPaused: false,
    idle: false,
    lastTickAtMs: nowMs,
    lastInputAtMs: nowMs,
    lastStudiedInputAtMs: null,
    todayActiveSecTotal: Math.max(0, initialTodayActiveSec),
    pendingRouteSec: 0,
    pendingAreaSec: {},
  };
}

export function recordActivityClockInput(
  state: ActivityClockState,
  nowMs: number,
): ActivityClockState {
  return {
    ...state,
    idle: false,
    lastInputAtMs: nowMs,
    lastStudiedInputAtMs: nowMs,
  };
}

export function setActivityClockHidden(
  state: ActivityClockState,
  hidden: boolean,
  nowMs: number,
): ActivityClockState {
  if (state.hidden === hidden) return state;
  return {
    ...state,
    hidden,
    lastTickAtMs: nowMs,
    ...(hidden ? {} : { idle: false, lastInputAtMs: nowMs }),
  };
}

export function setActivityClockContext(
  state: ActivityClockState,
  ctx: ActivityClockContext,
  nowMs: number,
): ActivityClockState {
  const nextStep = ctx.step !== undefined ? ctx.step : state.step;
  const nextStageId = ctx.stageId !== undefined ? ctx.stageId : state.stageId;
  const nextPaused = ctx.paused !== undefined ? ctx.paused : state.sessionPaused;
  const nextArea = ctx.areaOverride ?? inferAreaFromRouteAndStep(state.currentRoute, nextStep);
  return {
    ...state,
    stageId: nextStageId ?? null,
    step: nextStep ?? null,
    sessionPaused: nextPaused,
    currentArea: nextArea,
    lastTickAtMs: nowMs,
  };
}

export function tickActivityClock(state: ActivityClockState, nowMs: number): ActivityClockState {
  const rawDeltaMs = nowMs - state.lastTickAtMs;
  if (rawDeltaMs <= 0) return state;

  if (state.hidden || state.sessionPaused) {
    return {
      ...state,
      lastTickAtMs: nowMs,
    };
  }

  if (nowMs - state.lastInputAtMs >= ACTIVITY_IDLE_THRESHOLD_MS) {
    return {
      ...state,
      idle: true,
      lastTickAtMs: nowMs,
    };
  }

  // Cap single tick credit to 5s to prevent sleep/wake clock jumps from counting inactive time
  const creditSec = Math.min(5, Math.max(0, rawDeltaMs / 1000));
  if (creditSec <= 0) {
    return { ...state, lastTickAtMs: nowMs };
  }

  const area = state.currentArea;
  const prevAreaSec = state.pendingAreaSec[area] ?? 0;

  return {
    ...state,
    idle: false,
    lastTickAtMs: nowMs,
    lastStudiedInputAtMs: state.lastStudiedInputAtMs ?? state.lastInputAtMs,
    todayActiveSecTotal: state.todayActiveSecTotal + creditSec,
    pendingRouteSec: state.pendingRouteSec + creditSec,
    pendingAreaSec: {
      ...state.pendingAreaSec,
      [area]: prevAreaSec + creditSec,
    },
  };
}

export function drainPendingClockEvents(
  state: ActivityClockState,
  nowMs: number,
  dayStartHour: number,
  idPrefix = "act",
): { nextState: ActivityClockState; events: ActivityEvent[] } {
  const dayKey = getStudyDayKey(nowMs, dayStartHour);
  const events: ActivityEvent[] = [];

  const areaEntries = Object.entries(state.pendingAreaSec) as Array<[StudyArea, number]>;
  for (const [area, sec] of areaEntries) {
    const rounded = Math.round(sec);
    if (rounded <= 0) continue;
    events.push({
      id: `${idPrefix}-time-${area}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      ts: nowMs,
      dayKey,
      type: "active_time",
      area,
      seconds: rounded,
      route: state.currentRoute,
      ...(state.stageId ? { stageId: state.stageId } : {}),
      ...(state.step ? { step: state.step } : {}),
    });
  }

  const routeRounded = Math.round(state.pendingRouteSec);
  if (routeRounded > 0) {
    events.push({
      id: `${idPrefix}-route-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      ts: nowMs,
      dayKey,
      type: "route_visit",
      area: state.currentArea,
      route: state.currentRoute,
      seconds: routeRounded,
    });
  }

  return {
    nextState: {
      ...state,
      pendingRouteSec: 0,
      pendingAreaSec: {},
    },
    events,
  };
}

export function shouldAutoPromptEndOfDayReport(params: {
  todayActiveSec: number;
  dailyGoalMinutes: number;
  lastStudiedInputAtMs: number | null;
  nowMs: number;
  alreadyFinishedOrDismissedToday: boolean;
}): boolean {
  if (params.alreadyFinishedOrDismissedToday) return false;
  if (params.todayActiveSec <= 0) return false;

  const goalReached = params.todayActiveSec >= params.dailyGoalMinutes * 60;
  if (goalReached) return true;

  if (
    params.lastStudiedInputAtMs !== null &&
    params.nowMs - params.lastStudiedInputAtMs >= REPORT_INACTIVITY_PROMPT_MS
  ) {
    return true;
  }

  return false;
}
