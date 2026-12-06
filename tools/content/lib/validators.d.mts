import type { StageSpec, StageValidationResult, UnitValidationReport } from "../index.d.mts";

export type ReadabilityCheckResult = {
  totalTokens: number;
  knownCount: number;
  coveragePct: number;
  targetMinPct: number;
  targetMaxPct: number;
  passed: boolean;
  unknownWords: string[];
  tokens: string[];
  reason: string;
};

export function lemmatizeToken(rawWord: string): string;
export function tokenizeText(text: string): string[];
export function validateStageSpec(rawSpec: unknown): {
  ok: boolean;
  errors: string[];
  spec: StageSpec | null;
};
export function checkReadingCoverage95to98(text: string, spec: StageSpec): ReadabilityCheckResult;
export function buildApprovedWordSet(spec: StageSpec, extraApprovedWords?: string[]): Set<string>;
export function findUnapprovedWords(
  texts: string[],
  approvedSet: Set<string>,
  properNouns?: string[],
): string[];
export function checkNoInventedTranslations(unitFile: unknown, spec: StageSpec): string[];
export function checkSentenceSanityA1(
  texts: string[],
  opts?: { maxSentenceWords?: number; maxAvgWords?: number },
): {
  errors: string[];
  warnings: string[];
  sentenceCount: number;
  avgSentenceWords: number;
};
export function validateUnitFile(
  rawUnit: unknown,
  spec: StageSpec,
  extraApprovedWords?: string[],
): UnitValidationReport;
export function detectCrossUnitDuplicates(unitFiles: unknown[]): string[];
export function validateStageDirectory(
  unitFiles: unknown[],
  spec: StageSpec,
  extraApprovedWords?: string[],
): StageValidationResult;
export function buildReviewMarkdown(input: {
  stageId: string;
  validationResult: StageValidationResult;
  apiCalls?: number;
  cacheHits?: number;
}): string;
