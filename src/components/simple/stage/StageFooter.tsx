import {
  useSessionFooterSnapshot,
  type SessionFooterState,
  type SessionFooterStore,
} from "@/components/simple/SessionWorkspaceContext";
import {
  formatMmSs,
  useSessionTimerTime,
  type SessionTimerController,
} from "@/lib/simple/session-timer";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";

interface StageFooterProps {
  footerState?: SessionFooterState;
  footerStore?: SessionFooterStore;
  remainingSec?: number | null;
  timerController?: SessionTimerController;
  fallbackStat?: string;
  uiLang?: UiLang;
  footerLtr?: boolean;
  hideButtonChevrons?: boolean;
  onFallbackBack?: () => void;
  fallbackBackDisabled?: boolean;
  onFallbackPrimary?: () => void;
}

function StageTimerPill({
  controller,
  uiLang,
  hideDot = false,
}: {
  controller: SessionTimerController;
  uiLang: UiLang;
  hideDot?: boolean;
}) {
  const { remainingSec } = useSessionTimerTime(controller);
  return (
    <>
      <span>
        {formatMmSs(remainingSec)} {pickUi(UI_STRINGS.session.left, uiLang)}
      </span>
      {!hideDot && <span className="text-[#5d5658]">·</span>}
    </>
  );
}

export function StageFooter({
  footerState: propFooterState,
  footerStore,
  remainingSec = null,
  timerController,
  fallbackStat = "",
  uiLang = "en",
  footerLtr = false,
  hideButtonChevrons = false,
  onFallbackBack,
  fallbackBackDisabled = false,
  onFallbackPrimary,
}: StageFooterProps) {
  const storeFooterState = useSessionFooterSnapshot(footerStore);
  const footerState = footerStore ? storeFooterState : (propFooterState ?? {});

  const resolvedBackLabel = footerState.backLabel ?? pickUi(UI_STRINGS.session.back, uiLang);
  const resolvedPrimaryLabel = footerState.primaryLabel ?? pickUi(UI_STRINGS.session.next, uiLang);
  const backDisabled =
    Boolean(footerState.backDisabled) || (!footerState.onBack && fallbackBackDisabled);

  return (
    <footer
      dir={footerLtr ? "ltr" : undefined}
      className="relative z-10 shrink-0 border-t border-[#2b2728] bg-[#0f0d0e] pb-[max(12px,env(safe-area-inset-bottom))] pt-2.5"
    >
      <div className="dh-stage-container flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap sm:gap-3">
        <button
          type="button"
          disabled={backDisabled}
          onClick={() => {
            if (footerState.onBack) {
              footerState.onBack();
            } else {
              onFallbackBack?.();
            }
          }}
          className="dh-simple-btn dh-simple-btn-surface order-1 min-h-[48px] shrink-0 px-4 sm:px-5"
          aria-label={resolvedBackLabel}
        >
          {!hideButtonChevrons && (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          )}
          <span>{resolvedBackLabel}</span>
        </button>

        <div className="order-3 flex min-w-0 basis-full items-center justify-center gap-3 sm:order-2 sm:basis-auto">
          {footerState.totalPages && footerState.totalPages > 1 && (
            <div
              className="hidden items-center justify-center gap-1.5 sm:flex"
              aria-label={`Item ${(footerState.pageIndex ?? 0) + 1} of ${footerState.totalPages}`}
            >
              {Array.from({ length: Math.min(footerState.totalPages, 10) }, (_, idx) => {
                const totalP = footerState.totalPages!;
                const mappedIdx = totalP <= 10 ? idx : Math.round((idx / 9) * (totalP - 1));
                const active =
                  totalP <= 10
                    ? idx === (footerState.pageIndex ?? 0)
                    : Math.abs(mappedIdx - (footerState.pageIndex ?? 0)) <= 0;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => footerState.onJumpPage?.(mappedIdx)}
                    aria-label={`Go to item ${mappedIdx + 1}`}
                    className={`h-2 w-4 origin-center rounded-full transition-[transform,opacity] ${
                      active
                        ? "scale-x-100 bg-[#2fd37a] opacity-100"
                        : "scale-x-[0.4] bg-[#5d5658] opacity-75"
                    }`}
                  />
                );
              })}
            </div>
          )}

          {(Boolean(timerController) || remainingSec !== null || !footerState.hideCenterStat) && (
            <div
              dir={footerLtr ? "ltr" : uiLang === "ar" ? "rtl" : "ltr"}
              className="dh-simple-tabular inline-flex shrink-0 items-center gap-2 rounded-full border border-[#2b2728] bg-[#1b1819] px-3.5 py-2 text-xs font-semibold text-[#f4f1f0]"
            >
              {timerController ? (
                <StageTimerPill
                  controller={timerController}
                  uiLang={footerLtr ? "en" : uiLang}
                  hideDot={Boolean(footerState.hideCenterStat)}
                />
              ) : (
                remainingSec !== null && (
                  <>
                    <span>
                      {formatMmSs(remainingSec)}{" "}
                      {pickUi(UI_STRINGS.session.left, footerLtr ? "en" : uiLang)}
                    </span>
                    {!footerState.hideCenterStat && <span className="text-[#5d5658]">·</span>}
                  </>
                )
              )}
              {!footerState.hideCenterStat && (
                <span className="text-[#2fd37a]">
                  {footerState.centerStatNode ?? footerState.centerStat ?? fallbackStat}
                </span>
              )}
            </div>
          )}

          {!footerState.hideArrowHint && (
            <span className="dh-arrow-hint shrink-0 text-xs font-medium text-[#5d5658]">
              {pickUi(UI_STRINGS.session.arrowHint, uiLang)}
            </span>
          )}
        </div>

        {!footerState.hidePrimary && (
          <button
            type="button"
            disabled={Boolean(footerState.primaryDisabled)}
            onClick={() => {
              if (footerState.onPrimary) {
                footerState.onPrimary();
              } else {
                onFallbackPrimary?.();
              }
            }}
            dir={!footerLtr && uiLang === "ar" ? "rtl" : "ltr"}
            className="dh-simple-btn dh-simple-btn-primary order-2 min-h-[48px] shrink-0 px-5 sm:order-3 sm:px-6"
          >
            <span className={uiLang === "ar" ? "dh-ar" : ""}>{resolvedPrimaryLabel}</span>
            {!hideButtonChevrons && (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            )}
          </button>
        )}
      </div>
    </footer>
  );
}
