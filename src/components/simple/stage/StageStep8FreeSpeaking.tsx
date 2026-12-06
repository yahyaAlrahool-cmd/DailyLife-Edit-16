import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, RefreshCw, Square } from "lucide-react";
import type { StoryPart } from "@/lib/simple/schemas";
import { analyzeLowPronunciation } from "@/lib/simple/explain/typing-speech";
import { formatMmSs } from "@/lib/simple/session-timer";
import { useSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { useSimpleStoreActions } from "@/lib/simple/store/useSimpleStore";
import { isLiveAiTutorEnabled, requestTutorChat } from "@/services/tutor";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";

const TARGET_SPEAKING_SEC = 300;
const RING_RADIUS = 72;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface StageStep8FreeSpeakingProps {
  story: StoryPart;
  stepNumber?: number;
  targetWords: readonly string[];
  initialTranscript: string;
  initialElapsedSec: number;
  sessionPaused?: boolean;
  onDraftProgress?: (transcript: string, elapsedSec: number) => void;
  onBackStep?: () => void;
  onFinishSpeaking: (transcript: string, elapsedSec: number) => void;
}

export function StageStep8FreeSpeaking({
  story,
  stepNumber = 8,
  targetWords,
  initialTranscript,
  initialElapsedSec,
  sessionPaused = false,
  onDraftProgress,
  onBackStep,
  onFinishSpeaking,
}: StageStep8FreeSpeakingProps) {
  const [elapsedSec, setElapsedSec] = useState(
    Math.min(TARGET_SPEAKING_SEC, Math.max(0, initialElapsedSec)),
  );
  const [selfPacedActive, setSelfPacedActive] = useState(false);
  const [showTextFallback, setShowTextFallback] = useState(false);
  const [hasStoppedRecording, setHasStoppedRecording] = useState(
    () => initialTranscript.trim().length > 0,
  );
  const { recordMistake } = useSimpleStoreActions();
  const [liveAiFeedback, setLiveAiFeedback] = useState<string | null>(null);
  const [liveAiFollowUp, setLiveAiFollowUp] = useState<string | null>(null);
  const [tutorNotice, setTutorNotice] = useState<string | null>(null);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const aiTutorEnabled = isLiveAiTutorEnabled();
  const autoSubmittedRef = useRef(false);
  const mountedRef = useRef(true);
  const loggedSpeakingSecRef = useRef(0);
  const loggedSpeakingWordsRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushActivityQueueSync();
    };
  }, []);

  const speech = useSpeechRecognition({
    continuous: true,
    interimResults: true,
    lang: "en-US",
    initialTranscript,
    paused: sessionPaused,
    onFinalSegment: (_seg, fullTranscript) => {
      onDraftProgress?.(fullTranscript, elapsedSec);
    },
  });

  useEffect(() => {
    if (speech.shouldFallbackToText) {
      setShowTextFallback(true);
    }
  }, [speech.shouldFallbackToText]);

  const speakingActive = (speech.listening || selfPacedActive) && !sessionPaused;
  const stopSpeech = speech.stop;

  const focusWords = useMemo(
    () =>
      (targetWords.length > 0 ? targetWords : story.sentences.flatMap((s) => s.newWords)).slice(
        0,
        6,
      ),
    [targetWords, story.sentences],
  );

  useEffect(() => {
    if (!speakingActive) return;
    const id = setInterval(() => {
      setElapsedSec((prev) => {
        if (prev + 1 >= TARGET_SPEAKING_SEC) {
          stopSpeech();
          setSelfPacedActive(false);
          setHasStoppedRecording(true);
          return TARGET_SPEAKING_SEC;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [speakingActive, stopSpeech]);

  useEffect(() => {
    if (elapsedSec >= TARGET_SPEAKING_SEC && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      onFinishSpeaking(speech.displayTranscript, elapsedSec);
    }
  }, [elapsedSec, speech.displayTranscript, onFinishSpeaking]);

  useEffect(() => {
    if (sessionPaused && selfPacedActive) {
      setSelfPacedActive(false);
    }
  }, [sessionPaused, selfPacedActive]);

  const fetchPostStopTutorFeedback = (spokenText: string) => {
    if (!aiTutorEnabled || spokenText.trim().length === 0) {
      setLiveAiFeedback(null);
      setLiveAiFollowUp(null);
      setTutorNotice(null);
      setLoadingFeedback(false);
      return;
    }
    setLoadingFeedback(true);
    setTutorNotice(null);
    void requestTutorChat({
      message: `Give 1 short sentence of encouraging speaking feedback and 1 tip for: "${spokenText.slice(0, 500)}"`,
      stageCode: story.id,
      currentUnitText: spokenText.slice(0, 500),
    })
      .then((res) => {
        if (!mountedRef.current) return;
        if (res.status === "ok" && !res.usedMock) {
          setLiveAiFeedback(res.data.replyText);
          setLiveAiFollowUp(res.data.followUpQuestion ?? null);
        } else {
          setLiveAiFeedback(null);
          setLiveAiFollowUp(null);
          if (res.status === "resting") {
            setTutorNotice(
              res.fallbackMessage ?? "Tutor resting, continue with prepared exercises",
            );
          } else if (res.notice) {
            setTutorNotice(res.notice);
          }
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setLiveAiFeedback(null);
          setLiveAiFollowUp(null);
          setTutorNotice("Tutor resting, continue with prepared exercises");
        }
      })
      .finally(() => {
        if (mountedRef.current) setLoadingFeedback(false);
      });
  };

  const toggleMic = () => {
    if (speakingActive) {
      speech.stop();
      setSelfPacedActive(false);
      setHasStoppedRecording(true);
      onDraftProgress?.(speech.displayTranscript, elapsedSec);
      fetchPostStopTutorFeedback(speech.displayTranscript);

      const spoken = speech.displayTranscript.trim();
      const totalWords = spoken ? spoken.split(/\s+/).filter(Boolean).length : 0;
      const deltaSec = Math.max(0, elapsedSec - loggedSpeakingSecRef.current);
      const deltaWords = Math.max(0, totalWords - loggedSpeakingWordsRef.current);
      if (deltaSec > 0 || deltaWords > 0) {
        loggedSpeakingSecRef.current = Math.max(loggedSpeakingSecRef.current, elapsedSec);
        loggedSpeakingWordsRef.current = Math.max(loggedSpeakingWordsRef.current, totalWords);
        logActivity({
          type: "speaking_recorded",
          area: "speaking",
          stageId: story.id,
          step: stepNumber,
          seconds: deltaSec,
          wordCount: deltaWords,
        });
      }

      if (spoken.length > 0 && focusWords.length > 0) {
        const used = focusWords.filter((w) =>
          new RegExp(`\\b${w.toLowerCase()}\\b`, "i").test(spoken),
        );
        const pct = Math.round((used.length / focusWords.length) * 100);
        logActivity({
          type: "pronunciation_score",
          area: "speaking",
          stageId: story.id,
          step: stepNumber,
          scorePct: pct,
        });
        const lowPron = analyzeLowPronunciation({
          expectedText: focusWords.join(" "),
          transcript: spoken,
          scorePct: pct,
        });
        if (lowPron.isLowScore && lowPron.unrecognisedWords.length > 0) {
          const targetWord = lowPron.unrecognisedWords[0]!;
          void recordMistake({
            kind: "pronunciation",
            prompt: `Use & pronounce target word "${targetWord}" in speaking`,
            userAnswer: spoken.slice(0, 80),
            correctAnswer: targetWord,
            whyWrong: `Missed or unrecognised words: ${lowPron.unrecognisedWords.join(", ")}.`,
            whyRight: "Listen to the word and include it in your next sentence.",
            why: `Missed or unrecognised words: ${lowPron.unrecognisedWords.join(", ")}.`,
            tip: "Practice saying the target word aloud once before speaking freely.",
            ruleId: null,
            wordId: null,
            word: targetWord,
            stageId: story.id,
            sourceLabel: `Stage ${story.partNumber} · Step ${stepNumber} · Free speaking`,
            itemSnapshot: {
              exerciseType: "pronunciation",
              prompt: `Say "${targetWord}" clearly`,
              options: [],
              correctAnswer: targetWord,
              audioText: lowPron.audioText,
              word: targetWord,
            },
          });
        }
      }
      return;
    }

    setHasStoppedRecording(false);
    setLiveAiFeedback(null);
    setLiveAiFollowUp(null);
    setTutorNotice(null);
    if (!speech.supported) {
      setShowTextFallback(true);
      setSelfPacedActive(true);
      return;
    }

    void speech.start({ continuous: true }).then((ok) => {
      if (!ok) {
        setShowTextFallback(true);
      }
    });
  };

  useRegisterSessionFooter(
    {
      backLabel: "Back",
      onBack: () => {
        speech.stop();
        setSelfPacedActive(false);
        onBackStep?.();
      },
      backDisabled: !onBackStep,
      primaryLabel: "Finish speaking & view analysis",
      onPrimary: () => {
        speech.stop();
        setSelfPacedActive(false);
        const finalSec = Math.max(elapsedSec, 15);
        const spoken = speech.displayTranscript.trim();
        const totalWords = spoken ? spoken.split(/\s+/).filter(Boolean).length : 0;
        const deltaSec = Math.max(0, elapsedSec - loggedSpeakingSecRef.current);
        const deltaWords = Math.max(0, totalWords - loggedSpeakingWordsRef.current);
        if (deltaSec > 0 || deltaWords > 0) {
          loggedSpeakingSecRef.current = Math.max(loggedSpeakingSecRef.current, elapsedSec);
          loggedSpeakingWordsRef.current = Math.max(loggedSpeakingWordsRef.current, totalWords);
          logActivity({
            type: "speaking_recorded",
            area: "speaking",
            stageId: story.id,
            step: stepNumber,
            seconds: deltaSec > 0 ? deltaSec : finalSec,
            wordCount: deltaWords,
          });
        }
        onFinishSpeaking(speech.displayTranscript, finalSec);
      },
      typingInProgress: showTextFallback && speech.transcript.length > 0,
      centerStat: formatMmSs(elapsedSec),
    },
    [
      speech.displayTranscript,
      speech.transcript,
      elapsedSec,
      showTextFallback,
      onBackStep,
      onFinishSpeaking,
    ],
  );

  const ratio = Math.min(1, elapsedSec / TARGET_SPEAKING_SEC);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - ratio);

  const wordStats = useMemo(() => {
    const clean = speech.displayTranscript.trim();
    const wordsCount = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
    const sentencesCount = clean
      ? clean.split(/[.!?]+/).filter((part) => part.trim().length > 0).length
      : 0;
    const usedWords = focusWords.filter((w) =>
      new RegExp(`\\b${w.toLowerCase()}\\b`, "i").test(clean),
    );
    return {
      wordsCount,
      sentencesCount,
      usedCount: usedWords.length,
    };
  }, [speech.displayTranscript, focusWords]);

  const wordChecklist = (
    <div className="dh-simple-card flex flex-col gap-3 p-5">
      <p className="text-base font-bold text-[#f4f1f0]">New words ({focusWords.length})</p>
      <div className="flex flex-col gap-2">
        {focusWords.map((w) => {
          const used = new RegExp(`\\b${w.toLowerCase()}\\b`, "i").test(speech.displayTranscript);
          return (
            <div
              key={w}
              className={`flex items-center rounded-[12px] border px-4 py-2.5 text-sm font-bold ${
                used
                  ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                  : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0]"
              }`}
            >
              {w}
            </div>
          );
        })}
      </div>
    </div>
  );

  const showPostStopCard =
    !speakingActive && (hasStoppedRecording || speech.transcript.trim().length > 0);

  const speakingMain = (
    <div className="dh-fade-up flex h-full min-h-0 flex-col items-center justify-center gap-3.5 pb-[6vh] text-center">
      <p className="max-w-xl text-base font-semibold text-[#f4f1f0] sm:text-xl">
        {story.speakingPrompt}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-5">
        <div className="relative flex size-[152px] shrink-0 items-center justify-center">
          <svg className="size-full -rotate-90" viewBox="0 0 164 164" aria-hidden="true">
            <circle cx="82" cy="82" r={RING_RADIUS} fill="none" stroke="#231f21" strokeWidth="6" />
            <circle
              cx="82"
              cy="82"
              r={RING_RADIUS}
              fill="none"
              stroke="#2fd37a"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              className="dh-ring-stroke"
            />
          </svg>

          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={speakingActive}
            aria-label={speakingActive ? "Stop recording" : "Start speaking"}
            className={`absolute flex size-[112px] flex-col items-center justify-center gap-1 rounded-full bg-[#2fd37a] text-[#072213] shadow-xl transition-transform hover:scale-[1.02] ${
              speakingActive ? "dh-mic-pulse" : ""
            }`}
          >
            {speakingActive ? (
              <>
                <Mic className="size-8" aria-hidden="true" />
                <span className="text-[11px] font-extrabold uppercase tracking-wide">Stop</span>
              </>
            ) : (
              <>
                <MicOff className="size-8 opacity-85" aria-hidden="true" />
                <span className="text-[11px] font-extrabold uppercase tracking-wide">Speak</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-col items-start gap-2 text-left">
          <p className="dh-simple-tabular text-3xl font-extrabold text-[#f4f1f0]">
            {formatMmSs(elapsedSec)}
          </p>
          <button
            type="button"
            onClick={toggleMic}
            className={`dh-simple-btn min-h-[42px] px-4 text-sm font-bold ${
              speakingActive
                ? "border border-[#ff5d5d]/50 bg-[#2a1718] text-[#ffb4a8] hover:bg-[#381d1f]"
                : "dh-simple-btn-primary"
            }`}
          >
            {speakingActive ? (
              <>
                <Square className="size-3.5 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Mic className="size-4" aria-hidden="true" />
                <span>Start speaking</span>
              </>
            )}
          </button>
          <p className="text-xs text-[#a8a2a3]">
            Keeps listening across pauses until you click Stop.
          </p>
        </div>
      </div>

      {speech.restartCount > 0 && (
        <p className="text-xs font-medium text-[#a8a2a3]" role="status">
          Mic restarted {speech.restartCount} {speech.restartCount === 1 ? "time" : "times"}
        </p>
      )}

      {speech.errorMessage && (
        <div className="dh-simple-card flex w-full max-w-xl flex-col gap-3 border-[#ffb454]/40 p-4 text-left text-sm text-[#ffb454]">
          <p className="leading-relaxed">{speech.errorMessage}</p>
          <div className="flex flex-wrap gap-2">
            {speech.supported && (
              <button
                type="button"
                onClick={() => void speech.retryPermission()}
                className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs text-[#f4f1f0]"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Try again</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowTextFallback(true)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs text-[#f4f1f0]"
            >
              Type instead
            </button>
          </div>
        </div>
      )}

      {showTextFallback ? (
        <div className="w-full max-w-xl space-y-2">
          <textarea
            rows={3}
            value={speech.transcript}
            onChange={(e) => {
              speech.setTranscript(e.target.value);
              onDraftProgress?.(e.target.value, elapsedSec);
            }}
            placeholder="Speak aloud and jot or paste what you said here..."
            className="h-[96px] w-full resize-none rounded-[14px] border border-[#2b2728] bg-[#1b1819] p-3.5 text-sm text-[#f4f1f0] focus:border-[#2fd37a] focus:outline-none"
          />
          {speech.supported && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowTextFallback(false)}
                className="text-xs font-semibold text-[#a8a2a3] underline"
              >
                Use live microphone transcript
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="dh-simple-card flex min-h-[56px] w-full max-w-xl items-center justify-between gap-3 px-4 py-3 text-left text-sm text-[#f4f1f0]">
          <p className="min-w-0 flex-1 leading-relaxed">
            {speech.transcript || speech.interimTranscript ? (
              <>
                {speech.transcript && <span className="text-[#f4f1f0]">{speech.transcript}</span>}
                {speech.transcript && speech.interimTranscript ? " " : ""}
                {speech.interimTranscript && (
                  <span className="text-[#a8a2a3] italic">{speech.interimTranscript}</span>
                )}
              </>
            ) : (
              <span className="text-[#5d5658]">Your live speech transcript appears here...</span>
            )}
          </p>
          <button
            type="button"
            onClick={() => setShowTextFallback(true)}
            className="shrink-0 text-xs font-semibold text-[#a8a2a3] underline"
          >
            Type instead
          </button>
        </div>
      )}

      {showPostStopCard && (
        <div
          data-testid="speaking-post-stop-feedback"
          className="dh-simple-card flex w-full max-w-xl flex-col gap-1.5 border-[#2fd37a]/35 px-4 py-3 text-left"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#2fd37a]">Speaking feedback</span>
            <div className="flex items-center gap-2">
              {aiTutorEnabled &&
                !liveAiFeedback &&
                !loadingFeedback &&
                speech.displayTranscript.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => fetchPostStopTutorFeedback(speech.displayTranscript)}
                    className="dh-simple-btn dh-simple-btn-surface min-h-[30px] px-2.5 text-[11px] text-[#2fd37a]"
                  >
                    Check with AI tutor
                  </button>
                )}
              <span className="font-mono text-[11px] font-semibold text-[#a8a2a3]">
                {liveAiFeedback
                  ? "Live AI tutor"
                  : aiTutorEnabled && tutorNotice
                    ? "basic check - prepared fallback"
                    : "basic check - AI tutor off"}
              </span>
            </div>
          </div>
          {tutorNotice && (
            <p
              data-testid="speaking-tutor-notice"
              className="rounded-[8px] border border-[#ffb454]/50 bg-[#0f0d0e] px-2.5 py-1.5 text-[11px] text-[#ffb454]"
            >
              {tutorNotice}
            </p>
          )}
          {loadingFeedback ? (
            <p className="text-xs text-[#a8a2a3]">Checking what you said...</p>
          ) : liveAiFeedback ? (
            <div className="space-y-1">
              <p className="text-xs leading-relaxed text-[#f4f1f0]">{liveAiFeedback}</p>
              {liveAiFollowUp && (
                <p className="text-xs font-semibold text-[#2fd37a]">{liveAiFollowUp}</p>
              )}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[#a8a2a3]">
              {wordStats.wordsCount === 0
                ? "No spoken words were captured yet — click Start speaking or Type instead to test your answer."
                : `${wordStats.wordsCount} words across ${Math.max(1, wordStats.sentencesCount)} sentence${Math.max(1, wordStats.sentencesCount) === 1 ? "" : "s"} · ${wordStats.usedCount}/${focusWords.length} target words used.`}
            </p>
          )}
        </div>
      )}
    </div>
  );

  return <StageColumns layout="aside" main={speakingMain} side={wordChecklist} />;
}
