import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
export type Row<T extends keyof Tables> = Tables[T]["Row"];
export type Insert<T extends keyof Tables> = Tables[T]["Insert"];
export type Update<T extends keyof Tables> = Tables[T]["Update"];

/** Review stages 1–4 map to these day intervals. */
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;
export const DEFAULT_DURATIONS_MIN = { listening: 20, reading: 15, words: 15, speaking: 10, writing: 5 } as const;
