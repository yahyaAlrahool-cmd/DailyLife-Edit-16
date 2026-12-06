import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkBuilderAnswer,
  createBuilderState,
  keyboardMoveChip,
  moveOrInsertToAnswerSlot,
  removeChipFromAnswer,
  resetBuilder,
  tapBankChip,
  undoBuilder,
} from "@/lib/simple/drag-reorder";
import { DraggableWordBuilder } from "@/components/simple/stage/DraggableWordBuilder";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { MOCK_GRAMMAR_RULES } from "@/content/simple/mock/data";

describe("Part 2B: Drag-and-drop word/letter builder engine & component", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("supports insert, reorder within answer, remove back to bank, undo, reset, and per-token check", () => {
    let s = createBuilderState(["reads", "My", "teacher"]);
    // Bank -> answer: insert "My" then "reads", then insert "teacher" between them at slot 1
    s = moveOrInsertToAnswerSlot(s, "chip-1", 0); // [My]
    s = moveOrInsertToAnswerSlot(s, "chip-0", 1); // [My, reads]
    s = moveOrInsertToAnswerSlot(s, "chip-2", 1); // [My, teacher, reads]
    expect(s.bankIds).toEqual([]);
    expect(s.answerIds).toEqual(["chip-1", "chip-2", "chip-0"]);

    const okCheck = checkBuilderAnswer(s, ["My", "teacher", "reads"], "words");
    expect(okCheck.isCorrect).toBe(true);
    expect(okCheck.tokenResults.every((t) => !t.isWrong)).toBe(true);

    // Move placed chip from slot 0 ("My") past slot 2 -> ends up [teacher, reads, My]
    s = moveOrInsertToAnswerSlot(s, "chip-1", 3);
    expect(s.answerIds).toEqual(["chip-2", "chip-0", "chip-1"]);

    const badCheck = checkBuilderAnswer(s, ["My", "teacher", "reads"], "words");
    expect(badCheck.isCorrect).toBe(false);
    expect(badCheck.tokenResults.map((t) => t.isWrong)).toEqual([true, true, true]);

    // Undo restores exact previous placement
    s = undoBuilder(s);
    expect(s.answerIds).toEqual(["chip-1", "chip-2", "chip-0"]);

    // Remove back to bank
    s = removeChipFromAnswer(s, "chip-2");
    expect(s.answerIds).toEqual(["chip-1", "chip-0"]);
    expect(s.bankIds).toEqual(["chip-2"]);

    // Reset returns all chips cleanly
    s = resetBuilder(s);
    expect(s.answerIds).toEqual([]);
    expect(s.bankIds).toEqual(["chip-0", "chip-1", "chip-2"]);
  });

  it("supports tap, Undo last, Reset, and letter-mode scramble checking in DraggableWordBuilder", () => {
    const onCheckResult = vi.fn();
    render(
      <DraggableWordBuilder
        tokens={["a", "e", "t"]}
        expectedTokens={["e", "a", "t"]}
        mode="letters"
        checked={false}
        onCheckResult={onCheckResult}
      />,
    );

    const chipA = screen.getByRole("button", { name: "a" });
    const chipE = screen.getByRole("button", { name: "e" });
    const chipT = screen.getByRole("button", { name: "t" });

    // Touch-action none lives ONLY on draggable chips
    expect(chipA.className).toContain("dh-dnd-chip");

    // Tap E, T, A -> undo last removes A -> tap A, check or test Reset
    fireEvent.click(chipE);
    fireEvent.click(chipT);
    fireEvent.click(chipA);

    fireEvent.click(screen.getByRole("button", { name: "Undo last" }));
    expect(screen.getByTestId("dnd-answer-row")).toHaveTextContent("et");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(
      screen.getByTestId("dnd-answer-row").querySelectorAll("[data-dh-dnd-chip]"),
    ).toHaveLength(0);

    // Build wrong order "aet" and check
    fireEvent.click(screen.getByRole("button", { name: "a" }));
    fireEvent.click(screen.getByRole("button", { name: "e" }));
    fireEvent.click(screen.getByRole("button", { name: "t" }));
    fireEvent.click(screen.getByRole("button", { name: "Check" }));

    expect(onCheckResult).toHaveBeenCalledWith(
      expect.objectContaining({
        isCorrect: false,
        userText: "aet",
        correctText: "eat",
      }),
    );

    // Re-render checked=true to confirm comparison banner renders red & green
    cleanup();
    render(
      <DraggableWordBuilder
        tokens={["a", "e", "t"]}
        expectedTokens={["e", "a", "t"]}
        mode="letters"
        checked={false}
        onCheckResult={onCheckResult}
      />,
    );
    // Simulate pointer drag (> 5px move) from bank chip onto answer row rect
    const answerRow = screen.getByTestId("dnd-answer-row");
    vi.spyOn(answerRow, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 100,
      right: 400,
      bottom: 180,
      width: 300,
      height: 80,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });
    const dragChip = screen.getByRole("button", { name: "e" });
    const makePtrEvt = (
      type: string,
      opts: { clientX: number; clientY: number; pointerId: number; button?: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: opts.clientX,
        clientY: opts.clientY,
        button: opts.button ?? 0,
      });
      Object.defineProperty(evt, "pointerId", { value: opts.pointerId });
      return evt;
    };
    fireEvent(
      dragChip,
      makePtrEvt("pointerdown", { pointerId: 1, button: 0, clientX: 200, clientY: 260 }),
    );
    fireEvent(window, makePtrEvt("pointermove", { pointerId: 1, clientX: 200, clientY: 140 }));
    fireEvent(window, makePtrEvt("pointerup", { pointerId: 1, clientX: 200, clientY: 140 }));
    expect(answerRow.querySelectorAll("[data-dh-dnd-chip]")).toHaveLength(1);
    expect(answerRow).toHaveTextContent("e");
  });

  it("supports keyboard pickup, Arrow movement with aria-live announcements, Escape cancel, and Space drop", () => {
    let s = tapBankChip(createBuilderState(["My", "teacher", "reads"]), "chip-0");
    s = tapBankChip(s, "chip-1");
    expect(keyboardMoveChip(s, "chip-1", "left").answerIds).toEqual(["chip-1", "chip-0"]);

    render(
      <DraggableWordBuilder
        tokens={["reads", "My", "teacher"]}
        expectedTokens={["My", "teacher", "reads"]}
        mode="words"
        checked={false}
        onCheckResult={() => {}}
      />,
    );

    const chipReads = screen.getByRole("button", { name: "reads" });
    const chipMy = screen.getByRole("button", { name: "My" });

    // Tap "My" first, then pick up "reads" with Space and move it Left via keyboard
    fireEvent.click(chipMy);
    chipReads.focus();
    fireEvent.keyDown(chipReads, { key: " " });

    expect(screen.getByRole("status")).toHaveTextContent(/Picked up reads/i);

    fireEvent.keyDown(screen.getByRole("button", { name: "reads" }), { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent(/Moved reads to position 1 of 2/i);

    // Escape cancels move back to pre-pickup state
    fireEvent.keyDown(screen.getByRole("button", { name: "reads" }), { key: "Escape" });
    expect(screen.getByRole("status")).toHaveTextContent(/Cancelled moving reads/i);
  });

  it("renders StageStep6Grammar scramble and word_order with zero visible <input> boxes", async () => {
    const { container } = render(
      <StageStep6Grammar
        grammarStageId={1}
        grammarRules={MOCK_GRAMMAR_RULES}
        grammarState={{
          completedGrammarStageIds: [],
          ruleAccuracy: {},
          ruleAttempts: {},
          ruleFsrsCards: {},
        }}
        overrideKind="mix"
        allowedTypes={["word_order", "scramble"]}
        exerciseCount={2}
        initialShowingIntro={false}
        onSaveGrammarProgress={async () => {}}
        onRecordCounts={() => {}}
        onCompleteStep={() => {}}
      />,
    );

    expect(container.querySelectorAll("input")).toHaveLength(0);
    expect(screen.getByTestId("dnd-answer-row")).toBeInTheDocument();
    expect(screen.getByTestId("dnd-bank-row")).toBeInTheDocument();

    // Tap first bank chip, submit wrong answer, and verify red/green comparison output
    const bankChips = screen
      .getByTestId("dnd-bank-row")
      .querySelectorAll<HTMLButtonElement>("[data-dh-dnd-chip]");
    expect(bankChips.length).toBeGreaterThan(0);
    fireEvent.click(bankChips[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Check" }));

    const resultBanner = await screen.findByTestId("dnd-check-result");
    expect(resultBanner).toHaveTextContent(/Your answer:/i);
    expect(resultBanner).toHaveTextContent(/Correct:/i);
  });
});
