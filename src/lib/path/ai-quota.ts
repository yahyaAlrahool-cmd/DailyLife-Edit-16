import { aiQuotaStateSchema, type AiQuotaState } from "@/services/learningPath.schemas";

export const DEFAULT_AI_DAILY_LIMIT = 20;
export const TUTOR_RESTING_MESSAGE = "Tutor resting, continue with prepared exercises";

export interface AiQuotaStorage {
  getQuotaState(): AiQuotaState | null;
  saveQuotaState(state: AiQuotaState): void;
  getCachedResponse<T>(cacheKey: string): T | null;
  setCachedResponse<T>(cacheKey: string, value: T): void;
}

export function createMemoryAiQuotaStorage(): AiQuotaStorage {
  let state: AiQuotaState | null = null;
  const cache = new Map<string, unknown>();
  return {
    getQuotaState: () => state,
    saveQuotaState: (next) => {
      state = next;
    },
    getCachedResponse: <T>(key: string) => (cache.get(key) as T | undefined) ?? null,
    setCachedResponse: <T>(key: string, value: T) => {
      cache.set(key, value);
    },
  };
}

/** Deterministic FNV-1a 64-bit hex cache key (works identically in browser & Node with zero async). */
export function buildAiCacheKey(parts: {
  kind: string;
  stageCode: string;
  promptOrInput: string;
  summaryHash?: string;
}): string {
  const normalized = [
    parts.kind.trim().toLowerCase(),
    parts.stageCode.trim().toLowerCase(),
    parts.promptOrInput.trim().replace(/\s+/g, " ").toLowerCase(),
    parts.summaryHash ?? "",
  ].join("|");

  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function getOrInitQuotaState(
  storage: AiQuotaStorage,
  utcDay: string,
  dailyLimit = DEFAULT_AI_DAILY_LIMIT,
): AiQuotaState {
  const existing = storage.getQuotaState();
  if (existing && existing.utcDay === utcDay) {
    return aiQuotaStateSchema.parse({ ...existing, dailyLimit });
  }
  const fresh = aiQuotaStateSchema.parse({
    utcDay,
    callsUsed: 0,
    dailyLimit,
    cacheHits: 0,
    restingUntilIso: null,
    lastErrorKind: "none",
  });
  storage.saveQuotaState(fresh);
  return fresh;
}

export function isTutorResting(state: AiQuotaState, now: Date = new Date()): boolean {
  if (state.callsUsed >= state.dailyLimit) return true;
  if (state.restingUntilIso && Date.parse(state.restingUntilIso) > now.getTime()) {
    return true;
  }
  return false;
}

export async function runWithAiQuota<T>(input: {
  storage: AiQuotaStorage;
  cacheKey: string;
  dailyLimit?: number;
  now?: Date;
  execute: () => Promise<
    { ok: true; data: T } | { ok: false; status: 429 | 500; message?: string }
  >;
}): Promise<
  | { status: "ok"; data: T; fromCache: boolean; quota: AiQuotaState }
  | { status: "resting"; fallbackMessage: string; quota: AiQuotaState }
> {
  const now = input.now ?? new Date();
  const utcDay = now.toISOString().slice(0, 10);
  const state = getOrInitQuotaState(
    input.storage,
    utcDay,
    input.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT,
  );

  // 1. Always serve cache first without burning a daily call
  const cached = input.storage.getCachedResponse<T>(input.cacheKey);
  if (cached !== null) {
    const next = aiQuotaStateSchema.parse({
      ...state,
      cacheHits: state.cacheHits + 1,
    });
    input.storage.saveQuotaState(next);
    return { status: "ok", data: cached, fromCache: true, quota: next };
  }

  // 2. Check daily cap or active 429 cooldown
  if (isTutorResting(state, now)) {
    const next = aiQuotaStateSchema.parse({
      ...state,
      lastErrorKind: state.callsUsed >= state.dailyLimit ? "quota_cap" : "rate_limit_429",
    });
    input.storage.saveQuotaState(next);
    return { status: "resting", fallbackMessage: TUTOR_RESTING_MESSAGE, quota: next };
  }

  // 3. Execute live/mock provider call
  const res = await input.execute();
  if (!res.ok) {
    const restingUntilIso =
      res.status === 429
        ? new Date(now.getTime() + 15 * 60_000).toISOString()
        : state.restingUntilIso;
    const next = aiQuotaStateSchema.parse({
      ...state,
      callsUsed: state.callsUsed + 1,
      restingUntilIso,
      lastErrorKind: res.status === 429 ? "rate_limit_429" : state.lastErrorKind,
    });
    input.storage.saveQuotaState(next);
    return { status: "resting", fallbackMessage: TUTOR_RESTING_MESSAGE, quota: next };
  }

  input.storage.setCachedResponse(input.cacheKey, res.data);
  const next = aiQuotaStateSchema.parse({
    ...state,
    callsUsed: state.callsUsed + 1,
    lastErrorKind: "none",
  });
  input.storage.saveQuotaState(next);
  return { status: "ok", data: res.data, fromCache: false, quota: next };
}
