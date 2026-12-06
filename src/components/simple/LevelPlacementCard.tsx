import { useState } from "react";
import { ArrowRight, CheckCircle2, Compass, Mic, RotateCcw, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { B_EXTENDED_PLACEMENT_BANK } from "@/content/b2/placement-bank";
import type { UiLang } from "@/content/simple/ui-strings";
import { MOCK_PLACEMENT_SPEAKING_TASK, MOCK_PLACEMENT_WRITING_TASK } from "@/lib/path-mock";
import { finalizeBPlacementAttempt } from "@/lib/path/b-placement";
import {
  createInitialPlacementState,
  recordPlacementAnswer,
  selectNextPlacementItem,
} from "@/lib/path/placement";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import type { CatalogItem } from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { useSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import { savePlacementAttempt } from "@/services/learningPath";

type Phase = "idle" | "objective" | "writing" | "speaking" | "result";

const BAND_OFFSET: Record<"A1" | "A2" | "B1" | "B2", number> = {
  A1: 0,
  A2: 8,
  B1: 16,
  B2: 24,
};

function parseStartStage(overallStartStage: string): {
  level: "A1" | "A2" | "B1" | "B2";
  stageNumber: number;
} {
  const [rawBand, rawNum] = overallStartStage.split("-");
  const level: "A1" | "A2" | "B1" | "B2" =
    rawBand === "A2" || rawBand === "B1" || rawBand === "B2" ? rawBand : "A1";
  const parsedNum = Number(rawNum);
  const subNum = Number.isInteger(parsedNum) && parsedNum >= 1 ? parsedNum : 1;
  return {
    level,
    stageNumber: BAND_OFFSET[level] + subNum,
  };
}

function pickActiveStageForLevel(
  level: "A1" | "A2" | "B1" | "B2",
  catalog: readonly CatalogItem[],
  fallbackStageId: string,
): string {
  const match = catalog.find((item) => item.level === level && item.parts.length > 0);
  if (match?.parts[0]) return match.parts[0];
  const anyStory = catalog.find((item) => item.parts.length > 0);
  return anyStory?.parts[0] ?? fallbackStageId;
}

export function LevelPlacementCard({
  catalog,
  lang,
}: {
  catalog: readonly CatalogItem[];
  lang: UiLang;
}) {
  const { progress, updateProgress } = useSimpleStore();
  const [phase, setPhase] = useState<Phase>("idle");
  const [adaptive, setAdaptive] = useState(() => createInitialPlacementState(12));
  const [selected, setSelected] = useState<string | null>(null);
  const [writingText, setWritingText] = useState("");
  const [speakingText, setSpeakingText] = useState("");
  const speech = useSpeechRecognition({
    lang: "en-US",
    onFinalSegment: (_segment, fullTranscript) => {
      setSpeakingText(fullTranscript);
    },
  });

  const currentItem =
    phase === "objective" ? selectNextPlacementItem(adaptive, B_EXTENDED_PLACEMENT_BANK) : null;
  const savedResult = progress.placementResult ?? null;

  function startTest() {
    audioManager.stop();
    setAdaptive(createInitialPlacementState(12));
    setSelected(null);
    setWritingText("");
    setSpeakingText("");
    setPhase("objective");
  }

  function handleNextObjective() {
    if (!currentItem || !selected) return;
    const next = recordPlacementAnswer(adaptive, currentItem, selected);
    setAdaptive(next);
    setSelected(null);
    if (next.completed || !selectNextPlacementItem(next, B_EXTENDED_PLACEMENT_BANK)) {
      setPhase("writing");
    }
  }

  function handleFinishPlacement() {
    const attempt = finalizeBPlacementAttempt(adaptive, {
      writingText,
      speakingText,
    });
    savePlacementAttempt(attempt);

    const { level, stageNumber } = parseStartStage(attempt.overallStartStage);
    const nextStageId = pickActiveStageForLevel(level, catalog, progress.activeStageId);

    const skillSummary: Record<string, { band: string; scorePct: number; advisoryOnly: boolean }> =
      {};
    for (const [skill, est] of Object.entries(attempt.skillProfile)) {
      if (est) {
        skillSummary[skill] = {
          band: est.band,
          scorePct: est.scorePct,
          advisoryOnly: est.advisoryOnly,
        };
      }
    }

    void updateProgress({
      currentLevel: level,
      currentStageNumber: stageNumber,
      activeStageId: nextStageId,
      placementResult: {
        completedAt: attempt.completedAt,
        overallStartStage: attempt.overallStartStage,
        placedLevel: level,
        placedStageNumber: stageNumber,
        reinforcementSkill: attempt.reinforcementSkill,
        advisoryNotes: attempt.advisoryNotes,
        skillSummary,
      },
    });

    setPhase("result");
    toast.success(`Level updated to ${level} (${attempt.overallStartStage}).`);
  }

  const progressRatio =
    phase === "objective"
      ? adaptive.answeredIds.length / adaptive.stopRule.maxItems
      : phase === "writing"
        ? 0.85
        : phase === "speaking"
          ? 0.95
          : 1;

  return (
    <section
      aria-labelledby="find-my-level-heading"
      className="dh-simple-card space-y-4 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#2fd37a]">
            <Compass className="size-4" aria-hidden="true" />
            <span dir={lang === "ar" ? "rtl" : "ltr"}>
              {lang === "ar" ? "اختبار تحديد المستوى (اختياري)" : "Optional placement check"}
            </span>
          </div>
          <h2 id="find-my-level-heading" className="text-xl font-extrabold text-[#f4f1f0]">
            {lang === "ar" ? "اعرف مستواك" : "Find my level"}
          </h2>
          <p className="text-sm text-[#a8a2a3]" dir={lang === "ar" ? "rtl" : "ltr"}>
            {savedResult
              ? `Recommended start: ${savedResult.overallStartStage} (${savedResult.placedLevel}) · Focus skill: ${savedResult.reinforcementSkill}`
              : lang === "ar"
                ? "اختبار سريع من pre-A1 إلى B2+ يضبط مستواك تلقائياً."
                : "Short adaptive check (pre-A1 to B2+) across reading, listening, grammar, vocabulary, writing and speaking."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {phase === "idle" ? (
            <button
              type="button"
              onClick={startTest}
              className="dh-simple-btn dh-simple-btn-primary text-sm"
            >
              {savedResult ? (
                <>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>Retake level check</span>
                </>
              ) : (
                <>
                  <span>Find my level</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                audioManager.stop();
                setPhase("idle");
              }}
              className="dh-simple-btn dh-simple-btn-surface text-xs"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {phase === "idle" && savedResult && (
        <div className="grid gap-2.5 pt-1 sm:grid-cols-3 lg:grid-cols-6">
          {Object.entries(savedResult.skillSummary).map(([skill, est]) => (
            <div
              key={skill}
              className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2.5"
            >
              <p className="text-xs capitalize text-[#a8a2a3]">{skill}</p>
              <p className="dh-simple-tabular mt-0.5 text-sm font-bold text-[#f4f1f0]">
                {est.band} ({est.scorePct}%)
              </p>
            </div>
          ))}
        </div>
      )}

      {phase !== "idle" && phase !== "result" && (
        <div className="space-y-2">
          <div className="dh-simple-tabular flex justify-between text-xs text-[#a8a2a3]">
            <span>
              {phase === "objective"
                ? `Question ${adaptive.answeredIds.length + 1} of up to ${adaptive.stopRule.maxItems} · Band ${adaptive.currentBand}`
                : phase === "writing"
                  ? "Short writing task (advisory)"
                  : "Short speaking task (advisory)"}
            </span>
            <span>{Math.round(progressRatio * 100)}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#0f0d0e]">
            <div
              className="dh-progress-fill h-full w-full rounded-full bg-[#2fd37a]"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </div>
        </div>
      )}

      {phase === "objective" && currentItem && (
        <div className="space-y-4 rounded-[14px] border border-[#2b2728] bg-[#0f0d0e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold uppercase text-[#2fd37a]">
              {currentItem.skill} · {currentItem.cefrBand}
            </span>
            {currentItem.skill === "listening" && (
              <button
                type="button"
                onClick={() => audioManager.speakText(currentItem.stimulus)}
                className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
              >
                <Volume2 className="size-4 text-[#2fd37a]" aria-hidden="true" />
                <span>Play audio prompt</span>
              </button>
            )}
          </div>

          {currentItem.passage && (
            <blockquote className="rounded-[12px] border border-[#2b2728] bg-[#1b1819] p-4 text-sm leading-relaxed text-[#f4f1f0]">
              {currentItem.passage}
            </blockquote>
          )}

          {currentItem.skill !== "listening" ? (
            <p className="text-lg font-bold text-[#f4f1f0]">{currentItem.stimulus}</p>
          ) : (
            <p className="text-sm text-[#a8a2a3]">
              Tap &ldquo;Play audio prompt&rdquo; above and choose the matching meaning.
            </p>
          )}

          <div className="grid gap-2.5">
            {currentItem.options.map((opt) => {
              const active = selected === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSelected(opt)}
                  aria-pressed={active}
                  className={`min-h-[48px] rounded-[12px] border px-4 py-2.5 text-left text-sm font-semibold transition-colors ${
                    active
                      ? "border-[#2fd37a] bg-[#2fd37a]/15 text-[#f4f1f0]"
                      : "border-[#2b2728] bg-[#1b1819] text-[#f4f1f0] hover:bg-[#231f21]"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!selected}
              onClick={handleNextObjective}
              className="dh-simple-btn dh-simple-btn-primary text-sm"
            >
              <span>Next question</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {phase === "writing" && (
        <div className="space-y-4 rounded-[14px] border border-[#2b2728] bg-[#0f0d0e] p-5">
          <p className="font-mono text-xs uppercase text-[#2fd37a]">Advisory Writing Task</p>
          <p className="text-lg font-bold text-[#f4f1f0]">{MOCK_PLACEMENT_WRITING_TASK.prompt}</p>
          <p className="text-xs text-[#a8a2a3]">
            Scored locally by a fixed rubric (length, sentences, vocabulary variety).
          </p>
          <textarea
            rows={4}
            value={writingText}
            onChange={(e) => setWritingText(e.target.value)}
            placeholder="Write 2–4 sentences here..."
            aria-label="Placement writing response"
            className="w-full rounded-[12px] border border-[#2b2728] bg-[#1b1819] p-3 text-sm text-[#f4f1f0] placeholder:text-[#5d5658]"
          />
          <div className="flex flex-wrap justify-between gap-2">
            <button
              type="button"
              onClick={() => setPhase("speaking")}
              className="dh-simple-btn dh-simple-btn-surface text-xs"
            >
              Skip writing
            </button>
            <button
              type="button"
              onClick={() => setPhase("speaking")}
              className="dh-simple-btn dh-simple-btn-primary text-sm"
            >
              <span>Continue to speaking</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {phase === "speaking" && (
        <div className="space-y-4 rounded-[14px] border border-[#2b2728] bg-[#0f0d0e] p-5">
          <p className="font-mono text-xs uppercase text-[#2fd37a]">Advisory Speaking Task</p>
          <p className="text-lg font-bold text-[#f4f1f0]">{MOCK_PLACEMENT_SPEAKING_TASK.prompt}</p>
          <p className="text-xs text-[#a8a2a3]">
            Example: &ldquo;{MOCK_PLACEMENT_SPEAKING_TASK.sampleResponse}&rdquo;
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            {speech.supported && (
              <button
                type="button"
                onClick={() => {
                  if (speech.listening) {
                    speech.stop();
                    if (speech.displayTranscript) setSpeakingText(speech.displayTranscript);
                  } else {
                    speech.setTranscript("");
                    speech.start();
                  }
                }}
                className="dh-simple-btn dh-simple-btn-surface text-xs"
              >
                <Mic className="size-4 text-[#2fd37a]" aria-hidden="true" />
                <span>{speech.listening ? "Stop recording" : "Speak answer"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => audioManager.speakText(MOCK_PLACEMENT_SPEAKING_TASK.sampleResponse)}
              className="dh-simple-btn dh-simple-btn-surface text-xs"
            >
              <Volume2 className="size-4 text-[#2fd37a]" aria-hidden="true" />
              <span>Hear sample</span>
            </button>
          </div>

          <textarea
            rows={3}
            value={speech.listening ? speech.displayTranscript : speakingText}
            onChange={(e) => setSpeakingText(e.target.value)}
            placeholder="Recognized speech appears here (or type your spoken response)..."
            aria-label="Placement speaking transcript"
            className="w-full rounded-[12px] border border-[#2b2728] bg-[#1b1819] p-3 text-sm text-[#f4f1f0] placeholder:text-[#5d5658]"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleFinishPlacement}
              className="dh-simple-btn dh-simple-btn-primary text-sm"
            >
              Finish &amp; apply level
            </button>
          </div>
        </div>
      )}

      {phase === "result" && savedResult && (
        <div className="space-y-4 rounded-[14px] border border-[#2fd37a]/50 bg-[#0f0d0e] p-5">
          <div className="flex items-center gap-2 text-[#2fd37a]">
            <CheckCircle2 className="size-5" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold uppercase">Skill Profile Ready</span>
          </div>
          <p className="text-xl font-extrabold text-[#f4f1f0]">
            Recommended start: {savedResult.overallStartStage} ({savedResult.placedLevel}) · Focus:{" "}
            {savedResult.reinforcementSkill}
          </p>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(savedResult.skillSummary).map(([skill, est]) => (
              <div key={skill} className="rounded-[12px] border border-[#2b2728] bg-[#1b1819] p-3">
                <p className="text-xs capitalize text-[#a8a2a3]">
                  {skill} {est.advisoryOnly ? "· Advisory" : "· Auto-scored"}
                </p>
                <p className="dh-simple-tabular mt-1 text-base font-bold text-[#f4f1f0]">
                  {est.band} ({est.scorePct}%)
                </p>
              </div>
            ))}
          </div>

          {savedResult.advisoryNotes.length > 0 && (
            <ul className="space-y-1 text-xs text-[#a8a2a3]">
              {savedResult.advisoryNotes.map((note, idx) => (
                <li key={idx}>• {note}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
