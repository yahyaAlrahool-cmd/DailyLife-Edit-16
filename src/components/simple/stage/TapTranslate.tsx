import { useEffect, useState } from "react";
import { resolveDisplayArabic, type ArabicLookupOptions } from "@/lib/simple/arabic";

interface TapTranslateProps {
  englishText: string;
  verifiedArabic?: string | null;
  showArabic?: boolean;
  showDraftArabic?: boolean;
  allowDraft?: boolean;
  kind?: ArabicLookupOptions["kind"];
  className?: string;
  englishClassName?: string;
  arabicClassName?: string;
}

export function TapTranslate({
  englishText,
  verifiedArabic = null,
  showArabic = true,
  showDraftArabic = true,
  allowDraft = true,
  kind = "any",
  className = "",
  englishClassName = "",
  arabicClassName = "",
}: TapTranslateProps) {
  const [revealed, setRevealed] = useState(false);

  const resolved = resolveDisplayArabic(showArabic, englishText, verifiedArabic, {
    allowDraft,
    showDraftArabic,
    kind,
  });

  useEffect(() => {
    setRevealed(false);
  }, [englishText, resolved?.text]);

  if (!resolved) {
    return (
      <div className={`min-w-0 ${className}`}>
        <span className={englishClassName}>{englishText}</span>
      </div>
    );
  }

  const toggle = () => setRevealed((prev) => !prev);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={revealed}
      aria-label={revealed ? `Show English: ${englishText}` : `Translate to Arabic: ${englishText}`}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
      className={`group grid min-w-0 cursor-pointer grid-cols-1 grid-rows-1 items-center rounded-[12px] text-left focus-visible:outline-2 focus-visible:outline-[#2fd37a] ${className}`}
    >
      {/* English layer */}
      <div
        aria-hidden={revealed ? "true" : undefined}
        className={`dh-tap-translate-layer col-start-1 row-start-1 flex min-w-0 items-center justify-between gap-3 transition-[opacity,transform] duration-[180ms] ease-out ${
          revealed
            ? "pointer-events-none -translate-y-1 opacity-0 select-none"
            : "translate-y-0 opacity-100"
        }`}
      >
        <span className={`min-w-0 ${englishClassName}`}>{englishText}</span>
        <span
          aria-hidden="true"
          className="dh-ar shrink-0 rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2 py-0.5 text-xs font-medium text-[#a8a2a3] group-hover:border-[#2fd37a]/60 group-hover:text-[#2fd37a]"
        >
          ع
        </span>
      </div>

      {/* Arabic layer */}
      <div
        aria-hidden={!revealed ? "true" : undefined}
        dir="rtl"
        className={`dh-tap-translate-layer col-start-1 row-start-1 flex min-w-0 items-center justify-between gap-2.5 transition-[opacity,transform] duration-[180ms] ease-out ${
          revealed
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-1 opacity-0 select-none"
        }`}
      >
        <span
          style={{
            fontFamily: "var(--dh-font-ar)",
            fontSize: "1.1em",
            fontWeight: 500,
            lineHeight: 1.55,
          }}
          className={`dh-ar min-w-0 text-[#f4f1f0] ${arabicClassName}`}
        >
          {resolved.text}
        </span>
        <div dir="ltr" className="flex shrink-0 items-center gap-1.5">
          {resolved.source === "draft" && (
            <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#5d5658]">
              draft
            </span>
          )}
          <span
            aria-hidden="true"
            className="dh-ar rounded-full border border-[#2fd37a]/50 bg-[#2fd37a]/15 px-2 py-0.5 text-xs font-medium text-[#2fd37a]"
          >
            ع
          </span>
        </div>
      </div>
    </div>
  );
}
