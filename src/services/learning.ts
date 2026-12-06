import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "./errors";
import { utcDay } from './validation';

/** Database policies enforce ownership; these filters additionally scope the dashboard. */
export async function getLearningSummary(userId: string) {
  const [stats, words, phrases, sessions] = await Promise.all([
    supabase.from("daily_statistics").select("*").eq("user_id", userId).order("activity_date"),
    supabase.from("user_words").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("phrases").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("sessions").select("*, session_steps(*)").eq("user_id", userId).eq("session_date", utcDay()).order("created_at", { ascending: false }),
  ]);
  return { stats: unwrap(stats, "load your study history"), words: unwrap(words, "load your vocabulary"), phrases: unwrap(phrases, "load your phrases"), sessions: unwrap(sessions, "load your session") };
}