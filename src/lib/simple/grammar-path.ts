import { isCardDue } from "@/lib/path/fsrs";
import type { GrammarProgressState, GrammarRule } from "@/lib/simple/schemas";

export type GrammarStageKind = "intro" | "review" | "mix";

export interface GrammarStageNode {
  stageId: number; // 1..116
  kind: GrammarStageKind;
  primaryRuleId: number; // 1..17
  includedRuleIds: number[]; // single rule for intro/review, [1..N] for mix
  repeatIndex: number; // 1 for intro, 1..3 for review/mix
  label: string;
}

/**
 * Generates the exact 116-stage grammar progression:
 * - Rule 1: stages 1..4 (1 intro + 3 review)
 * - Rules 2..17: for each rule N, 1 intro + 3 review + 3 mix of rules [1..N] = 7 stages
 * Total = 4 + 16 * 7 = 116 stages.
 */
export function buildGrammarPath116(): GrammarStageNode[] {
  const nodes: GrammarStageNode[] = [];
  let nextId = 1;

  // Rule 1: 4 stages (1 intro + 3 review)
  nodes.push({
    stageId: nextId++,
    kind: "intro",
    primaryRuleId: 1,
    includedRuleIds: [1],
    repeatIndex: 1,
    label: "Rule 1 · Intro",
  });
  for (let r = 1; r <= 3; r++) {
    nodes.push({
      stageId: nextId++,
      kind: "review",
      primaryRuleId: 1,
      includedRuleIds: [1],
      repeatIndex: r,
      label: `Rule 1 · Review ${r}`,
    });
  }

  // Rules 2..17: 1 intro + 3 review + 3 mix each = 112 stages
  for (let ruleId = 2; ruleId <= 17; ruleId++) {
    nodes.push({
      stageId: nextId++,
      kind: "intro",
      primaryRuleId: ruleId,
      includedRuleIds: [ruleId],
      repeatIndex: 1,
      label: `Rule ${ruleId} · Intro`,
    });

    for (let r = 1; r <= 3; r++) {
      nodes.push({
        stageId: nextId++,
        kind: "review",
        primaryRuleId: ruleId,
        includedRuleIds: [ruleId],
        repeatIndex: r,
        label: `Rule ${ruleId} · Review ${r}`,
      });
    }

    const mixPool = Array.from({ length: ruleId }, (_, idx) => idx + 1);
    for (let m = 1; m <= 3; m++) {
      nodes.push({
        stageId: nextId++,
        kind: "mix",
        primaryRuleId: ruleId,
        includedRuleIds: mixPool,
        repeatIndex: m,
        label: `Mix 1–${ruleId} · Set ${m}`,
      });
    }
  }

  return nodes;
}

export const GRAMMAR_PATH_116: readonly GrammarStageNode[] = buildGrammarPath116();

export function getGrammarStageNode(stageId: number): GrammarStageNode {
  const clamped = Math.max(1, Math.min(116, Math.round(stageId)));
  return GRAMMAR_PATH_116[clamped - 1] ?? GRAMMAR_PATH_116[0]!;
}

/**
 * Deterministic seeded PRNG (Mulberry32) so mix sampling is reproducible under test.
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Picks rules for a Mix stage, prioritizing earlier rules with lower accuracy
 * or due FSRS cards, while keeping deterministic output for a given seed.
 */
export function sampleMixRuleIds(input: {
  allowedRuleIds: readonly number[];
  count: number;
  grammarState: Pick<GrammarProgressState, "ruleAccuracy" | "ruleFsrsCards">;
  seed: number;
  now?: Date;
}): number[] {
  if (input.allowedRuleIds.length === 0 || input.count <= 0) return [];
  const now = input.now ?? new Date();
  const rand = seededRandom(input.seed);

  const weighted = input.allowedRuleIds.map((ruleId) => {
    const key = String(ruleId);
    const acc = input.grammarState.ruleAccuracy[key];
    const card = input.grammarState.ruleFsrsCards[key];
    const isDue = card ? isCardDue(card, now) : true;

    let weight = 1;
    if (acc === undefined) {
      weight += 2;
    } else {
      weight += Math.max(0, (100 - acc) / 20);
    }
    if (isDue) weight += 2.5;
    // Slight deterministic jitter for tie-breaking
    const score = weight * (0.75 + rand() * 0.5);
    return { ruleId, score };
  });

  weighted.sort((a, b) => b.score - a.score || a.ruleId - b.ruleId);
  return weighted.slice(0, Math.min(input.count, weighted.length)).map((w) => w.ruleId);
}

export function findGrammarRule(rules: readonly GrammarRule[], ruleId: number): GrammarRule {
  return rules.find((r) => r.id === ruleId) ?? rules[0]!;
}
