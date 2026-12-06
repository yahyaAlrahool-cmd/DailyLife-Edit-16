import { describe, expect, it } from "vitest";
import {
  cancelAutoAdvance,
  computeSwipeOffset,
  createInitialPageNavState,
  evaluatePageArrowKey,
  evaluateSwipeCommit,
  finishPageTransition,
  jumpToPageState,
  requestPageMove,
  scheduleAutoAdvance,
  triggerAutoAdvance,
} from "@/lib/simple/navigator-state";

describe("PageNavigator pure state machine", () => {
  it("moves forward and backward within page boundaries", () => {
    let state = createInitialPageNavState(4, 0);
    expect(state.currentIndex).toBe(0);

    // Cannot go before page 0
    state = requestPageMove(state, "prev");
    expect(state.isTransitioning).toBe(false);
    expect(state.currentIndex).toBe(0);

    // Move to page 1
    state = requestPageMove(state, "next");
    expect(state.isTransitioning).toBe(true);
    expect(state.outgoingIndex).toBe(0);
    expect(state.currentIndex).toBe(1);
    expect(state.direction).toBe("next");

    state = finishPageTransition(state);
    expect(state.isTransitioning).toBe(false);
    expect(state.outgoingIndex).toBeNull();
  });

  it("queues at most ONE pending move on rapid presses without skipping multiple pages", () => {
    let state = createInitialPageNavState(5, 0);
    state = requestPageMove(state, "next"); // moving 0 -> 1
    expect(state.currentIndex).toBe(1);

    // Rapid extra taps while transitioning: queues 1 move, does not skip to page 3/4
    state = requestPageMove(state, "next");
    state = requestPageMove(state, "next");
    expect(state.currentIndex).toBe(1);
    expect(state.pendingMove).toBe("next");

    // Completing transition triggers the single queued move -> page 2
    state = finishPageTransition(state);
    expect(state.currentIndex).toBe(2);
    expect(state.isTransitioning).toBe(true);
    expect(state.pendingMove).toBeNull();

    state = finishPageTransition(state);
    expect(state.currentIndex).toBe(2);
    expect(state.isTransitioning).toBe(false);
  });

  it("evaluates swipe distance (48px) and velocity (>0.5 px/ms) thresholds accurately", () => {
    const state = createInitialPageNavState(5, 1);

    // Too short & too slow -> null
    expect(evaluateSwipeCommit({ state, dx: -30, elapsedMs: 250 })).toBeNull();

    // Right-to-left >= 48px -> next
    expect(evaluateSwipeCommit({ state, dx: -52, elapsedMs: 300 })).toBe("next");

    // Left-to-right >= 48px -> prev
    expect(evaluateSwipeCommit({ state, dx: 50, elapsedMs: 300 })).toBe("prev");

    // Fast flick (< 48px but velocity >= 0.5 px/ms) -> next
    expect(evaluateSwipeCommit({ state, dx: -32, elapsedMs: 50 })).toBe("next");
  });

  it("applies rubber-band resistance at first and last page boundaries", () => {
    const first = createInitialPageNavState(3, 0);
    expect(computeSwipeOffset(first, 100)).toBeLessThan(100);
    expect(computeSwipeOffset(first, -100)).toBe(-100);

    const last = createInitialPageNavState(3, 2);
    expect(computeSwipeOffset(last, -100)).toBeGreaterThan(-100);
    expect(computeSwipeOffset(last, 100)).toBe(100);
  });

  it("cancels scheduled auto-advance when user navigates manually first", () => {
    let state = createInitialPageNavState(4, 0);
    state = scheduleAutoAdvance(state);
    expect(state.autoAdvancePending).toBe(true);

    state = cancelAutoAdvance(state);
    expect(state.autoAdvancePending).toBe(false);
    expect(triggerAutoAdvance(state).currentIndex).toBe(0);

    // When not cancelled, auto-advance advances once
    state = scheduleAutoAdvance(state);
    state = triggerAutoAdvance(state);
    expect(state.currentIndex).toBe(1);
    expect(state.autoAdvancePending).toBe(false);
  });

  it("jumps directly to clamped target index while canceling pending moves", () => {
    let state = createInitialPageNavState(5, 1);
    state = scheduleAutoAdvance(state);
    state = jumpToPageState(state, 3);
    expect(state.currentIndex).toBe(3);
    expect(state.outgoingIndex).toBe(1);
    expect(state.direction).toBe("next");
    expect(state.autoAdvancePending).toBe(false);
    expect(state.pendingMove).toBeNull();

    const jumpedBack = jumpToPageState(finishPageTransition(state), -2);
    expect(jumpedBack.currentIndex).toBe(0);
    expect(jumpedBack.direction).toBe("prev");
  });

  it("evaluates Left/Right arrow keys for capture-phase navigation while respecting text fields, modifiers, and modals", () => {
    expect(evaluatePageArrowKey({ key: "ArrowRight" })).toBe("next");
    expect(evaluatePageArrowKey({ key: "ArrowLeft" })).toBe("prev");
    expect(evaluatePageArrowKey({ key: "Enter" })).toBeNull();

    // Ignored inside text inputs, textareas, selects, contentEditable, textbox role
    expect(evaluatePageArrowKey({ key: "ArrowRight", targetTagName: "INPUT" })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowLeft", targetTagName: "TEXTAREA" })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowRight", targetTagName: "SELECT" })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowRight", isContentEditable: true })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowRight", isInsideTextRole: true })).toBeNull();

    // Ignored during active typing, modifier shortcuts, or open confirmation modals
    expect(evaluatePageArrowKey({ key: "ArrowRight", typingInProgress: true })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowRight", modalOpen: true })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowRight", ctrlKey: true })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowLeft", altKey: true })).toBeNull();
    expect(evaluatePageArrowKey({ key: "ArrowLeft", metaKey: true })).toBeNull();
  });
});
