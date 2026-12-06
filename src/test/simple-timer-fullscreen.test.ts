import { afterEach, describe, expect, it, vi } from "vitest";
import { detectFullscreenMode } from "@/lib/simple/fullscreen";
import {
  IDLE_PAUSE_THRESHOLD_MS,
  applyVisibilityChange,
  createInitialTimerState,
  pauseTimerState,
  recordTimerActivity,
  resumeTimerState,
  tickTimerSecond,
} from "@/lib/simple/session-timer";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Active session timer (pause & idle)", () => {
  it("pauses automatically after 30s idle and resumes on explicit activity", () => {
    let state = createInitialTimerState(0, 1000);
    state = tickTimerSecond(state, 5000);
    expect(state.paused).toBe(false);
    expect(state.activeElapsedSec).toBe(1);

    // 31 seconds later without activity -> auto-paused for idle
    state = tickTimerSecond(state, 1000 + IDLE_PAUSE_THRESHOLD_MS + 1000);
    expect(state.paused).toBe(true);
    expect(state.pauseReason).toBe("idle");
    expect(state.activeElapsedSec).toBe(1);

    // Explicit activity wakes idle pause
    state = recordTimerActivity(state, 40000);
    expect(state.paused).toBe(false);
    expect(state.pauseReason).toBeNull();
  });

  it("pauses on hidden tab and resumes on visible unless manually paused", () => {
    let state = createInitialTimerState(10, 1000);
    state = applyVisibilityChange(state, true, 2000);
    expect(state.paused).toBe(true);
    expect(state.pauseReason).toBe("hidden");

    state = applyVisibilityChange(state, false, 3000);
    expect(state.paused).toBe(false);

    // Manual pause stays paused even across activity & visibility changes
    state = pauseTimerState(state, "manual");
    state = recordTimerActivity(state, 4000);
    state = applyVisibilityChange(state, false, 5000);
    expect(state.paused).toBe(true);
    expect(state.pauseReason).toBe("manual");

    state = resumeTimerState(state, 6000);
    expect(state.paused).toBe(false);
  });
});

describe("Fullscreen API & iOS overlay fallback detection", () => {
  it("falls back to ios_overlay when requestFullscreen is unavailable", () => {
    const orig = document.fullscreenEnabled;
    Object.defineProperty(document, "fullscreenEnabled", { value: false, configurable: true });
    expect(detectFullscreenMode()).toBe("ios_overlay");
    Object.defineProperty(document, "fullscreenEnabled", { value: orig, configurable: true });
  });
});
