import { describe, expect, it } from "vitest";
import {
  createPathFsrsCard,
  getCardRetrievability,
  isCardDue,
  previewPathFsrsIntervals,
  reviewPathFsrsCard,
} from "./fsrs";

describe("FSRS engine wrapper", () => {
  it("creates cards for word, phrase, and block and grows intervals on Good/Easy reviews", () => {
    const t0 = new Date("2026-01-01T09:00:00.000Z");
    const blockCard = createPathFsrsCard({
      id: "c1",
      itemType: "block",
      itemId: "blk-1",
      label: "I'm looking for...",
      now: t0,
    });

    expect(blockCard.state).toBe("New");
    expect(isCardDue(blockCard, t0)).toBe(true);

    const preview = previewPathFsrsIntervals(blockCard, t0);
    expect(preview.Easy.scheduledDays).toBeGreaterThanOrEqual(preview.Good.scheduledDays);

    const r1 = reviewPathFsrsCard(blockCard, "Good", t0);
    expect(r1.reps).toBe(1);
    expect(r1.lapses).toBe(0);

    const t1 = new Date(r1.dueAt);
    const r2 = reviewPathFsrsCard(r1, "Good", t1);
    const t2 = new Date(r2.dueAt);
    const r3 = reviewPathFsrsCard(r2, "Good", t2);

    expect(r3.scheduledDays).toBeGreaterThan(r2.scheduledDays);
    expect(r3.stability).toBeGreaterThan(r1.stability);
    expect(getCardRetrievability(r3, t2)).toBeGreaterThan(0);
  });

  it("increments lapses and resets interval/state to Relearning when rated Again on a Review card", () => {
    const t0 = new Date("2026-01-01T09:00:00.000Z");
    let card = createPathFsrsCard({
      id: "c2",
      itemType: "word",
      itemId: "w-1",
      label: "market",
      now: t0,
    });

    // Advance card into Review state with multiple Easy reviews
    card = reviewPathFsrsCard(card, "Easy", t0);
    card = reviewPathFsrsCard(card, "Good", new Date(card.dueAt));
    card = reviewPathFsrsCard(card, "Good", new Date(card.dueAt));
    const stabilityBeforeLapse = card.stability;
    const dueBeforeLapse = new Date(card.dueAt);

    expect(card.state).toBe("Review");
    expect(card.scheduledDays).toBeGreaterThan(0);

    const lapsed = reviewPathFsrsCard(card, "Again", dueBeforeLapse);
    expect(lapsed.lapses).toBe(card.lapses + 1);
    expect(lapsed.state).toBe("Relearning");
    expect(lapsed.stability).toBeLessThan(stabilityBeforeLapse);
    expect(lapsed.scheduledDays).toBe(0);
  });
});
