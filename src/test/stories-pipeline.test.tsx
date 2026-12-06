import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { A1_STAGE_CONTENTS, A1_STAGES } from "@/content/a1";
import { FIXTURE_STORY_PACKAGE } from "@/content/stories";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";
import { StageStep2Subtitles } from "@/components/simple/stage/StageStep2Subtitles";
import type { StoryPart } from "@/lib/simple/schemas";
import {
  applyStoryPackageToStage,
  checkStoryCefrLevel,
  convertStoryToListeningUnitsData,
  storyManifestSchema,
  storyPackageSchema,
} from "@/lib/path/stories-pipeline";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Stories pipeline TS loader, CEFR check, and Simple Mode StageStep2Subtitles", () => {
  it("validates fixture story JSON and converts it into listening_guided, shadowing, and listening_final units", () => {
    const parsed = storyPackageSchema.parse(FIXTURE_STORY_PACKAGE);
    expect(parsed.slug).toBe("morning-bread-walk");
    expect(parsed.segments).toHaveLength(4);

    const unitsData = convertStoryToListeningUnitsData(parsed);
    expect(unitsData.listeningGuided.source).toBe("story_segments");
    expect(unitsData.listeningGuided.isMockTiming).toBe(false);
    expect(unitsData.listeningGuided.audioRef).toBe("/stories/morning-bread-walk.mp3");
    expect(unitsData.listeningGuided.segments).toHaveLength(4);
    expect(unitsData.shadowing.sentences.length).toBeGreaterThan(0);
    expect(unitsData.listeningFinal.audioRef).toBe("/stories/morning-bread-walk.mp3");

    const manifestOk = storyManifestSchema.safeParse({
      version: 1,
      generatedAt: "2026-12-01T10:00:00Z",
      stories: [
        {
          title: parsed.title,
          slug: parsed.slug,
          cefrGuess: parsed.cefrGuess,
          wordCount: parsed.wordCount,
          duration: 14.4,
          audioUrl: parsed.audioUrl,
          cover400: parsed.cover400,
          cover1200: parsed.cover1200,
          segments: parsed.segments,
        },
      ],
    });
    expect(manifestOk.success).toBe(true);
  });

  it("checks story readability against A1 and A2 word lists accurately", () => {
    const a1Words = A1_STAGE_CONTENTS.flatMap((s) => s.coreWords.map((w) => w.word));
    const storyText = FIXTURE_STORY_PACKAGE.segments.map((s) => s.text).join(" ");

    const a1Res = checkStoryCefrLevel(storyText, a1Words, []);
    expect(a1Res.cefrGuess).toBe("A1");
    expect(a1Res.a1CoveragePct).toBeGreaterThanOrEqual(95);

    const b1Res = checkStoryCefrLevel(
      "Neuroplasticity requires deliberate metacognitive regulation during complex synthesis.",
      a1Words,
      ["travel", "ticket"],
    );
    expect(b1Res.cefrGuess).toBe("B1+");
    expect(b1Res.a2CoveragePct).toBeLessThan(95);
  });

  it("overlays real story audio & timings onto a stage while preserving fallback on mock stages", () => {
    const stage1 = A1_STAGES[0]!;
    const guidedMock = stage1.units.find((u) => u.kind === "listening_guided");
    expect(guidedMock?.payload.kind).toBe("listening_guided");
    if (guidedMock?.payload.kind === "listening_guided") {
      expect(guidedMock.payload.isMockTiming).toBe(true);
      expect(guidedMock.payload.audioRef).toBeNull();
    }

    const overlaid = applyStoryPackageToStage(stage1, {
      ...FIXTURE_STORY_PACKAGE,
      stageId: "A1-1",
    });
    const guidedReal = overlaid.units.find((u) => u.kind === "listening_guided");
    expect(guidedReal?.payload.kind).toBe("listening_guided");
    if (guidedReal?.payload.kind === "listening_guided") {
      expect(guidedReal.payload.source).toBe("story_segments");
      expect(guidedReal.payload.isMockTiming).toBe(false);
      expect(guidedReal.payload.audioRef).toBe("/stories/morning-bread-walk.mp3");
      expect(guidedReal.payload.glossary.length).toBeGreaterThan(0);
    }
  });

  it("renders synced fixture story segments in Simple Mode StageStep2Subtitles, highlights clicked sentences, and switches speeds via the horizontal speed popover", () => {
    const fixtureStoryPart: StoryPart = {
      id: FIXTURE_STORY_PACKAGE.slug,
      storyId: FIXTURE_STORY_PACKAGE.slug,
      partNumber: 1,
      title: FIXTURE_STORY_PACKAGE.title,
      level: "A1",
      audioUrl: FIXTURE_STORY_PACKAGE.audioUrl,
      coverUrl: FIXTURE_STORY_PACKAGE.cover400,
      durationSec: 15,
      sentences: FIXTURE_STORY_PACKAGE.segments.map((s) => ({
        text: s.text,
        startMs: s.start_ms,
        endMs: s.end_ms,
        newWords: [],
        arabic: null,
      })),
      pages: [
        {
          pageNumber: 1,
          text: FIXTURE_STORY_PACKAGE.segments.map((s) => s.text).join(" "),
          imageUrl: FIXTURE_STORY_PACKAGE.cover400,
          phrases: FIXTURE_STORY_PACKAGE.segments.map((s) => s.text),
        },
      ],
      writingQuestions: ["What did you hear in the story?"],
      speakingPrompt: "Retell the story in your own words.",
      grammarStageId: 1,
    };

    const onChangeSpeed = vi.fn();
    render(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep2Subtitles
          story={fixtureStoryPart}
          audioSpeed={1}
          onChangeSpeed={onChangeSpeed}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    const thirdSentenceText = FIXTURE_STORY_PACKAGE.segments[2]!.text;
    const thirdBtn = screen.getByRole("button", { name: thirdSentenceText });
    fireEvent.click(thirdBtn);
    expect(screen.getByRole("button", { name: thirdSentenceText })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByText(/Sentence 3 of 4/i)).toBeInTheDocument();

    const speedTrigger = screen.getByTestId("subtitles-speed-button");
    expect(speedTrigger).toHaveTextContent("1x");
    fireEvent.click(speedTrigger);

    const popover = screen.getByTestId("subtitles-speed-popover");
    expect(popover).toHaveAttribute("role", "dialog");
    expect(screen.getByTestId("subtitles-speed-slider")).toHaveAttribute("role", "slider");
    expect(screen.getByRole("radiogroup", { name: /Playback speed presets/i })).toBeInTheDocument();
    for (const label of ["0.5x", "0.75x", "1x", "1.25x", "1.5x", "2x"]) {
      expect(screen.getByRole("radio", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("radio", { name: "1.25x" }));
    expect(onChangeSpeed).toHaveBeenCalledWith(1.25);
    expect(speedTrigger).toHaveTextContent("1.25x");
    // Selecting a preset keeps the popover open
    expect(screen.getByTestId("subtitles-speed-popover")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "0.75x" }));
    expect(onChangeSpeed).toHaveBeenCalledWith(0.75);
    expect(speedTrigger).toHaveTextContent("0.75x");
  });
});
