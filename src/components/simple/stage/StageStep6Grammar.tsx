import { useEffect, useMemo, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import type { GrammarProgressState, GrammarRule } from "@/lib/simple/schemas";
import {
  buildGrammarExercises,
  type GrammarExerciseItem,
  type GrammarExerciseType,
} from "@/lib/simple/grammar-exercises";
import { findGrammarRule, getGrammarStageNode, sampleMixRuleIds } from "@/lib/simple/grammar-path";
import { resolveDisplayArabic } from "@/lib/simple/arabic";
import { createPathFsrsCard, reviewPathFsrsCard } from "@/lib/path/fsrs";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { useSimpleStoreActions } from "@/lib/simple/store/useSimpleStore";
import type { RecordMistakeInput } from "@/lib/simple/store/types";
import {
  resolvePracticeFeedback,
  type PracticeFeedbackResolution,
} from "@/lib/simple/practice-feedback";
import { explainWrongAnswer } from "@/lib/simple/explain/registry";
import {
  useHasSessionFooter,
  useRegisterSessionFooter,
} from "@/components/simple/SessionWorkspaceContext";
import { StageColumns } from "@/components/simple/stage/StageColumns";
import { HelperDock } from "@/components/simple/stage/HelperDock";
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { TapTranslate } from "@/components/simple/stage/TapTranslate";
import { DraggableWordBuilder } from "@/components/simple/stage/DraggableWordBuilder";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";

interface StageStep6GrammarProps {
  grammarStageId: number;
  grammarRules: readonly GrammarRule[];
  grammarState: GrammarProgressState;
  showArabic?: boolean;
  showDraftArabic?: boolean;
  overrideKind?: "intro" | "review" | "mix";
  allowedTypes?: readonly GrammarExerciseType[];
  exerciseCount?: number;
  stageIdOverride?: string;
  stepNumber?: number;
  sourcePrefix?: string;
  exercisesOverride?: readonly GrammarExerciseItem[];
  initialShowingIntro?: boolean;
  initialItemIndex?: number;
  onSaveGrammarProgress: (next: Partial<GrammarProgressState>) => Promise<unknown>;
  onRecordMistake?: (input: RecordMistakeInput) => Promise<unknown>;
  onRecordCounts: (correct: number, total: number) => void;
  onProgressReport?: (showingIntro: boolean, itemIdx: number, totalItems: number) => void;
  onBackStep?: () => void;
  onCompleteStep: () => void;
}

interface GrammarAttemptRecord {
  isCorrect: boolean;
  userAnswer: string;
  feedback: PracticeFeedbackResolution;
}

export function StageStep6Grammar({
  grammarStageId,
  grammarRules,
  grammarState,
  showArabic = true,
  showDraftArabic = true,
  overrideKind,
  allowedTypes,
  exerciseCount,
  stageIdOverride,
  stepNumber = 6,
  sourcePrefix,
  exercisesOverride,
  initialShowingIntro,
  initialItemIndex = 0,
  onSaveGrammarProgress,
  onRecordMistake,
  onRecordCounts,
  onProgressReport,
  onBackStep,
  onCompleteStep,
}: StageStep6GrammarProps) {
  const node = getGrammarStageNode(grammarStageId);
  const kind = overrideKind ?? node.kind;
  const primaryRule = findGrammarRule(grammarRules, node.primaryRuleId);
  const hasSessionFooter = useHasSessionFooter();
  const { recordMistake: storeRecordMistake } = useSimpleStoreActions();
  const saveMistake = onRecordMistake ?? storeRecordMistake;

  const selectedMixRules = useMemo(() => {
    if (kind !== "mix") return [primaryRule];
    const sampledIds = sampleMixRuleIds({
      allowedRuleIds: node.includedRuleIds,
      count: 3,
      grammarState,
      seed: grammarStageId * 17 + 5,
    });
    return sampledIds.map((id) => findGrammarRule(grammarRules, id));
  }, [kind, primaryRule, node.includedRuleIds, grammarState, grammarStageId, grammarRules]);

  const exercises = useMemo(
    () =>
      exercisesOverride && exercisesOverride.length > 0
        ? [...exercisesOverride]
        : buildGrammarExercises({
            rules: selectedMixRules,
            ...(allowedTypes ? { allowedTypes } : {}),
            count: exerciseCount ?? (kind === "mix" ? 8 : 5),
          }),
    [exercisesOverride, selectedMixRules, allowedTypes, exerciseCount, kind],
  );

  const [showingIntroCard, setShowingIntroCard] = useState(
    initialShowingIntro !== undefined ? initialShowingIntro : kind === "intro",
  );
  const [itemIdx, setItemIdx] = useState(() =>
    Math.max(0, Math.min(Math.max(0, exercises.length - 1), initialItemIndex)),
  );
  const [attemptsByIndex, setAttemptsByIndex] = useState<Record<number, GrammarAttemptRecord>>({});
  const [showRuleDock, setShowRuleDock] = useState(true);
  const itemStartedAtRef = useRef<number>(Date.now());
  const onProgressReportRef = useRef(onProgressReport);
  onProgressReportRef.current = onProgressReport;

  const currentItem: GrammarExerciseItem | undefined = exercises[itemIdx];
  const currentAttempt = attemptsByIndex[itemIdx];
  const checked = Boolean(currentAttempt);
  const selectedChoice = currentAttempt?.userAnswer ?? null;

  useEffect(() => {
    itemStartedAtRef.current = Date.now();
  }, [itemIdx, showingIntroCard]);

  useEffect(() => {
    onProgressReportRef.current?.(showingIntroCard, itemIdx + 1, exercises.length);
  }, [showingIntroCard, itemIdx, exercises.length]);

  useEffect(() => {
    return () => {
      flushActivityQueueSync();
    };
  }, []);

  const handleCheckAnswer = async (isCorrectAnswer: boolean, userAnswerRaw: string) => {
    if (!currentItem || attemptsByIndex[itemIdx]) return;

    const userAnswer = userAnswerRaw.trim() || "(empty)";
    const activeRule = findGrammarRule(grammarRules, currentItem.ruleId);
    const timeMs = Math.max(200, Date.now() - itemStartedAtRef.current);

    logActivity({
      type: "item_answered",
      area: "grammar",
      stageId: stageIdOverride ?? `grammar-${node.stageId}`,
      step: stepNumber,
      correct: isCorrectAnswer,
      timeMs,
      itemType: currentItem.type,
      skill: "grammar",
      ruleId: currentItem.ruleId,
      ruleTitle: activeRule.titleEn,
      prompt: currentItem.prompt,
      ...(currentItem.sentence ? { sentence: currentItem.sentence } : {}),
    });

    const explainer = isCorrectAnswer
      ? null
      : explainWrongAnswer({
          ruleId: currentItem.ruleId,
          prompt: currentItem.prompt,
          userAnswer,
          correctAnswer: currentItem.correctAnswer,
          itemType: currentItem.type,
          context: {
            ruleTitle: activeRule.titleEn,
            formula: currentItem.formula ?? activeRule.formula,
            ...(currentItem.sentence ? { sentence: currentItem.sentence } : {}),
            options: currentItem.options,
            ...(currentItem.wrongReasons ? { distractorReasons: currentItem.wrongReasons } : {}),
          },
        });

    const moduleWhyRight = isCorrectAnswer
      ? currentItem.explanation ||
        (activeRule.formula ? `${activeRule.titleEn}: ${activeRule.formula}` : null)
      : null;

    const feedback = resolvePracticeFeedback({
      source: "grammar",
      itemId: currentItem.id,
      prompt: currentItem.prompt,
      isCorrect: isCorrectAnswer,
      userAnswer,
      correctAnswer: currentItem.correctAnswer,
      moduleWhyRight,
      moduleWhyWrong: currentItem.wrongReasons?.[userAnswer] ?? currentItem.whyWrong ?? null,
      explainer,
      isFirstAttempt: true,
    });

    const nextAttempts: Record<number, GrammarAttemptRecord> = {
      ...attemptsByIndex,
      [itemIdx]: {
        isCorrect: isCorrectAnswer,
        userAnswer,
        feedback,
      },
    };
    setAttemptsByIndex(nextAttempts);

    const totalCorrect = Object.values(nextAttempts).filter((a) => a.isCorrect).length;
    const totalAnswered = Object.keys(nextAttempts).length;
    onRecordCounts(totalCorrect, totalAnswered);

    if (!isCorrectAnswer) {
      const mistakeKind =
        currentItem.type === "word_order"
          ? "order"
          : currentItem.type === "scramble"
            ? "scramble"
            : "grammar";
      const sourceText = sourcePrefix
        ? `${sourcePrefix} · ${
            currentItem.type === "word_order"
              ? "Word order"
              : currentItem.type === "scramble"
                ? "Scramble"
                : "Grammar"
          }`
        : `Grammar · Rule ${currentItem.ruleId} (${currentItem.ruleTitle})`;

      void saveMistake({
        kind: mistakeKind,
        prompt: currentItem.prompt,
        userAnswer,
        correctAnswer: currentItem.correctAnswer,
        whyWrong: feedback.hasModuleWhyWrong ? (feedback.why ?? feedback.whyWrong) : null,
        whyRight: feedback.tip ?? (feedback.hasModuleWhyRight ? feedback.whyRight : null),
        why: feedback.why ?? (feedback.hasModuleWhyWrong ? feedback.whyWrong : null),
        tip: feedback.tip ?? null,
        patternTag: feedback.patternTag ?? null,
        arWhy: feedback.arWhy ?? null,
        ruleId: currentItem.ruleId,
        wordId: null,
        word: null,
        stageId: stageIdOverride ?? `grammar-${node.stageId}`,
        sourceLabel: sourceText,
        itemSnapshot: {
          exerciseType: currentItem.type,
          prompt: currentItem.prompt,
          options: currentItem.options,
          correctAnswer: currentItem.correctAnswer,
          ...(currentItem.orderedTokens ? { orderedTokens: currentItem.orderedTokens } : {}),
          ...(currentItem.scrambledLetters
            ? { scrambledLetters: currentItem.scrambledLetters }
            : {}),
          ...(currentItem.sentence ? { sentence: currentItem.sentence } : {}),
          ...(currentItem.hint ? { hint: currentItem.hint } : {}),
          ...(currentItem.formula ? { formula: currentItem.formula } : {}),
          ...(currentItem.wrongReasons ? { wrongReasons: currentItem.wrongReasons } : {}),
        },
      });
    }

    const key = String(currentItem.ruleId);
    const prevAttempts = grammarState.ruleAttempts[key] ?? 0;
    const prevAcc = grammarState.ruleAccuracy[key] ?? 100;
    const itemScore = feedback.score;
    const nextAcc = Math.round((prevAcc * prevAttempts + itemScore) / (prevAttempts + 1));

    const existingCard =
      grammarState.ruleFsrsCards[key] ??
      createPathFsrsCard({
        id: `grammar-rule-${key}`,
        itemType: "block",
        itemId: key,
        label: currentItem.ruleTitle,
      });
    const nextCard = reviewPathFsrsCard(existingCard, isCorrectAnswer ? "Good" : "Again");

    await onSaveGrammarProgress({
      ruleAccuracy: { ...grammarState.ruleAccuracy, [key]: nextAcc },
      ruleAttempts: { ...grammarState.ruleAttempts, [key]: prevAttempts + 1 },
      ruleFsrsCards: { ...grammarState.ruleFsrsCards, [key]: nextCard },
    });
  };

  const goNextItem = async () => {
    if (!attemptsByIndex[itemIdx]) return;

    if (itemIdx < exercises.length - 1) {
      setItemIdx((i) => i + 1);
    } else {
      const completedIds = grammarState.completedGrammarStageIds.includes(node.stageId)
        ? grammarState.completedGrammarStageIds
        : [...grammarState.completedGrammarStageIds, node.stageId];
      await onSaveGrammarProgress({
        completedGrammarStageIds: completedIds,
      });
      onCompleteStep();
    }
  };

  useRegisterSessionFooter(
    showingIntroCard
      ? {
          backLabel: "Back",
          onBack: onBackStep ?? null,
          backDisabled: !onBackStep,
          primaryLabel: `Start ${exercises.length} practice items`,
          onPrimary: () => setShowingIntroCard(false),
          centerStat: `Rule ${primaryRule.id}`,
        }
      : {
          backLabel: "Back",
          onBack: () => {
            if (itemIdx > 0) {
              setItemIdx((i) => i - 1);
            } else if (kind === "intro") {
              setShowingIntroCard(true);
            } else {
              onBackStep?.();
            }
          },
          backDisabled: itemIdx === 0 && kind !== "intro" && !onBackStep,
          primaryLabel: itemIdx < exercises.length - 1 ? "Next" : "Next: Free writing",
          primaryDisabled: !checked,
          onPrimary: () => {
            if (checked) {
              void goNextItem();
            }
          },
          pageIndex: itemIdx,
          totalPages: exercises.length,
          centerStat: `${itemIdx + 1} of ${exercises.length}`,
        },
    [showingIntroCard, exercises.length, primaryRule.id, itemIdx, kind, checked, onBackStep],
  );

  /* ---------------- INTRO RULE EXPLANATION CARD ---------------- */
  if (showingIntroCard) {
    const titleAr = resolveDisplayArabic(showArabic, primaryRule.titleEn, primaryRule.titleAr, {
      showDraftArabic,
      kind: "any",
    });

    const introMain = (
      <div className="dh-fade-up flex h-full min-h-0 flex-col justify-center gap-4 pb-[6vh]">
        <p className="text-xs font-semibold text-[#2fd37a]">
          Rule {primaryRule.id} of 17 · Grammar Stage {node.stageId}
        </p>

        <h2 className="text-[clamp(28px,3.6vw,52px)] font-extrabold leading-[1.15] text-[#f4f1f0]">
          {primaryRule.titleEn}
        </h2>

        {titleAr && (
          <ArabicText text={titleAr.text} source={titleAr.source} fontSizePx={20} muted />
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {primaryRule.formula.split("·").map((chunk, i) => (
            <span
              key={i}
              className={`rounded-[12px] px-4 py-2 text-sm font-bold ${
                i === 0
                  ? "bg-[#2fd37a] text-[#072213]"
                  : "border border-[#2b2728] bg-[#1b1819] text-[#f4f1f0]"
              }`}
            >
              {chunk.trim()}
            </span>
          ))}
        </div>

        <p className="max-w-[65ch] text-[clamp(16px,1.4vw,22px)] leading-relaxed text-[#a8a2a3]">
          {primaryRule.usage}
        </p>

        {!hasSessionFooter && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowingIntroCard(false)}
              className="dh-simple-btn dh-simple-btn-primary"
            >
              Start {exercises.length} practice items
            </button>
          </div>
        )}
      </div>
    );

    const introSide = (
      <div className="dh-simple-card flex flex-col gap-3 p-5 sm:p-6">
        <p className="text-xs font-semibold text-[#a8a2a3]">Examples</p>
        <div className="flex flex-col gap-2.5">
          {primaryRule.examples.map((ex, i) => (
            <div key={i} className="rounded-[14px] border border-[#2b2728] bg-[#0f0d0e] px-4 py-3">
              <TapTranslate
                englishText={ex.en}
                verifiedArabic={ex.ar}
                showArabic={showArabic}
                showDraftArabic={showDraftArabic}
                kind="sentence"
                englishClassName="text-[clamp(16px,1.4vw,22px)] font-bold text-[#f4f1f0]"
              />
            </div>
          ))}
        </div>
      </div>
    );

    return <StageColumns layout="equal" main={introMain} side={introSide} />;
  }

  if (!currentItem) return null;

  const activeRule = findGrammarRule(grammarRules, currentItem.ruleId);

  const feedbackStatus = currentAttempt ? (currentAttempt.isCorrect ? "correct" : "wrong") : "idle";

  /* ---------------- PRACTICE EXERCISES ---------------- */
  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div
        className={`dh-fade-up flex h-full min-h-0 flex-col gap-3 overflow-hidden ${
          showRuleDock ? "lg:pr-[380px]" : ""
        }`}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {selectedMixRules.map((r) => (
              <span
                key={r.id}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  r.id === currentItem.ruleId
                    ? "bg-[#2fd37a] text-[#072213]"
                    : "border border-[#2b2728] bg-[#1b1819] text-[#f4f1f0]"
                }`}
              >
                Rule {r.id} · {r.titleEn}
              </span>
            ))}
          </div>

          {!showRuleDock && (
            <button
              type="button"
              onClick={() => setShowRuleDock(true)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
            >
              Rule reminder
            </button>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-center gap-3.5 pb-1">
          <p className="max-w-[65ch] text-[clamp(20px,2vw,34px)] font-bold leading-snug text-[#f4f1f0]">
            {currentItem.prompt}{" "}
            <span className="text-[#a8a2a3]">
              · {itemIdx + 1} of {exercises.length}
            </span>
          </p>

          {/* Fill Gap or Fix Error */}
          {(currentItem.type === "fill_gap" || currentItem.type === "fix_error") && (
            <div data-testid="grammar-options-list" className="flex flex-col items-start gap-2">
              {currentItem.options.map((opt) => {
                const isPicked = selectedChoice === opt;
                const isCorrect =
                  opt.toLowerCase().trim() === currentItem.correctAnswer.toLowerCase().trim();
                const showRight = checked && isCorrect;
                const showWrong = checked && isPicked && !isCorrect;

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={checked}
                    onClick={() => {
                      void handleCheckAnswer(isCorrect, opt);
                    }}
                    className={`dh-option-row flex w-fit min-w-[min(320px,100%)] max-w-[min(420px,100%)] items-center justify-between rounded-[14px] border text-left font-bold transition-colors ${
                      showRight
                        ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a]/15 text-[#2fd37a]"
                        : showWrong
                          ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                          : "border-[#2b2728] bg-[#1b1819] text-[#f4f1f0] hover:bg-[#231f21]"
                    }`}
                  >
                    <span>{opt}</span>
                    {showRight && <Check className="size-5 shrink-0" aria-hidden="true" />}
                    {showWrong && <X className="size-5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Word Order Builder (Drag and drop + tap + keyboard) */}
          {currentItem.type === "word_order" && (
            <DraggableWordBuilder
              key={currentItem.id}
              tokens={currentItem.options}
              expectedTokens={
                currentItem.orderedTokens ??
                currentItem.correctAnswer.trim().split(/\s+/).filter(Boolean)
              }
              mode="words"
              checked={checked}
              onCheckResult={(res) => {
                void handleCheckAnswer(res.isCorrect, res.userText);
              }}
            />
          )}

          {/* Scramble (Drag and drop + tap + keyboard letter tiles) */}
          {currentItem.type === "scramble" && (
            <DraggableWordBuilder
              key={currentItem.id}
              tokens={currentItem.scrambledLetters ?? currentItem.correctAnswer.split("")}
              expectedTokens={currentItem.correctAnswer.split("")}
              mode="letters"
              checked={checked}
              onCheckResult={(res) => {
                void handleCheckAnswer(res.isCorrect, res.userText);
              }}
            />
          )}

          <div className="w-full max-w-[640px]">
            <PracticeFeedbackPanel
              status={feedbackStatus}
              userAnswer={currentAttempt?.userAnswer ?? null}
              correctAnswer={currentItem.correctAnswer}
              whyRight={currentAttempt?.feedback.whyRight ?? null}
              whyWrong={currentAttempt?.feedback.whyWrong ?? null}
              why={currentAttempt?.feedback.why ?? null}
              tip={currentAttempt?.feedback.tip ?? null}
              patternTag={currentAttempt?.feedback.patternTag ?? null}
              arWhy={currentAttempt?.feedback.arWhy ?? null}
              {...(currentAttempt?.feedback.arWhySource
                ? { arWhySource: currentAttempt.feedback.arWhySource }
                : {})}
              showArabic={showArabic}
              showDraftArabic={showDraftArabic}
              reviewLink={{
                to: "/grammar/rule/$id",
                params: { id: String(currentItem.ruleId) },
                label: "Review the rule",
              }}
              nextLabel={itemIdx < exercises.length - 1 ? "Next" : "Finish practice"}
              onNext={checked ? () => void goNextItem() : null}
              showNextButton={checked}
              idlePrompt="Pick or build your answer to see instant feedback."
            />
          </div>
        </div>
      </div>

      <HelperDock
        title="Rule reminder"
        stepKey="step-6"
        open={showRuleDock}
        onOpenChange={setShowRuleDock}
      >
        <div className="flex flex-col gap-3">
          <div className="space-y-2">
            <p className="text-base font-extrabold text-[#f4f1f0]">{activeRule.titleEn}</p>
            <p className="text-sm font-bold text-[#2fd37a]">{activeRule.formula}</p>
            <p className="text-xs leading-relaxed text-[#a8a2a3]">{activeRule.usage}</p>
          </div>

          {kind === "intro" && (
            <button
              type="button"
              onClick={() => setShowingIntroCard(true)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] w-full text-xs"
            >
              Review rule explanation
            </button>
          )}
        </div>
      </HelperDock>
    </div>
  );
}
