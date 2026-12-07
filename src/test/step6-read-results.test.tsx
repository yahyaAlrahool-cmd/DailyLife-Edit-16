import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_GRAMMAR_RULES, MOCK_STORY_PARTS } from "@/content/simple/mock/data";
import { buildStoryParagraphs } from "@/lib/simple/pick-words-layout";
import {
  MAX_HISTORY_AUDIO_PER_STORY,
  MAX_HISTORY_METADATA_PER_STORY,
  clearAllReadingHistory,
  clearMemoryReadingAttempts,
  evaluateReadingAttempt,
  getAllReadingHistory,
  getReadingHistory,
  saveSuccessfulReadingAttempt,
  summarizeReadingProgress,
  type ReadingHistoryEntry,
} from "@/lib/simple/reading-recorder";
import { SIMPLE_STORE_KEY, localSimpleStore } from "@/lib/simple/store/local";
import type { StageReportRecord } from "@/lib/simple/schemas";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { StageSessionPage } from "@/components/simple/StageSessionPage";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { StageStep6Read } from "@/components/simple/stage/StageStep6Read";
import { ReadingProgressCard } from "@/components/simple/ReadingProgressCard";
import { DayReportPage } from "@/components/simple/DayReportPage";
import { StageReportPage } from "@/components/simple/StageReportPage";
import { SettingsPage } from "@/components/simple/SettingsPage";

vi.mock("@/lib/simple/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/simple/data")>();
  return {
    ...actual,
    loadGrammarRules: async () => MOCK_GRAMMAR_RULES,
  };
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function installMockMatchMedia(initialMatches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? initialMatches : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  });
}

async function renderWithRouter(node: ReactNode, initialEntry = "/learn") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = [
    "/",
    "/learn",
    "/learn/level",
    "/learn/report/$sessionId",
    "/progress",
    "/progress/today",
    "/progress/day/$dayKey",
    "/words",
    "/mistakes",
    "/grammar",
    "/grammar/rule/$id",
    "/settings",
  ].map((p) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: p,
      component: () => <>{node}</>,
    }),
  );
  const routeTree = rootRoute.addChildren(routes);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

class MockMediaRecorder {
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_stream: MediaStream) {}

  start = vi.fn(() => {
    this.state = "recording";
  });

  pause = vi.fn(() => {
    if (this.state === "recording") this.state = "paused";
  });

  resume = vi.fn(() => {
    if (this.state === "paused") this.state = "recording";
  });

  stop = vi.fn(() => {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({
      data: new Blob(["mock-audio"], { type: this.mimeType }),
    });
    this.onstop?.();
  });

  triggerError() {
    this.onerror?.();
  }
}

class MockSpeechRecognition {
  lang = "en-US";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult:
    | ((event: {
        resultIndex?: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;

  start = vi.fn(() => {
    this.onstart?.();
  });

  stop = vi.fn(() => {
    this.onend?.();
  });

  abort = vi.fn(() => {
    this.onend?.();
  });

  emitTranscript(text: string, isFinal = true, idx = 0) {
    this.onresult?.({
      resultIndex: idx,
      results: [{ isFinal, 0: { transcript: text } }],
    });
  }
}

function installMediaHarness() {
  const trackStop = vi.fn();
  const fakeStream = {
    getTracks: () => [{ stop: trackStop }],
  } as unknown as MediaStream;

  const mediaRecorderInstances: MockMediaRecorder[] = [];
  const recognitionInstances: MockSpeechRecognition[] = [];

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    writable: true,
    value: { getUserMedia: vi.fn(async () => fakeStream) },
  });

  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    writable: true,
    value: { query: vi.fn(async () => ({ state: "granted" })) },
  });

  vi.stubGlobal(
    "MediaRecorder",
    class extends MockMediaRecorder {
      constructor(stream: MediaStream) {
        super(stream);
        mediaRecorderInstances.push(this);
      }
    },
  );

  class TrackedRecognition extends MockSpeechRecognition {
    constructor() {
      super();
      recognitionInstances.push(this);
    }
  }

  Object.defineProperty(window, "SpeechRecognition", {
    configurable: true,
    writable: true,
    value: TrackedRecognition,
  });
  Object.defineProperty(window, "webkitSpeechRecognition", {
    configurable: true,
    writable: true,
    value: undefined,
  });

  return { trackStop, mediaRecorderInstances, recognitionInstances };
}

function renderStage6(motion: "always" | "reduce" | "device" = "always") {
  const story = MOCK_STORY_PARTS[0]!;
  const footerStore = createSessionFooterStore();
  const fullStoryText = buildStoryParagraphs(story)
    .map((p) => p.text)
    .join(" ");

  const utils = render(
    <StageRoot motion={motion} stepKey="read">
      <SessionWorkspaceProvider value={{ setFooterState: footerStore.setFooterState }}>
        <StageBody>
          <StageStep6Read story={story} onBackStep={vi.fn()} onCompleteStep={vi.fn()} />
        </StageBody>
        <StageFooter footerStore={footerStore} remainingSec={3311} />
      </SessionWorkspaceProvider>
    </StageRoot>,
  );

  return { ...utils, story, fullStoryText };
}

/**
 * Lightweight synchronous-microtask IndexedDB harness implementing only the
 * objectStore/index/cursor/transaction surface used by reading-recorder.ts so we can
 * verify v1->v2 migration and 200-metadata / 10-blob per-story retention in jsdom.
 */
function installFakeIndexedDb(opts?: {
  initialVersion?: number;
  legacyAttempts?: Array<Record<string, unknown>>;
}) {
  interface StoreDef {
    keyPath: string;
    records: Map<string, Record<string, unknown>>;
    indexes: Map<string, { keyPath: string }>;
  }

  let currentVersion = opts?.initialVersion ?? 0;
  const stores = new Map<string, StoreDef>();

  if (opts?.legacyAttempts && opts.legacyAttempts.length > 0) {
    const legacyRecords = new Map<string, Record<string, unknown>>();
    for (const row of opts.legacyAttempts) {
      legacyRecords.set(String(row["storyId"]), { ...row });
    }
    stores.set("attempts", {
      keyPath: "storyId",
      records: legacyRecords,
      indexes: new Map(),
    });
  }

  const makeReq = <T,>() => {
    const req: {
      result: T;
      onsuccess: ((e: unknown) => void) | null;
      onerror: ((e: unknown) => void) | null;
      succeed: (val: T) => void;
    } = {
      result: undefined as unknown as T,
      onsuccess: null,
      onerror: null,
      succeed(val: T) {
        req.result = val;
        queueMicrotask(() => {
          req.onsuccess?.({});
        });
      },
    };
    return req;
  };

  const makeStoreApi = (def: StoreDef) => {
    const api = {
      indexNames: {
        contains: (name: string) => def.indexes.has(name),
      },
      createIndex: (name: string, keyPath: string) => {
        def.indexes.set(name, { keyPath });
        return {};
      },
      put: (val: Record<string, unknown>) => {
        const key = String(val[def.keyPath]);
        def.records.set(key, { ...val });
        const req = makeReq<IDBValidKey>();
        req.succeed(key);
        return req;
      },
      delete: (key: IDBValidKey) => {
        def.records.delete(String(key));
        const req = makeReq<undefined>();
        req.succeed(undefined);
        return req;
      },
      clear: () => {
        def.records.clear();
        const req = makeReq<undefined>();
        req.succeed(undefined);
        return req;
      },
      get: (key: IDBValidKey) => {
        const req = makeReq<unknown>();
        req.succeed(def.records.get(String(key)));
        return req;
      },
      getAll: () => {
        const req = makeReq<unknown[]>();
        req.succeed(Array.from(def.records.values()));
        return req;
      },
      openCursor: () => {
        const entries = Array.from(def.records.entries());
        let idx = 0;
        const req = makeReq<{
          value: Record<string, unknown>;
          continue: () => void;
          delete: () => void;
        } | null>();
        const emit = () => {
          if (idx >= entries.length) {
            req.succeed(null);
            return;
          }
          const [key, value] = entries[idx]!;
          req.succeed({
            value,
            continue: () => {
              idx += 1;
              emit();
            },
            delete: () => {
              def.records.delete(key);
            },
          });
        };
        emit();
        return req;
      },
      index: (name: string) => {
        const idxDef = def.indexes.get(name)!;
        const filter = (key?: unknown) => {
          if (key === undefined) return Array.from(def.records.entries());
          const target =
            typeof key === "object" &&
            key !== null &&
            "onlyValue" in (key as Record<string, unknown>)
              ? (key as { onlyValue: unknown }).onlyValue
              : key;
          return Array.from(def.records.entries()).filter(([, v]) => v[idxDef.keyPath] === target);
        };
        return {
          getAll: (key?: unknown) => {
            const req = makeReq<unknown[]>();
            req.succeed(filter(key).map(([, v]) => v));
            return req;
          },
          openCursor: (range?: unknown) => {
            const matched = filter(range);
            let idx = 0;
            const req = makeReq<{
              value: Record<string, unknown>;
              continue: () => void;
              delete: () => void;
            } | null>();
            const emit = () => {
              if (idx >= matched.length) {
                req.succeed(null);
                return;
              }
              const [key, value] = matched[idx]!;
              req.succeed({
                value,
                continue: () => {
                  idx += 1;
                  emit();
                },
                delete: () => {
                  def.records.delete(key);
                },
              });
            };
            emit();
            return req;
          },
        };
      },
    };
    return api;
  };

  const makeDb = (): unknown => ({
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore: (name: string, options: { keyPath: string }) => {
      const def: StoreDef = {
        keyPath: options.keyPath,
        records: new Map(),
        indexes: new Map(),
      };
      stores.set(name, def);
      return makeStoreApi(def);
    },
    transaction: (_names: string | string[]) => {
      const tx: {
        oncomplete: ((e: unknown) => void) | null;
        onerror: ((e: unknown) => void) | null;
        onabort: ((e: unknown) => void) | null;
        objectStore: (name: string) => ReturnType<typeof makeStoreApi>;
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: (name: string) => {
          const def = stores.get(name)!;
          return makeStoreApi(def);
        },
      };
      // Finish transaction after microtask callbacks flush
      queueMicrotask(() => {
        queueMicrotask(() => {
          queueMicrotask(() => {
            tx.oncomplete?.({});
          });
        });
      });
      return tx;
    },
    close: () => {},
  });

  vi.stubGlobal("IDBKeyRange", {
    only: (val: unknown) => ({ onlyValue: val }),
  });

  vi.stubGlobal("indexedDB", {
    open: (_name: string, version?: number) => {
      const req: {
        result: unknown;
        transaction: unknown;
        onupgradeneeded: ((e: unknown) => void) | null;
        onsuccess: ((e: unknown) => void) | null;
        onerror: ((e: unknown) => void) | null;
        onblocked: ((e: unknown) => void) | null;
      } = {
        result: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      const targetVersion = version ?? Math.max(1, currentVersion);
      const db = makeDb() as {
        transaction: (names: string | string[]) => unknown;
      };
      req.result = db;
      queueMicrotask(() => {
        if (targetVersion > currentVersion) {
          currentVersion = targetVersion;
          req.transaction = db.transaction(Array.from(stores.keys()));
          req.onupgradeneeded?.({});
          // Let upgrade cursor microtasks drain before onsuccess
          setTimeout(() => {
            req.transaction = null;
            req.onsuccess?.({});
          }, 0);
        } else {
          req.onsuccess?.({});
        }
      });
      return req;
    },
  });

  return {
    getHistoryRecords: () => Array.from(stores.get("history")?.records.values() ?? []),
  };
}

describe("STEP 6 READ UPDATE: evaluation, result circles, history, reports & cleanup", () => {
  beforeEach(async () => {
    clearMemoryReadingAttempts();
    await localSimpleStore.resetAll();
    window.localStorage.removeItem(SIMPLE_STORE_KEY);
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    installMockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    clearMemoryReadingAttempts();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Scenario 1: evaluateReadingAttempt enforces duration threshold, audio/error check, and >=30% distinct lowercase stripped words", () => {
    const story = MOCK_STORY_PARTS[0]!;
    const storyText = buildStoryParagraphs(story)
      .map((p) => p.text)
      .join(" ");
    const sampleBlob = new Blob(["audio-bytes"], { type: "audio/webm" });

    // Story 1 has ~86 words -> estimated ~39.69s -> 40% is ~15.88s
    const tooShort = evaluateReadingAttempt(
      { durationMs: 4999, audioBlob: sampleBlob, transcript: storyText },
      storyText,
    );
    expect(tooShort.ok).toBe(false);
    expect(tooShort.durationOk).toBe(false);

    const belowFortyPct = evaluateReadingAttempt(
      { durationMs: 12_000, audioBlob: sampleBlob, transcript: storyText },
      storyText,
    );
    expect(belowFortyPct.ok).toBe(false);
    expect(belowFortyPct.durationOk).toBe(false);

    const noAudio = evaluateReadingAttempt(
      { durationMs: 25_000, audioBlob: null, transcript: storyText },
      storyText,
    );
    expect(noAudio.ok).toBe(false);
    expect(noAudio.durationOk).toBe(false);

    const withError = evaluateReadingAttempt(
      { durationMs: 25_000, audioBlob: sampleBlob, transcript: storyText, hadError: true },
      storyText,
    );
    expect(withError.ok).toBe(false);
    expect(withError.durationOk).toBe(false);

    // Passing duration + >=30% distinct words stripped of punctuation/case
    const partialTranscript =
      "MY NAME IS SAM! I live in a small town. Today is my first morning at a new school. My teacher reads a short story to the class. We sit in a small room with wide windows.";
    const passing = evaluateReadingAttempt(
      { durationMs: 30_000, audioBlob: sampleBlob, transcript: partialTranscript },
      storyText,
    );
    expect(passing.durationOk).toBe(true);
    expect(passing.transcriptOk).toBe(true);
    expect(passing.recognizedRatio).not.toBeNull();
    expect(passing.recognizedRatio!).toBeGreaterThanOrEqual(0.3);
    expect(passing.ok).toBe(true);
    expect(passing.wpm).toBe(Math.round(passing.storyWordCount / 0.5));

    // Too few recognized words fails
    const lowTranscript = evaluateReadingAttempt(
      { durationMs: 30_000, audioBlob: sampleBlob, transcript: "My name is Sam hello world" },
      storyText,
    );
    expect(lowTranscript.durationOk).toBe(true);
    expect(lowTranscript.transcriptOk).toBe(false);
    expect(lowTranscript.recognizedRatio!).toBeLessThan(0.3);
    expect(lowTranscript.ok).toBe(false);

    // Repeated same word must not inflate distinct word ratio
    const repeatedSame = evaluateReadingAttempt(
      {
        durationMs: 30_000,
        audioBlob: sampleBlob,
        transcript: Array(40).fill("Sam").join(" "),
      },
      storyText,
    );
    expect(repeatedSame.ok).toBe(false);
    expect(repeatedSame.recognizedRatio!).toBeLessThan(0.1);

    // Empty transcript (no SpeechRecognition) skips ratio check
    const audioOnly = evaluateReadingAttempt(
      { durationMs: 25_000, audioBlob: sampleBlob, transcript: "" },
      storyText,
    );
    expect(audioOnly.recognizedRatio).toBeNull();
    expect(audioOnly.transcriptOk).toBe(true);
    expect(audioOnly.ok).toBe(true);
  });

  it("Scenario 2: success flow shows check icon + green timer for 3s then fades out in 700ms and saves history", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const { story, fullStoryText } = renderStage6("always");

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(25_000);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveTextContent("00:25");

    act(() => {
      harness.recognitionInstances[0]!.emitTranscript(fullStoryText, true, 0);
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();
    const pill = screen.getByTestId("step6-timer-pill");
    expect(pill).toHaveAttribute("data-timer-state", "success");
    expect(pill).toHaveAttribute("data-timer-exiting", "false");
    expect(pill.textContent).toBe("00:25");

    // Holds 3000ms before starting 700ms exit
    await act(async () => {
      vi.advanceTimersByTime(2999);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-exiting", "false");

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-exiting", "true");

    await act(async () => {
      vi.advanceTimersByTime(699);
    });
    expect(screen.getByTestId("step6-timer-pill")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    const history = await getReadingHistory(story.id);
    expect(history).toHaveLength(1);
    expect(history[0]!.wpm).toBeGreaterThan(0);

    // Pressing success circle during hold hides result timer immediately when entering choice
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-choice-redo"));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "success");
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();
  });

  it("Scenario 3: failure flow shows redo icon + red timer, does not save history, retries on click, and handles MediaRecorder.onerror", async () => {
    vi.useFakeTimers();
    const harness = installMediaHarness();
    const { story, fullStoryText } = renderStage6("always");

    await act(async () => {
      await Promise.resolve();
    });

    // Too-short 6s recording fails
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(6000);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-icon-redo")).toBeInTheDocument();
    const failedPill = screen.getByTestId("step6-timer-pill");
    expect(failedPill).toHaveAttribute("data-timer-state", "failed");
    expect(failedPill.textContent).toBe("00:06");
    expect(await getReadingHistory(story.id)).toHaveLength(0);

    // Pressing failed circle immediately starts recording (skips choice mode) and clears red timer
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });
    expect(screen.queryByTestId("step6-choice-circles")).toBeNull();
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "recording");

    // Mid-recording MediaRecorder error marks attempt failed even with sufficient duration & transcript
    await act(async () => {
      vi.advanceTimersByTime(22_000);
    });
    act(() => {
      harness.recognitionInstances[1]!.emitTranscript(fullStoryText, true, 0);
      harness.mediaRecorderInstances[1]!.triggerError();
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-icon-redo")).toBeInTheDocument();
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "failed");
    expect(await getReadingHistory(story.id)).toHaveLength(0);
  });

  it("Scenario 4: prior success mounts check icon and clicking opens Keep/Redo (outside click, Escape, Keep -> success; Redo -> records)", async () => {
    const story = MOCK_STORY_PARTS[0]!;
    await saveSuccessfulReadingAttempt({
      attempt: {
        storyId: story.id,
        startedAt: "2026-12-06T10:00:00.000Z",
        durationMs: 45_000,
        audioBlob: new Blob(["ok"], { type: "audio/webm" }),
        transcript: "my name is sam",
        wordEvents: [],
      },
      wordCount: 86,
      wpm: 115,
      recognizedRatio: 0.6,
    });

    vi.useFakeTimers();
    const harness = installMediaHarness();
    renderStage6("always");

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();

    // Open choice via circle click -> closes cleanly via Keep
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    expect(screen.getByTestId("step6-choice-keep")).toBeInTheDocument();
    expect(screen.getByTestId("step6-choice-redo")).toBeInTheDocument();
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    // Pointerdown inside choice container does NOT dismiss
    fireEvent.pointerDown(screen.getByTestId("step6-choice-circles"));
    expect(screen.getByTestId("step6-choice-keep")).toBeInTheDocument();

    // Clicking Keep animates close for 320ms and returns to success check icon
    fireEvent.click(screen.getByTestId("step6-choice-keep"));
    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();

    // Re-open -> Escape dismisses back to success
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    expect(screen.getByTestId("step6-choice-circles")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();

    // Re-open -> Outside pointerdown dismisses back to success
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    fireEvent.pointerDown(document.body);
    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();

    // Re-open -> Clicking Redo starts a new recording immediately
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-choice-redo"));
      await Promise.resolve();
    });
    expect(harness.mediaRecorderInstances).toHaveLength(1);
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-state", "recording");
  });

  it("Scenario 5: Header Restart preserves reading history while Settings Delete activity history clears it", async () => {
    installMediaHarness();
    const story = MOCK_STORY_PARTS[0]!;
    await saveSuccessfulReadingAttempt({
      attempt: {
        storyId: story.id,
        startedAt: "2026-12-06T10:00:00.000Z",
        durationMs: 42_000,
        audioBlob: new Blob(["ok"], { type: "audio/webm" }),
        transcript: "my name is sam",
        wordEvents: [],
      },
      wordCount: 86,
      wpm: 123,
      recognizedRatio: 0.7,
    });

    await renderWithRouter(
      <SimpleShell>
        <StageSessionPage stageId={story.id} initialStep={6} />
      </SimpleShell>,
      "/learn",
    );

    expect(await screen.findByTestId("step6-icon-check")).toBeInTheDocument();

    // Header Restart -> Restart whole stage still preserves reading history
    fireEvent.click(screen.getByRole("button", { name: /^Restart$/i }));
    const restartWholeBtn = await screen.findByRole("button", { name: /Restart whole stage/i });
    await act(async () => {
      fireEvent.click(restartWholeBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(await getReadingHistory(story.id)).toHaveLength(1);
    cleanup();

    // Settings "Delete activity history" clears all reading history
    await renderWithRouter(<SettingsPage />, "/settings");
    fireEvent.click(await screen.findByRole("button", { name: /Delete activity history/i }));
    const confirmDeleteBtn = await screen.findByRole("button", { name: /^Delete history$/i });
    await act(async () => {
      fireEvent.click(confirmDeleteBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(await getReadingHistory(story.id)).toHaveLength(0);
    expect(await getAllReadingHistory()).toHaveLength(0);
  });

  it("Scenario 6: IndexedDB upgrades v1 legacy attempts to v2 history and enforces 200-metadata / 10-blob limits per story", async () => {
    const idb = installFakeIndexedDb({
      initialVersion: 1,
      legacyAttempts: [
        {
          storyId: "story-legacy",
          startedAt: "2026-12-01T08:00:00.000Z",
          durationMs: 60_000,
          audioBlob: new Blob(["legacy-audio"], { type: "audio/webm" }),
          transcript: "my name is sam i live in a small town",
          wordEvents: [],
        },
      ],
    });

    const migrated = await getReadingHistory("story-legacy");
    expect(migrated).toHaveLength(1);
    expect(migrated[0]!.storyId).toBe("story-legacy");
    expect(migrated[0]!.audioBlob).toBeInstanceOf(Blob);
    expect(migrated[0]!.wordCount).toBe(10);

    // Save 205 attempts for "story-cap" -> keeps 200 metadata records, newest 10 with blobs, oldest 190 stripped
    for (let i = 1; i <= 205; i++) {
      const ts = new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString();
      await saveSuccessfulReadingAttempt({
        attempt: {
          storyId: "story-cap",
          startedAt: ts,
          durationMs: 40_000,
          audioBlob: new Blob([`audio-${i}`], { type: "audio/webm" }),
          transcript: "sample reading transcript",
          wordEvents: [],
        },
        wordCount: 80,
        wpm: 100 + (i % 20),
        recognizedRatio: 0.8,
      });
    }

    const capHistory = await getReadingHistory("story-cap");
    expect(capHistory).toHaveLength(MAX_HISTORY_METADATA_PER_STORY);
    expect(capHistory[0]!.startedAt).toBe(new Date(Date.UTC(2026, 11, 1, 0, 0, 6)).toISOString());
    expect(capHistory[199]!.startedAt).toBe(
      new Date(Date.UTC(2026, 11, 1, 0, 0, 205)).toISOString(),
    );

    const withBlob = capHistory.filter((entry) => entry.audioBlob !== null);
    const withoutBlob = capHistory.filter((entry) => entry.audioBlob === null);
    expect(withBlob).toHaveLength(MAX_HISTORY_AUDIO_PER_STORY);
    expect(withoutBlob).toHaveLength(MAX_HISTORY_METADATA_PER_STORY - MAX_HISTORY_AUDIO_PER_STORY);
    expect(
      capHistory.slice(-MAX_HISTORY_AUDIO_PER_STORY).every((e) => e.audioBlob instanceof Blob),
    ).toBe(true);
    expect(idb.getHistoryRecords().filter((r) => r["storyId"] === "story-cap")).toHaveLength(200);

    await clearAllReadingHistory();
    expect(await getAllReadingHistory()).toHaveLength(0);
  });

  it("Scenario 7: ReadingProgressCard, summarizeReadingProgress, DayReportPage & StageReportPage handle 0, 1, 3, downward & 7 attempts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T14:00:00.000Z"));

    // 0 attempts -> hidden
    expect(summarizeReadingProgress([]).points).toEqual([]);
    const emptyView = render(<ReadingProgressCard attempts={[]} />);
    expect(emptyView.container.firstChild).toBeNull();
    emptyView.unmount();

    // 1 attempt -> 1 bar, no % chip
    const singleAttempt: ReadingHistoryEntry[] = [
      {
        id: "a1",
        storyId: "part-1",
        startedAt: "2026-12-06T09:00:00.000Z",
        durationMs: 60_000,
        wordCount: 78,
        wpm: 78,
        recognizedRatio: 0.9,
        transcript: "hello",
        audioBlob: null,
      },
    ];
    const oneView = render(<ReadingProgressCard attempts={singleAttempt} />);
    expect(screen.getByTestId("reading-progress-card")).toBeInTheDocument();
    expect(screen.getByText("78")).toBeInTheDocument();
    expect(screen.getByText("Attempt 1")).toBeInTheDocument();
    expect(screen.queryByTestId("reading-progress-delta")).toBeNull();
    oneView.unmount();

    // 3 attempts upward -> +21% green chip + gradient with bright #34d880 last bar
    const threeAttempts: ReadingHistoryEntry[] = [
      { ...singleAttempt[0]!, id: "a1", startedAt: "2026-12-06T09:00:00.000Z", wpm: 78 },
      { ...singleAttempt[0]!, id: "a2", startedAt: "2026-12-06T09:10:00.000Z", wpm: 86 },
      { ...singleAttempt[0]!, id: "a3", startedAt: "2026-12-06T09:20:00.000Z", wpm: 94 },
    ];
    const threeView = render(<ReadingProgressCard attempts={threeAttempts} />);
    const deltaChip = screen.getByTestId("reading-progress-delta");
    expect(deltaChip).toHaveTextContent("+21%");
    expect(deltaChip).toHaveAttribute("data-trend", "up");
    const bars = screen.getAllByTestId("reading-progress-bar");
    expect(bars).toHaveLength(3);
    expect(bars[2]!.style.backgroundColor).toBe("rgb(52, 216, 128)");
    threeView.unmount();

    // Downward trend -> negative red chip
    const downAttempts = [
      { id: "d1", startedAt: "2026-12-06T09:00:00.000Z", wpm: 100 },
      { id: "d2", startedAt: "2026-12-06T09:10:00.000Z", wpm: 80 },
    ];
    const downView = render(<ReadingProgressCard attempts={downAttempts} />);
    expect(screen.getByTestId("reading-progress-delta")).toHaveTextContent("-20%");
    expect(screen.getByTestId("reading-progress-delta")).toHaveAttribute("data-trend", "down");
    downView.unmount();

    // 7 attempts -> last 5 shown (Attempt 3..Attempt 7) and delta compares latest vs Attempt 3
    const sevenAttempts = [60, 70, 80, 85, 90, 95, 100].map((wpm, i) => ({
      id: `s-${i + 1}`,
      startedAt: `2026-12-06T1${i}:00:00.000Z`,
      wpm,
    }));
    const sevenSummary = summarizeReadingProgress(sevenAttempts);
    expect(sevenSummary.points).toHaveLength(5);
    expect(sevenSummary.points[0]!.label).toBe("Attempt 3");
    expect(sevenSummary.points[4]!.label).toBe("Attempt 7");
    expect(sevenSummary.deltaPct).toBe(25); // (100 - 80) / 80

    // Wire-up inside DayReportPage & StageReportPage with saved reading history
    const story = MOCK_STORY_PARTS[0]!;
    await saveSuccessfulReadingAttempt({
      attempt: {
        storyId: story.id,
        startedAt: "2026-12-06T12:00:00.000Z",
        durationMs: 48_000,
        audioBlob: new Blob(["r1"], { type: "audio/webm" }),
        transcript: "my name is sam",
        wordEvents: [],
      },
      wordCount: 80,
      wpm: 80,
      recognizedRatio: 0.7,
    });
    await saveSuccessfulReadingAttempt({
      attempt: {
        storyId: story.id,
        startedAt: "2026-12-06T12:15:00.000Z",
        durationMs: 40_000,
        audioBlob: new Blob(["r2"], { type: "audio/webm" }),
        transcript: "my name is sam",
        wordEvents: [],
      },
      wordCount: 80,
      wpm: 100,
      recognizedRatio: 0.8,
    });

    const stageReport: StageReportRecord = {
      sessionId: "sess-reading-test",
      stageId: story.id,
      stageTitle: story.title,
      completedAt: "2026-12-06T12:30:00.000Z",
      totalDurationSec: 900,
      overallAccuracyPct: 88,
      typingAccuracyPct: 92,
      typingWpm: 36,
      missedWords: [],
      missedSentences: [],
      grammarByRule: {},
      examBySkill: {
        listening: 90,
        words: 85,
        reading: 95,
        grammar: 80,
        writing: 88,
        speaking: 90,
      },
      speakingReport: null,
      strengths: ["Clear pronunciation"],
      weaknesses: [],
      nearImprovements: [],
      farImprovements: [],
      stepStats: [],
    };
    await localSimpleStore.saveReport(stageReport);

    // DayReportPage shows card for 2026-12-06
    const dayView = await renderWithRouter(
      <DayReportPage dayKey="2026-12-06" />,
      "/progress/day/2026-12-06",
    );
    expect(await screen.findByTestId("reading-progress-card")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("reading-progress-card")).getByText("+25%"),
    ).toBeInTheDocument();
    dayView.unmount();

    // StageReportPage shows card for story.id
    const stageReportView = await renderWithRouter(
      <StageReportPage sessionId="sess-reading-test" />,
      "/learn/report/sess-reading-test",
    );
    expect(await screen.findByTestId("reading-progress-card")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("reading-progress-card")).getByText("Attempt 2"),
    ).toBeInTheDocument();
    stageReportView.unmount();
  });

  it("Scenario 8: reduced motion uses 150ms opacity fade and unmount cleans all timers and listeners with zero leaks", async () => {
    installMockMatchMedia(true);
    vi.useFakeTimers();
    const harness = installMediaHarness();

    const warmup = render(<div />);
    warmup.unmount();

    const activeListeners: Array<{ target: string; type: string; listener: unknown }> = [];
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRem = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRem = document.removeEventListener.bind(document);

    const addWinSpy = vi
      .spyOn(window, "addEventListener")
      .mockImplementation((type, listener, opts) => {
        activeListeners.push({ target: "window", type, listener });
        return origWinAdd(type, listener, opts);
      });
    const remWinSpy = vi
      .spyOn(window, "removeEventListener")
      .mockImplementation((type, listener, opts) => {
        const idx = activeListeners.findIndex(
          (x) => x.target === "window" && x.type === type && x.listener === listener,
        );
        if (idx >= 0) activeListeners.splice(idx, 1);
        return origWinRem(type, listener, opts);
      });
    const addDocSpy = vi
      .spyOn(document, "addEventListener")
      .mockImplementation((type, listener, opts) => {
        activeListeners.push({ target: "document", type, listener });
        return origDocAdd(type, listener, opts);
      });
    const remDocSpy = vi
      .spyOn(document, "removeEventListener")
      .mockImplementation((type, listener, opts) => {
        const idx = activeListeners.findIndex(
          (x) => x.target === "document" && x.type === type && x.listener === listener,
        );
        if (idx >= 0) activeListeners.splice(idx, 1);
        return origDocRem(type, listener, opts);
      });

    const { unmount, fullStoryText } = renderStage6("device");

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(22_000);
    });
    act(() => {
      harness.recognitionInstances[0]!.emitTranscript(fullStoryText, true, 0);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step6-record-circle"));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Under reduced motion, 3000ms hold + 150ms exit dismisses pill (not 700ms)
    await act(async () => {
      vi.advanceTimersByTime(3149);
    });
    expect(screen.getByTestId("step6-timer-pill")).toHaveAttribute("data-timer-exiting", "true");
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("step6-timer-pill")).toBeNull();

    // Choice Keep closes in 150ms under reduced motion (not 320ms)
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    expect(screen.getByTestId("step6-choice-keep")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("step6-choice-keep"));
    await act(async () => {
      vi.advanceTimersByTime(149);
    });
    expect(screen.getByTestId("step6-choice-circles")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("step6-icon-check")).toBeInTheDocument();

    // Open choice again, then unmount abruptly to verify zero leaked timers/listeners
    fireEvent.click(screen.getByTestId("step6-record-circle"));
    expect(screen.getByTestId("step6-choice-circles")).toBeInTheDocument();
    unmount();

    addWinSpy.mockRestore();
    remWinSpy.mockRestore();
    addDocSpy.mockRestore();
    remDocSpy.mockRestore();

    expect(vi.getTimerCount()).toBe(0);
    expect(activeListeners).toEqual([]);

    // Reduced-motion CSS must override all new Step 6 classes in both data-motion="reduce" and device media query
    const motionCss = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-motion.css"),
      "utf8",
    );
    expect(motionCss).toContain('.dh-simple[data-motion="reduce"] .dh-read-timer-pill');
    expect(motionCss).toContain('.dh-simple[data-motion="reduce"] .dh-read-choice-left');
    expect(motionCss).toContain('.dh-simple[data-motion="device"] .dh-read-timer-pill');
    expect(motionCss).toContain('.dh-simple[data-motion="device"] .dh-read-choice-left');
  });
});
