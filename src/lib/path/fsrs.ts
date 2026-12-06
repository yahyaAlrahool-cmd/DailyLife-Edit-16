import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";
import {
  fsrsCardRecordSchema,
  type FsrsCardRecord,
  type FsrsItemType,
} from "@/services/learningPath.schemas";

export type FsrsRatingLabel = "Again" | "Hard" | "Good" | "Easy";

const deterministicFsrs = fsrs({
  enable_fuzz: false,
  enable_short_term: true,
  request_retention: 0.9,
});

function stateToString(state: State): FsrsCardRecord["state"] {
  switch (state) {
    case State.New:
      return "New";
    case State.Learning:
      return "Learning";
    case State.Review:
      return "Review";
    case State.Relearning:
      return "Relearning";
  }
}

function stringToState(state: FsrsCardRecord["state"]): State {
  switch (state) {
    case "New":
      return State.New;
    case "Learning":
      return State.Learning;
    case "Review":
      return State.Review;
    case "Relearning":
      return State.Relearning;
  }
}

export function ratingLabelToGrade(label: FsrsRatingLabel): Grade {
  switch (label) {
    case "Again":
      return Rating.Again;
    case "Hard":
      return Rating.Hard;
    case "Good":
      return Rating.Good;
    case "Easy":
      return Rating.Easy;
  }
}

function recordToTsFsrsCard(rec: FsrsCardRecord): Card {
  const card: Card = {
    due: new Date(rec.dueAt),
    stability: rec.stability,
    difficulty: rec.difficulty,
    scheduled_days: rec.scheduledDays,
    learning_steps: rec.learningSteps,
    reps: rec.reps,
    lapses: rec.lapses,
    state: stringToState(rec.state),
  };
  if (rec.lastReviewAt) {
    card.last_review = new Date(rec.lastReviewAt);
  }
  return card;
}

export function createPathFsrsCard(input: {
  id: string;
  itemType: FsrsItemType;
  itemId: string;
  label: string;
  promptHint?: string;
  now?: Date;
}): FsrsCardRecord {
  const now = input.now ?? new Date();
  const empty = createEmptyCard(now);
  return fsrsCardRecordSchema.parse({
    id: input.id,
    itemType: input.itemType,
    itemId: input.itemId,
    label: input.label,
    ...(input.promptHint !== undefined ? { promptHint: input.promptHint } : {}),
    dueAt: empty.due.toISOString(),
    stability: empty.stability,
    difficulty: empty.difficulty,
    scheduledDays: empty.scheduled_days,
    learningSteps: empty.learning_steps,
    reps: empty.reps,
    lapses: empty.lapses,
    state: stateToString(empty.state),
    lastReviewAt: null,
  });
}

export function reviewPathFsrsCard(
  record: FsrsCardRecord,
  rating: FsrsRatingLabel,
  now: Date = new Date(),
): FsrsCardRecord {
  const card = recordToTsFsrsCard(record);
  const next = deterministicFsrs.next(card, now, ratingLabelToGrade(rating)).card;
  return fsrsCardRecordSchema.parse({
    ...record,
    dueAt: next.due.toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    scheduledDays: next.scheduled_days,
    learningSteps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: stateToString(next.state),
    lastReviewAt: next.last_review ? next.last_review.toISOString() : now.toISOString(),
  });
}

export function previewPathFsrsIntervals(
  record: FsrsCardRecord,
  now: Date = new Date(),
): Record<FsrsRatingLabel, { dueAt: string; scheduledDays: number }> {
  const card = recordToTsFsrsCard(record);
  const preview = deterministicFsrs.repeat(card, now);
  return {
    Again: {
      dueAt: preview[Rating.Again].card.due.toISOString(),
      scheduledDays: preview[Rating.Again].card.scheduled_days,
    },
    Hard: {
      dueAt: preview[Rating.Hard].card.due.toISOString(),
      scheduledDays: preview[Rating.Hard].card.scheduled_days,
    },
    Good: {
      dueAt: preview[Rating.Good].card.due.toISOString(),
      scheduledDays: preview[Rating.Good].card.scheduled_days,
    },
    Easy: {
      dueAt: preview[Rating.Easy].card.due.toISOString(),
      scheduledDays: preview[Rating.Easy].card.scheduled_days,
    },
  };
}

export function isCardDue(record: FsrsCardRecord, now: Date = new Date()): boolean {
  return Date.parse(record.dueAt) <= now.getTime();
}

export function getCardRetrievability(record: FsrsCardRecord, now: Date = new Date()): number {
  if (record.state === "New") return 0;
  return deterministicFsrs.retrievability(recordToTsFsrsCard(record), now);
}
