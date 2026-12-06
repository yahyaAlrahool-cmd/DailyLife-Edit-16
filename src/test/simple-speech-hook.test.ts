import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  buildSpeechErrorState,
  normalizeCombinedTranscript,
  resolvePermissionGuidance,
  useSpeechRecognition,
} from "@/lib/simple/useSpeechRecognition";

describe("useSpeechRecognition pure helpers", () => {
  it("resolves tailored guidance when speech is unsupported or microphone permission is denied", () => {
    expect(
      resolvePermissionGuidance({
        supported: false,
        permissionState: "unknown",
        isPreviewIframe: false,
      }),
    ).toContain("unavailable");

    const iframeMsg = resolvePermissionGuidance({
      supported: true,
      permissionState: "denied",
      isPreviewIframe: true,
    });
    expect(iframeMsg).toContain("new browser tab");

    const topWindowMsg = resolvePermissionGuidance({
      supported: true,
      permissionState: "denied",
      isPreviewIframe: false,
    });
    expect(topWindowMsg).toContain("Try again");

    expect(
      resolvePermissionGuidance({
        supported: true,
        permissionState: "granted",
        isPreviewIframe: true,
      }),
    ).toBeNull();
  });

  it("maps Web Speech error codes so recoverable errors keep listening instead of forcing text fallback", () => {
    const notAllowedIframe = buildSpeechErrorState("not-allowed", true);
    expect(notAllowedIframe.fatal).toBe(true);
    expect(notAllowedIframe.shouldOpenTypedFallback).toBe(true);
    expect(notAllowedIframe.message).toContain("new browser tab");

    const noSpeech = buildSpeechErrorState("no-speech", false);
    expect(noSpeech.fatal).toBe(false);
    expect(noSpeech.shouldOpenTypedFallback).toBe(false);

    const aborted = buildSpeechErrorState("aborted", false);
    expect(aborted.fatal).toBe(false);
    expect(aborted.shouldOpenTypedFallback).toBe(false);

    const networkErr = buildSpeechErrorState("network", false);
    expect(networkErr.fatal).toBe(false);
    expect(networkErr.shouldOpenTypedFallback).toBe(false);
  });

  it("normalizes final and interim transcript segments cleanly without duplicate whitespace", () => {
    expect(normalizeCombinedTranscript("  Hello   world ", "  today  ")).toBe("Hello world today");
    expect(normalizeCombinedTranscript("", " interim only ")).toBe("interim only");
    expect(normalizeCombinedTranscript("Done.", "")).toBe("Done.");
  });
});

interface MockRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult:
    | ((e: {
        resultIndex?: number;
        results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }>;
      }) => void)
    | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  abort: ReturnType<typeof vi.fn>;
}

describe("useSpeechRecognition continuous listening & pause resilience", () => {
  let instances: MockRecognitionInstance[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    instances = [];
    class MockSpeechRecognition implements MockRecognitionInstance {
      lang = "en-US";
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onresult: MockRecognitionInstance["onresult"] = null;
      onerror: MockRecognitionInstance["onerror"] = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        this.onstart?.();
      });
      stop = vi.fn(() => {
        this.onend?.();
      });
      abort = vi.fn();

      constructor() {
        instances.push(this);
      }
    }
    vi.stubGlobal("SpeechRecognition", MockSpeechRecognition);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("auto-restarts across natural pauses, preserves finalized transcript, and shows interim separately", async () => {
    const { result, unmount } = renderHook(() =>
      useSpeechRecognition({ continuous: true, interimResults: true }),
    );

    await act(async () => {
      await result.current.start({ continuous: true });
    });
    expect(instances).toHaveLength(1);
    expect(result.current.listening).toBe(true);

    // Emit interim text then finalized segment
    act(() => {
      instances[0]!.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: false, 0: { transcript: "hel" } }],
      });
    });
    expect(result.current.transcript).toBe("");
    expect(result.current.interimTranscript).toBe("hel");

    act(() => {
      instances[0]!.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: "Hello teacher." } }],
      });
    });
    expect(result.current.transcript).toBe("Hello teacher.");
    expect(result.current.interimTranscript).toBe("");

    // Recoverable errors (no-speech, aborted, network) keep listening active
    act(() => {
      instances[0]!.onerror?.({ error: "no-speech" });
      instances[0]!.onerror?.({ error: "network" });
      instances[0]!.onerror?.({ error: "aborted" });
    });
    expect(result.current.shouldFallbackToText).toBe(false);
    expect(result.current.listening).toBe(true);

    // Natural browser pause fires onend -> schedules fresh instance restart without losing transcript
    act(() => {
      instances[0]!.onend?.();
    });
    expect(result.current.restarting).toBe(true);
    expect(result.current.restartCount).toBe(1);
    expect(result.current.transcript).toBe("Hello teacher.");

    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(instances).toHaveLength(2);
    expect(result.current.listening).toBe(true);

    // Second segment appends cleanly onto first
    act(() => {
      instances[1]!.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: "I am ready." } }],
      });
    });
    expect(result.current.transcript).toBe("Hello teacher. I am ready.");

    // Explicit Stop halts cleanly and clears timers
    act(() => {
      result.current.stop();
    });
    expect(result.current.listening).toBe(false);
    expect(result.current.restarting).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    // Verify unmount mid-restart leaks zero timers
    await act(async () => {
      await result.current.start({ continuous: true });
    });
    act(() => {
      instances[2]!.onend?.();
    });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
