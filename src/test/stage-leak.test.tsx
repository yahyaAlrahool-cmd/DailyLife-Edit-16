import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import {
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep1Listen } from "@/components/simple/stage/StageStep1Listen";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import { StageStep3PickWords } from "@/components/simple/stage/StageStep3PickWords";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { StageStep7FreeWriting } from "@/components/simple/stage/StageStep7FreeWriting";
import { StageStep8FreeSpeaking } from "@/components/simple/stage/StageStep8FreeSpeaking";
import { StageAnalysisCard } from "@/components/simple/stage/StageAnalysisCard";
import { StageStep9FinalExam } from "@/components/simple/stage/StageStep9FinalExam";
import type { GrammarProgressState, MyWordRecord, StageSessionState } from "@/lib/simple/schemas";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

type ListenerRecord = {
  target: "window" | "document";
  type: string;
  listener: EventListenerOrEventListenerObject;
  capture: boolean;
};

function normalizeCapture(
  options?: boolean | AddEventListenerOptions | EventListenerOptions,
): boolean {
  return typeof options === "boolean" ? options : Boolean(options?.capture);
}

function makeFixtureSession(): StageSessionState {
  const now = new Date().toISOString();
  return {
    stageId: MOCK_STORY_PARTS[0]!.id,
    currentStep: 8,
    startedAt: now,
    updatedAt: now,
    activeElapsedSec: 120,
    pickedWords: ["story", "teacher"],
    practicedWords: ["story"],
    typingAccuracyPct: 95,
    typingWpm: 38,
    missedWords: [],
    missedSentences: [],
    grammarCorrectCount: 3,
    grammarTotalCount: 4,
    writingDrafts: ["I met my teacher."],
    speakingTranscript: "I walked to class with my friend.",
    speakingElapsedSec: 45,
    speakingReport: {
      transcript: "I walked to class with my friend.",
      strengths: ["Clear pace."],
      needsWork: ["Keep practicing past tense."],
      doNext: ["Review picked words."],
      source: "local_fallback",
      createdAt: now,
    },
    stepStats: [],
    examResultBySkill: null,
    completed: false,
  };
}

function makeGrammarState(): GrammarProgressState {
  return {
    completedGrammarStageIds: [],
    ruleAccuracy: {},
    ruleAttempts: {},
    ruleFsrsCards: {},
  };
}

const noopAsync = async () => {};
const noop = () => {};

let activeListeners: ListenerRecord[] = [];
let addWindowSpy: ReturnType<typeof vi.spyOn>;
let removeWindowSpy: ReturnType<typeof vi.spyOn>;
let addDocSpy: ReturnType<typeof vi.spyOn>;
let removeDocSpy: ReturnType<typeof vi.spyOn>;

function trackAdd(
  target: "window" | "document",
  orig: typeof window.addEventListener,
  type: string,
  listener: EventListenerOrEventListenerObject | null,
  options?: boolean | AddEventListenerOptions,
) {
  if (!listener) return;
  activeListeners.push({
    target,
    type,
    listener,
    capture: normalizeCapture(options),
  });
  return orig.call(target === "window" ? window : document, type, listener, options);
}

function trackRemove(
  target: "window" | "document",
  orig: typeof window.removeEventListener,
  type: string,
  listener: EventListenerOrEventListenerObject | null,
  options?: boolean | EventListenerOptions,
) {
  if (!listener) return;
  const capture = normalizeCapture(options);
  const idx = activeListeners.findIndex(
    (entry) =>
      entry.target === target &&
      entry.type === type &&
      entry.listener === listener &&
      entry.capture === capture,
  );
  if (idx >= 0) {
    activeListeners.splice(idx, 1);
  }
  return orig.call(target === "window" ? window : document, type, listener, options);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  // Warm up React's one-time document delegation listeners before tracking component deltas.
  const warmup = render(<div />);
  warmup.unmount();

  activeListeners = [];
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);

  addWindowSpy = vi
    .spyOn(window, "addEventListener")
    .mockImplementation((type, listener, options) =>
      trackAdd("window", origWinAdd, type, listener, options),
    );
  removeWindowSpy = vi
    .spyOn(window, "removeEventListener")
    .mockImplementation((type, listener, options) =>
      trackRemove("window", origWinRemove, type, listener, options),
    );
  addDocSpy = vi
    .spyOn(document, "addEventListener")
    .mockImplementation((type, listener, options) =>
      trackAdd("document", origDocAdd, type, listener, options),
    );
  removeDocSpy = vi
    .spyOn(document, "removeEventListener")
    .mockImplementation((type, listener, options) =>
      trackRemove("document", origDocRemove, type, listener, options),
    );

  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  addWindowSpy?.mockRestore();
  removeWindowSpy?.mockRestore();
  addDocSpy?.mockRestore();
  removeDocSpy?.mockRestore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Stage step timer and listener leak guard", () => {
  const story = MOCK_STORY_PARTS[0]!;
  const grammarRule = MOCK_GRAMMAR_RULES[0]!;
  const myWords: MyWordRecord[] = [];
  const session = makeFixtureSession();
  const grammarState = makeGrammarState();

  const cases: Array<{ name: string; renderNode: () => React.ReactNode }> = [
    {
      name: "StageStep1Listen",
      renderNode: () => (
        <StageStep1Listen story={story} audioSpeed={1} onChangeSpeed={noop} onCompleteStep={noop} />
      ),
    },
    {
      name: "StageStep2Subtitles",
      renderNode: () => (
        <StageStep2Subtitles
          story={story}
          audioSpeed={1}
          onChangeSpeed={noop}
          onCompleteStep={noop}
        />
      ),
    },
    {
      name: "StageStep3PickWords",
      renderNode: () => (
        <StageStep3PickWords
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          selectedWords={["story"]}
          onChangeSelectedWords={noop}
          onPracticeWords={noop}
        />
      ),
    },
    {
      name: "StageStep4PracticeWords",
      renderNode: () => (
        <StageStep4PracticeWords
          story={story}
          pickedWords={["story", "teacher"]}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          existingMyWords={myWords}
          showArabic={true}
          onSaveWord={noopAsync}
          onMarkPracticed={noop}
          onCompleteStep={noop}
        />
      ),
    },
    {
      name: "StageStep5ReadAndType",
      renderNode: () => (
        <StageStep5ReadAndType
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={myWords}
          pickedWords={["story"]}
          audioSpeed={1}
          showArabic={true}
          onChangeSpeed={noop}
          onUpsertWord={noopAsync}
          onRecordMetrics={noop}
          onCompleteStep={noop}
        />
      ),
    },
    {
      name: "StageStep6Grammar",
      renderNode: () => (
        <StageStep6Grammar
          grammarStageId={1}
          grammarRules={MOCK_GRAMMAR_RULES}
          grammarState={grammarState}
          onSaveGrammarProgress={noopAsync}
          onRecordCounts={noop}
          onCompleteStep={noop}
        />
      ),
    },
    {
      name: "StageStep7FreeWriting",
      renderNode: () => (
        <StageStep7FreeWriting
          story={story}
          targetWords={["story", "teacher"]}
          initialDrafts={[]}
          onSaveDrafts={noop}
          onCompleteStep={noop}
        />
      ),
    },
    {
      name: "StageStep8FreeSpeaking",
      renderNode: () => (
        <StageStep8FreeSpeaking
          story={story}
          targetWords={["story", "teacher"]}
          initialTranscript=""
          initialElapsedSec={0}
          onFinishSpeaking={noop}
        />
      ),
    },
    {
      name: "StageAnalysisCard",
      renderNode: () => (
        <StageAnalysisCard
          stageTitle={story.title}
          session={session}
          transcript={session.speakingTranscript}
          onSaveSpeakingReport={noop}
          onSpeakAgain={noop}
          onContinueToExam={noop}
        />
      ),
    },
    {
      name: "StageStep9FinalExam",
      renderNode: () => (
        <StageStep9FinalExam
          story={story}
          pickedWords={["story", "teacher"]}
          words350={MOCK_WORDS_350}
          grammarRule={grammarRule}
          onFinishExam={noop}
        />
      ),
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.name} leaves 0 pending timers and 0 leaked listeners after unmount`, async () => {
      activeListeners = [];
      const view = render(
        <SessionWorkspaceProvider value={{ setFooterState: noop }}>
          {testCase.renderNode()}
        </SessionWorkspaceProvider>,
      );

      await act(async () => {
        vi.advanceTimersByTime(50);
      });

      view.unmount();

      expect(vi.getTimerCount(), `${testCase.name} leaked active timers`).toBe(0);
      expect(
        activeListeners.map((l) => `${l.target}:${l.type}`),
        `${testCase.name} leaked window/document listeners`,
      ).toEqual([]);
    });
  }
});
