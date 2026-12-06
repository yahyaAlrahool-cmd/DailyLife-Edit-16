import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildLevelCatalog } from "@/lib/path-catalog";
import {
  getLearningPathState,
  getStages,
  isLearningPathEnabled,
  resetMockLearningPath,
  resolveLearningPathEnabled,
  unlockAllMockStages,
} from "@/services/learningPath";
import { isDevUnlimitedSessionsEnabled, resolveDevUnlimitedSessions } from "@/services/sessions";
import {
  DEV_BYPASS_USER_ID,
  isDevAuthBypassEnabled,
  resolveDevAuthBypass,
} from "@/lib/dev-auth";
import { createMockSupabaseClient } from "@/integrations/supabase/mockClient";

beforeEach(() => {
  resetMockLearningPath();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Learning Path DEV vs production gating", () => {
  it("enables Learning Path by default in DEV even without VITE_ENABLE_LEARNING_PATH_MOCK", () => {
    expect(resolveLearningPathEnabled({ DEV: true, VITE_ENABLE_LEARNING_PATH_MOCK: undefined })).toBe(
      true,
    );
    expect(resolveLearningPathEnabled({ DEV: true, VITE_ENABLE_LEARNING_PATH_MOCK: "false" })).toBe(
      true,
    );
    expect(isLearningPathEnabled()).toBe(true);
  });

  it("requires explicit VITE_ENABLE_LEARNING_PATH_MOCK=true in production builds (DEV=false)", () => {
    expect(
      resolveLearningPathEnabled({ DEV: false, VITE_ENABLE_LEARNING_PATH_MOCK: undefined }),
    ).toBe(false);
    expect(resolveLearningPathEnabled({ DEV: false, VITE_ENABLE_LEARNING_PATH_MOCK: "false" })).toBe(
      false,
    );
    expect(resolveLearningPathEnabled({ DEV: false, VITE_ENABLE_LEARNING_PATH_MOCK: "true" })).toBe(
      true,
    );
    expect(resolveLearningPathEnabled({ DEV: false, VITE_ENABLE_LEARNING_PATH_MOCK: true })).toBe(
      true,
    );
  });
});

describe("Session daily bypass DEV gating", () => {
  it("enables unlimited sessions only when BOTH DEV=true and VITE_DEV_UNLIMITED_SESSIONS=true", () => {
    expect(resolveDevUnlimitedSessions({ DEV: true, VITE_DEV_UNLIMITED_SESSIONS: undefined })).toBe(
      false,
    );
    expect(resolveDevUnlimitedSessions({ DEV: true, VITE_DEV_UNLIMITED_SESSIONS: "false" })).toBe(
      false,
    );
    expect(resolveDevUnlimitedSessions({ DEV: true, VITE_DEV_UNLIMITED_SESSIONS: "true" })).toBe(
      true,
    );
    expect(resolveDevUnlimitedSessions({ DEV: false, VITE_DEV_UNLIMITED_SESSIONS: "true" })).toBe(
      false,
    );
  });

  it("reads VITE_DEV_UNLIMITED_SESSIONS via isDevUnlimitedSessionsEnabled in DEV", () => {
    vi.stubEnv("VITE_DEV_UNLIMITED_SESSIONS", "false");
    expect(isDevUnlimitedSessionsEnabled()).toBe(false);

    vi.stubEnv("VITE_DEV_UNLIMITED_SESSIONS", "true");
    expect(isDevUnlimitedSessionsEnabled()).toBe(true);
  });
});

describe("DEV unlock all stages helper", () => {
  it("unlocks A1-B2 levels in DEV and restores normal locks on reset", () => {
    const initialCatalog = buildLevelCatalog(getLearningPathState(), getStages());
    expect(initialCatalog.find((l) => l.level === "A2")?.unlocked).toBe(false);
    expect(initialCatalog.find((l) => l.level === "B2")?.unlocked).toBe(false);

    const unlockedState = unlockAllMockStages();
    const unlockedCatalog = buildLevelCatalog(unlockedState, getStages());
    expect(unlockedCatalog.every((l) => l.unlocked)).toBe(true);
    expect(
      unlockedCatalog
        .find((l) => l.level === "A2")
        ?.tiles.find((t) => t.id === "A2-1")?.state,
    ).toBe("available");

    const resetState = resetMockLearningPath();
    const resetCatalog = buildLevelCatalog(resetState, getStages());
    expect(resetCatalog.find((l) => l.level === "A2")?.unlocked).toBe(false);
  });
});

describe("DEV-only auth bypass gating", () => {
  it("is enabled by default in DEV unless VITE_DEV_SKIP_AUTH=false", () => {
    expect(resolveDevAuthBypass({ DEV: true, VITE_DEV_SKIP_AUTH: undefined })).toBe(true);
    expect(resolveDevAuthBypass({ DEV: true, VITE_DEV_SKIP_AUTH: "true" })).toBe(true);
    expect(resolveDevAuthBypass({ DEV: true, VITE_DEV_SKIP_AUTH: "" })).toBe(true);
    expect(resolveDevAuthBypass({ DEV: true, VITE_DEV_SKIP_AUTH: "false" })).toBe(false);
    expect(resolveDevAuthBypass({ DEV: true, VITE_DEV_SKIP_AUTH: false })).toBe(false);
    expect(isDevAuthBypassEnabled()).toBe(true);
  });

  it("can be turned off in DEV via VITE_DEV_SKIP_AUTH=false", () => {
    vi.stubEnv("VITE_DEV_SKIP_AUTH", "false");
    expect(isDevAuthBypassEnabled()).toBe(false);
  });

  it("is impossible to enable when DEV is false even if VITE_DEV_SKIP_AUTH is set", () => {
    expect(resolveDevAuthBypass({ DEV: false, VITE_DEV_SKIP_AUTH: undefined })).toBe(false);
    expect(resolveDevAuthBypass({ DEV: false, VITE_DEV_SKIP_AUTH: "true" })).toBe(false);
    expect(resolveDevAuthBypass({ DEV: false, VITE_DEV_SKIP_AUTH: true })).toBe(false);

    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_DEV_SKIP_AUTH", "true");
    expect(isDevAuthBypassEnabled()).toBe(false);
  });

  it("allows mockClient data reads for dev-user while keeping auth.getUser() null for /auth reachability", async () => {
    const mock = createMockSupabaseClient();
    const { data: authData } = await mock.auth.getUser();
    expect(authData.user).toBeNull();

    const { data: profile, error } = await mock
      .from("profiles")
      .select("*")
      .eq("id", DEV_BYPASS_USER_ID)
      .single();
    expect(error).toBeNull();
    expect(profile).toMatchObject({ id: DEV_BYPASS_USER_ID });
  });
});
