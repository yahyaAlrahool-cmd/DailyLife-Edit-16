import { describe, expect, it } from "vitest";
import {
  buildAiCacheKey,
  createMemoryAiQuotaStorage,
  DEFAULT_AI_DAILY_LIMIT,
  getOrInitQuotaState,
  runWithAiQuota,
  TUTOR_RESTING_MESSAGE,
} from "./ai-quota";

describe("ai-quota state machine", () => {
  it("serves identical requests from cache without consuming daily quota", async () => {
    const storage = createMemoryAiQuotaStorage();
    const key = buildAiCacheKey({
      kind: "writing_correction",
      stageCode: "A1-1",
      promptOrInput: "I want bread please",
    });

    const first = await runWithAiQuota({
      storage,
      cacheKey: key,
      dailyLimit: 5,
      now: new Date("2026-01-01T10:00:00Z"),
      execute: async () => ({ ok: true, data: { note: "Looks good" } }),
    });
    expect(first.status).toBe("ok");
    if (first.status === "ok") {
      expect(first.fromCache).toBe(false);
      expect(first.quota.callsUsed).toBe(1);
    }

    const second = await runWithAiQuota({
      storage,
      cacheKey: key,
      dailyLimit: 5,
      now: new Date("2026-01-01T10:05:00Z"),
      execute: async () => {
        throw new Error("Should not execute on cache hit");
      },
    });
    expect(second.status).toBe("ok");
    if (second.status === "ok") {
      expect(second.fromCache).toBe(true);
      expect(second.quota.callsUsed).toBe(1);
      expect(second.quota.cacheHits).toBe(1);
    }
  });

  it("gracefully falls back when daily cap or 429 is hit, and resets on a new UTC day", async () => {
    const storage = createMemoryAiQuotaStorage();
    const k1 = buildAiCacheKey({ kind: "tutor", stageCode: "A1-1", promptOrInput: "q1" });
    const k2 = buildAiCacheKey({ kind: "tutor", stageCode: "A1-1", promptOrInput: "q2" });
    const k3 = buildAiCacheKey({ kind: "tutor", stageCode: "A1-1", promptOrInput: "q3" });

    // Hit 429 on first call
    const r429 = await runWithAiQuota({
      storage,
      cacheKey: k1,
      dailyLimit: 5,
      now: new Date("2026-01-01T10:00:00Z"),
      execute: async () => ({ ok: false, status: 429 }),
    });
    expect(r429.status).toBe("resting");
    if (r429.status === "resting") {
      expect(r429.fallbackMessage).toBe(TUTOR_RESTING_MESSAGE);
    }

    // Immediate next call stays resting during cooldown
    const duringCooldown = await runWithAiQuota({
      storage,
      cacheKey: k2,
      dailyLimit: 5,
      now: new Date("2026-01-01T10:02:00Z"),
      execute: async () => ({ ok: true, data: "ok" }),
    });
    expect(duringCooldown.status).toBe("resting");

    // Next UTC day resets quota & cooldown
    const nextDay = await runWithAiQuota({
      storage,
      cacheKey: k3,
      dailyLimit: 1,
      now: new Date("2026-01-02T08:00:00Z"),
      execute: async () => ({ ok: true, data: "fresh" }),
    });
    expect(nextDay.status).toBe("ok");

    // Daily limit (1) now triggers resting on k2
    const capped = await runWithAiQuota({
      storage,
      cacheKey: k2,
      dailyLimit: 1,
      now: new Date("2026-01-02T08:05:00Z"),
      execute: async () => ({ ok: true, data: "blocked" }),
    });
    expect(capped.status).toBe("resting");
  });

  it("reads DEFAULT_AI_DAILY_LIMIT when no explicit dailyLimit override is passed", async () => {
    const storage = createMemoryAiQuotaStorage();
    const day = "2026-01-03";
    const init = getOrInitQuotaState(storage, day);
    expect(init.dailyLimit).toBe(DEFAULT_AI_DAILY_LIMIT);

    for (let i = 0; i < DEFAULT_AI_DAILY_LIMIT; i++) {
      const res = await runWithAiQuota({
        storage,
        cacheKey: buildAiCacheKey({ kind: "tutor", stageCode: "A1-1", promptOrInput: `msg-${i}` }),
        now: new Date(`${day}T09:00:00Z`),
        execute: async () => ({ ok: true, data: `reply-${i}` }),
      });
      expect(res.status).toBe("ok");
      expect(res.quota.dailyLimit).toBe(DEFAULT_AI_DAILY_LIMIT);
    }

    const overCap = await runWithAiQuota({
      storage,
      cacheKey: buildAiCacheKey({ kind: "tutor", stageCode: "A1-1", promptOrInput: "over-cap" }),
      now: new Date(`${day}T09:05:00Z`),
      execute: async () => ({ ok: true, data: "should-not-run" }),
    });
    expect(overCap.status).toBe("resting");
    if (overCap.status === "resting") {
      expect(overCap.fallbackMessage).toBe(TUTOR_RESTING_MESSAGE);
      expect(overCap.quota.callsUsed).toBe(DEFAULT_AI_DAILY_LIMIT);
    }
  });
});
