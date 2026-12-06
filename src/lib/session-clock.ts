export type ClockState = { timer_elapsed_ms: number; timer_started_at: string | null; timer_paused: boolean; timer_notified_at: string | null };
export function elapsedMilliseconds(clock: ClockState, now = Date.now()): number {
  const base = Math.max(0, clock.timer_elapsed_ms);
  if (clock.timer_paused || !clock.timer_started_at) return base;
  return base + Math.max(0, now - Date.parse(clock.timer_started_at));
}
export function targetReached(clock: ClockState, plannedSeconds: number, now = Date.now()): boolean {
  return !clock.timer_notified_at && elapsedMilliseconds(clock, now) >= plannedSeconds * 1000;
}
export function formatStudyTime(seconds: number): string {
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${Math.floor(seconds % 60)}s`;
}
export const DEFAULT_ACTIVITY_MINUTES = [20, 15, 15, 10, 5] as const;
export const DEFAULT_CYCLE_MINUTES = DEFAULT_ACTIVITY_MINUTES.reduce((sum, value) => sum + value, 0);