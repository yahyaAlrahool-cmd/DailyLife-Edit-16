import type { StoryPart } from "@/lib/simple/schemas";
import { groupSegmentsIntoParagraphs } from "@/lib/simple/paragraph-merge";
import { tokenizeSentenceWords } from "@/lib/simple/suggested-words";

export const TEXT_SIZE_MIN_LEVEL = 1;
export const TEXT_SIZE_MAX_LEVEL = 15;
export const TEXT_SIZE_DEFAULT_LEVEL = 5;
export const LAST_LINE_JUSTIFY_RATIO = 0.72;
export const DEFAULT_PICK_COLUMN_WIDTH_PX = 960;

export interface PickWordToken {
  raw: string;
  clean: string;
  isWord: boolean;
  leading: string;
  word: string;
  trailing: string;
  wordOrdinal: number | null;
  sentenceIndex: number | null;
}

export interface PickParagraph {
  id: string;
  text: string;
  tokens: PickWordToken[];
  firstWordOrdinal: number | null;
  lastWordOrdinal: number | null;
}

export interface PickPageSlice {
  paraIdx: number;
  startTokenIdx: number;
  endTokenIdx: number;
  isFirstSliceOfPara: boolean;
  isLastSliceOfPara: boolean;
}

export interface PickPageSpec {
  pageIndex: number;
  slices: PickPageSlice[];
  firstWordOrdinal: number | null;
  lastWordOrdinal: number | null;
}

export function clampTextSizeLevel(level: number): number {
  if (!Number.isFinite(level)) return TEXT_SIZE_DEFAULT_LEVEL;
  return Math.min(TEXT_SIZE_MAX_LEVEL, Math.max(TEXT_SIZE_MIN_LEVEL, Math.round(level)));
}

export function textSizeLevelToPx(level: number): number {
  const clamped = clampTextSizeLevel(level);
  return Math.round((13 + 1.4 * clamped) * 10) / 10;
}

export function splitTokenPunctuation(raw: string): {
  leading: string;
  word: string;
  trailing: string;
} {
  const match = raw.match(/^([^a-zA-Z']*)([a-zA-Z'](?:[a-zA-Z'-]*[a-zA-Z'])?)([^a-zA-Z']*)$/);
  if (!match) {
    return { leading: "", word: raw, trailing: "" };
  }
  return {
    leading: match[1] ?? "",
    word: match[2] ?? raw,
    trailing: match[3] ?? "",
  };
}

interface RawSentenceChunk {
  text: string;
  sentenceIndex: number;
}

export function buildStoryParagraphs(story: StoryPart): PickParagraph[] {
  const paragraphChunks: RawSentenceChunk[][] = [];
  const joinedWithSpace = story.sentences.map((s) => s.text).join(" ");

  if (/\n\s*\n/.test(joinedWithSpace)) {
    let currentPara: RawSentenceChunk[] = [];
    for (let sIdx = 0; sIdx < story.sentences.length; sIdx++) {
      const parts = story.sentences[sIdx]!.text.split(/\n\s*\n+/);
      parts.forEach((part, partIdx) => {
        if (partIdx > 0 && currentPara.length > 0) {
          paragraphChunks.push(currentPara);
          currentPara = [];
        }
        const cleaned = part.replace(/\s+/g, " ").trim();
        if (cleaned) {
          currentPara.push({ text: cleaned, sentenceIndex: sIdx });
        }
      });
    }
    if (currentPara.length > 0) {
      paragraphChunks.push(currentPara);
    }
  } else {
    const idxBySentence = new Map(story.sentences.map((s, idx) => [s, idx]));
    const grouped = groupSegmentsIntoParagraphs(story.sentences);
    let fallbackIdx = 0;
    for (const para of grouped) {
      const chunks: RawSentenceChunk[] = [];
      for (const s of para) {
        const sIdx = idxBySentence.get(s) ?? fallbackIdx;
        fallbackIdx = sIdx + 1;
        const cleaned = s.text.trim();
        if (cleaned) {
          chunks.push({ text: cleaned, sentenceIndex: sIdx });
        }
      }
      if (chunks.length > 0) {
        paragraphChunks.push(chunks);
      }
    }
  }

  let nextWordOrdinal = 0;
  return paragraphChunks.map((chunks, pIdx) => {
    const text = chunks.map((c) => c.text).join(" ");
    let firstWordOrdinal: number | null = null;
    let lastWordOrdinal: number | null = null;
    const tokens: PickWordToken[] = [];

    chunks.forEach((chunk, cIdx) => {
      if (cIdx > 0) {
        tokens.push({
          raw: " ",
          clean: "",
          isWord: false,
          leading: "",
          word: " ",
          trailing: "",
          wordOrdinal: null,
          sentenceIndex: null,
        });
      }
      const rawTokens = tokenizeSentenceWords(chunk.text);
      for (const tok of rawTokens) {
        if (!tok.isWord) {
          tokens.push({
            raw: tok.raw,
            clean: tok.clean,
            isWord: false,
            leading: "",
            word: tok.raw,
            trailing: "",
            wordOrdinal: null,
            sentenceIndex: chunk.sentenceIndex,
          });
          continue;
        }
        const ord = nextWordOrdinal++;
        if (firstWordOrdinal === null) firstWordOrdinal = ord;
        lastWordOrdinal = ord;
        const parts = splitTokenPunctuation(tok.raw);
        tokens.push({
          raw: tok.raw,
          clean: tok.clean,
          isWord: true,
          leading: parts.leading,
          word: parts.word,
          trailing: parts.trailing,
          wordOrdinal: ord,
          sentenceIndex: chunk.sentenceIndex,
        });
      }
    });

    return {
      id: `pick-para-${pIdx}`,
      text,
      tokens,
      firstWordOrdinal,
      lastWordOrdinal,
    };
  });
}

export function shouldJustifyLastLine(lastLineWidth: number, columnWidth: number): boolean {
  if (!Number.isFinite(lastLineWidth) || !Number.isFinite(columnWidth) || columnWidth <= 0) {
    return false;
  }
  return lastLineWidth / columnWidth >= LAST_LINE_JUSTIFY_RATIO;
}

/**
 * Measures the last visual line of a paragraph using Range.getClientRects() after layout.
 * If the last line fills at least 72% of the column width, returns "justify"; otherwise "left".
 */
export function measureParagraphLastLineAlignment(
  paragraphEl: HTMLElement,
  columnWidth: number,
): "justify" | "left" {
  if (typeof document === "undefined" || typeof document.createRange !== "function") {
    return "left";
  }
  if (columnWidth <= 0 || !paragraphEl.firstChild) return "left";

  const prevLastAlign = paragraphEl.style.textAlignLast;
  paragraphEl.style.textAlignLast = "left";

  let result: "justify" | "left" = "left";
  try {
    const range = document.createRange();
    range.selectNodeContents(paragraphEl);
    const rawRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 0.5 && r.height > 0.5,
    );
    if (rawRects.length > 0) {
      let maxMidY = -Infinity;
      for (const rect of rawRects) {
        const midY = (rect.top + rect.bottom) / 2;
        if (midY > maxMidY) maxMidY = midY;
      }
      const lineTolerancePx = Math.max(
        4,
        (Number.parseFloat(getComputedStyle(paragraphEl).fontSize) || 18) * 0.45,
      );
      let minLeft = Infinity;
      let maxRight = -Infinity;
      for (const rect of rawRects) {
        const midY = (rect.top + rect.bottom) / 2;
        if (Math.abs(midY - maxMidY) <= lineTolerancePx) {
          if (rect.left < minLeft) minLeft = rect.left;
          if (rect.right > maxRight) maxRight = rect.right;
        }
      }
      if (Number.isFinite(minLeft) && Number.isFinite(maxRight)) {
        const lastLineWidth = Math.max(0, maxRight - minLeft);
        if (shouldJustifyLastLine(lastLineWidth, columnWidth)) {
          result = "justify";
        }
      }
    }
  } catch {
    result = "left";
  }

  paragraphEl.style.textAlignLast = result;
  void prevLastAlign;
  return result;
}

interface VisualLine {
  paraIdx: number;
  startTokenIdx: number;
  endTokenIdx: number;
  firstWordOrdinal: number | null;
  lastWordOrdinal: number | null;
  lineHeightPx: number;
  gapBeforeLinePx: number;
  isFirstInPara: boolean;
  isLastInPara: boolean;
}

function packVisualLinesIntoPages(
  lines: VisualLine[],
  availableHeightPx: number,
  paragraphGapPx: number,
): PickPageSpec[] {
  if (lines.length === 0) {
    return [{ pageIndex: 0, slices: [], firstWordOrdinal: null, lastWordOrdinal: null }];
  }

  const maxH = Math.max(40, availableHeightPx);
  const rawPages: VisualLine[][] = [];
  let current: VisualLine[] = [];
  let usedHeight = 0;

  for (const line of lines) {
    const prev = current[current.length - 1];
    const neededBefore = !prev
      ? 0
      : prev.paraIdx !== line.paraIdx
        ? paragraphGapPx
        : line.gapBeforeLinePx;
    const nextUsed = !prev ? line.lineHeightPx : usedHeight + neededBefore + line.lineHeightPx;

    if (current.length > 0 && nextUsed > maxH) {
      rawPages.push(current);
      current = [line];
      usedHeight = line.lineHeightPx;
    } else {
      current.push(line);
      usedHeight = nextUsed;
    }
  }
  if (current.length > 0) {
    rawPages.push(current);
  }

  return rawPages.map((pageLines, pageIndex) => {
    const slices: PickPageSlice[] = [];
    for (const line of pageLines) {
      const lastSlice = slices[slices.length - 1];
      if (lastSlice && lastSlice.paraIdx === line.paraIdx) {
        lastSlice.endTokenIdx = line.endTokenIdx;
        lastSlice.isLastSliceOfPara = line.isLastInPara;
      } else {
        slices.push({
          paraIdx: line.paraIdx,
          startTokenIdx: line.startTokenIdx,
          endTokenIdx: line.endTokenIdx,
          isFirstSliceOfPara: line.isFirstInPara,
          isLastSliceOfPara: line.isLastInPara,
        });
      }
    }

    let firstWordOrdinal: number | null = null;
    let lastWordOrdinal: number | null = null;
    for (const line of pageLines) {
      if (firstWordOrdinal === null && line.firstWordOrdinal !== null) {
        firstWordOrdinal = line.firstWordOrdinal;
      }
      if (line.lastWordOrdinal !== null) {
        lastWordOrdinal = line.lastWordOrdinal;
      }
    }

    return {
      pageIndex,
      slices,
      firstWordOrdinal,
      lastWordOrdinal,
    };
  });
}

function estimateLinesFallback(
  paragraphs: readonly PickParagraph[],
  columnWidthPx: number,
  fontSizePx: number,
): VisualLine[] {
  const safeCol = columnWidthPx > 0 ? columnWidthPx : DEFAULT_PICK_COLUMN_WIDTH_PX;
  const charWidth = Math.max(6, fontSizePx * 0.5);
  const charsPerLine = Math.max(18, Math.floor(safeCol / charWidth));
  const lineHeightPx = fontSizePx * 1.62;
  const lines: VisualLine[] = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx]!;
    const paraLines: Array<{ startIdx: number; endIdx: number }> = [];
    let lineStart = 0;
    let lineChars = 0;

    for (let tIdx = 0; tIdx < para.tokens.length; tIdx++) {
      const tok = para.tokens[tIdx]!;
      const tokLen = tok.raw.length;
      if (!tok.isWord && /^\s+$/.test(tok.raw)) {
        if (lineChars > 0) lineChars += tokLen;
        continue;
      }
      if (lineChars > 0 && lineChars + tokLen > charsPerLine) {
        let trimmedEnd = tIdx;
        while (trimmedEnd > lineStart && /^\s+$/.test(para.tokens[trimmedEnd - 1]!.raw)) {
          trimmedEnd--;
        }
        paraLines.push({ startIdx: lineStart, endIdx: trimmedEnd });
        lineStart = tIdx;
        lineChars = tokLen;
      } else {
        lineChars += tokLen;
      }
    }

    if (lineStart < para.tokens.length) {
      paraLines.push({ startIdx: lineStart, endIdx: para.tokens.length });
    }

    for (let i = 0; i < paraLines.length; i++) {
      const range = paraLines[i]!;
      let firstOrd: number | null = null;
      let lastOrd: number | null = null;
      for (let t = range.startIdx; t < range.endIdx; t++) {
        const ord = para.tokens[t]?.wordOrdinal ?? null;
        if (ord !== null) {
          if (firstOrd === null) firstOrd = ord;
          lastOrd = ord;
        }
      }
      lines.push({
        paraIdx: pIdx,
        startTokenIdx: range.startIdx,
        endTokenIdx: range.endIdx,
        firstWordOrdinal: firstOrd,
        lastWordOrdinal: lastOrd,
        lineHeightPx,
        gapBeforeLinePx: 0,
        isFirstInPara: i === 0,
        isLastInPara: i === paraLines.length - 1,
      });
    }
  }

  return lines;
}

/**
 * Splits story paragraphs into whole-line pages using DOM visual line rects inside the
 * measurement container (falling back deterministically in non-layout environments like jsdom).
 */
export function splitParagraphsIntoPages(options: {
  measureRoot: HTMLElement | null;
  paragraphs: readonly PickParagraph[];
  availableHeightPx: number;
  columnWidthPx: number;
  fontSizePx: number;
}): PickPageSpec[] {
  const { measureRoot, paragraphs, availableHeightPx, columnWidthPx, fontSizePx } = options;
  if (paragraphs.length === 0) {
    return [{ pageIndex: 0, slices: [], firstWordOrdinal: null, lastWordOrdinal: null }];
  }

  const lineStepPx = fontSizePx * 1.62;
  const lines: VisualLine[] = [];

  if (measureRoot && availableHeightPx > 0) {
    const paraEls = Array.from(measureRoot.querySelectorAll<HTMLElement>("[data-measure-para]"));
    const sampleWord = measureRoot.querySelector<HTMLElement>("[data-measure-word]");
    const hasRealLayout = Boolean(sampleWord && sampleWord.getBoundingClientRect().height > 0);

    if (hasRealLayout && paraEls.length === paragraphs.length) {
      const tolerance = Math.max(4, fontSizePx * 0.45);

      for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
        const para = paragraphs[pIdx]!;
        const pEl = paraEls[pIdx]!;
        const wordEls = Array.from(pEl.querySelectorAll<HTMLElement>("[data-measure-word]"));

        const rawLineGroups: Array<{
          midY: number;
          top: number;
          bottom: number;
          firstTokIdx: number;
          lastTokIdx: number;
          firstOrd: number | null;
          lastOrd: number | null;
        }> = [];

        for (const wEl of wordEls) {
          const rect = wEl.getBoundingClientRect();
          const midY = (rect.top + rect.bottom) / 2;
          const tokIdx = Number(wEl.dataset["tokIdx"]);
          const ordAttr = wEl.dataset["measureWord"];
          const ord = ordAttr !== undefined ? Number(ordAttr) : null;

          const existing = rawLineGroups[rawLineGroups.length - 1];
          if (existing && Math.abs(midY - existing.midY) <= tolerance) {
            existing.lastTokIdx = tokIdx;
            if (ord !== null) existing.lastOrd = ord;
            if (rect.top < existing.top) existing.top = rect.top;
            if (rect.bottom > existing.bottom) existing.bottom = rect.bottom;
          } else {
            rawLineGroups.push({
              midY,
              top: rect.top,
              bottom: rect.bottom,
              firstTokIdx: tokIdx,
              lastTokIdx: tokIdx,
              firstOrd: ord,
              lastOrd: ord,
            });
          }
        }

        for (let lIdx = 0; lIdx < rawLineGroups.length; lIdx++) {
          const g = rawLineGroups[lIdx]!;
          const prevG = lIdx > 0 ? rawLineGroups[lIdx - 1]! : null;
          const startTokenIdx = lIdx === 0 ? 0 : g.firstTokIdx;
          let endTokenIdx =
            lIdx === rawLineGroups.length - 1 ? para.tokens.length : g.lastTokIdx + 1;

          // Include non-whitespace tokens immediately attached after the last word before the next line.
          if (lIdx < rawLineGroups.length - 1) {
            const nextFirstTok = rawLineGroups[lIdx + 1]!.firstTokIdx;
            while (
              endTokenIdx < nextFirstTok &&
              !/^\s+$/.test(para.tokens[endTokenIdx]?.raw ?? "")
            ) {
              endTokenIdx++;
            }
          }

          const lineSpanHeight = Math.max(lineStepPx, g.bottom - g.top);
          const gapBetweenLines = prevG ? Math.max(0, g.top - prevG.bottom) : 0;

          lines.push({
            paraIdx: pIdx,
            startTokenIdx,
            endTokenIdx,
            firstWordOrdinal: g.firstOrd,
            lastWordOrdinal: g.lastOrd,
            lineHeightPx: lineSpanHeight,
            gapBeforeLinePx: gapBetweenLines,
            isFirstInPara: lIdx === 0,
            isLastInPara: lIdx === rawLineGroups.length - 1,
          });
        }
      }
    }
  }

  const finalLines =
    lines.length > 0 ? lines : estimateLinesFallback(paragraphs, columnWidthPx, fontSizePx);

  return packVisualLinesIntoPages(finalLines, availableHeightPx || 480, fontSizePx);
}

/**
 * Finds the page index that contains `wordOrdinal`, clamping safely if omitted or out of range.
 */
export function findPageIndexForWordOrdinal(
  pages: readonly PickPageSpec[],
  wordOrdinal: number | null,
): number {
  if (pages.length === 0 || wordOrdinal === null) return 0;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]!;
    if (
      p.firstWordOrdinal !== null &&
      p.lastWordOrdinal !== null &&
      wordOrdinal >= p.firstWordOrdinal &&
      wordOrdinal <= p.lastWordOrdinal
    ) {
      return i;
    }
  }
  return 0;
}

/**
 * Finds the page index that contains the start of `sentenceIndex`, clamping safely if omitted or out of range.
 */
export function findPageIndexForSentenceIndex(
  pages: readonly PickPageSpec[],
  paragraphs: readonly PickParagraph[],
  sentenceIndex: number | null | undefined,
): number {
  if (pages.length === 0 || sentenceIndex === null || sentenceIndex === undefined) return 0;

  let targetParaIdx = -1;
  let targetTokIdx = -1;
  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx]!;
    for (let tIdx = 0; tIdx < para.tokens.length; tIdx++) {
      if (para.tokens[tIdx]?.sentenceIndex === sentenceIndex) {
        targetParaIdx = pIdx;
        targetTokIdx = tIdx;
        break;
      }
    }
    if (targetParaIdx >= 0) break;
  }

  if (targetParaIdx < 0) return 0;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]!;
    for (const slice of page.slices) {
      if (
        slice.paraIdx === targetParaIdx &&
        targetTokIdx >= slice.startTokenIdx &&
        targetTokIdx < slice.endTokenIdx
      ) {
        return i;
      }
    }
  }
  return 0;
}

export interface ChipLayoutRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Computes the target slot index when dragging a chip across one or more wrapped rows.
 * Excludes the placeholder at `currentIndex` so width differences or line wraps never cause oscillation.
 * Optional `hysteresisPx` adds boundary slack around midpoints/row edges so live pointer jitter doesn't flicker.
 */
export function computeTargetChipIndex(
  rects: readonly ChipLayoutRect[],
  pointerX: number,
  pointerY: number,
  currentIndex: number,
  options?: { hysteresisPx?: number },
): number {
  const count = rects.length;
  if (count <= 1) return 0;
  const clampedCurrent = Math.max(0, Math.min(count - 1, currentIndex));
  const hysteresis = Math.max(0, options?.hysteresisPx ?? 0);

  const others: Array<{ idx: number; midX: number; midY: number; top: number; bottom: number }> =
    [];
  for (let i = 0; i < count; i++) {
    if (i === clampedCurrent) continue;
    const r = rects[i]!;
    others.push({
      idx: i,
      midX: (r.left + r.right) / 2,
      midY: (r.top + r.bottom) / 2,
      top: r.top,
      bottom: r.bottom,
    });
  }
  if (others.length === 0) return clampedCurrent;

  type RowBucket = {
    midY: number;
    top: number;
    bottom: number;
    items: typeof others;
  };
  const rows: RowBucket[] = [];
  for (const item of others) {
    const rowH = Math.max(16, item.bottom - item.top);
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(item.midY - lastRow.midY) <= rowH * 0.65) {
      lastRow.items.push(item);
      lastRow.top = Math.min(lastRow.top, item.top);
      lastRow.bottom = Math.max(lastRow.bottom, item.bottom);
      lastRow.midY = (lastRow.top + lastRow.bottom) / 2;
    } else {
      rows.push({
        midY: item.midY,
        top: item.top,
        bottom: item.bottom,
        items: [item],
      });
    }
  }

  const lastRow = rows[rows.length - 1]!;
  if (pointerY > lastRow.bottom + 4) {
    return count - 1;
  }

  // Locate which row/position `clampedCurrent` currently occupies for hysteresis comparisons
  const curRect = rects[clampedCurrent];
  let currentRowIdx = -1;
  if (curRect) {
    const curMidY = (curRect.top + curRect.bottom) / 2;
    let bestCurDist = Infinity;
    for (let r = 0; r < rows.length; r++) {
      const dist = Math.abs(curMidY - rows[r]!.midY);
      if (dist < bestCurDist) {
        bestCurDist = dist;
        currentRowIdx = r;
      }
    }
  }

  let targetRowIdx = 0;
  if (pointerY <= rows[0]!.bottom) {
    targetRowIdx = 0;
  } else if (pointerY >= lastRow.top) {
    targetRowIdx = rows.length - 1;
  } else {
    let bestDist = Infinity;
    for (let r = 0; r < rows.length; r++) {
      const dist = Math.abs(pointerY - rows[r]!.midY);
      if (dist < bestDist) {
        bestDist = dist;
        targetRowIdx = r;
      }
    }
  }

  // Apply row-edge hysteresis against current row to avoid rapid row jumping near boundaries
  if (
    hysteresis > 0 &&
    currentRowIdx >= 0 &&
    currentRowIdx < rows.length &&
    targetRowIdx !== currentRowIdx
  ) {
    const curRow = rows[currentRowIdx]!;
    if (pointerY >= curRow.top - hysteresis && pointerY <= curRow.bottom + hysteresis) {
      targetRowIdx = currentRowIdx;
    }
  }

  let earlierCount = 0;
  for (let r = 0; r < targetRowIdx; r++) {
    earlierCount += rows[r]!.items.length;
  }

  const targetRow = rows[targetRowIdx]!;
  const currentInTargetRow =
    clampedCurrent >= earlierCount && clampedCurrent <= earlierCount + targetRow.items.length
      ? clampedCurrent - earlierCount
      : -1;

  let beforeInRow = 0;
  for (let i = 0; i < targetRow.items.length; i++) {
    const item = targetRow.items[i]!;
    if (hysteresis > 0 && currentInTargetRow >= 0) {
      if (i < currentInTargetRow) {
        // Must cross leftward past midpoint - hysteresis to move before `item`
        if (pointerX >= item.midX - hysteresis) {
          beforeInRow++;
        }
      } else {
        // Must cross rightward past midpoint + hysteresis to move after `item`
        if (pointerX >= item.midX + hysteresis) {
          beforeInRow++;
        }
      }
    } else if (pointerX >= item.midX) {
      beforeInRow++;
    }
  }

  return Math.max(0, Math.min(count - 1, earlierCount + beforeInRow));
}
