import { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { StoryPart } from "@/lib/simple/schemas";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { isLiveAiTutorEnabled, requestWritingCorrection } from "@/services/tutor";
import type { TutorWritingCorrectionResponse } from "@/services/tutor.schemas";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface StageStep7FreeWritingProps {
  story: StoryPart;
  stepNumber?: number;
  targetWords: readonly string[];
  initialDrafts: readonly string[];
  onSaveDrafts: (drafts: string[]) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

export function StageStep7FreeWriting({
  story,
  stepNumber = 7,
  targetWords,
  initialDrafts,
  onSaveDrafts,
  onBackStep,
  onCompleteStep,
}: StageStep7FreeWritingProps) {
  const questions = useMemo(
    () =>
      story.writingQuestions.length > 0
        ? story.writingQuestions
        : [
            `Who is in "${story.title}", and what happens first?`,
            "Where does the scene happen?",
            "What do you remember most from this part?",
          ],
    [story.writingQuestions, story.title],
  );

  const [answers, setAnswers] = useState<string[]>(() =>
    questions.map((_, i) => initialDrafts[i] ?? ""),
  );
  const [rewriteText, setRewriteText] = useState("");
  const [checking, setChecking] = useState(false);
  const [tutorNotice, setTutorNotice] = useState<string | null>(null);
  const [correction, setCorrection] = useState<TutorWritingCorrectionResponse | null>(null);
  const [usedLiveTutor, setUsedLiveTutor] = useState(false);
  const [viewingFeedback, setViewingFeedback] = useState(false);
  const mountedRef = useRef(true);
  const aiTutorEnabled = isLiveAiTutorEnabled();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushActivityQueueSync();
    };
  }, []);

  const combinedText = answers.join(" ").toLowerCase();
  const tryWords = useMemo(
    () =>
      (targetWords.length > 0 ? targetWords : story.sentences.flatMap((s) => s.newWords)).slice(
        0,
        8,
      ),
    [targetWords, story.sentences],
  );

  const updateAnswer = (idx: number, val: string) => {
    const next = [...answers];
    next[idx] = val;
    setAnswers(next);
    onSaveDrafts(next);
  };

  const loggedDraftSigRef = useRef<string | null>(null);

  const emitWritingSubmitted = () => {
    const nonEmpty = answers.map((a) => a.trim()).filter(Boolean);
    if (nonEmpty.length === 0) return;
    const combined = nonEmpty.join(" ");
    if (loggedDraftSigRef.current === combined) return;
    loggedDraftSigRef.current = combined;
    const wordCount = combined.split(/\s+/).filter(Boolean).length;
    logActivity({
      type: "writing_submitted",
      area: "writing",
      stageId: story.id,
      step: stepNumber,
      wordCount,
      questionsAnswered: nonEmpty.length,
    });
  };

  const handleCheckAnswers = async () => {
    const draft = answers
      .map((a, i) => `Q${i + 1}: ${a.trim()}`)
      .filter((l) => l.length > 4)
      .join("\n");

    if (!draft.trim()) {
      setTutorNotice("Write a short answer to at least one question before checking.");
      return;
    }

    emitWritingSubmitted();
    setChecking(true);
    setTutorNotice(null);
    try {
      const res = await requestWritingCorrection({
        draft,
        targetBlocks: tryWords,
        minWords: 8,
        stageCode: story.id,
        currentUnitText: story.sentences.map((s) => s.text).join(" "),
      });
      if (!mountedRef.current) return;
      if (res.status === "resting") {
        setTutorNotice(res.fallbackMessage ?? "Tutor resting, continue with prepared exercises");
      } else if (aiTutorEnabled && res.usedMock && res.notice) {
        setTutorNotice(res.notice);
      }
      setUsedLiveTutor(res.status === "ok" && !res.usedMock);
      setCorrection(res.data);
      setViewingFeedback(true);
    } catch {
      if (mountedRef.current) {
        setTutorNotice("Tutor resting, continue with prepared exercises");
      }
    } finally {
      if (mountedRef.current) {
        setChecking(false);
      }
    }
  };

  useRegisterSessionFooter(
    {
      backLabel: "Back",
      onBack: onBackStep ?? null,
      backDisabled: !onBackStep,
      primaryLabel: "Next: Free speaking",
      onPrimary: () => {
        emitWritingSubmitted();
        onCompleteStep();
      },
      centerStat: `${answers.filter((a) => a.trim().length > 0).length} of ${questions.length} answered`,
    },
    [answers, questions.length, onBackStep, onCompleteStep],
  );

  const tryToUsePanel = (
    <div className="dh-simple-card flex flex-col gap-4 p-5 sm:p-6">
      <div className="space-y-3">
        <p className="text-base font-bold text-[#f4f1f0]">Try to use ({tryWords.length} words)</p>
        <div className="flex flex-wrap gap-2">
          {tryWords.map((w) => {
            const used = new RegExp(`\\b${escapeRegExp(w.toLowerCase())}\\b`, "i").test(
              combinedText,
            );
            return (
              <span
                key={w}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
                  used
                    ? "border-[#2fd37a] bg-[#2fd37a]/15 text-[#2fd37a]"
                    : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0]"
                }`}
              >
                {used && <Check className="size-3.5" aria-hidden="true" />}
                <span>{w}</span>
              </span>
            );
          })}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-[#a8a2a3]">
        Write short, clear sentences in English using the highlighted words from this story.
      </p>
    </div>
  );

  const writingMain = (
    <div className="dh-fade-up flex h-full min-h-0 flex-col justify-center gap-3 pb-[4vh]">
      {viewingFeedback && correction ? (
        <div className="dh-simple-card flex flex-col gap-4 border-[#2fd37a]/50 p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-bold text-[#2fd37a]">{correction.praise}</p>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="writing-tutor-badge"
                  className="font-mono text-[11px] font-semibold text-[#a8a2a3]"
                >
                  {usedLiveTutor
                    ? "Live AI tutor"
                    : aiTutorEnabled
                      ? "basic check - prepared fallback"
                      : "basic check - AI tutor off"}
                </span>
                <button
                  type="button"
                  onClick={() => setViewingFeedback(false)}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
                >
                  Edit answers
                </button>
              </div>
            </div>
            <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3.5">
              <p className="text-xs font-semibold text-[#a8a2a3]">Suggested clean version</p>
              <p className="mt-1 whitespace-pre-line text-sm text-[#f4f1f0]">
                {correction.correctedText}
              </p>
            </div>
            {correction.errors.length > 0 && (
              <ul className="space-y-1 text-xs text-[#a8a2a3]">
                {correction.errors.slice(0, 3).map((err, i) => (
                  <li key={i}>
                    <span className="text-[#ff5d5d]">{err.original}</span> {"->"}{" "}
                    <span className="text-[#2fd37a]">{err.fixed}</span> ({err.reason})
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="writing-rewrite" className="block text-xs font-semibold text-[#a8a2a3]">
              {correction.rewriteTask}
            </label>
            <textarea
              id="writing-rewrite"
              rows={3}
              value={rewriteText}
              onChange={(e) => setRewriteText(e.target.value)}
              placeholder="Write your improved sentence here..."
              className="h-[104px] w-full resize-none rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-sm text-[#f4f1f0] focus:border-[#2fd37a] focus:outline-none"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {questions.map((q, idx) => (
            <div key={idx} className="dh-simple-card flex flex-col gap-2 p-3.5 sm:p-4">
              <label
                htmlFor={`writing-q-${idx}`}
                className="text-sm font-bold text-[#f4f1f0] sm:text-base"
              >
                {idx + 1}. {q}
              </label>
              <textarea
                id={`writing-q-${idx}`}
                rows={3}
                value={answers[idx] ?? ""}
                onChange={(e) => updateAnswer(idx, e.target.value)}
                placeholder="Write 1–2 simple sentences..."
                className="h-[96px] w-full resize-none rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3 text-sm text-[#f4f1f0] placeholder:text-[#5d5658] focus:border-[#2fd37a] focus:outline-none sm:h-[108px]"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckAnswers()}
            className="dh-simple-btn dh-simple-btn-primary"
          >
            {checking ? "Checking..." : "Check my answers"}
          </button>
          {correction && !viewingFeedback && (
            <button
              type="button"
              onClick={() => setViewingFeedback(true)}
              className="dh-simple-btn dh-simple-btn-surface"
            >
              View feedback
            </button>
          )}
        </div>

        {tutorNotice && (
          <p
            data-testid="writing-tutor-notice"
            className="rounded-[12px] border border-[#ffb454]/60 bg-[#1b1819] px-3 py-2 text-xs text-[#ffb454]"
          >
            {tutorNotice}
          </p>
        )}
      </div>
    </div>
  );

  return <StageColumns main={writingMain} side={tryToUsePanel} />;
}
