import { normalizeTypingChar, stripOptionalEndPunctuation } from "@/lib/simple/typing-matcher";

export const MAX_INLINE_WRONG_CHARS = 30;

export interface InlineTypistState {
  target: string;
  coreTarget: string;
  lenient: boolean;
  matchedLength: number;
  wrongTail: string;
  totalKeystrokes: number;
  correctKeystrokes: number;
  errorCount: number;
  shakeNonce: number;
  isComplete: boolean;
}

export type TypistCharEvent =
  | "matched"
  | "collapsed_space"
  | "first_wrong"
  | "continued_wrong"
  | "already_complete"
  | "non_english";

export interface TypistStepResult {
  state: InlineTypistState;
  event: TypistCharEvent;
}

export interface WrongTailDisplay {
  visibleText: string;
  overflowCount: number;
  totalWrongChars: number;
}

/**
 * Allowed English typing characters:
 * printable Basic Latin (\u0020-\u007E: space, digits, A-Z, a-z, standard punctuation)
 * plus curly apostrophes and quotes (\u2018, \u2019, \u201C, \u201D).
 */
const ALLOWED_CHAR_REGEX = /^[\u0020-\u007E\u2018\u2019\u201C\u201D]$/;

export function isAllowedEnglishTypingChar(ch: string): boolean {
  if (!ch) return false;
  return ALLOWED_CHAR_REGEX.test(ch);
}

export function createTypistState(
  targetRaw: string,
  options?: { lenientPunctuation?: boolean },
): InlineTypistState {
  const lenient = options?.lenientPunctuation ?? true;
  const target = targetRaw.trim();
  const coreTarget = lenient ? stripOptionalEndPunctuation(target) : target;
  return {
    target,
    coreTarget,
    lenient,
    matchedLength: 0,
    wrongTail: "",
    totalKeystrokes: 0,
    correctKeystrokes: 0,
    errorCount: 0,
    shakeNonce: 0,
    isComplete: coreTarget.length === 0,
  };
}

function charsMatch(typedChar: string, expectedChar: string, lenient: boolean): boolean {
  if (!expectedChar) return false;
  if (!lenient) return typedChar === expectedChar;
  return normalizeTypingChar(typedChar) === normalizeTypingChar(expectedChar);
}

export function applyTypistChar(state: InlineTypistState, ch: string): TypistStepResult {
  if (!isAllowedEnglishTypingChar(ch)) {
    return { state, event: "non_english" };
  }

  // If already in error state, every subsequent key stays red inline until Backspace clears wrongTail
  if (state.wrongTail.length > 0) {
    return {
      state: {
        ...state,
        wrongTail: state.wrongTail + ch,
        totalKeystrokes: state.totalKeystrokes + 1,
        errorCount: state.errorCount + 1,
        isComplete: false,
      },
      event: "continued_wrong",
    };
  }

  // Collapse multiple consecutive spaces in lenient mode when immediately following a matched space
  if (
    state.lenient &&
    ch === " " &&
    state.matchedLength > 0 &&
    state.target[state.matchedLength - 1] === " " &&
    state.target[state.matchedLength] !== " "
  ) {
    return { state, event: "collapsed_space" };
  }

  // If already complete (e.g. during 500ms settle), optionally accept trailing punctuation that matches target
  if (state.isComplete) {
    const expectedTrailing = state.target[state.matchedLength];
    if (expectedTrailing && charsMatch(ch, expectedTrailing, state.lenient)) {
      const nextMatched = state.matchedLength + 1;
      return {
        state: {
          ...state,
          matchedLength: nextMatched,
          totalKeystrokes: state.totalKeystrokes + 1,
          correctKeystrokes: state.correctKeystrokes + 1,
          isComplete: true,
        },
        event: "matched",
      };
    }
    return { state, event: "already_complete" };
  }

  const expected = state.target[state.matchedLength];
  if (expected !== undefined && charsMatch(ch, expected, state.lenient)) {
    let nextMatched = state.matchedLength + 1;
    // Collapse multiple consecutive spaces present inside target string when lenient
    if (state.lenient && ch === " ") {
      while (nextMatched < state.target.length && state.target[nextMatched] === " ") {
        nextMatched += 1;
      }
    }
    const isComplete = nextMatched >= state.coreTarget.length;
    return {
      state: {
        ...state,
        matchedLength: nextMatched,
        totalKeystrokes: state.totalKeystrokes + 1,
        correctKeystrokes: state.correctKeystrokes + 1,
        isComplete,
      },
      event: "matched",
    };
  }

  // First wrong key: accepted into wrongTail and triggers shake
  return {
    state: {
      ...state,
      wrongTail: ch,
      totalKeystrokes: state.totalKeystrokes + 1,
      errorCount: state.errorCount + 1,
      shakeNonce: state.shakeNonce + 1,
      isComplete: false,
    },
    event: "first_wrong",
  };
}

export function applyTypistBackspace(state: InlineTypistState): InlineTypistState {
  if (state.wrongTail.length > 0) {
    const nextWrong = state.wrongTail.slice(0, -1);
    return {
      ...state,
      wrongTail: nextWrong,
      isComplete: nextWrong.length === 0 && state.matchedLength >= state.coreTarget.length,
    };
  }

  if (state.matchedLength > 0) {
    let nextMatched = state.matchedLength - 1;
    if (state.lenient && state.target[nextMatched] === " ") {
      while (nextMatched > 0 && state.target[nextMatched - 1] === " ") {
        nextMatched -= 1;
      }
    }
    return {
      ...state,
      matchedLength: nextMatched,
      isComplete: nextMatched >= state.coreTarget.length,
    };
  }

  return state;
}

export function applyTypistText(
  state: InlineTypistState,
  text: string,
): { state: InlineTypistState; sawNonEnglish: boolean; sawFirstWrong: boolean } {
  let curr = state;
  let sawNonEnglish = false;
  let sawFirstWrong = false;
  for (const ch of Array.from(text)) {
    const res = applyTypistChar(curr, ch);
    curr = res.state;
    if (res.event === "non_english") sawNonEnglish = true;
    if (res.event === "first_wrong") sawFirstWrong = true;
  }
  return { state: curr, sawNonEnglish, sawFirstWrong };
}

export function createTypistStateFromBuffer(
  targetRaw: string,
  buffer: string,
  options?: { lenientPunctuation?: boolean },
): InlineTypistState {
  const initial = createTypistState(targetRaw, options);
  if (!buffer) return initial;
  return applyTypistText(initial, buffer).state;
}

export function serializeTypistBuffer(state: InlineTypistState): string {
  return state.target.slice(0, state.matchedLength) + state.wrongTail;
}

export function formatWrongTailDisplay(
  wrongTail: string,
  maxVisible = MAX_INLINE_WRONG_CHARS,
): WrongTailDisplay {
  const totalWrongChars = wrongTail.length;
  if (totalWrongChars <= maxVisible) {
    return {
      visibleText: wrongTail,
      overflowCount: 0,
      totalWrongChars,
    };
  }
  return {
    visibleText: wrongTail.slice(-maxVisible),
    overflowCount: totalWrongChars - maxVisible,
    totalWrongChars,
  };
}
