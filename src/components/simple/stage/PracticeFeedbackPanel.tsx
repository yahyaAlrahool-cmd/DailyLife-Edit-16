import { Link, useRouter } from "@tanstack/react-router";
import { BookOpen, CheckCircle2, XCircle } from "lucide-react";
import { MISSING_EXPLANATION_TEXT } from "@/lib/simple/practice-feedback";
import { ArabicText } from "@/components/simple/stage/ArabicText";

export type PracticeReviewLink =
  | {
      to: "/grammar/rule/$id" | "/grammar" | "/words" | "/words/my/$wordId";
      params?: Record<string, string>;
      label?: string;
    }
  | {
      href: string;
      label?: string;
    };

export interface PracticeFeedbackPanelProps {
  status: "idle" | "correct" | "wrong" | "skipped";
  userAnswer?: string | null;
  correctAnswer?: string | null;
  whyRight?: string | null;
  whyWrong?: string | null;
  /** Combined plain-English 1-2 sentence explanation (Part 3A explainer output). */
  why?: string | null;
  /** One-line tip or pattern reminder (Part 3A). */
  tip?: string | null;
  /** Short pattern tag label (Part 3A). */
  patternTag?: string | null;
  /** Verified or draft Arabic explanation line (never invented). */
  arWhy?: string | null;
  arWhySource?: "verified" | "draft";
  showArabic?: boolean;
  showDraftArabic?: boolean;
  reviewLink?: PracticeReviewLink | null;
  onReviewLinkClick?: (() => void) | undefined;
  nextLabel?: string;
  onNext?: (() => void) | null;
  idlePrompt?: string;
  variant?: "dark" | "path";
  showNextButton?: boolean;
  /** Show Your answer, Correct answer, Arabic, and Review link even when status is correct (e.g. Exam Correction Report). */
  showDetailsWhenCorrect?: boolean;
}

function buildFallbackHref(reviewLink: PracticeReviewLink): string {
  if ("href" in reviewLink) return reviewLink.href;
  if (reviewLink.to === "/grammar/rule/$id") {
    return `/grammar/rule/${reviewLink.params?.["id"] ?? "1"}`;
  }
  if (reviewLink.to === "/words/my/$wordId") {
    return `/words/my/${reviewLink.params?.["wordId"] ?? ""}`;
  }
  return reviewLink.to;
}

function SafeReviewRuleLink({
  reviewLink,
  label,
  onClick,
  className,
}: {
  reviewLink: PracticeReviewLink;
  label: string;
  onClick?: (() => void) | undefined;
  className: string;
}) {
  let hasRouter = false;
  try {
    const router = useRouter({ warn: false }) as unknown;
    hasRouter = Boolean(router);
  } catch {
    hasRouter = false;
  }

  if (!("href" in reviewLink) && hasRouter) {
    if (reviewLink.to === "/grammar/rule/$id") {
      return (
        <Link
          to="/grammar/rule/$id"
          params={{ id: reviewLink.params?.["id"] ?? "1" }}
          onClick={onClick}
          className={className}
        >
          <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </Link>
      );
    }
    if (reviewLink.to === "/words/my/$wordId") {
      return (
        <Link
          to="/words/my/$wordId"
          params={{ wordId: reviewLink.params?.["wordId"] ?? "" }}
          onClick={onClick}
          className={className}
        >
          <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </Link>
      );
    }
    return (
      <Link to={reviewLink.to} onClick={onClick} className={className}>
        <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </Link>
    );
  }

  return (
    <a href={buildFallbackHref(reviewLink)} onClick={onClick} className={className}>
      <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
}

/**
 * Fixed-height reserved instant-correction panel for practice modes and exam results.
 * Shows 4 short parts on wrong answers: Your answer (red), Correct answer (green),
 * Why (1-2 simple sentences + optional AR line), and Tip / Pattern + Review the rule.
 */
export function PracticeFeedbackPanel({
  status,
  userAnswer,
  correctAnswer,
  whyRight,
  whyWrong,
  why,
  tip,
  patternTag,
  arWhy,
  arWhySource = "draft",
  showArabic = true,
  showDraftArabic = true,
  reviewLink,
  onReviewLinkClick,
  nextLabel = "Next",
  onNext,
  idlePrompt = "Choose or build an answer to check immediately.",
  variant = "dark",
  showNextButton = true,
  showDetailsWhenCorrect = false,
}: PracticeFeedbackPanelProps) {
  const isPath = variant === "path";
  const rightExplanation = whyRight?.trim() ? whyRight.trim() : MISSING_EXPLANATION_TEXT;
  const wrongExplanation = whyWrong?.trim() ? whyWrong.trim() : MISSING_EXPLANATION_TEXT;
  const unifiedWhy = why?.trim() ? why.trim() : null;
  const tipText = tip?.trim() ? tip.trim() : null;
  const visibleAr =
    showArabic && Boolean(arWhy?.trim()) && (arWhySource !== "draft" || showDraftArabic)
      ? arWhy!.trim()
      : null;

  const containerStyle = isPath
    ? status === "correct"
      ? "border-emerald-500/50 bg-emerald-500/10"
      : status === "wrong"
        ? "border-red-500/50 bg-red-500/10"
        : status === "skipped"
          ? "border-amber-500/40 bg-amber-500/10"
          : "border-border bg-surface/60"
    : status === "correct"
      ? "border-[#2fd37a]/55 bg-[#2fd37a]/10"
      : status === "wrong"
        ? "border-[#ff5d5d]/55 bg-[#ff5d5d]/10"
        : status === "skipped"
          ? "border-[#ffb454]/45 bg-[#ffb454]/10"
          : "border-[#2b2728] bg-[#141112]";

  const mutedClass = isPath ? "text-muted-foreground" : "text-[#a8a2a3]";
  const primaryTextClass = isPath ? "text-foreground" : "text-[#f4f1f0]";
  const greenClass = isPath ? "text-emerald-600 dark:text-emerald-400" : "text-[#2fd37a]";
  const redClass = isPath ? "text-red-600 dark:text-red-400" : "text-[#ff5d5d]";
  const tipClass = isPath ? "text-amber-600 dark:text-amber-400" : "text-[#ffb454]";
  const nextBtnClass = isPath
    ? "btn btn-primary min-h-9 shrink-0 px-4 text-xs"
    : "dh-simple-btn dh-simple-btn-primary min-h-[40px] shrink-0 px-4 text-xs";
  const linkClass = isPath
    ? "inline-flex items-center gap-1.5 text-xs font-semibold text-brand-text underline-offset-4 hover:underline"
    : "inline-flex items-center gap-1.5 text-xs font-bold text-[#2fd37a] underline-offset-4 hover:underline";

  return (
    <div
      data-testid="practice-feedback-panel"
      data-feedback-status={status}
      aria-live="polite"
      className={`flex h-[204px] w-full shrink-0 flex-col justify-between overflow-hidden rounded-[16px] border p-3.5 sm:h-[192px] sm:p-4 ${containerStyle}`}
    >
      {status === "idle" && (
        <div className="flex h-full items-center">
          <p className={`text-sm font-medium ${mutedClass}`}>{idlePrompt}</p>
        </div>
      )}

      {status === "skipped" && (
        <>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs sm:text-sm">
              <span className={`font-bold ${tipClass}`}>
                Your answer: {userAnswer ?? "Skipped (microphone unavailable)"}
              </span>
              {correctAnswer && (
                <span className={`font-bold ${greenClass}`}>Target: {correctAnswer}</span>
              )}
            </div>
            <p className={`line-clamp-2 text-xs leading-snug ${primaryTextClass}`}>
              {unifiedWhy ?? "Microphone unavailable — Speaking skipped (not counted wrong)."}
            </p>
            {visibleAr && (
              <ArabicText
                text={visibleAr}
                source={arWhySource}
                fontSizePx={13}
                muted
                className="leading-snug"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {reviewLink ? (
              <SafeReviewRuleLink
                reviewLink={reviewLink}
                label={reviewLink.label ?? "Review the rule"}
                onClick={onReviewLinkClick}
                className={linkClass}
              />
            ) : (
              <span />
            )}
          </div>
        </>
      )}

      {status === "correct" && (
        <>
          <div className="min-w-0 space-y-1.5">
            {showDetailsWhenCorrect ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs sm:text-sm">
                  <span className={`inline-flex items-center gap-1 font-bold ${greenClass}`}>
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                    <span>Your answer: {userAnswer ?? "—"}</span>
                  </span>
                  <span className={`font-bold ${greenClass}`}>
                    Correct answer: {correctAnswer ?? "—"}
                  </span>
                </div>
                <p className={`line-clamp-2 text-xs leading-snug ${primaryTextClass}`}>
                  <span className={`font-semibold ${greenClass}`}>Why: </span>
                  <span>{rightExplanation}</span>
                </p>
                {visibleAr && (
                  <ArabicText
                    text={visibleAr}
                    source={arWhySource}
                    fontSizePx={13}
                    muted
                    className="leading-snug"
                  />
                )}
              </>
            ) : (
              <>
                <div className={`flex items-center gap-2 text-sm font-extrabold ${greenClass}`}>
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  <span>Correct</span>
                </div>
                <p
                  className={`line-clamp-2 text-xs leading-relaxed sm:text-sm ${primaryTextClass}`}
                >
                  {rightExplanation}
                </p>
              </>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            {showDetailsWhenCorrect && reviewLink ? (
              <SafeReviewRuleLink
                reviewLink={reviewLink}
                label={reviewLink.label ?? "Review the rule"}
                onClick={onReviewLinkClick}
                className={linkClass}
              />
            ) : (
              <span />
            )}
            {showNextButton && onNext && (
              <button type="button" onClick={onNext} className={nextBtnClass}>
                {nextLabel}
              </button>
            )}
          </div>
        </>
      )}

      {status === "wrong" && (
        <>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs sm:text-sm">
              <span className={`inline-flex items-center gap-1 font-bold ${redClass}`}>
                <XCircle className="size-4 shrink-0" aria-hidden="true" />
                <span>Your answer: {userAnswer ?? "—"}</span>
              </span>
              <span className={`font-bold ${greenClass}`}>
                Correct answer: {correctAnswer ?? "—"}
              </span>
            </div>

            {unifiedWhy ? (
              <p className={`line-clamp-2 text-xs leading-snug ${primaryTextClass}`}>
                <span className={`font-semibold ${redClass}`}>Why: </span>
                <span>{unifiedWhy}</span>
              </p>
            ) : (
              <>
                <p className={`truncate text-xs leading-snug ${primaryTextClass}`}>
                  <span className={`font-semibold ${redClass}`}>Why mine is wrong: </span>
                  <span>{wrongExplanation}</span>
                </p>
                <p className={`truncate text-xs leading-snug ${primaryTextClass}`}>
                  <span className={`font-semibold ${greenClass}`}>Why correct is right: </span>
                  <span>{rightExplanation}</span>
                </p>
              </>
            )}

            {visibleAr && (
              <ArabicText
                text={visibleAr}
                source={arWhySource}
                fontSizePx={13}
                muted
                className="leading-snug"
              />
            )}

            {tipText && (
              <p className={`truncate text-[11px] leading-snug ${mutedClass}`}>
                <span className={`font-semibold ${tipClass}`}>Tip: </span>
                <span>{tipText}</span>
                {patternTag && <span className="ml-1.5 opacity-70">({patternTag})</span>}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {reviewLink ? (
              <SafeReviewRuleLink
                reviewLink={reviewLink}
                label={reviewLink.label ?? "Review the rule"}
                onClick={onReviewLinkClick}
                className={linkClass}
              />
            ) : (
              <span />
            )}
            {showNextButton && onNext && (
              <button type="button" onClick={onNext} className={nextBtnClass}>
                {nextLabel}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
