import { supabase } from '@/integrations/supabase/client';
import { unwrap } from './errors';
import { idSchema, utcDay } from './validation';
import { z } from 'zod';
import type { Row } from './db';
export type Session = Row<'sessions'>;
export type SessionStep = Row<'session_steps'>;
export const STEP_TYPES = ['listening','reading','words','speaking','writing'] as const;
export type StepType = typeof STEP_TYPES[number];
export async function listSessions() { return unwrap(await supabase.from('sessions').select('*, session_steps(*)').order('created_at',{ascending:false}), 'load sessions'); }
export async function getActiveSession() { const all = await listSessions(); return all.find(s=>s.status==='in_progress') ?? null; }
export async function startSession(_userId: string, cycles: number, _minutes?: Record<StepType,number>, requestId = crypto.randomUUID()) {
 const id=unwrap(await supabase.rpc('start_learning_session',{_request_id:idSchema.parse(requestId),_cycles:z.number().int().min(1).max(4).parse(cycles)}),'start session');
 const session=unwrap(await supabase.from('sessions').select('*').eq('id',id).single(),'load session');
 const steps=unwrap(await supabase.from('session_steps').select('*').eq('session_id',id).order('cycle_number').order('created_at'),'load steps');
 return {session,steps};
}
export async function completeStep(id:string,seconds:number,order:number) { return unwrap(await supabase.rpc('complete_learning_step',{_step_id:idSchema.parse(id),_seconds:z.number().int().min(0).max(86400).parse(seconds),_order:z.number().int().min(1).max(20).parse(order)}),'complete step'); }
export async function deleteSession(id:string) { const {error}=await supabase.from('sessions').delete().eq('id',idSchema.parse(id)); if(error)throw error; }
export async function listDailyStats(from='1970-01-01',to=utcDay()) { return unwrap(await supabase.from('daily_statistics').select('*').gte('activity_date',from).lte('activity_date',to).order('activity_date'),'load statistics'); }
export async function controlTimer(stepId: string, action: 'start' | 'pause' | 'resume' | 'notify'): Promise<SessionStep> {
  return unwrap(await supabase.rpc('control_learning_timer', { _step_id: idSchema.parse(stepId), _action: action }), 'save timer');
}

export function resolveDevUnlimitedSessions(env: {
  DEV?: unknown;
  VITE_DEV_UNLIMITED_SESSIONS?: unknown;
}): boolean {
  if (env.DEV !== true) return false;
  const flag = env.VITE_DEV_UNLIMITED_SESSIONS;
  return flag === "true" || flag === true;
}

export function isDevUnlimitedSessionsEnabled(): boolean {
  return resolveDevUnlimitedSessions({
    DEV: import.meta.env.DEV,
    VITE_DEV_UNLIMITED_SESSIONS: import.meta.env["VITE_DEV_UNLIMITED_SESSIONS"],
  });
}

