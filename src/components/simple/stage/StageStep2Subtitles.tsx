import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, Pause, Play, Volume2 } from "lucide-react";
import { toast } from "sonner";
import type { PickWordsLayout, StoryPart } from "@/lib/simple/schemas";
import {
  useSubtitleElapsed,
  useSubtitlePlayer,
  type SubtitlePlayerController,
} from "@/lib/simple/subtitle-player";
import { formatMmSs } from "@/lib/simple/session-timer";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import {
  TEXT_SIZE_DEFAULT_LEVEL,
  buildStoryParagraphs,
  clampTextSizeLevel,
  type PickPageSlice,
  type PickParagraph,
  type PickWordToken,
} from "@/lib/simple/pick-words-layout";
import { STEP2_SPEED_PRESETS, normalizePlaybackRate } from "@/lib/simple/subtitle-timing";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { SpeedPopoverControl } from "@/components/simple/stage/SpeedPopoverControl";
import {
  StoryTextSurface,
  type StoryTextSurfaceHandle,
} from "@/components/simple/stage/StoryTextSurface";

interface StageStep2SubtitlesProps {
  story: StoryPart;
  audioSpeed: number;
  showArabic?: boolean;
  initialSentenceIndex?: number;
  sessionPaused?: boolean;
  onChangeSpeed?: (speed: number) => void;
  onProgressReport?: (sentenceIndex: number, totalSentences: number) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
  textSizeLevel?: number;
  onChangeTextSizeLevel?: (nextLevel: number) => void;
  layoutMode?: PickWordsLayout;
}

function SubtitleSentenceProgressText({
  controller,
  totalSentences,
}: {
  controller: SubtitlePlayerController;
  totalSentences: number;
}) {
  const { activeIndex, elapsedMs, totalMs } = useSubtitleElapsed(controller);
  return (
    <>
      Sentence {activeIndex + 1} of {totalSentences} · {formatMmSs(elapsedMs / 1000)} /{" "}
      {formatMmSs(totalMs / 1000)}
    </>
  );
}

interface SentenceGroup {
  sentenceIndex: number | null;
  startIdx: number;
  text: string;
}

function groupSentenceTokens(tokens: readonly PickWordToken[]): SentenceGroup[] {
  const groups: SentenceGroup[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx]!;
    const last = groups[groups.length - 1];
    if (last && last.sentenceIndex === tok.sentenceIndex) {
      last.text += tok.raw;
    } else {
      groups.push({
        sentenceIndex: tok.sentenceIndex,
        startIdx: idx,
        text: tok.raw,
      });
    }
  }
  return groups;
}

interface SubtitlesParagraphProps {
  para: PickParagraph;
  paraIdx: number;
  startTokenIdx: number;
  endTokenIdx: number;
  className: string;
  fontStyle: CSSProperties;
  activeIndex: number;
  onJumpToSentence: (index: number) => void;
}

const SubtitlesParagraph = memo(function SubtitlesParagraph({
  para,
  paraIdx,
  startTokenIdx,
  endTokenIdx,
  className,
  fontStyle,
  activeIndex,
  onJumpToSentence,
}: SubtitlesParagraphProps) {
  const groups = useMemo(
    () => groupSentenceTokens(para.tokens.slice(startTokenIdx, endTokenIdx)),
    [para.tokens, startTokenIdx, endTokenIdx],
  );

  return (
    <p data-pick-para={paraIdx} className={className} style={fontStyle}>
      {groups.map((grp, gIdx) => {
        if (grp.sentenceIndex === null) {
          return <span key={`space-${grp.startIdx}-${gIdx}`}>{grp.text}</span>;
        }
        const sIdx = grp.sentenceIndex;
        const isActive = sIdx === activeIndex;
        return (
          <span
            key={`sent-${sIdx}-${grp.startIdx}`}
            role="button"
            tabIndex={0}
            data-sub-sentence={sIdx}
            data-active={isActive ? "true" : "false"}
            aria-current={isActive ? "true" : undefined}
            onClick={() => onJumpToSentence(sIdx)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onJumpToSentence(sIdx);
              }
            }}
            className="dh-sub-sentence focus-visible:outline-2 focus-visible:outline-[#2fd37a]"
          >
            {grp.text}
          </span>
        );
      })}
    </p>
  );
});

export function StageStep2Subtitles({
  story,
  audioSpeed,
  initialSentenceIndex = 0,
  sessionPaused = false,
  onChangeSpeed,
  onProgressReport,
  onBackStep,
  onCompleteStep,
  textSizeLevel: propTextSizeLevel,
  onChangeTextSizeLevel,
  layoutMode: propLayoutMode,
}: StageStep2SubtitlesProps) {
  const storeTextSizeLevel = useSimpleStoreSelector(
    (s) => s.settings.textSizeLevel ?? TEXT_SIZE_DEFAULT_LEVEL,
  );
  const storeLayoutMode = useSimpleStoreSelector((s) => s.settings.pickWordsLayout ?? "pages");
  const { updateSettings } = useSimpleStoreActions();

  const effectiveSizeLevel = clampTextSizeLevel(propTextSizeLevel ?? storeTextSizeLevel);
  const effectiveLayoutMode: PickWordsLayout = propLayoutMode ?? storeLayoutMode;

  const setTextSizeLevel = useCallback(
    (nextLevel: number) => {
      const clamped = clampTextSizeLevel(nextLevel);
      if (onChangeTextSizeLevel) {
        onChangeTextSizeLevel(clamped);
      } else {
        void updateSettings({ textSizeLevel: clamped });
      }
    },
    [onChangeTextSizeLevel, updateSettings],
  );

  // Session-only playback speed initialized from settings.audioSpeed (never mutates Settings)
  const initialSpeedRef = useRef<number>(normalizePlaybackRate(audioSpeed));
  const prevPropAudioSpeedRef = useRef<number>(audioSpeed);
  const [sessionSpeed, setSessionSpeed] = useState<number>(initialSpeedRef.current);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<StoryTextSurfaceHandle | null>(null);

  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;
  const didReportInitialProgressRef = useRef(false);

  const player = useSubtitlePlayer({
    sentences: story.sentences,
    audioUrl: story.audioUrl,
    explicitDurationSec: story.durationSec ?? null,
    rate: initialSpeedRef.current,
    initialIndex: initialSentenceIndex,
    paused: sessionPaused,
    trackElapsed: false,
    onSentenceChange: (idx, total) => onProgressReportRef.current?.(idx + 1, total),
    onAudioUnavailable: () => toast.info("Audio unavailable"),
  });

  const { setRate: setPlayerRate } = player;

  useEffect(() => {
    if (prevPropAudioSpeedRef.current === audioSpeed) return;
    prevPropAudioSpeedRef.current = audioSpeed;
    const effective = setPlayerRate(normalizePlaybackRate(audioSpeed), {
      deferSpeechRestart: false,
    });
    setSessionSpeed(effective);
  }, [audioSpeed, setPlayerRate]);

  useEffect(() => {
    if (didReportInitialProgressRef.current) return;
    didReportInitialProgressRef.current = true;
    onProgressReportRef.current?.(player.activeIndex + 1, player.timedSentences.length);
  }, [player.activeIndex, player.timedSentences.length]);

  useEffect(() => {
    return () => {
      flushActivityQueueSync();
    };
  }, []);

  const playerStatusRef = useRef(player.status);
  playerStatusRef.current = player.status;
  const timedSentencesRef = useRef(player.timedSentences);
  timedSentencesRef.current = player.timedSentences;
  const storyIdRef = useRef(story.id);
  storyIdRef.current = story.id;

  useEffect(() => {
    if (playerStatusRef.current === "playing") {
      const seg = timedSentencesRef.current[player.activeIndex];
      const segSec =
        seg && seg.endMs !== null && seg.startMs !== null
          ? Math.max(1, Math.round((seg.endMs - seg.startMs) / 1000))
          : 2;
      logActivity({
        type: "listening_tick",
        area: "listening",
        stageId: storyIdRef.current,
        step: 2,
        seconds: segSec,
      });
    }
  }, [player.activeIndex]);

  const paragraphs = useMemo(() => buildStoryParagraphs(story), [story]);
  const totalSentences = player.timedSentences.length;
  const footerCenterNode = useMemo(
    () => (
      <SubtitleSentenceProgressText
        controller={player.controller}
        totalSentences={totalSentences}
      />
    ),
    [player.controller, totalSentences],
  );

  const handleStepArrowNav = useCallback(
    (dir: "prev" | "next") => surfaceRef.current?.handleStepArrowNav(dir) ?? false,
    [],
  );

  useRegisterSessionFooter(
    {
      backLabel: "Back",
      backDisabled: player.activeIndex <= 0 && !onBackStep,
      onBack: () => {
        if (player.activeIndex > 0) {
          player.jumpToSentence(player.activeIndex - 1);
        } else {
          player.pause();
          onBackStep?.();
        }
      },
      primaryLabel: "Next",
      onPrimary: () => {
        player.pause();
        onCompleteStep();
      },
      pageIndex: player.activeIndex,
      totalPages: totalSentences,
      onJumpPage: (idx) => player.jumpToSentence(idx),
      onStepArrowNav: handleStepArrowNav,
      centerStatNode: footerCenterNode,
    },
    [
      player.activeIndex,
      player.status,
      totalSentences,
      footerCenterNode,
      onBackStep,
      onCompleteStep,
      handleStepArrowNav,
    ],
  );

  const { activeIndex, jumpToSentence } = player;

  const renderSlice = useCallback(
    (slice: PickPageSlice, _sliceIdx: number, className: string, fontStyle: CSSProperties) => {
      const para = paragraphs[slice.paraIdx];
      if (!para) return null;
      return (
        <SubtitlesParagraph
          key={`${slice.paraIdx}-${slice.startTokenIdx}`}
          para={para}
          paraIdx={slice.paraIdx}
          startTokenIdx={slice.startTokenIdx}
          endTokenIdx={slice.endTokenIdx}
          className={className}
          fontStyle={fontStyle}
          activeIndex={activeIndex}
          onJumpToSentence={jumpToSentence}
        />
      );
    },
    [paragraphs, activeIndex, jumpToSentence],
  );

  const renderParagraph = useCallback(
    (para: PickParagraph, paraIdx: number, className: string, fontStyle: CSSProperties) => (
      <SubtitlesParagraph
        key={para.id}
        para={para}
        paraIdx={paraIdx}
        startTokenIdx={0}
        endTokenIdx={para.tokens.length}
        className={className}
        fontStyle={fontStyle}
        activeIndex={activeIndex}
        onJumpToSentence={jumpToSentence}
      />
    ),
    [activeIndex, jumpToSentence],
  );

  const handleRateChange = useCallback(
    (nextRate: number, options: { deferSpeechRestart: boolean; commit: boolean }) => {
      const effective = setPlayerRate(nextRate, {
        deferSpeechRestart: options.deferSpeechRestart,
      });
      setSessionSpeed(effective);
      if (options.commit) {
        onChangeSpeed?.(effective);
      }
    },
    [onChangeSpeed, setPlayerRate],
  );

  const controlsSlot = (
    <div className="shrink-0 space-y-2 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => player.togglePlayPause()}
            aria-pressed={player.status === "playing"}
            className="dh-simple-btn dh-simple-btn-primary !min-h-[44px] !rounded-[12px] !px-4 !text-sm"
          >
            {player.status === "playing" ? (
              <Pause className="size-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="size-4 fill-current" aria-hidden="true" />
            )}
            <span>
              {player.status === "playing"
                ? "Pause"
                : player.status === "paused"
                  ? "Resume"
                  : player.status === "finished"
                    ? "Play again"
                    : "Play story"}
            </span>
          </button>

          <SpeedPopoverControl
            speed={sessionSpeed}
            presets={STEP2_SPEED_PRESETS}
            alignment="left"
            triggerVariant="step2"
            buttonTestId="subtitles-speed-button"
            popoverTestId="subtitles-speed-popover"
            sliderTestId="subtitles-speed-slider"
            onRateChange={handleRateChange}
          />

          <button
            type="button"
            onClick={() => player.playSingleSentence()}
            className="dh-simple-btn dh-simple-btn-surface !min-h-[44px] !rounded-[12px] !px-3.5 !text-sm"
          >
            <Volume2 className="size-4" aria-hidden="true" />
            <span>Play sentence</span>
          </button>

          <button
            type="button"
            disabled={player.activeIndex <= 0}
            onClick={() => player.jumpToSentence(player.activeIndex - 1)}
            className="dh-simple-btn dh-simple-btn-surface !min-h-[44px] !rounded-[12px] !px-3.5 !text-sm"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span>Previous</span>
          </button>
        </div>

        <span
          aria-live="off"
          data-testid="subtitles-timer-pill"
          className="dh-simple-tabular inline-flex min-h-[40px] items-center rounded-full border border-[#2b2728] bg-[#141112] px-4 py-1.5 text-xs font-semibold text-[#f4f1f0]"
        >
          {footerCenterNode}
        </span>
      </div>

      {player.warning && (
        <p
          role="status"
          className="rounded-xl border border-[#ffb454]/40 bg-[#ffb454]/10 px-3 py-2 text-xs text-[#ffb454]"
        >
          {player.warning}
        </p>
      )}
    </div>
  );

  return (
    <div ref={wrapperRef} className="relative flex h-full min-h-0 w-full flex-col overflow-visible">
      <StoryTextSurface
        ref={surfaceRef}
        paragraphs={paragraphs}
        layoutMode={effectiveLayoutMode}
        textSizeLevel={effectiveSizeLevel}
        onChangeTextSizeLevel={setTextSizeLevel}
        surfaceTestId="subtitles-text-surface"
        rootTestId="step2-subtitles-root"
        measureWordPadding={false}
        activeSentenceIndex={player.activeIndex}
        topSlot={controlsSlot}
        renderSlice={renderSlice}
        renderParagraph={renderParagraph}
      />
    </div>
  );
}
