import type { z } from "zod";
import {
  isUsingMockData,
  markMockUsed,
  resetMockDataFlag,
  resolveMediaUrl,
  subscribeMockDataFlag,
} from "@/lib/simple/media-and-mock";
import type {
  CatalogItem,
  GrammarRule,
  OxfordWord,
  StoryPart,
  WeeklyPlanData,
  Word350Entry,
} from "@/lib/simple/schemas";

export { isUsingMockData, resolveMediaUrl, subscribeMockDataFlag };

type CacheEntry<T> = {
  data: T;
  isMock: boolean;
};

const cache = new Map<string, CacheEntry<unknown>>();

export async function loadValidatedJson<T>(
  key: string,
  url: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  fallback: T,
): Promise<{ data: T; isMock: boolean }> {
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing) return existing;

  if (typeof window === "undefined" || typeof fetch !== "function") {
    const entry: CacheEntry<T> = { data: fallback, isMock: true };
    cache.set(key, entry);
    markMockUsed(true);
    return entry;
  }

  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json") && !contentType.includes("text/plain")) {
      throw new Error("Non-JSON response");
    }
    const json: unknown = await res.json();
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error("Schema validation failed");
    }
    const entry: CacheEntry<T> = { data: parsed.data, isMock: false };
    cache.set(key, entry);
    return entry;
  } catch {
    const entry: CacheEntry<T> = { data: fallback, isMock: true };
    cache.set(key, entry);
    markMockUsed(true);
    return entry;
  }
}

function canFetchPublicJson(): boolean {
  if (typeof window === "undefined" || typeof fetch !== "function") return false;
  return (
    typeof import.meta !== "undefined" && import.meta.env?.["VITE_ENABLE_PUBLIC_JSON"] === "true"
  );
}

async function resolveSimpleResource<T>(
  key: string,
  url: string,
  loadSchema: () => Promise<z.ZodType<T, z.ZodTypeDef, unknown>>,
  loadFallback: () => Promise<T>,
): Promise<T> {
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing) return existing.data;

  const fallback = await loadFallback();
  if (!canFetchPublicJson()) {
    cache.set(key, { data: fallback, isMock: true });
    markMockUsed(true);
    return fallback;
  }
  const schema = await loadSchema();
  const res = await loadValidatedJson(key, url, schema, fallback);
  return res.data;
}

export async function loadWords350(): Promise<Word350Entry[]> {
  return resolveSimpleResource(
    "words-350",
    "/data/words-350.json",
    async () => (await import("@/lib/simple/schemas")).words350FileSchema,
    async () => (await import("@/content/simple/mock/words-350")).MOCK_WORDS_350,
  );
}

export async function loadOxfordLevels(): Promise<OxfordWord[]> {
  return resolveSimpleResource(
    "oxford-levels",
    "/data/oxford-levels.json",
    async () => (await import("@/lib/simple/schemas")).oxfordLevelsFileSchema,
    async () => (await import("@/content/simple/mock/oxford")).MOCK_OXFORD_WORDS,
  );
}

export async function loadGrammarRules(): Promise<GrammarRule[]> {
  return resolveSimpleResource(
    "grammar-rules",
    "/data/grammar-rules.json",
    async () => (await import("@/lib/simple/schemas")).grammarRulesFileSchema,
    async () => (await import("@/content/simple/mock/grammar")).MOCK_GRAMMAR_RULES,
  );
}

export async function loadWeeklyPlan(): Promise<WeeklyPlanData> {
  return resolveSimpleResource(
    "weekly-plan",
    "/data/weekly-plan.json",
    async () => (await import("@/lib/simple/schemas")).weeklyPlanFileSchema,
    async () => (await import("@/content/simple/mock/weekly-plan")).MOCK_WEEKLY_PLAN,
  );
}

export async function loadCatalog(): Promise<CatalogItem[]> {
  return resolveSimpleResource(
    "catalog",
    "/data/catalog.json",
    async () => (await import("@/lib/simple/schemas")).catalogFileSchema,
    async () => (await import("@/content/simple/mock/catalog")).MOCK_CATALOG,
  );
}

export async function loadStoryPart(partId: string): Promise<StoryPart> {
  const safeId = partId.replace(/[^a-zA-Z0-9_-]/g, "");
  return resolveSimpleResource(
    `story:${safeId}`,
    `/data/stories/${safeId}.json`,
    async () => (await import("@/lib/simple/schemas")).storyPartSchema,
    async () => {
      const { MOCK_STORY_PARTS } = await import("@/content/simple/mock/stories");
      return MOCK_STORY_PARTS.find((p) => p.id === partId) ?? MOCK_STORY_PARTS[0]!;
    },
  );
}

export function resetSimpleDataCache(): void {
  cache.clear();
  resetMockDataFlag();
}
