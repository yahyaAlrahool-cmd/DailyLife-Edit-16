import type { getLearningSummary } from "@/services/learning";
import { STEP_TYPES } from "@/services/sessions";
import { elapsedMilliseconds } from './session-clock';

export function summarizeDailySession(sessions: Awaited<ReturnType<typeof getLearningSummary>>['sessions'], fallbackCycles: number, cycleMinutes: number, now = Date.now()) {
  const steps = sessions.flatMap(session => session.session_steps);
  const completed = steps.filter(step => step.status === 'completed');
  const completedCycles = sessions.reduce((sum, session) => sum + Array.from({length: session.selected_cycles}, (_, i) => i + 1).filter(cycle => session.session_steps.filter(step => step.cycle_number === cycle && step.status === 'completed').length === 5).length, 0);
  const plannedSeconds = steps.length ? steps.reduce((sum, step) => sum + step.planned_duration_seconds, 0) : fallbackCycles * cycleMinutes * 60;
  const actualSeconds = steps.reduce((sum, step) => sum + (step.status === 'completed' ? step.actual_duration_seconds : Math.floor(elapsedMilliseconds(step, now) / 1000)), 0);
  const stepsCompleted = steps.length > 0 && completed.length === steps.length;
  const stepCompletion = steps.length ? completed.length / steps.length : 0;
  const timeCompletion = plannedSeconds > 0 ? Math.min(1, actualSeconds / plannedSeconds) : 0;
  return {
    plannedCycles: sessions.length ? sessions.reduce((sum, session) => sum + session.selected_cycles, 0) : fallbackCycles,
    completedCycles,
    plannedSeconds,
    actualSeconds,
    stepsCompleted,
    stepCompletion,
    completion: timeCompletion,
  };
}

/** Match the session screen's saved cycle/step order, never relation-return order. */
export function summarizeActiveSession(sessions: Awaited<ReturnType<typeof getLearningSummary>>["sessions"]) {
  const session = sessions.find((item) => item.status === "in_progress");
  if (!session) return null;
  const steps = [...session.session_steps].sort((a, b) => a.cycle_number - b.cycle_number || STEP_TYPES.indexOf(a.step_type as typeof STEP_TYPES[number]) - STEP_TYPES.indexOf(b.step_type as typeof STEP_TYPES[number]));
  const next = steps.find((item) => item.status !== "completed");
  const cycle = next?.cycle_number ?? session.selected_cycles;
  const cycleSteps = steps.filter((item) => item.cycle_number === cycle);
  const completed = cycleSteps.filter((item) => item.status === "completed");
  return { session, next, cycle, cycleSteps, completed, completedSeconds: completed.reduce((sum, item) => sum + item.actual_duration_seconds, 0), plannedSeconds: cycleSteps.reduce((sum, item) => sum + item.planned_duration_seconds, 0) };
}

export function summarizeLearning(data: Awaited<ReturnType<typeof getLearningSummary>>, today: string) {
  const day = 86400000;
  const dayStart = Date.parse(`${today}T00:00:00Z`);
  const weekStart = dayStart - 6 * day;
  const week = data.stats.filter((s) => Date.parse(s.activity_date) >= weekStart && s.activity_date <= today);
  const totalSeconds = week.reduce((sum, s) => sum + s.total_study_seconds, 0);
  const speakingSeconds = week.reduce((sum, s) => sum + s.speaking_seconds, 0);
  const activeDays = new Set(data.stats.filter((s) => s.total_study_seconds > 0).map((s) => s.activity_date));
  let streak = 0;
  let cursor = activeDays.has(today) ? dayStart : dayStart - day;
  while (activeDays.has(new Date(cursor).toISOString().slice(0, 10))) { streak++; cursor -= day; }
  const inWeek = (date: string) => Date.parse(date) >= weekStart && Date.parse(date) < dayStart + day;
  return {
    totalSeconds, speakingSeconds, streak,
    words: data.words.filter((w) => inWeek(w.created_at)).length,
    phrases: data.phrases.filter((p) => inWeek(p.created_at)).length,
    due: data.phrases.filter((p) => p.next_review_at && Date.parse(p.next_review_at) <= Date.now() && !p.mastered_at).length,
    todaySeconds: data.stats.find((s) => s.activity_date === today)?.total_study_seconds ?? 0,
    recent: data.phrases.slice(0, 4),
    activeDays,
  };
}