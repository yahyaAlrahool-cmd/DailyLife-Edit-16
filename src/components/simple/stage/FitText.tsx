import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useFitText } from "@/components/simple/stage/useFitText";

export interface FitParagraph {
  id: string | number;
  text: string;
  render?: (fontSizePx: number) => ReactNode;
}

interface FitTextProps {
  minFontPx?: number;
  maxFontPx?: number;
  paragraphs?: readonly FitParagraph[];
  textKey?: string | number;
  lockSize?: boolean;
  centerVertically?: boolean;
  maxWidthCh?: boolean;
  leadingClassName?: string;
  className?: string;
  onFontSizeChange?: (fontSizePx: number) => void;
  onPageChange?: (pageIndex: number, totalPages: number) => void;
  children?: (fontSizePx: number) => ReactNode;
}

export function FitText({
  minFontPx = 24,
  maxFontPx = 56,
  paragraphs,
  textKey = "",
  lockSize = false,
  centerVertically = true,
  maxWidthCh = true,
  leadingClassName = "leading-[1.5]",
  className = "",
  onFontSizeChange,
  onPageChange,
  children,
}: FitTextProps) {
  const clampedMin = Math.max(24, Math.min(56, minFontPx));
  const clampedMax = Math.min(56, Math.max(clampedMin, maxFontPx));
  const [pageIdx, setPageIdx] = useState(0);
  const [paginated, setPaginated] = useState(false);

  const paragraphsPerPage = useMemo(() => {
    if (!paragraphs || paragraphs.length === 0) return [];
    if (!paginated) return [paragraphs];
    // Group up to 2 short paragraphs per page when pagination is triggered
    const pages: FitParagraph[][] = [];
    for (let i = 0; i < paragraphs.length; i += 2) {
      pages.push(paragraphs.slice(i, i + 2));
    }
    return pages;
  }, [paragraphs, paginated]);

  const totalPages = Math.max(1, paragraphsPerPage.length);
  const safePageIdx = Math.min(totalPages - 1, Math.max(0, pageIdx));
  const activeParagraphs = paragraphsPerPage[safePageIdx] ?? paragraphs ?? [];

  const computedKey = `${textKey}-${paginated ? safePageIdx : "all"}-${activeParagraphs.length}`;
  const { containerRef, measureRef, fontSizePx, fitsAtMin } = useFitText({
    minFontPx: clampedMin,
    maxFontPx: clampedMax,
    textKey: computedKey,
    lockSize,
  });

  useEffect(() => {
    setPaginated(false);
    setPageIdx(0);
  }, [textKey]);

  useEffect(() => {
    if (!fitsAtMin && paragraphs && paragraphs.length > 1 && !paginated) {
      setPaginated(true);
      setPageIdx(0);
    }
  }, [fitsAtMin, paragraphs, paginated]);

  useEffect(() => {
    onFontSizeChange?.(fontSizePx);
  }, [fontSizePx, onFontSizeChange]);

  useEffect(() => {
    onPageChange?.(safePageIdx, totalPages);
  }, [safePageIdx, totalPages, onPageChange]);

  return (
    <div className={`flex h-full min-h-0 flex-col overflow-hidden ${className}`}>
      <div
        ref={containerRef}
        className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
          centerVertically ? "justify-center" : "justify-start"
        }`}
      >
        <div
          ref={measureRef}
          style={{ fontSize: `${fontSizePx}px` }}
          className={`w-full space-y-5 ${leadingClassName} ${maxWidthCh ? "max-w-[70ch]" : ""}`}
        >
          {children
            ? children(fontSizePx)
            : activeParagraphs.map((p) => (
                <div key={p.id}>{p.render ? p.render(fontSizePx) : <p>{p.text}</p>}</div>
              ))}
        </div>
      </div>

      {paginated && totalPages > 1 && (
        <div className="mt-2 flex shrink-0 items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={safePageIdx <= 0}
            onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
            className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span>Prev part</span>
          </button>

          <div
            className="flex items-center gap-1.5"
            aria-label={`Text page ${safePageIdx + 1} of ${totalPages}`}
          >
            {Array.from({ length: totalPages }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPageIdx(i)}
                aria-label={`Show part ${i + 1}`}
                className={`h-2 w-4 origin-center rounded-full transition-[transform,opacity] ${
                  i === safePageIdx
                    ? "scale-x-100 bg-[#2fd37a] opacity-100"
                    : "scale-x-[0.4] bg-[#5d5658] opacity-75"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={safePageIdx >= totalPages - 1}
            onClick={() => setPageIdx((i) => Math.min(totalPages - 1, i + 1))}
            className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3 text-xs"
          >
            <span>Next part</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
