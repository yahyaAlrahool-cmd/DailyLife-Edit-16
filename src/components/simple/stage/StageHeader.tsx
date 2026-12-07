import type { ReactNode } from "react";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";

interface StageHeaderProps {
  progressFraction: number;
  stepBadge: string;
  stepTitle: string;
  uiLang?: UiLang;
  leadingRightControl?: ReactNode;
  langToggle?: {
    lang: UiLang;
    onChange: (nextLang: UiLang) => void;
  };
  headerLtr?: boolean;
  hideControlIcons?: boolean;
  showArabicToggle?: boolean;
  showArabic?: boolean;
  onToggleArabic?: () => void;
  paused?: boolean;
  pauseReason?: "manual" | "idle" | "hidden" | null;
  onTogglePause?: () => void;
  onResume?: () => void;
  onRestart?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onExit?: () => void;
  exitLabel?: string;
}

export function StageHeader({
  progressFraction,
  stepBadge,
  stepTitle,
  uiLang = "en",
  leadingRightControl,
  langToggle,
  headerLtr = false,
  hideControlIcons = false,
  showArabicToggle = false,
  showArabic = true,
  onToggleArabic,
  paused = false,
  onTogglePause,
  onRestart,
  isFullscreen = false,
  onToggleFullscreen,
  onExit,
  exitLabel,
}: StageHeaderProps) {
  const pauseLabel = headerLtr
    ? paused
      ? "Resume"
      : "Pause"
    : paused
      ? pickUi(UI_STRINGS.session.resume, uiLang)
      : pickUi(UI_STRINGS.session.pause, uiLang);
  const restartLabel = pickUi(UI_STRINGS.session.restart, uiLang);
  const resolvedExitLabel =
    exitLabel ?? (headerLtr ? "Exit" : pickUi(UI_STRINGS.session.exit, uiLang));
  const fullscreenLabel = isFullscreen
    ? pickUi(UI_STRINGS.session.fullscreenExit, uiLang)
    : pickUi(UI_STRINGS.session.fullscreenEnter, uiLang);

  return (
    <div
      dir={headerLtr ? "ltr" : undefined}
      className="relative z-30 w-full shrink-0 border-b border-[#2b2728]/70 bg-[#0f0d0e]"
    >
      <div className="h-1 w-full overflow-hidden bg-[#1b1819]">
        <div
          className="dh-progress-fill h-full w-full bg-[#2fd37a]"
          style={{ transform: `scaleX(${Math.min(1, Math.max(0.04, progressFraction))})` }}
        />
      </div>

      <header className="dh-stage-container flex items-center justify-between gap-2 py-2.5 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span
            dir={headerLtr ? "ltr" : uiLang === "ar" ? "rtl" : "ltr"}
            className="inline-flex min-h-[34px] shrink-0 items-center rounded-full bg-[#2fd37a] px-3 text-xs font-extrabold text-[#072213] sm:px-3.5"
          >
            {stepBadge}
          </span>
          <span
            dir={uiLang === "ar" ? "rtl" : "ltr"}
            className={`truncate text-sm font-semibold text-[#a8a2a3] ${
              uiLang === "ar" ? "dh-ar" : ""
            }`}
          >
            {stepTitle}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {leadingRightControl}
          {langToggle && (
            <div
              role="group"
              aria-label="Language"
              data-testid="grammar-lang-toggle"
              className="inline-flex min-h-[40px] items-center gap-1 rounded-[14px] border border-[#2b2728] bg-[#151315] p-1"
            >
              {(["ar", "en"] as const).map((code) => {
                const active = langToggle.lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    data-testid={`grammar-lang-${code}`}
                    onClick={() => langToggle.onChange(code)}
                    className={`min-h-[30px] rounded-[10px] px-3 text-xs font-bold uppercase tracking-wide transition-colors ${
                      active
                        ? "bg-[#0f2a1c] text-[#34d880]"
                        : "bg-transparent text-[#a8a2a3] hover:text-[#f4f1f0]"
                    }`}
                  >
                    {code.toUpperCase()}
                  </button>
                );
              })}
            </div>
          )}
          {showArabicToggle && onToggleArabic && (
            <button
              type="button"
              onClick={onToggleArabic}
              aria-pressed={showArabic}
              aria-label={showArabic ? "Hide Arabic translation" : "Show Arabic translation"}
              title={showArabic ? "Hide Arabic" : "Show Arabic"}
              className={`dh-simple-btn min-h-[40px] px-3 text-xs font-extrabold ${
                showArabic
                  ? "border-[#2fd37a] bg-[#2fd37a]/15 text-[#2fd37a]"
                  : "dh-simple-btn-surface text-[#a8a2a3]"
              }`}
            >
              <span>AR</span>
            </button>
          )}

          {onTogglePause && (
            <button
              type="button"
              dir={headerLtr ? "ltr" : uiLang === "ar" ? "rtl" : "ltr"}
              onClick={onTogglePause}
              aria-label={pauseLabel}
              title={pauseLabel}
              aria-pressed={paused}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              {!hideControlIcons &&
                (paused ? (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                ) : (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                ))}
              <span className={hideControlIcons ? "inline" : "hidden sm:inline"}>{pauseLabel}</span>
            </button>
          )}

          {onRestart && (
            <button
              type="button"
              dir={uiLang === "ar" ? "rtl" : "ltr"}
              onClick={onRestart}
              aria-label={restartLabel}
              title={restartLabel}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span className="hidden sm:inline">{restartLabel}</span>
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={fullscreenLabel}
              title={fullscreenLabel}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-2.5 text-xs"
            >
              {isFullscreen ? (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                  <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                  <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                  <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                </svg>
              ) : (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 3h6v6" />
                  <path d="M9 21H3v-6" />
                  <path d="M21 3l-7 7" />
                  <path d="M3 21l7-7" />
                </svg>
              )}
            </button>
          )}

          {onExit && (
            <button
              type="button"
              dir={headerLtr ? "ltr" : uiLang === "ar" ? "rtl" : "ltr"}
              onClick={onExit}
              aria-label={resolvedExitLabel}
              title={resolvedExitLabel}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              {!hideControlIcons && (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              )}
              <span className={hideControlIcons ? "inline" : "hidden sm:inline"}>
                {resolvedExitLabel}
              </span>
            </button>
          )}
        </div>
      </header>
    </div>
  );
}
