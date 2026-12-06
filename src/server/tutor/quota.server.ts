import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_AI_DAILY_LIMIT,
  TUTOR_RESTING_MESSAGE,
  getOrInitQuotaState,
  isTutorResting,
  type AiQuotaStorage,
} from "@/lib/path/ai-quota";
import { aiQuotaStateSchema, type AiQuotaState } from "@/services/learningPath.schemas";

export const QUOTA_ADAPTER_NOTE =
  "In-memory/local file counter (resets on restart, replace with DB later)";

export interface ServerAiQuotaStore {
  readonly adapterNote: string;
  getQuota(scopeKey: string, utcDay: string, dailyLimit?: number): AiQuotaState;
  saveQuota(scopeKey: string, state: AiQuotaState): AiQuotaState;
  getCached<T>(cacheKey: string): T | null;
  setCached<T>(cacheKey: string, value: T): void;
  reset(scopeKey?: string): void;
}

type PersistedPayload = {
  quotas: Record<string, AiQuotaState>;
  cache: Record<string, unknown>;
};

export function createMemoryFileQuotaStore(filePath?: string): ServerAiQuotaStore {
  const quotas = new Map<string, AiQuotaState>();
  const cache = new Map<string, unknown>();

  // Hydrate once if a file path was provided and exists
  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw) as Partial<PersistedPayload>;
        if (parsed.quotas) {
          for (const [k, v] of Object.entries(parsed.quotas)) {
            const check = aiQuotaStateSchema.safeParse(v);
            if (check.success) quotas.set(k, check.data);
          }
        }
        if (parsed.cache) {
          for (const [k, v] of Object.entries(parsed.cache)) {
            cache.set(k, v);
          }
        }
      }
    } catch {
      // Ignore unreadable/corrupt local temp quota file (resets on restart)
    }
  }

  function flushToFile() {
    if (!filePath) return;
    try {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedPayload = {
        quotas: Object.fromEntries(quotas.entries()),
        cache: Object.fromEntries(cache.entries()),
      };
      fs.writeFileSync(filePath, JSON.stringify(payload), "utf8");
    } catch {
      // Serverless / read-only FS safe fallback: stay in memory
    }
  }

  return {
    adapterNote: QUOTA_ADAPTER_NOTE,
    getQuota(scopeKey, utcDay, dailyLimit = DEFAULT_AI_DAILY_LIMIT) {
      const existing = quotas.get(scopeKey) ?? null;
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
      quotas.set(scopeKey, fresh);
      flushToFile();
      return fresh;
    },
    saveQuota(scopeKey, state) {
      const validated = aiQuotaStateSchema.parse(state);
      quotas.set(scopeKey, validated);
      flushToFile();
      return validated;
    },
    getCached<T>(cacheKey: string) {
      return (cache.get(cacheKey) as T | undefined) ?? null;
    },
    setCached<T>(cacheKey: string, value: T) {
      cache.set(cacheKey, value);
      flushToFile();
    },
    reset(scopeKey?: string) {
      if (scopeKey) {
        quotas.delete(scopeKey);
      } else {
        quotas.clear();
        cache.clear();
      }
      flushToFile();
    },
  };
}

let sharedStore: ServerAiQuotaStore | null = null;

export function getDefaultServerQuotaStore(): ServerAiQuotaStore {
  if (!sharedStore) {
    const defaultFile =
      process.env["NODE_ENV"] === "test"
        ? undefined
        : path.join(process.cwd(), ".tmp", "ai-tutor-quota.json");
    sharedStore = createMemoryFileQuotaStore(defaultFile);
  }
  return sharedStore;
}

export function resetServerAiQuotaStoreForTests(): void {
  if (sharedStore) {
    sharedStore.reset();
  }
}

export function createScopedQuotaStorageAdapter(
  store: ServerAiQuotaStore,
  scopeKey: string,
): AiQuotaStorage {
  return {
    getQuotaState: () =>
      store.getQuota(scopeKey, new Date().toISOString().slice(0, 10), DEFAULT_AI_DAILY_LIMIT),
    saveQuotaState: (next) => {
      store.saveQuota(scopeKey, next);
    },
    getCachedResponse: <T>(key: string) => store.getCached<T>(key),
    setCachedResponse: <T>(key: string, val: T) => {
      store.setCached(key, val);
    },
  };
}

export function getServerQuotaSnapshot(
  scopeKey = "default-learner",
  store: ServerAiQuotaStore = getDefaultServerQuotaStore(),
  now: Date = new Date(),
  dailyLimit = DEFAULT_AI_DAILY_LIMIT,
): AiQuotaState {
  const utcDay = now.toISOString().slice(0, 10);
  const adapter = createScopedQuotaStorageAdapter(store, scopeKey);
  return getOrInitQuotaState(adapter, utcDay, dailyLimit);
}

export { DEFAULT_AI_DAILY_LIMIT, TUTOR_RESTING_MESSAGE, isTutorResting };
