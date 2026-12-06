export type NavDirection = "next" | "prev";

export interface PageNavState {
  currentIndex: number;
  totalPages: number;
  isTransitioning: boolean;
  outgoingIndex: number | null;
  direction: NavDirection;
  pendingMove: NavDirection | null;
  autoAdvancePending: boolean;
}

export const SWIPE_DISTANCE_THRESHOLD_PX = 48;
export const SWIPE_VELOCITY_THRESHOLD_PX_MS = 0.5;
export const SWIPE_DIRECTION_LOCK_PX = 8;
export const RUBBER_BAND_RESISTANCE = 0.28;

export interface ArrowKeyEvaluationInput {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  targetTagName?: string | null;
  isTypistProxyInput?: boolean;
  isDndGrabbed?: boolean;
  isContentEditable?: boolean;
  isInsideTextRole?: boolean;
  isInsideSliderRole?: boolean;
  typingInProgress?: boolean;
  modalOpen?: boolean;
}

/**
 * Pure arrow-key decision helper for capture-phase navigation.
 * Ignores navigation inside real typing fields, mid-phrase typing, sliders, modifier combos, grabbed DnD chips, or open modals.
 */
export function evaluatePageArrowKey(input: ArrowKeyEvaluationInput): NavDirection | null {
  if (input.ctrlKey || input.altKey || input.metaKey) return null;
  if (input.modalOpen) return null;
  if (input.isDndGrabbed) return null;
  if (input.key !== "ArrowLeft" && input.key !== "ArrowRight") return null;

  const tag = (input.targetTagName ?? "").toUpperCase();
  if ((tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && !input.isTypistProxyInput) {
    return null;
  }
  if (input.isContentEditable || input.isInsideTextRole || input.isInsideSliderRole) {
    return null;
  }
  if (input.typingInProgress) {
    return null;
  }

  return input.key === "ArrowLeft" ? "prev" : "next";
}

export function createInitialPageNavState(totalPages: number, initialIndex = 0): PageNavState {
  const safeTotal = Math.max(1, totalPages);
  const clamped = Math.max(0, Math.min(safeTotal - 1, initialIndex));
  return {
    currentIndex: clamped,
    totalPages: safeTotal,
    isTransitioning: false,
    outgoingIndex: null,
    direction: "next",
    pendingMove: null,
    autoAdvancePending: false,
  };
}

export function canMoveInDirection(state: PageNavState, dir: NavDirection): boolean {
  if (dir === "next") return state.currentIndex < state.totalPages - 1;
  return state.currentIndex > 0;
}

/**
 * Requests a page transition. Queues at most ONE pending move if already transitioning.
 * Cancels any pending auto-advance.
 */
export function requestPageMove(state: PageNavState, dir: NavDirection): PageNavState {
  if (state.isTransitioning) {
    // Queue at most 1 pending move (latest intent wins, never stacks > 1)
    return {
      ...state,
      pendingMove: dir,
      autoAdvancePending: false,
    };
  }

  if (!canMoveInDirection(state, dir)) {
    return {
      ...state,
      autoAdvancePending: false,
    };
  }

  const nextIndex = dir === "next" ? state.currentIndex + 1 : state.currentIndex - 1;
  return {
    ...state,
    outgoingIndex: state.currentIndex,
    currentIndex: nextIndex,
    direction: dir,
    isTransitioning: true,
    pendingMove: null,
    autoAdvancePending: false,
  };
}

/**
 * Completes the current transition and executes at most one queued move if valid.
 */
export function finishPageTransition(state: PageNavState): PageNavState {
  if (!state.isTransitioning) return state;

  const base: PageNavState = {
    ...state,
    isTransitioning: false,
    outgoingIndex: null,
    pendingMove: null,
  };

  if (state.pendingMove && canMoveInDirection(base, state.pendingMove)) {
    return requestPageMove(base, state.pendingMove);
  }
  return base;
}

export function scheduleAutoAdvance(state: PageNavState): PageNavState {
  if (!canMoveInDirection(state, "next")) return state;
  return { ...state, autoAdvancePending: true };
}

export function cancelAutoAdvance(state: PageNavState): PageNavState {
  if (!state.autoAdvancePending) return state;
  return { ...state, autoAdvancePending: false };
}

export function triggerAutoAdvance(state: PageNavState): PageNavState {
  if (!state.autoAdvancePending) return state;
  return requestPageMove(state, "next");
}

export function jumpToPageState(state: PageNavState, targetIndex: number): PageNavState {
  const clamped = Math.max(0, Math.min(state.totalPages - 1, targetIndex));
  if (clamped === state.currentIndex) {
    return state.autoAdvancePending ? { ...state, autoAdvancePending: false } : state;
  }
  const direction: NavDirection = clamped > state.currentIndex ? "next" : "prev";
  return {
    ...state,
    outgoingIndex: state.currentIndex,
    currentIndex: clamped,
    direction,
    isTransitioning: true,
    pendingMove: null,
    autoAdvancePending: false,
  };
}

export function syncTotalPages(state: PageNavState, totalPages: number): PageNavState {
  const safeTotal = Math.max(1, totalPages);
  const clamped = Math.max(0, Math.min(safeTotal - 1, state.currentIndex));
  return {
    ...state,
    totalPages: safeTotal,
    currentIndex: clamped,
    outgoingIndex:
      state.outgoingIndex !== null && state.outgoingIndex < safeTotal ? state.outgoingIndex : null,
  };
}

/**
 * Computes damped horizontal offset for pointer swipe following the finger.
 * Right-to-left (negative dx) = next; left-to-right (positive dx) = back.
 */
export function computeSwipeOffset(state: PageNavState, dx: number): number {
  const tryingPastStart = state.currentIndex === 0 && dx > 0;
  const tryingPastEnd = state.currentIndex >= state.totalPages - 1 && dx < 0;
  if (tryingPastStart || tryingPastEnd) {
    return dx * RUBBER_BAND_RESISTANCE;
  }
  return dx;
}

/**
 * Evaluates whether a finished drag should commit to next/prev or spring back.
 */
export function evaluateSwipeCommit(input: {
  state: PageNavState;
  dx: number;
  elapsedMs: number;
}): NavDirection | null {
  const absDx = Math.abs(input.dx);
  const safeElapsed = Math.max(1, input.elapsedMs);
  const velocity = absDx / safeElapsed;

  const passed = absDx >= SWIPE_DISTANCE_THRESHOLD_PX || velocity >= SWIPE_VELOCITY_THRESHOLD_PX_MS;
  if (!passed) return null;

  // Right-to-left (dx < 0) moves Next; left-to-right (dx > 0) moves Back
  const dir: NavDirection = input.dx < 0 ? "next" : "prev";
  return canMoveInDirection(input.state, dir) ? dir : null;
}
