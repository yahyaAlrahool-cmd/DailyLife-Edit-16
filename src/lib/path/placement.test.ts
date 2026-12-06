import { describe, expect, it } from "vitest";
import {
  createInitialPlacementState,
  finalizePlacementAttempt,
  recordPlacementAnswer,
  scoreProductivePlacementTask,
  selectNextPlacementItem,
} from "./placement";
import type { CefrBand, PlacementItem } from "@/services/learningPath.schemas";

const BANDS: CefrBand[] = ["pre-A1", "A1", "A2", "B1", "B2", "B2+"];
const SKILLS = ["reading", "listening", "grammar", "vocabulary"] as const;

function buildTestBank(): PlacementItem[] {
  const items: PlacementItem[] = [];
  for (const band of BANDS) {
    for (const skill of SKILLS) {
      items.push({
        id: `${skill}-${band}`,
        skill,
        cefrBand: band,
        type:
          skill === "listening"
            ? "listening_mcq"
            : skill === "reading"
              ? "reading_mcq"
              : "multiple_choice",
        stimulus: `Question for ${skill} at ${band}`,
        audioRef: null,
        options: ["right", "wrong1", "wrong2"],
        answer: "right",
      });
    }
  }
  return items;
}

describe("adaptive placement engine", () => {
  const bank = buildTestBank();

  it("places a strong user at B2+ / B2-1 start stage", () => {
    let state = createInitialPlacementState(12);
    for (let i = 0; i < 12; i++) {
      const next = selectNextPlacementItem(state, bank);
      if (!next) break;
      state = recordPlacementAnswer(state, next, "right", "2026-01-01T09:00:00.000Z");
    }

    const attempt = finalizePlacementAttempt(state, {
      writingText:
        "I usually wake up early, drink tea, and study English for an hour before work. Although speaking clearly takes practice, reading short stories every morning has steadily improved my vocabulary.",
      speakingText:
        "Today I would like to describe my favorite weekend routine in detail because it helps me stay relaxed and organized.",
    });

    expect(attempt.overallStartStage).toBe("B2-1");
    expect(attempt.skillProfile.reading?.band).toMatch(/^B2/);
    expect(attempt.skillProfile.writing?.advisoryOnly).toBe(true);
    expect(attempt.skillProfile.speaking?.advisoryOnly).toBe(true);
  });

  it("places a weak user below A1 (pre-A1) and recommends A1-1 with scaffolding note", () => {
    let state = createInitialPlacementState(12);
    for (let i = 0; i < 12; i++) {
      const next = selectNextPlacementItem(state, bank);
      if (!next) break;
      state = recordPlacementAnswer(state, next, "wrong1", "2026-01-01T09:00:00.000Z");
    }

    const attempt = finalizePlacementAttempt(state);
    expect(attempt.overallStartStage).toBe("A1-1");
    expect(attempt.skillProfile.grammar?.band).toBe("pre-A1");
    expect(attempt.advisoryNotes.some((n) => n.includes("pre-A1") || n.includes("A1-1"))).toBe(
      true,
    );
  });

  it("converges and terminates on inconsistent alternating answers", () => {
    let state = createInitialPlacementState(16);
    for (let i = 0; i < 16; i++) {
      const next = selectNextPlacementItem(state, bank);
      if (!next) break;
      const ans = i % 2 === 0 ? "right" : "wrong1";
      state = recordPlacementAnswer(state, next, ans, "2026-01-01T09:00:00.000Z");
    }

    expect(state.completed).toBe(true);
    expect(state.stopRule.stopReason).toBe("converged");
    expect(state.answeredIds.length).toBeLessThan(16);
  });

  it("marks productive writing/speaking rubric results as advisoryOnly", () => {
    const w = scoreProductivePlacementTask({
      skill: "writing",
      responseText: "My name is Ali. I live in Cairo and I study English.",
      targetHints: ["name", "live"],
    });
    expect(w.advisoryOnly).toBe(true);
    expect(w.scorePct).toBeGreaterThan(20);
  });
});
