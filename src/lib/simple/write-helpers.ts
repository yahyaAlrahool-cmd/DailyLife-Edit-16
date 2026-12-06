import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import { resolveArabicText } from "@/lib/simple/arabic";
import type { MyWordRecord, Word350Entry } from "@/lib/simple/schemas";

export interface WriteWordSpanInfo {
  wordIndex: number;
  cleanWord: string;
  rawWord: string;
  startCharIndex: number;
  endCharIndex: number;
}

export interface WriteSegment {
  kind: "chunk" | "space";
  text: string;
  startCharIndex: number;
  endCharIndex: number;
  leadingPunct: string;
  wordPart: string;
  trailingPunct: string;
  wordIndex: number | null;
  cleanWord: string;
}

export interface ParsedWritePhrase {
  target: string;
  chars: string[];
  segments: WriteSegment[];
  words: WriteWordSpanInfo[];
}

const WORD_PART_REGEX =
  /^([^A-Za-z0-9\u00C0-\u024F]*)([A-Za-z0-9\u00C0-\u024F]+(?:['’-][A-Za-z0-9\u00C0-\u024F]+)*)([^A-Za-z0-9\u00C0-\u024F]*)$/;

/**
 * Splits a clean Write phrase into whitespace/word segments where trailing/leading
 * punctuation and spaces are separated from selectable whole words.
 */
export function parseWritePhrase(targetRaw: string): ParsedWritePhrase {
  const target = targetRaw.trim();
  const chars = Array.from(target);
  const segments: WriteSegment[] = [];
  const words: WriteWordSpanInfo[] = [];

  if (!target) {
    return { target, chars, segments, words };
  }

  let charCursor = 0;
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === " ") {
      const start = charCursor;
      let spaceText = "";
      while (i < chars.length && chars[i] === " ") {
        spaceText += chars[i];
        i += 1;
        charCursor += 1;
      }
      segments.push({
        kind: "space",
        text: spaceText,
        startCharIndex: start,
        endCharIndex: charCursor,
        leadingPunct: "",
        wordPart: "",
        trailingPunct: "",
        wordIndex: null,
        cleanWord: "",
      });
      continue;
    }

    const start = charCursor;
    let chunkText = "";
    while (i < chars.length && chars[i] !== " ") {
      chunkText += chars[i];
      i += 1;
      charCursor += 1;
    }
    const end = charCursor;

    const m = WORD_PART_REGEX.exec(chunkText);
    if (m && m[2]) {
      const leadingPunct = m[1] ?? "";
      const wordPart = m[2];
      const trailingPunct = m[3] ?? "";
      const wordIndex = words.length;
      const cleanWord = wordPart.replace(/[’]/g, "'").toLowerCase();
      const leadLen = Array.from(leadingPunct).length;
      const wordLen = Array.from(wordPart).length;
      words.push({
        wordIndex,
        cleanWord,
        rawWord: wordPart,
        startCharIndex: start + leadLen,
        endCharIndex: start + leadLen + wordLen,
      });
      segments.push({
        kind: "chunk",
        text: chunkText,
        startCharIndex: start,
        endCharIndex: end,
        leadingPunct,
        wordPart,
        trailingPunct,
        wordIndex,
        cleanWord,
      });
    } else {
      segments.push({
        kind: "chunk",
        text: chunkText,
        startCharIndex: start,
        endCharIndex: end,
        leadingPunct: chunkText,
        wordPart: "",
        trailingPunct: "",
        wordIndex: null,
        cleanWord: "",
      });
    }
  }

  return { target, chars, segments, words };
}

export function findFirstNonCompletedWriteIndex(
  totalSentences: number,
  completedIndices: readonly number[],
  fallbackIndex = 0,
): number {
  if (totalSentences <= 0) return 0;
  const done = new Set(completedIndices);
  for (let i = 0; i < totalSentences; i += 1) {
    if (!done.has(i)) return i;
  }
  return Math.max(0, Math.min(totalSentences - 1, fallbackIndex));
}

function lookupWordCandidates(cleanWord: string): string[] {
  const candidates = [cleanWord];
  if (cleanWord.length > 3 && cleanWord.endsWith("ies")) {
    candidates.push(`${cleanWord.slice(0, -3)}y`);
  }
  if (cleanWord.length > 3 && cleanWord.endsWith("es")) {
    candidates.push(cleanWord.slice(0, -2));
  }
  if (cleanWord.length > 2 && cleanWord.endsWith("s")) {
    candidates.push(cleanWord.slice(0, -1));
  }
  if (cleanWord.length > 4 && cleanWord.endsWith("ed")) {
    candidates.push(cleanWord.slice(0, -2));
    candidates.push(cleanWord.slice(0, -1));
  }
  if (cleanWord.length > 4 && cleanWord.endsWith("ing")) {
    candidates.push(cleanWord.slice(0, -3));
    candidates.push(`${cleanWord.slice(0, -3)}e`);
  }
  return candidates;
}

/**
 * Resolves Arabic translation strictly from static existing datasets
 * (story sentence translation, AR_DRAFT sentences/words, words350, myWords).
 * Always translates to Arabic regardless of UI AR toggle. Zero AI/network calls.
 */
export function resolveWriteArabicSelection(input: {
  selectedWordIndices: ReadonlySet<number>;
  words: readonly WriteWordSpanInfo[];
  sentenceText: string;
  sentenceArabic?: string | null;
  words350?: readonly Word350Entry[];
  myWords?: readonly MyWordRecord[];
}): string | null {
  if (input.selectedWordIndices.size === 0 || input.words.length === 0) {
    return null;
  }

  const orderedSelected = input.words.filter((w) => input.selectedWordIndices.has(w.wordIndex));
  if (orderedSelected.length === 0) return null;

  // If the full phrase is selected and a sentence translation exists, use the sentence translation
  if (orderedSelected.length === input.words.length) {
    const sentenceRes = resolveArabicText(input.sentenceText, input.sentenceArabic, {
      allowDraft: true,
      showDraftArabic: true,
      kind: "sentence",
    });
    if (sentenceRes?.text) {
      return sentenceRes.text;
    }
  }

  const parts: string[] = [];
  for (const token of orderedSelected) {
    const candidates = lookupWordCandidates(token.cleanWord);
    let found: string | null = null;
    for (const candidate of candidates) {
      const w350 = input.words350?.find((w) => w.word.toLowerCase() === candidate);
      const mine = input.myWords?.find((m) => m.word.toLowerCase() === candidate);
      const verified = w350?.arMeaning ?? mine?.meaningAr ?? null;
      const res = resolveArabicText(candidate, verified, {
        allowDraft: true,
        showDraftArabic: true,
        kind: "word",
      });
      if (res?.text) {
        found = res.text;
        break;
      }
      const directDraft = AR_DRAFT.words[candidate];
      if (directDraft) {
        found = directDraft;
        break;
      }
    }
    if (found) {
      parts.push(found);
    }
  }

  if (parts.length === 0) return null;
  return parts.join(" · ");
}
