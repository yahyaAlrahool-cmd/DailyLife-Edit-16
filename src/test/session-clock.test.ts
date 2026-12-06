import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
import { DEFAULT_ACTIVITY_MINUTES, DEFAULT_CYCLE_MINUTES, elapsedMilliseconds, targetReached } from '@/lib/session-clock';
const clock={timer_elapsed_ms:1200,timer_started_at:'2026-10-30T12:00:00Z',timer_paused:false,timer_notified_at:null};
describe('Phase 3A timer rules',()=>{
 it('keeps the specified five default durations and 65-minute cycle',()=>{expect(DEFAULT_ACTIVITY_MINUTES).toEqual([20,15,15,10,5]);expect(DEFAULT_CYCLE_MINUTES).toBe(65);});
 it('counts inactive and refreshed time using timestamps, not ticks',()=>{expect(elapsedMilliseconds(clock,Date.parse('2026-10-30T12:02:00Z'))).toBe(121200);});
 it('does not count paused time',()=>{expect(elapsedMilliseconds({...clock,timer_paused:true,timer_started_at:null},Date.parse('2026-10-30T13:00:00Z'))).toBe(1200);});
 it('permits continuing beyond the planned target',()=>{expect(elapsedMilliseconds(clock,Date.parse('2026-10-30T13:00:00Z'))).toBe(3601200);});
 it('notifies only when the target is reached and never after a saved notification',()=>{expect(targetReached(clock,20*60,Date.parse('2026-10-30T12:19:58Z'))).toBe(false);expect(targetReached(clock,20*60,Date.parse('2026-10-30T12:20:00Z'))).toBe(true);expect(targetReached({...clock,timer_notified_at:'2026-10-30T12:20:00Z'},20*60,Date.parse('2026-10-30T13:00:00Z'))).toBe(false);});
});