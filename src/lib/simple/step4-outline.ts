export const STEP4_LINE_HEIGHT_PX = 29;
export const STEP4_HORIZONTAL_PADDING_PX = 28;
export const STEP4_FALLBACK_AVG_WORD_WIDTH_PX = 80;
export const STEP4_MAX_LINES = 4;
export const STEP4_PCT_RIGHT_FREE_MIN_PX = 90;
export const STEP4_PCT_UNDER_RESERVE_PX = 30;
export const STEP4_OUTLINE_MAX_RADIUS_PX = 24;

export interface MeasureStep4TextFn {
  (text: string): number;
}

export interface ComputeOutlineLayoutInput {
  transcript: string;
  initialWidthPx: number;
  maxWidthPx: number;
  baseRowHeightPx: number;
  lineHeightPx?: number;
  horizontalPaddingPx?: number;
  freeVerticalSpacePx: number;
  prevWidthPx?: number;
  prevLines?: number;
  /** Distance from right edge of the outline to the right edge of the content column at widthPx = initial; default derived via leftOffsetPx. */
  rightEdgeLimitPx: number;
  leftOffsetPx?: number;
  pctRightFreeMinPx?: number;
  pctUnderReservePx?: number;
  measureTextWidth: MeasureStep4TextFn;
}

export interface OutlineLayoutResult {
  widthPx: number;
  heightPx: number;
  lineCount: number;
  maxLines: number;
  extraHeightPx: number;
  radiusPx: number;
  pctPosition: "right" | "under";
  pctUnderReservePx: number;
  displacementBelowPx: number;
  visibleTranscript: string;
  truncated: boolean;
  avgWordWidthPx: number;
  singleLineTextWidthPx: number;
}

/**
 * Calibrated width estimator for 22px Inter font-medium (used in headless/SSR/jsdom
 * where DOM getBoundingClientRect or Canvas measureText returns 0).
 */
export function estimate22pxMediumWidth(text: string): number {
  if (!text) return 0;
  let total = 0;
  for (const ch of text) {
    if (ch === " ") {
      total += 6.2;
    } else if (/[ilIjtf!.,:;'|()[\]]/.test(ch)) {
      total += 6.8;
    } else if (/[mwMWQGOD]/.test(ch)) {
      total += 17.6;
    } else if (/[A-Z]/.test(ch)) {
      total += 14.5;
    } else if (/[0-9]/.test(ch)) {
      total += 12.8;
    } else {
      total += 11.8;
    }
  }
  return Math.ceil(total);
}

export function wrapWordsToWidth(
  words: readonly string[],
  innerWidthPx: number,
  measureTextWidth: MeasureStep4TextFn,
): string[] {
  if (words.length === 0) return [];
  const limit = Math.max(40, innerWidthPx);
  const lines: string[] = [];
  let currentLine = words[0]!;

  for (let i = 1; i < words.length; i++) {
    const nextWord = words[i]!;
    const candidate = `${currentLine} ${nextWord}`;
    if (measureTextWidth(candidate) <= limit) {
      currentLine = candidate;
    } else {
      lines.push(currentLine);
      currentLine = nextWord;
    }
  }
  lines.push(currentLine);
  return lines;
}

export function trimWordsToLastFittingLines(
  words: readonly string[],
  innerWidthPx: number,
  maxLines: number,
  measureTextWidth: MeasureStep4TextFn,
): { lines: string[]; visibleTranscript: string; truncated: boolean } {
  if (words.length === 0) {
    return { lines: [], visibleTranscript: "", truncated: false };
  }

  const clampedMax = Math.max(1, maxLines);
  const initialLines = wrapWordsToWidth(words, innerWidthPx, measureTextWidth);
  if (initialLines.length <= clampedMax) {
    return {
      lines: initialLines,
      visibleTranscript: words.join(" "),
      truncated: false,
    };
  }

  // Binary search smallest drop count k in [1, words.length - 1] so "… " + remaining wraps <= clampedMax.
  let lo = 1;
  let hi = Math.max(1, words.length - 1);
  let bestDrop = hi;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidateWords = words.slice(mid);
    const prefixed = [`… ${candidateWords[0]!}`, ...candidateWords.slice(1)];
    const wrapped = wrapWordsToWidth(prefixed, innerWidthPx, measureTextWidth);
    if (wrapped.length <= clampedMax) {
      bestDrop = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const keptWords = words.slice(bestDrop);
  const finalWords = [`… ${keptWords[0]!}`, ...keptWords.slice(1)];
  const finalLines = wrapWordsToWidth(finalWords, innerWidthPx, measureTextWidth);

  return {
    lines: finalLines.slice(-clampedMax),
    visibleTranscript: `… ${keptWords.join(" ")}`,
    truncated: true,
  };
}

export function computeOutlineLayout(input: ComputeOutlineLayoutInput): OutlineLayoutResult {
  const lineHeightPx = input.lineHeightPx ?? STEP4_LINE_HEIGHT_PX;
  const horizontalPaddingPx = input.horizontalPaddingPx ?? STEP4_HORIZONTAL_PADDING_PX;
  const leftOffsetPx = input.leftOffsetPx ?? 14;
  const pctRightFreeMinPx = input.pctRightFreeMinPx ?? STEP4_PCT_RIGHT_FREE_MIN_PX;
  const pctUnderReservePx = input.pctUnderReservePx ?? STEP4_PCT_UNDER_RESERVE_PX;

  const safeMaxWidth = Math.max(120, Math.floor(input.maxWidthPx));
  const safeInitialWidth = Math.min(safeMaxWidth, Math.max(120, Math.ceil(input.initialWidthPx)));
  const prevWidth = Math.min(
    safeMaxWidth,
    Math.max(safeInitialWidth, input.prevWidthPx ?? safeInitialWidth),
  );
  const prevLines = Math.max(1, input.prevLines ?? 1);

  const normalized = input.transcript.replace(/\s+/g, " ").trim();
  const words = normalized ? normalized.split(" ") : [];

  const avgWordWidthPx =
    words.length > 0
      ? Math.max(1, words.reduce((sum, w) => sum + input.measureTextWidth(w), 0) / words.length)
      : STEP4_FALLBACK_AVG_WORD_WIDTH_PX;

  const singleLineTextWidthPx = normalized ? Math.ceil(input.measureTextWidth(normalized)) : 0;
  const currentInnerWidth = Math.max(40, prevWidth - horizontalPaddingPx);

  let widthPx = prevWidth;
  if (words.length > 0 && singleLineTextWidthPx >= currentInnerWidth - 0.5 * avgWordWidthPx) {
    const desiredOuterWidth = Math.ceil(
      singleLineTextWidthPx + 2 * avgWordWidthPx + horizontalPaddingPx,
    );
    widthPx = Math.min(safeMaxWidth, Math.max(prevWidth, desiredOuterWidth));
  }

  // Remaining room to the right of the outline inside the content column
  const outlineRightEdgeRelativeToZone = widthPx - leftOffsetPx;
  const freeRightPx = input.rightEdgeLimitPx - outlineRightEdgeRelativeToZone;
  const pctPosition: "right" | "under" = freeRightPx >= pctRightFreeMinPx ? "right" : "under";
  const appliedPctUnderReservePx = pctPosition === "under" ? pctUnderReservePx : 0;

  // Footer protection: cap at min(4, maxFittingLines) keeping space for bottom row (+ under pct if applicable)
  const usableExtraVerticalPx = Math.max(0, input.freeVerticalSpacePx - appliedPctUnderReservePx);
  const maxFittingLines = Math.max(1, 1 + Math.floor(usableExtraVerticalPx / lineHeightPx));
  const maxLines = Math.min(STEP4_MAX_LINES, maxFittingLines);

  const innerWidthPx = Math.max(40, widthPx - horizontalPaddingPx);
  const wrappedAndTrimmed = trimWordsToLastFittingLines(
    words,
    innerWidthPx,
    maxLines,
    input.measureTextWidth,
  );

  // Grow height by 1 line at a time; never shrink during the same speaking attempt (until capped maxLines)
  const neededLines = Math.max(1, Math.min(maxLines, wrappedAndTrimmed.lines.length || 1));
  const lineCount = Math.min(maxLines, Math.max(Math.min(prevLines, maxLines), neededLines));

  const extraHeightPx = (lineCount - 1) * lineHeightPx;
  const heightPx = Math.round(input.baseRowHeightPx + extraHeightPx);
  const radiusPx = Math.min(STEP4_OUTLINE_MAX_RADIUS_PX, heightPx / 2);

  return {
    widthPx,
    heightPx,
    lineCount,
    maxLines,
    extraHeightPx,
    radiusPx,
    pctPosition,
    pctUnderReservePx: appliedPctUnderReservePx,
    displacementBelowPx: extraHeightPx + appliedPctUnderReservePx,
    visibleTranscript: wrappedAndTrimmed.visibleTranscript,
    truncated: wrappedAndTrimmed.truncated,
    avgWordWidthPx,
    singleLineTextWidthPx,
  };
}
