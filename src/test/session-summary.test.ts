import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { summarizeActiveSession, summarizeDailySession } from '@/lib/learning-summary';
import type { getLearningSummary } from '@/services/learning';
type Sessions = Awaited<ReturnType<typeof getLearningSummary>>['sessions'];
const session = (status: string, steps: unknown[]): Sessions[number] => ({ id: 'test', status, selected_cycles: 2, session_steps: steps } as Sessions[number]);
const step = (cycle_number: number, step_type: string, status = 'not_started', planned_duration_seconds = 420) => ({ cycle_number, step_type, status, planned_duration_seconds, actual_duration_seconds: status === 'completed' ? 120 : 0 });
describe('Saved session summary', () => {
  it('never treats a completed session as the active session', () => {
    expect(summarizeActiveSession([session('completed', [])])).toBeNull();
    expect(summarizeActiveSession([session('completed', []), session('in_progress', [step(1, 'reading')])])?.next?.step_type).toBe('reading');
  });
  it('selects the next saved step in cycle order even when returned out of order', () => {
    const saved = session('in_progress', [step(2, 'writing'), step(1, 'listening', 'completed'), step(2, 'reading'), step(2, 'listening')]);
    expect(summarizeActiveSession([saved])?.cycle).toBe(2);
    expect(summarizeActiveSession([saved])?.next?.step_type).toBe('listening');
  });
  it('uses saved step durations and actual completed time', () => {
    const saved = session('in_progress', [step(1, 'listening', 'completed', 420), step(1, 'reading', 'not_started', 900)]);
    expect(summarizeActiveSession([saved])?.plannedSeconds).toBe(1320);
    expect(summarizeActiveSession([saved])?.completedSeconds).toBe(120);
  });
  it('never reports 100% completion when 5 steps are checked off in 34s out of 65m', () => {
    const quickSteps = [
      { cycle_number: 1, step_type: 'listening', status: 'completed', planned_duration_seconds: 900, actual_duration_seconds: 8 },
      { cycle_number: 1, step_type: 'reading', status: 'completed', planned_duration_seconds: 900, actual_duration_seconds: 7 },
      { cycle_number: 1, step_type: 'words', status: 'completed', planned_duration_seconds: 600, actual_duration_seconds: 6 },
      { cycle_number: 1, step_type: 'speaking', status: 'completed', planned_duration_seconds: 600, actual_duration_seconds: 6 },
      { cycle_number: 1, step_type: 'writing', status: 'completed', planned_duration_seconds: 900, actual_duration_seconds: 7 },
    ];
    const completedSession = { id: 'fast', status: 'completed', selected_cycles: 1, session_steps: quickSteps } as Sessions[number];
    const daily = summarizeDailySession([completedSession], 1, 65, Date.now());
    expect(daily.stepsCompleted).toBe(true);
    expect(daily.actualSeconds).toBe(34);
    expect(daily.plannedSeconds).toBe(3900);
    expect(daily.completion).toBeCloseTo(34 / 3900, 5);
    expect(Math.round(daily.completion * 100)).toBe(1);
  });
});