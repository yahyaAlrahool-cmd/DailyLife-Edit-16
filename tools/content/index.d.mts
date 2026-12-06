export type StageSpecCoreWord = {
  id: string;
  word: string;
  partOfSpeech: string;
  arabicHint: string | null;
};

export type StageSpecBlock = {
  id: string;
  frame: string;
  arabicHint: string | null;
};

export type StageSpec = {
  stageId: string;
  level: "A1" | "A2" | "B1" | "B2";
  stageNumber: number;
  title: string;
  goal: string;
  grammarTopic: string;
  storyTheme: string;
  canDoStatements: string[];
  properNouns: string[];
  coreWords: StageSpecCoreWord[];
  blocks: StageSpecBlock[];
  knownBaseWords: string[];
  approvedExtraWords: string[];
};

export type ReviewStatus = "draft" | "needs_review" | "approved" | "rejected";

export type UnitValidationReport = {
  unitId: string;
  kind: string;
  reviewStatus: string;
  status: "ok" | "needs_review" | "failed";
  errors: string[];
  warnings: string[];
  metrics: Record<string, unknown>;
};

export type StageValidationResult = {
  summary: {
    total: number;
    ok: number;
    needsReview: number;
    failed: number;
    crossErrors: string[];
  };
  unitReports: UnitValidationReport[];
};
