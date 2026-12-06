import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ChevronLeft, ChevronRight, Mic, MicOff, Square, Volume2 } from "lucide-react";
import type {
  ExamAnswerRecord,
  GrammarRule,
  SkillAccuracy,
  StoryPart,
  Word350Entry,
} from "@/lib/simple/schemas";
import {
  buildStageFinalExam,
  gradeFinalExam,
  type ExamAnswerInput,
  type ExamGradeResult,
  type ExamQuestionItem,
  type ExamSkillKey,
} from "@/lib/simple/exam-builder";
import { explainExamQuestion } from "@/lib/simple/explain/registry";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { useSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { useSimpleStoreActions } from "@/lib/simple/store/useSimpleStore";
import type { RecordMistakeInput } from "@/lib/simple/store/types";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";
import { useRegisterSessionFooter } from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";
import {
  createTypistMetricsBus,
  InlineTextTypist,
} from "@/components/simple/stage/InlineTextTypist";
import { DraggableWordBuilder } from "@/components/simple/stage/DraggableWordBuilder";

interface StageStep9FinalExamProps {
  story: StoryPart;
  stepNumber?: number;
  pickedWords: readonly string[];
  words350: readonly Word350Entry[];
  grammarRule: GrammarRule;
  uiLang?: UiLang;
  showArabic?: boolean;
  showDraftArabic?: boolean;
  hasNextPart?: boolean;
  initialQuestionIndex?: number;
  initialAnswers?: Record<string, ExamAnswerInput>;
  onProgressReport?: (idx: number, total: number, answers: Record<string, ExamAnswerInput>) => void;
  onRecordMistake?: (input: RecordMistakeInput) => Promise<unknown>;
  onBackStep?: () => void;
  onFinishExam: (
    result: { overallPct: number; bySkill: SkillAccuracy; speakingSkipped?: boolean },
    afterAction?: "report" | "next",
  ) => void;
}

const SKILL_STEPS: Array<{ key: ExamSkillKey; label: string }> = [
  { key: "listening", label: "Listening" },
  { key: "words", label: "Words" },
  { key: "reading", label: "Reading" },
  { key: "grammar", label: "Grammar" },
  { key: "writing", label: "Writing" },
  { key: "speaking", label: "Speaking" },
];

function extractTextDraft(answer: ExamAnswerInput | undefined): string {
  if (!answer || typeof answer === "number") return "";
  if (answer.kind === "typed") return answer.text;
  if (answer.kind === "writing") return answer.text;
  if (answer.kind === "speaking") return answer.transcript;
  if (answer.kind === "order") return answer.text;
  return "";
}

function getSelectedMcqIndex(answer: ExamAnswerInput | undefined): number | null {
  if (typeof answer === "number") return answer;
  if (answer?.kind === "mcq") return answer.index;
  return null;
}

function mapQuestionKindToSnapshotExercise(
  q: ExamQuestionItem,
): "exam_mcq" | "typing" | "word_order" | "pronunciation" {
  if (
    q.questionKind === "listening_type" ||
    q.questionKind === "words_type" ||
    q.questionKind === "grammar_fill"
  ) {
    return "typing";
  }
  if (q.questionKind === "grammar_order") {
    return "word_order";
  }
  if (q.questionKind === "speaking_mic") {
    return "pronunciation";
  }
  return "exam_mcq";
}

export function StageStep9FinalExam({
  story,
  stepNumber = 9,
  pickedWords,
  words350,
  grammarRule,
  uiLang = "en",
  showArabic = true,
  showDraftArabic = true,
  hasNextPart = false,
  initialQuestionIndex = 0,
  initialAnswers = {},
  onProgressReport,
  onRecordMistake,
  onBackStep,
  onFinishExam,
}: StageStep9FinalExamProps) {
  const { recordMistake: storeRecordMistake } = useSimpleStoreActions();
  const saveMistake = onRecordMistake ?? storeRecordMistake;
  const recordedSubmissionSigRef = useRef<string | null>(null);
  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;

  const questions = useMemo(
    () =>
      buildStageFinalExam({
        story,
        pickedWords,
        words350,
        grammarRule,
      }),
    [story, pickedWords, words350, grammarRule],
  );

  const [currentIdx, setCurrentIdx] = useState(() =>
    Math.max(0, Math.min(Math.max(0, questions.length - 1), initialQuestionIndex)),
  );
  const [answers, setAnswers] = useState<Record<string, ExamAnswerInput>>(initialAnswers);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const [submittedResult, setSubmittedResult] = useState<ExamGradeResult | null>(null);
  const [reviewIdx, setReviewIdx] = useState(0);

  // Per-question draft inputs synchronized on question change
  const currentQ = questions[currentIdx] ?? questions[0]!;
  const [textInputDraft, setTextInputDraft] = useState(() =>
    extractTextDraft(initialAnswers[currentQ.id]),
  );

  // Listening inline typist metrics bus (captures partial buffer before manual Next/Finish)
  const typistBus = useMemo(() => createTypistMetricsBus(), []);

  // Speaking recognition for speaking_mic questions
  const speech = useSpeechRecognition({
    continuous: false,
    interimResults: true,
    lang: "en-US",
  });
  const micUnavailable = !speech.supported || speech.shouldFallbackToText;

  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const questionStartedAtRef = useRef<number>(Date.now());
  const questionTimeMsRef = useRef<Record<string, number>>({});
  const loggedExamSigRef = useRef<string | null>(null);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      audioManager.stop();
      clearAdvanceTimer();
      flushActivityQueueSync();
    };
  }, [clearAdvanceTimer]);

  // Sync draft text & stop audio/speech when moving between questions
  useEffect(() => {
    const q = questions[currentIdx];
    if (!q) return;
    questionStartedAtRef.current = Date.now();
    setTextInputDraft(extractTextDraft(answersRef.current[q.id]));
    speech.stop();
    speech.setTranscript("");
    if (q.questionKind === "speaking_mic") {
      const saved = answersRef.current[q.id];
      if (saved && typeof saved !== "number" && saved.kind === "speaking" && saved.transcript) {
        speech.setTranscript(saved.transcript);
      }
    }
    // Only reset when question index changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx, questions]);

  useEffect(() => {
    onProgressReportRef.current?.(currentIdx + 1, questions.length, answers);
  }, [currentIdx, questions.length, answers]);

  const scheduleAutoAdvance = useCallback(() => {
    clearAdvanceTimer();
    if (currentIdx < questions.length - 1) {
      advanceTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
        }
      }, 160);
    }
  }, [clearAdvanceTimer, currentIdx, questions.length]);

  const saveAnswer = useCallback(
    (questionId: string, record: ExamAnswerRecord, autoAdvance = false) => {
      const elapsed = Math.max(200, Date.now() - questionStartedAtRef.current);
      questionTimeMsRef.current[questionId] =
        (questionTimeMsRef.current[questionId] ?? 0) + elapsed;
      questionStartedAtRef.current = Date.now();
      const nextAnswers: Record<string, ExamAnswerInput> = {
        ...answersRef.current,
        [questionId]: record,
      };
      answersRef.current = nextAnswers;
      setAnswers(nextAnswers);
      if (autoAdvance) {
        scheduleAutoAdvance();
      }
    },
    [scheduleAutoAdvance],
  );

  const flushActiveDraftBeforeLeave = useCallback((): Record<string, ExamAnswerInput> => {
    const q = questions[currentIdx];
    if (!q) return answersRef.current;

    if (q.questionKind === "listening_type" && answersRef.current[q.id] === undefined) {
      const snap = typistBus.getSnapshot();
      if (snap.buffer.trim().length > 0) {
        const nextAnswers: Record<string, ExamAnswerInput> = {
          ...answersRef.current,
          [q.id]: {
            kind: "typed",
            text: snap.buffer,
            errorCount: snap.errorCount,
            complete: snap.isComplete,
          },
        };
        answersRef.current = nextAnswers;
        setAnswers(nextAnswers);
        return nextAnswers;
      }
    }

    if (
      (q.questionKind === "words_type" || q.questionKind === "grammar_fill") &&
      textInputDraft.trim().length > 0 &&
      answersRef.current[q.id] === undefined
    ) {
      const nextAnswers: Record<string, ExamAnswerInput> = {
        ...answersRef.current,
        [q.id]: { kind: "typed", text: textInputDraft.trim(), complete: true },
      };
      answersRef.current = nextAnswers;
      setAnswers(nextAnswers);
      return nextAnswers;
    }

    if (
      q.questionKind === "writing_text" &&
      textInputDraft.trim().length > 0 &&
      answersRef.current[q.id] === undefined
    ) {
      const nextAnswers: Record<string, ExamAnswerInput> = {
        ...answersRef.current,
        [q.id]: { kind: "writing", text: textInputDraft.trim() },
      };
      answersRef.current = nextAnswers;
      setAnswers(nextAnswers);
      return nextAnswers;
    }

    return answersRef.current;
  }, [currentIdx, questions, textInputDraft, typistBus]);

  const submitExam = useCallback(() => {
    clearAdvanceTimer();
    audioManager.stop();
    speech.stop();

    const finalAnswers = { ...flushActiveDraftBeforeLeave() };

    // If mic is unavailable, unanswered speaking questions are gracefully skipped (never counted wrong)
    if (micUnavailable) {
      let updated = false;
      for (const q of questions) {
        if (q.questionKind === "speaking_mic" && finalAnswers[q.id] === undefined) {
          finalAnswers[q.id] = { kind: "speaking", transcript: "", skipped: true };
          updated = true;
        }
      }
      if (updated) {
        answersRef.current = finalAnswers;
        setAnswers(finalAnswers);
      }
    }

    const graded = gradeFinalExam(questions, finalAnswers);
    const firstWrongIdx = graded.questionResults.findIndex((r) => r.status === "wrong");
    setReviewIdx(firstWrongIdx >= 0 ? firstWrongIdx : 0);
    setSubmittedResult(graded);

    const examSig = graded.questionResults
      .map((r) => `${r.questionId}:${r.status}:${r.userAnswer}`)
      .join("|");
    if (loggedExamSigRef.current !== examSig) {
      loggedExamSigRef.current = examSig;
      for (const resItem of graded.questionResults) {
        if (resItem.status === "skipped") continue;
        const q = questions.find((item) => item.id === resItem.questionId);
        if (!q) continue;
        logActivity({
          type: "item_answered",
          area: "exams",
          stageId: story.id,
          step: stepNumber,
          correct: resItem.status === "correct",
          timeMs: questionTimeMsRef.current[q.id] ?? 1500,
          itemType: q.questionKind,
          skill: q.skill,
          ruleId: q.ruleId ?? null,
          word: q.targetWord ?? null,
          prompt: q.prompt,
          ...(q.storySentence ? { sentence: q.storySentence } : {}),
        });
      }
      logActivity({
        type: "exam_finished",
        area: "exams",
        stageId: story.id,
        step: stepNumber,
        overallPct: graded.overallPct,
        bySkill: graded.bySkill,
        speakingSkipped: graded.speakingSkipped,
      });
    }

    const wrongItems = graded.questionResults.filter((r) => r.status === "wrong");
    const wrongSig = wrongItems.map((r) => `${r.questionId}:${r.userAnswer}`).join("|");

    if (wrongSig && recordedSubmissionSigRef.current !== wrongSig) {
      recordedSubmissionSigRef.current = wrongSig;
      for (const resItem of wrongItems) {
        const q = questions.find((item) => item.id === resItem.questionId);
        if (!q) continue;
        const explained = explainExamQuestion({
          question: q,
          userAnswer: resItem.userAnswer,
          status: "wrong",
          grammarRule,
          words350,
        });
        void saveMistake({
          kind: q.skill === "listening" ? "listening" : "exam",
          prompt: q.prompt,
          userAnswer: resItem.userAnswer,
          correctAnswer: resItem.correctAnswer,
          whyWrong: explained.whyWrong || explained.why,
          whyRight: explained.whyRight || explained.tip,
          why: explained.why,
          tip: explained.tip,
          patternTag: explained.patternTag,
          arWhy: explained.arWhy ?? null,
          ruleId: q.ruleId ?? null,
          wordId: null,
          word: q.targetWord ?? null,
          stageId: story.id,
          sourceLabel: `Stage ${story.partNumber} · Step ${stepNumber} · Final exam (${q.skillLabel})`,
          itemSnapshot: {
            exerciseType: mapQuestionKindToSnapshotExercise(q),
            prompt: q.prompt,
            options: q.options,
            correctAnswer: resItem.correctAnswer,
            ...(q.orderedTokens ? { orderedTokens: q.orderedTokens } : {}),
            ...(q.storySentence ? { sentence: q.storySentence } : {}),
            ...(q.audioText ? { audioText: q.audioText } : {}),
            ...(q.targetWord ? { word: q.targetWord } : {}),
          },
        });
      }
    }
  }, [
    clearAdvanceTimer,
    flushActiveDraftBeforeLeave,
    grammarRule,
    micUnavailable,
    questions,
    saveMistake,
    speech,
    story.id,
    story.partNumber,
    stepNumber,
    words350,
  ]);

  const allQuestionsReview = useMemo(() => {
    if (!submittedResult) return [];
    return submittedResult.questionResults.map((grade, index) => {
      const q = questions[index]!;
      const explained = explainExamQuestion({
        question: q,
        userAnswer: grade.userAnswer,
        status: grade.status,
        grammarRule,
        words350,
      });
      return {
        question: q,
        grade,
        explained,
      };
    });
  }, [submittedResult, questions, grammarRule, words350]);

  const answeredCount = Object.keys(answers).length;

  useRegisterSessionFooter(
    submittedResult
      ? {
          backLabel: pickUi(UI_STRINGS.session.back, uiLang),
          onBack: () => setSubmittedResult(null),
          primaryLabel: hasNextPart
            ? pickUi(UI_STRINGS.session.startNextPart, uiLang)
            : pickUi(UI_STRINGS.session.viewReport, uiLang),
          onPrimary: () =>
            onFinishExam(
              {
                overallPct: submittedResult.overallPct,
                bySkill: submittedResult.bySkill,
                speakingSkipped: submittedResult.speakingSkipped,
              },
              hasNextPart ? "next" : "report",
            ),
          centerStat: `Score ${submittedResult.overallPct}%`,
        }
      : {
          backLabel: "Back",
          backDisabled: currentIdx === 0 && !onBackStep,
          onBack: () => {
            clearAdvanceTimer();
            audioManager.stop();
            flushActiveDraftBeforeLeave();
            if (currentIdx > 0) {
              setCurrentIdx((i) => Math.max(0, i - 1));
            } else {
              onBackStep?.();
            }
          },
          primaryLabel: currentIdx < questions.length - 1 ? "Next" : "Finish exam",
          onPrimary: () => {
            clearAdvanceTimer();
            audioManager.stop();
            flushActiveDraftBeforeLeave();
            if (currentIdx < questions.length - 1) {
              setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
            } else {
              submitExam();
            }
          },
          pageIndex: currentIdx,
          totalPages: questions.length,
          onJumpPage: (idx) => {
            clearAdvanceTimer();
            flushActiveDraftBeforeLeave();
            setCurrentIdx(idx);
          },
          typingInProgress:
            currentQ.questionKind === "listening_type" ||
            currentQ.questionKind === "words_type" ||
            currentQ.questionKind === "grammar_fill" ||
            currentQ.questionKind === "writing_text",
          centerStat: `${currentIdx + 1} of ${questions.length} · ${answeredCount} answered`,
        },
    [
      submittedResult,
      hasNextPart,
      uiLang,
      currentIdx,
      questions.length,
      answeredCount,
      answers,
      currentQ.questionKind,
      clearAdvanceTimer,
      flushActiveDraftBeforeLeave,
      onBackStep,
      onFinishExam,
      submitExam,
    ],
  );

  /* ---------------- EXAM CORRECTION REPORT SCREEN ---------------- */
  if (submittedResult) {
    const rows: Array<{ key: ExamSkillKey; label: string; pct: number; skipped?: boolean }> = [
      { key: "listening", label: "Listening", pct: submittedResult.bySkill.listening },
      { key: "words", label: "Words", pct: submittedResult.bySkill.words },
      { key: "reading", label: "Reading", pct: submittedResult.bySkill.reading },
      { key: "grammar", label: "Grammar", pct: submittedResult.bySkill.grammar },
      { key: "writing", label: "Writing", pct: submittedResult.bySkill.writing },
      {
        key: "speaking",
        label: "Speaking",
        pct: submittedResult.bySkill.speaking,
        skipped: submittedResult.speakingSkipped,
      },
    ];

    const weakSkills = rows.filter((r) => !r.skipped && r.pct < 75).map((r) => r.label);
    const wrongCount = allQuestionsReview.filter((r) => r.grade.status === "wrong").length;
    const safeIdx = Math.max(0, Math.min(Math.max(0, allQuestionsReview.length - 1), reviewIdx));
    const activeReview = allQuestionsReview[safeIdx];

    return (
      <div className="dh-fade-up mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col justify-center gap-4 pb-[3vh]">
        <div className="shrink-0">
          <p className="text-xs font-semibold text-[#2fd37a]">
            Stage {story.partNumber} complete · {story.title}
          </p>
          <h2 className="mt-1 text-2xl font-extrabold text-[#f4f1f0] sm:text-3xl">
            Exam result: {submittedResult.overallPct}%
          </h2>
        </div>

        <StageColumns
          layout="equal"
          main={
            <div className="dh-simple-card flex flex-col gap-3 p-5">
              {rows.map((r) => {
                const high = r.pct >= 75;
                return (
                  <div key={r.key} className="grid grid-cols-[90px_1fr_64px] items-center gap-3">
                    <span className="text-sm font-semibold text-[#a8a2a3]">{r.label}</span>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#231f21]">
                      {r.skipped ? (
                        <div className="h-full w-full rounded-full bg-[#2b2728]" />
                      ) : (
                        <div
                          className="dh-progress-fill h-full w-full rounded-full"
                          style={{
                            transform: `scaleX(${Math.max(0.05, r.pct / 100)})`,
                            backgroundColor: high ? "var(--dh-green)" : "var(--dh-warm)",
                          }}
                        />
                      )}
                    </div>
                    <span
                      className={`dh-simple-tabular text-right text-sm font-bold ${
                        r.skipped ? "text-[#a8a2a3]" : "text-[#f4f1f0]"
                      }`}
                    >
                      {r.skipped ? "Skipped" : `${r.pct}%`}
                    </span>
                  </div>
                );
              })}

              <div className="mt-1 space-y-2 border-t border-[#2b2728] pt-3">
                <p className="text-xs font-semibold text-[#a8a2a3]">
                  {weakSkills.length > 0
                    ? `Focus next: ${weakSkills.join(", ")} · Rule ${grammarRule.id} (${grammarRule.titleEn})`
                    : submittedResult.speakingSkipped
                      ? "Strong score across all answered skills! (Speaking skipped — mic unavailable)"
                      : "Strong score across all 6 skills!"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/words"
                    dir={uiLang === "ar" ? "rtl" : "ltr"}
                    className="dh-simple-btn dh-simple-btn-surface min-h-[42px] px-4 text-xs"
                  >
                    {pickUi(UI_STRINGS.report.reviewWords, uiLang)}
                  </Link>
                  <button
                    type="button"
                    dir={uiLang === "ar" ? "rtl" : "ltr"}
                    onClick={() =>
                      onFinishExam(
                        {
                          overallPct: submittedResult.overallPct,
                          bySkill: submittedResult.bySkill,
                          speakingSkipped: submittedResult.speakingSkipped,
                        },
                        "report",
                      )
                    }
                    className="dh-simple-btn dh-simple-btn-primary min-h-[42px] px-4 text-xs"
                  >
                    {pickUi(UI_STRINGS.session.viewReport, uiLang)}
                  </button>
                </div>
              </div>
            </div>
          }
          side={
            activeReview ? (
              <div
                data-testid="exam-wrong-review"
                className="dh-simple-card flex flex-col gap-3 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p
                      className={`text-xs font-bold uppercase tracking-wide ${
                        wrongCount > 0 ? "text-[#ffb454]" : "text-[#2fd37a]"
                      }`}
                    >
                      Correction report ({allQuestionsReview.length} questions · {wrongCount} wrong)
                    </p>
                    <p className="text-xs text-[#a8a2a3]">
                      {activeReview.question.skillLabel} · Question {safeIdx + 1} of{" "}
                      {allQuestionsReview.length}
                      {activeReview.grade.status === "skipped" ? " · Skipped" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Previous question"
                      disabled={safeIdx === 0}
                      onClick={() => setReviewIdx((i) => Math.max(0, i - 1))}
                      className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-2.5 text-xs"
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next question"
                      disabled={safeIdx >= allQuestionsReview.length - 1}
                      onClick={() =>
                        setReviewIdx((i) => Math.min(allQuestionsReview.length - 1, i + 1))
                      }
                      className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-2.5 text-xs"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Compact non-scrolling index strip listing every exam question */}
                <div
                  data-testid="exam-report-question-list"
                  className="flex flex-wrap gap-1.5"
                  aria-label="All exam questions"
                >
                  {allQuestionsReview.map((entry, idx) => {
                    const isSelected = idx === safeIdx;
                    const pillColors =
                      entry.grade.status === "correct"
                        ? "border-[#2fd37a]/60 bg-[#2fd37a]/15 text-[#2fd37a]"
                        : entry.grade.status === "skipped"
                          ? "border-[#ffb454]/50 bg-[#ffb454]/10 text-[#ffb454]"
                          : "border-[#ff5d5d]/60 bg-[#ff5d5d]/15 text-[#ff5d5d]";
                    return (
                      <button
                        key={entry.question.id}
                        type="button"
                        data-testid={`exam-review-tab-${idx}`}
                        aria-current={isSelected ? "step" : undefined}
                        aria-label={`Question ${idx + 1} (${entry.question.skillLabel}): ${entry.grade.status}`}
                        onClick={() => setReviewIdx(idx)}
                        className={`dh-simple-tabular inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold transition-colors ${pillColors} ${
                          isSelected ? "ring-2 ring-[#f4f1f0]" : "opacity-85 hover:opacity-100"
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>

                <p className="line-clamp-2 text-sm font-bold text-[#f4f1f0]">
                  {activeReview.question.prompt}
                </p>

                <PracticeFeedbackPanel
                  status={activeReview.grade.status}
                  showDetailsWhenCorrect
                  userAnswer={activeReview.grade.userAnswer}
                  correctAnswer={activeReview.grade.correctAnswer}
                  why={activeReview.explained.why}
                  whyWrong={activeReview.explained.whyWrong}
                  whyRight={activeReview.explained.whyRight}
                  tip={activeReview.explained.tip}
                  patternTag={activeReview.explained.patternTag}
                  arWhy={activeReview.explained.arWhy ?? null}
                  {...(activeReview.explained.arWhySource
                    ? { arWhySource: activeReview.explained.arWhySource }
                    : {})}
                  showArabic={showArabic}
                  showDraftArabic={showDraftArabic}
                  reviewLink={
                    activeReview.question.ruleId
                      ? {
                          to: "/grammar/rule/$id",
                          params: { id: String(activeReview.question.ruleId) },
                          label: "Review the rule",
                        }
                      : activeReview.question.skill === "words"
                        ? { to: "/words", label: "Review the rule" }
                        : {
                            to: "/grammar/rule/$id",
                            params: { id: String(grammarRule.id) },
                            label: "Review the rule",
                          }
                  }
                  showNextButton={false}
                />
              </div>
            ) : null
          }
        />
      </div>
    );
  }

  /* ---------------- ACTIVE EXAM QUESTION ---------------- */
  const currentAnswer = answers[currentQ.id];
  const isAnswered = currentAnswer !== undefined;
  const selectedMcqIdx = getSelectedMcqIndex(currentAnswer);

  return (
    <div className="dh-fade-up mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-4 overflow-hidden">
      {/* Category row: purely a non-clickable progress indicator */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div
          role="list"
          aria-label="Exam skill progress"
          data-testid="exam-skill-progress"
          className="flex flex-wrap gap-2"
        >
          {SKILL_STEPS.map((stepItem) => {
            const isCurrentSkill = currentQ.skill === stepItem.key;
            return (
              <span
                key={stepItem.key}
                role="listitem"
                aria-current={isCurrentSkill ? "step" : undefined}
                data-active={isCurrentSkill}
                className={`inline-flex min-h-[38px] items-center rounded-full border px-4 text-xs font-bold transition-colors ${
                  isCurrentSkill
                    ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                    : "border-[#2b2728] bg-[#1b1819] text-[#a8a2a3]"
                }`}
              >
                {stepItem.label}
              </span>
            );
          })}
        </div>

        <button
          type="button"
          onClick={submitExam}
          className="dh-simple-btn dh-simple-btn-surface min-h-[42px] px-4 text-xs text-[#2fd37a]"
        >
          Finish exam ({answeredCount}/{questions.length})
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-center gap-5 pb-[4vh]">
        <div className="flex items-center gap-4">
          {currentQ.audioText && (
            <button
              type="button"
              onClick={() => audioManager.speakText(currentQ.audioText!)}
              aria-label="Play audio prompt"
              className="flex size-12 shrink-0 items-center justify-center rounded-full border border-[#2b2728] bg-[#1b1819] text-[#2fd37a] hover:bg-[#231f21]"
            >
              <Volume2 className="size-5" aria-hidden="true" />
            </button>
          )}
          <h2 className="max-w-[65ch] text-[clamp(20px,2.4vw,34px)] font-extrabold leading-snug text-[#f4f1f0]">
            {currentQ.prompt}
          </h2>
        </div>

        {/* 1. Listening: InlineTextTypist ("type what I hear") */}
        {currentQ.questionKind === "listening_type" && (
          <div
            className="dh-simple-card flex flex-col gap-4 p-5"
            data-testid="exam-listening-typist"
          >
            <InlineTextTypist
              key={currentQ.id}
              resetKey={currentQ.id}
              targetText={currentQ.audioText ?? currentQ.correctAnswer}
              initialBuffer={extractTextDraft(currentAnswer)}
              autoAdvanceDelayMs={0}
              align="left"
              metricsBus={typistBus}
              textClassName="text-[clamp(20px,2.4vw,32px)] font-extrabold leading-snug tracking-tight"
              onComplete={(stats) => {
                saveAnswer(
                  currentQ.id,
                  {
                    kind: "typed",
                    text: stats.buffer,
                    errorCount: stats.errorCount,
                    complete: true,
                  },
                  true,
                );
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2b2728] pt-3">
              <p className="text-xs text-[#a8a2a3]">
                Play the audio above and type directly on the sentence.
              </p>
              <button
                type="button"
                onClick={() => {
                  const snap = typistBus.getSnapshot();
                  saveAnswer(
                    currentQ.id,
                    {
                      kind: "typed",
                      text: snap.buffer,
                      errorCount: snap.errorCount,
                      complete: snap.isComplete,
                    },
                    true,
                  );
                }}
                className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-4 text-xs"
              >
                Save answer
              </button>
            </div>
          </div>
        )}

        {/* 2. Reading silent passage excerpt (no audio) */}
        {currentQ.questionKind === "reading_mcq" && currentQ.passageText && (
          <div
            data-testid="exam-reading-passage"
            className="rounded-[14px] border border-[#2b2728] bg-[#141112] px-4 py-3 text-sm leading-relaxed text-[#f4f1f0]"
          >
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[#a8a2a3]">
              Silent reading
            </p>
            <p>{currentQ.passageText}</p>
          </div>
        )}

        {/* 3. MCQ options (Words pick, Reading, Grammar MCQ) */}
        {(currentQ.questionKind === "words_pick" ||
          currentQ.questionKind === "reading_mcq" ||
          currentQ.questionKind === "grammar_mcq") && (
          <div className="grid gap-3 md:grid-cols-2">
            {currentQ.options.map((opt, idx) => {
              const selected = selectedMcqIdx === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => saveAnswer(currentQ.id, { kind: "mcq", index: idx }, true)}
                  className={`dh-option-row flex items-center gap-4 rounded-[16px] border text-left transition-colors ${
                    selected
                      ? "border-[#2fd37a] bg-[#1b1819] text-[#f4f1f0]"
                      : "border-[#2b2728] bg-[#1b1819] text-[#f4f1f0] hover:bg-[#231f21]"
                  }`}
                >
                  <span
                    className={`dh-simple-tabular flex size-8 shrink-0 items-center justify-center rounded-md text-sm font-bold ${
                      selected ? "bg-[#231f21] text-[#f4f1f0]" : "bg-[#231f21] text-[#a8a2a3]"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="font-bold">{opt}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 4. Type missing word (Words type & Grammar fill blank) */}
        {(currentQ.questionKind === "words_type" || currentQ.questionKind === "grammar_fill") && (
          <div
            className="dh-simple-card flex flex-col gap-3 p-5"
            data-testid="exam-fill-input-card"
          >
            {currentQ.hint && (
              <p className="text-xs font-medium text-[#a8a2a3]">Hint: {currentQ.hint}</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                data-testid="exam-text-input"
                value={textInputDraft}
                onChange={(e) => setTextInputDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && textInputDraft.trim().length > 0) {
                    e.preventDefault();
                    saveAnswer(
                      currentQ.id,
                      { kind: "typed", text: textInputDraft.trim(), complete: true },
                      true,
                    );
                  }
                }}
                placeholder="Type the missing word..."
                className="min-w-[220px] flex-1 rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-4 py-3 text-base font-bold text-[#f4f1f0] placeholder:text-[#5d5658] focus:border-[#2fd37a] focus:outline-none"
              />
              <button
                type="button"
                disabled={textInputDraft.trim().length === 0}
                onClick={() =>
                  saveAnswer(
                    currentQ.id,
                    { kind: "typed", text: textInputDraft.trim(), complete: true },
                    true,
                  )
                }
                className="dh-simple-btn dh-simple-btn-primary min-h-[46px] px-5 text-sm"
              >
                Save answer
              </button>
            </div>
          </div>
        )}

        {/* 5. Grammar word-order builder (neutral exam mode) */}
        {currentQ.questionKind === "grammar_order" && (
          <div data-testid="exam-grammar-order">
            <DraggableWordBuilder
              key={currentQ.id}
              tokens={currentQ.options}
              expectedTokens={
                currentQ.orderedTokens ?? currentQ.correctAnswer.trim().split(/\s+/).filter(Boolean)
              }
              mode="words"
              checked={false}
              examMode
              onCheckResult={(res) => {
                saveAnswer(
                  currentQ.id,
                  {
                    kind: "order",
                    tokens: res.tokenResults.map((t) => t.label),
                    text: res.userText,
                  },
                  true,
                );
              }}
            />
          </div>
        )}

        {/* 6. Writing (plain-code local check, AI tutor off) */}
        {currentQ.questionKind === "writing_text" && (
          <div className="dh-simple-card flex flex-col gap-3 p-5" data-testid="exam-writing-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#a8a2a3]">
                {currentQ.hint ?? "Write a clear, complete sentence."}
              </p>
              <span
                data-testid="exam-writing-local-badge"
                className="font-mono text-[11px] font-semibold text-[#a8a2a3]"
              >
                basic check - AI tutor off
              </span>
            </div>
            <textarea
              rows={3}
              data-testid="exam-writing-input"
              value={textInputDraft}
              onChange={(e) => setTextInputDraft(e.target.value)}
              placeholder="Write your sentence here..."
              className="h-[104px] w-full resize-none rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3.5 text-sm font-medium text-[#f4f1f0] placeholder:text-[#5d5658] focus:border-[#2fd37a] focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={textInputDraft.trim().length === 0}
                onClick={() =>
                  saveAnswer(currentQ.id, { kind: "writing", text: textInputDraft.trim() }, true)
                }
                className="dh-simple-btn dh-simple-btn-primary min-h-[42px] px-5 text-xs"
              >
                Save answer
              </button>
            </div>
          </div>
        )}

        {/* 7. Speaking (mic when supported; graceful skip when unavailable) */}
        {currentQ.questionKind === "speaking_mic" && (
          <div className="dh-simple-card flex flex-col gap-3 p-5" data-testid="exam-speaking-card">
            {micUnavailable ? (
              <div
                data-testid="exam-speaking-unavailable"
                className="flex flex-col gap-3 text-left"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[#ffb454]">
                  <MicOff className="size-4 shrink-0" aria-hidden="true" />
                  <span>Microphone unavailable — Speaking skipped (not counted wrong)</span>
                </div>
                <p className="text-xs text-[#a8a2a3]">
                  Your browser cannot access a microphone right now. This question will not count
                  against your exam score.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      saveAnswer(
                        currentQ.id,
                        { kind: "speaking", transcript: "", skipped: true },
                        true,
                      )
                    }
                    className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs text-[#2fd37a]"
                  >
                    Skip speaking question
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (speech.listening) {
                        speech.stop();
                      } else {
                        void speech.start({ continuous: false });
                      }
                    }}
                    className={`dh-simple-btn min-h-[44px] px-4 text-xs font-bold ${
                      speech.listening
                        ? "border border-[#ff5d5d]/50 bg-[#2a1718] text-[#ffb4a8]"
                        : "dh-simple-btn-primary"
                    }`}
                  >
                    {speech.listening ? (
                      <>
                        <Square className="size-3.5 fill-current" aria-hidden="true" />
                        <span>Stop recording</span>
                      </>
                    ) : (
                      <>
                        <Mic className="size-4" aria-hidden="true" />
                        <span>Start speaking</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={speech.displayTranscript.trim().length === 0}
                    onClick={() => {
                      speech.stop();
                      saveAnswer(
                        currentQ.id,
                        {
                          kind: "speaking",
                          transcript: speech.displayTranscript.trim(),
                          skipped: false,
                        },
                        true,
                      );
                    }}
                    className="dh-simple-btn dh-simple-btn-surface min-h-[44px] px-4 text-xs"
                  >
                    Save speaking answer
                  </button>
                </div>

                <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-4 py-3 text-sm text-[#f4f1f0]">
                  {speech.displayTranscript ? (
                    speech.displayTranscript
                  ) : (
                    <span className="text-[#5d5658]">Your spoken words will appear here...</span>
                  )}
                </div>

                {speech.errorMessage && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#ffb454]">
                    <span>{speech.errorMessage}</span>
                    <button
                      type="button"
                      onClick={() =>
                        saveAnswer(
                          currentQ.id,
                          { kind: "speaking", transcript: "", skipped: true },
                          true,
                        )
                      }
                      className="underline"
                    >
                      Skip speaking (not counted wrong)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex h-6 items-center" aria-live="polite">
          {isAnswered && (
            <span
              data-testid="exam-answer-saved"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2fd37a]"
            >
              <Check className="size-3.5" aria-hidden="true" />
              <span>Answer saved</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
