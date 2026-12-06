export interface DragChip {
  id: string;
  label: string;
}

export interface BuilderState {
  allChips: DragChip[];
  bankIds: string[];
  answerIds: string[];
  history: string[][];
}

export type BuilderCheckMode = "words" | "letters";

export interface BuilderTokenResult {
  id: string;
  label: string;
  isWrong: boolean;
}

export interface BuilderCheckResult {
  isCorrect: boolean;
  userText: string;
  correctText: string;
  tokenResults: BuilderTokenResult[];
}

export function createBuilderState(tokens: readonly string[]): BuilderState {
  const allChips: DragChip[] = tokens.map((label, index) => ({
    id: `chip-${index}`,
    label,
  }));
  return {
    allChips,
    bankIds: allChips.map((c) => c.id),
    answerIds: [],
    history: [],
  };
}

export function getChipMap(state: BuilderState): Map<string, DragChip> {
  const map = new Map<string, DragChip>();
  for (const c of state.allChips) map.set(c.id, c);
  return map;
}

function restoreBankOrder(allChips: readonly DragChip[], answerIds: readonly string[]): string[] {
  const used = new Set(answerIds);
  return allChips.filter((c) => !used.has(c.id)).map((c) => c.id);
}

/**
 * Inserts a chip from the bank into `rawSlotIndex`, or moves an already-placed chip
 * from its current answer index to `rawSlotIndex` (slot index BEFORE removal).
 */
export function moveOrInsertToAnswerSlot(
  state: BuilderState,
  chipId: string,
  rawSlotIndex?: number,
): BuilderState {
  const validChip = state.allChips.some((c) => c.id === chipId);
  if (!validChip) return state;

  const existingIdx = state.answerIds.indexOf(chipId);
  if (existingIdx >= 0) {
    const slot = rawSlotIndex ?? state.answerIds.length;
    const filtered = state.answerIds.filter((id) => id !== chipId);
    const adjusted = existingIdx < slot ? slot - 1 : slot;
    const clamped = Math.max(0, Math.min(filtered.length, adjusted));
    if (clamped === existingIdx) return state;

    const nextAnswer = [...filtered.slice(0, clamped), chipId, ...filtered.slice(clamped)];
    return {
      ...state,
      answerIds: nextAnswer,
      history: [...state.history, state.answerIds],
    };
  }

  const slot = rawSlotIndex ?? state.answerIds.length;
  const clamped = Math.max(0, Math.min(state.answerIds.length, slot));
  const nextAnswer = [
    ...state.answerIds.slice(0, clamped),
    chipId,
    ...state.answerIds.slice(clamped),
  ];
  const nextBank = state.bankIds.filter((id) => id !== chipId);

  return {
    ...state,
    bankIds: nextBank,
    answerIds: nextAnswer,
    history: [...state.history, state.answerIds],
  };
}

export function tapBankChip(state: BuilderState, chipId: string): BuilderState {
  if (!state.bankIds.includes(chipId)) return state;
  return moveOrInsertToAnswerSlot(state, chipId, state.answerIds.length);
}

export function removeChipFromAnswer(
  state: BuilderState,
  chipId: string,
  bankTargetIndex?: number,
): BuilderState {
  if (!state.answerIds.includes(chipId)) return state;
  const nextAnswer = state.answerIds.filter((id) => id !== chipId);

  let nextBank: string[];
  if (bankTargetIndex !== undefined) {
    const without = state.bankIds.filter((id) => id !== chipId);
    const clamped = Math.max(0, Math.min(without.length, bankTargetIndex));
    nextBank = [...without.slice(0, clamped), chipId, ...without.slice(clamped)];
  } else {
    nextBank = restoreBankOrder(state.allChips, nextAnswer);
  }

  return {
    ...state,
    bankIds: nextBank,
    answerIds: nextAnswer,
    history: [...state.history, state.answerIds],
  };
}

export function undoBuilder(state: BuilderState): BuilderState {
  if (state.history.length === 0) return state;
  const nextHistory = state.history.slice(0, -1);
  const restoredAnswer = state.history[state.history.length - 1] ?? [];
  return {
    ...state,
    answerIds: restoredAnswer,
    bankIds: restoreBankOrder(state.allChips, restoredAnswer),
    history: nextHistory,
  };
}

export function resetBuilder(state: BuilderState): BuilderState {
  if (state.answerIds.length === 0 && state.history.length === 0) return state;
  return {
    ...state,
    bankIds: state.allChips.map((c) => c.id),
    answerIds: [],
    history: [],
  };
}

export function keyboardMoveChip(
  state: BuilderState,
  chipId: string,
  direction: "left" | "right" | "to_answer" | "to_bank",
): BuilderState {
  const answerIdx = state.answerIds.indexOf(chipId);
  const inBank = state.bankIds.includes(chipId);

  if (inBank) {
    if (direction === "to_bank") return state;
    return moveOrInsertToAnswerSlot(state, chipId, state.answerIds.length);
  }

  if (answerIdx < 0) return state;
  if (direction === "to_bank") {
    return removeChipFromAnswer(state, chipId);
  }
  if (direction === "left" && answerIdx > 0) {
    return moveOrInsertToAnswerSlot(state, chipId, answerIdx - 1);
  }
  if (direction === "right" && answerIdx < state.answerIds.length - 1) {
    return moveOrInsertToAnswerSlot(state, chipId, answerIdx + 2);
  }
  return state;
}

export function checkBuilderAnswer(
  state: BuilderState,
  expectedTokens: readonly string[],
  mode: BuilderCheckMode,
): BuilderCheckResult {
  const map = getChipMap(state);
  const userChips = state.answerIds
    .map((id) => map.get(id))
    .filter((c): c is DragChip => Boolean(c));

  const joiner = mode === "words" ? " " : "";
  const userText = userChips.map((c) => c.label).join(joiner);
  const correctText = expectedTokens.join(joiner);

  const isExactLength = userChips.length === expectedTokens.length;
  const tokenResults: BuilderTokenResult[] = userChips.map((chip, idx) => {
    const expected = expectedTokens[idx];
    const matches =
      expected !== undefined && chip.label.trim().toLowerCase() === expected.trim().toLowerCase();
    return {
      id: chip.id,
      label: chip.label,
      isWrong: !matches,
    };
  });

  const isCorrect =
    isExactLength &&
    userText.trim().toLowerCase() === correctText.trim().toLowerCase() &&
    tokenResults.every((t) => !t.isWrong);

  return {
    isCorrect,
    userText,
    correctText,
    tokenResults,
  };
}
