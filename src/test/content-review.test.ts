import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { A1_STAGE_CONTENTS } from "@/content/a1";
import {
  approveAllInStage,
  buildReviewReportJson,
  buildReviewReportMarkdown,
  clearReviewStore,
  computePromptCounts,
  CONTENT_REVIEW_STORAGE_KEY,
  extractReviewItems,
  getStageReviewStatus,
  loadReviewStore,
  runItemAutoChecks,
  setReviewDecision,
  type ReviewQuestionItem,
} from "@/lib/path/content-review";

beforeEach(() => {
  clearReviewStore();
});

afterEach(() => {
  clearReviewStore();
});

describe("Content Review automatic checks and localStorage status", () => {
  it("stores decisions strictly in dh-content-review-v1 and approves a stage only when all items are approved", () => {
    const stage1Items = extractReviewItems([A1_STAGE_CONTENTS[0]!]);
    expect(stage1Items.length).toBeGreaterThan(20);
    expect(getStageReviewStatus("A1-1", loadReviewStore(), stage1Items)).toBe("draft");

    // Approving a single item leaves the stage in draft
    setReviewDecision(stage1Items[0]!.itemKey, "approved", "");
    expect(window.localStorage.getItem(CONTENT_REVIEW_STORAGE_KEY)).toContain(
      stage1Items[0]!.itemKey,
    );
    expect(getStageReviewStatus("A1-1", loadReviewStore(), stage1Items)).toBe("draft");

    // Approve all -> stage becomes approved
    const allApproved = approveAllInStage("A1-1", stage1Items);
    expect(getStageReviewStatus("A1-1", allApproved, stage1Items)).toBe("approved");

    // Marking one item as needs_fix reverts stage to draft
    const withFix = setReviewDecision(
      stage1Items[1]!.itemKey,
      "needs_fix",
      "Clarify distractor",
    );
    expect(getStageReviewStatus("A1-1", withFix, stage1Items)).toBe("draft");
  });

  it("flags invalid option counts, duplicate options, missing answer key, duplicates, >12-word sentences, and non-null arabicHint", () => {
    const baseItem: ReviewQuestionItem = {
      itemKey: "A1-1:grammar:q1",
      stageId: "A1-1",
      stageTitle: "Everyday Needs",
      area: "grammar",
      areaLabel: "Grammar Quiz",
      questionId: "q1",
      prompt: "Which request is polite?",
      options: ["Can I have water, please?", "Give water.", "Water now."],
      correctAnswer: "Can I have water, please?",
      explanation: "Polite requests use 'Can I have ..., please?'.",
      arabicHint: null,
    };

    const passing = runItemAutoChecks(baseItem, [baseItem]);
    expect(passing.allPassed).toBe(true);

    const broken: ReviewQuestionItem = {
      ...baseItem,
      itemKey: "A1-1:grammar:q2",
      prompt:
        "This question has way too many words inside one very long sentence right here.",
      options: ["Same option", "Same option"],
      correctAnswer: "Not in options",
      arabicHint: "ترجمة غير موثقة",
    };

    const dupCopy: ReviewQuestionItem = {
      ...broken,
      itemKey: "A1-1:grammar:q3",
    };

    const list = [baseItem, broken, dupCopy];
    const counts = computePromptCounts(list);
    const failed = runItemAutoChecks(broken, list, counts);

    expect(failed.allPassed).toBe(false);
    expect(failed.exactlyOneCorrectOption).toBe(false);
    expect(failed.noDuplicateOptions).toBe(false);
    expect(failed.answerInOptions).toBe(false);
    expect(failed.notDuplicatedElsewhere).toBe(false);
    expect(failed.sentenceLengthOk).toBe(false);
    expect(failed.arabicHintNull).toBe(false);
  });

  it("blocks stage approval if any approved item fails automatic checks", () => {
    const badItem: ReviewQuestionItem = {
      itemKey: "TEST-1:grammar:q1",
      stageId: "TEST-1",
      stageTitle: "Test",
      area: "grammar",
      areaLabel: "Grammar",
      questionId: "q1",
      prompt: "This is a bad item.",
      options: ["A", "A"],
      correctAnswer: "A",
      explanation: "Duplicate option.",
      arabicHint: null,
    };

    const store = approveAllInStage("TEST-1", [badItem]);
    expect(getStageReviewStatus("TEST-1", store, [badItem])).toBe("draft");
  });

  it("exports review-report.json and review-report.md containing flagged items and notes", () => {
    const items = extractReviewItems([A1_STAGE_CONTENTS[0]!]);
    setReviewDecision(items[0]!.itemKey, "needs_fix", "Change option B to bread.");
    setReviewDecision(items[1]!.itemKey, "rejected", "Too tricky for A1-1.");

    const store = loadReviewStore();
    const jsonReport = buildReviewReportJson(items, store);
    const mdReport = buildReviewReportMarkdown(items, store);

    expect(jsonReport.storageKey).toBe(CONTENT_REVIEW_STORAGE_KEY);
    expect(jsonReport.flaggedItems).toHaveLength(2);
    expect(jsonReport.flaggedItems[0]?.note).toBe("Change option B to bread.");

    expect(mdReport).toContain("# Daily Hour Content Review Report");
    expect(mdReport).toContain("Change option B to bread.");
    expect(mdReport).toContain("Too tricky for A1-1.");
  });
});
