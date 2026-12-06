import { describe, expect, it } from "vitest";
import {
  createSupabaseLearningPathProvider,
  LEARNING_PATH_PROVIDER_MODE,
  resolveLearningPathProviderMode,
  type SupabaseLikeClient,
  type SupabaseQueryResult,
  type SupabaseTableQuery,
} from "@/services/learningPath.supabase";

function createFakeSupabaseClient(): SupabaseLikeClient {
  const tables = new Map<string, Array<Record<string, unknown>>>();

  function getRows(table: string): Array<Record<string, unknown>> {
    let arr = tables.get(table);
    if (!arr) {
      arr = [];
      tables.set(table, arr);
    }
    return arr;
  }

  return {
    from<Row extends Record<string, unknown>>(table: string): SupabaseTableQuery<Row> {
      let mode: "select" | "insert" | "upsert" | "update" | "delete" = "select";
      let payload: Partial<Row> | Partial<Row>[] | null = null;
      let onConflictKey: string | undefined;
      const filters: Array<{ col: string; val: unknown }> = [];
      let orderCfg: { col: string; asc: boolean } | null = null;
      let limitVal: number | null = null;

      function execute(): SupabaseQueryResult<Row[]> {
        const rows = getRows(table);
        const matches = (r: Record<string, unknown>) =>
          filters.every((f) => r[f.col] === f.val);

        if (mode === "select") {
          let out = rows.filter(matches).map((r) => ({ ...r })) as Row[];
          if (orderCfg) {
            const { col, asc } = orderCfg;
            out.sort((a, b) => {
              const av = String(a[col] ?? "");
              const bv = String(b[col] ?? "");
              return asc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          if (limitVal !== null) out = out.slice(0, limitVal);
          return { data: out, error: null };
        }

        if (mode === "insert" || mode === "upsert") {
          const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
          const conflictCols = (onConflictKey ?? "id").split(",").map((s) => s.trim());
          const affected: Row[] = [];
          for (const item of items) {
            const idx =
              mode === "upsert"
                ? rows.findIndex((existing) =>
                    conflictCols.every((c) => existing[c] !== undefined && existing[c] === item[c]),
                  )
                : -1;
            if (idx >= 0) {
              rows[idx] = { ...rows[idx], ...item };
              affected.push({ ...rows[idx] } as Row);
            } else {
              const copy = { ...item };
              rows.push(copy);
              affected.push({ ...copy } as Row);
            }
          }
          return { data: affected, error: null };
        }

        if (mode === "update") {
          const updated: Row[] = [];
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (row && matches(row)) {
              rows[i] = { ...row, ...(payload as Partial<Row>) };
              updated.push({ ...rows[i] } as Row);
            }
          }
          return { data: updated, error: null };
        }

        if (mode === "delete") {
          const kept = rows.filter((r) => !matches(r));
          tables.set(table, kept);
          return { data: [], error: null };
        }

        return { data: [], error: null };
      }

      const query: SupabaseTableQuery<Row> = {
        select() {
          mode = "select";
          return query;
        },
        insert(values) {
          mode = "insert";
          payload = values;
          return query;
        },
        upsert(values, options) {
          mode = "upsert";
          payload = values;
          onConflictKey = options?.onConflict;
          return query;
        },
        update(values) {
          mode = "update";
          payload = values;
          return query;
        },
        delete() {
          mode = "delete";
          return query;
        },
        eq(col, val) {
          filters.push({ col, val });
          return query;
        },
        order(col, options) {
          orderCfg = { col, asc: options?.ascending ?? true };
          return query;
        },
        limit(count) {
          limitVal = count;
          return query;
        },
        async maybeSingle() {
          const res = execute();
          return { data: res.data?.[0] ?? null, error: res.error };
        },
        then<TResult1 = SupabaseQueryResult<Row[]>, TResult2 = never>(
          onfulfilled?:
            | ((value: SupabaseQueryResult<Row[]>) => TResult1 | PromiseLike<TResult1>)
            | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return Promise.resolve(execute()).then(onfulfilled, onrejected);
        },
      };

      return query;
    },
  };
}

describe("LearningPath Supabase Provider (disabled by default, unit-tested with fake client)", () => {
  it("defaults to mock provider mode unless explicitly configured", () => {
    expect(LEARNING_PATH_PROVIDER_MODE).toBe("mock");
    expect(resolveLearningPathProviderMode({})).toBe("mock");
    expect(resolveLearningPathProviderMode({ VITE_LEARNING_PATH_PROVIDER: "supabase" })).toBe(
      "supabase",
    );
  });

  it("initializes profile, saves placement, completes units, enforces 3-word cap, and resets", async () => {
    const client = createFakeSupabaseClient();
    const fixedNow = () => new Date("2026-12-01T14:00:00.000Z");
    const provider = createSupabaseLearningPathProvider(client, "user-123", fixedNow);

    const initial = await provider.getState();
    expect(initial.activeStageId).toBe("A1-1");
    expect(initial.dailyBudgetMin).toBe(60);

    const afterBudget = await provider.updateDailyBudget(90);
    expect(afterBudget.dailyBudgetMin).toBe(90);

    const afterHints = await provider.toggleArabicHints(false);
    expect(afterHints.showArabicHints).toBe(false);

    const placed = await provider.savePlacementAttempt({
      id: "pl-1",
      completedAt: "2026-12-01T14:05:00.000Z",
      overallStartStage: "B1-1",
      reinforcementSkill: "writing",
      skillProfile: {
        reading: {
          band: "B1",
          scorePct: 80,
          confidence: 0.85,
          advisoryOnly: false,
          updatedAt: "2026-12-01T14:05:00.000Z",
        },
      },
      advisoryNotes: ["Focus on conditionals."],
    });
    expect(placed.activeStageId).toBe("B1-1");
    expect(placed.placementAttempt?.overallStartStage).toBe("B1-1");

    const afterUnit = await provider.completeStageUnit("b1-1-u1", "B1-1", 10, 92);
    expect(afterUnit.completedUnitIds).toContain("b1-1-u1");
    expect(afterUnit.completedTodayUnitIds).toContain("b1-1-u1");
    expect(afterUnit.minutesStudiedToday).toBe(10);
    expect(afterUnit.unitScores["b1-1-u1"]).toBe(92);

    // Personal 3-word cap enforcement
    await provider.addPersonalWord("w-1", true);
    await provider.addPersonalWord("w-2", false);
    await provider.addPersonalWord("w-3", true);
    const fourth = await provider.addPersonalWord("w-4", false);
    expect(fourth.ok).toBe(false);
    expect(fourth.reason).toBe("limit_reached");
    expect(fourth.state.personalWordIds).toHaveLength(3);

    const afterQueue = await provider.queueWordForPractice("w-4");
    expect(afterQueue.practiceQueueWordIds).toContain("w-4");

    const resetState = await provider.reset();
    expect(resetState.activeStageId).toBe("A1-1");
    expect(resetState.completedUnitIds).toHaveLength(0);
    expect(resetState.fsrsCards.length).toBeGreaterThan(0);

    const fsrsAfter = await provider.reviewFsrsItem(resetState.fsrsCards[0]!.id, "Good");
    expect(fsrsAfter.fsrsCards[0]!.reps).toBeGreaterThanOrEqual(1);
  });
});
