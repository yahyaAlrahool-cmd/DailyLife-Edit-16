import { AR_DRAFT } from "@/content/simple/mock/ar-draft";

export type ArabicSource = "verified" | "draft";

export interface ResolvedArabic {
  text: string;
  source: ArabicSource;
}

export interface ArabicLookupOptions {
  allowDraft?: boolean;
  showDraftArabic?: boolean;
  kind?: "sentence" | "word" | "any";
}

/**
 * Resolves Arabic text strictly with precedence:
 * 1. Verified text from dataset (non-empty) -> { text, source: "verified" }
 * 2. Draft lookup in AR_DRAFT.{sentences, words} -> { text, source: "draft" }
 * 3. Neither present -> null (never invent Arabic)
 */
export function resolveArabicText(
  englishText: string | null | undefined,
  verifiedArabic: string | null | undefined,
  options?: ArabicLookupOptions,
): ResolvedArabic | null {
  const verified = verifiedArabic?.trim();
  if (verified) {
    return { text: verified, source: "verified" };
  }

  const draftAllowed = options?.allowDraft !== false && options?.showDraftArabic !== false;
  if (!draftAllowed || !englishText) {
    return null;
  }

  const trimmed = englishText.trim();
  if (!trimmed) return null;

  const kind = options?.kind ?? "any";
  if (kind === "sentence" || kind === "any") {
    const directSentence = AR_DRAFT.sentences[trimmed];
    if (directSentence) {
      return { text: directSentence, source: "draft" };
    }
  }

  if (kind === "word" || kind === "any") {
    const wordKey = trimmed.toLowerCase();
    const directWord = AR_DRAFT.words[wordKey];
    if (directWord) {
      return { text: directWord, source: "draft" };
    }
  }

  return null;
}

export function resolveArabicWord(
  englishWord: string | null | undefined,
  verifiedArabic: string | null | undefined,
  options?: Omit<ArabicLookupOptions, "kind">,
): ResolvedArabic | null {
  return resolveArabicText(englishWord, verifiedArabic, { ...options, kind: "word" });
}

/**
 * Resolves Arabic text gated by the global showArabic & showDraftArabic settings.
 */
export function resolveDisplayArabic(
  showArabic: boolean,
  englishText: string | null | undefined,
  verifiedArabic: string | null | undefined,
  options?: ArabicLookupOptions,
): ResolvedArabic | null {
  if (!showArabic) return null;
  return resolveArabicText(englishText, verifiedArabic, options);
}
