import type {
  ActivityEvent,
  DailyActivityAggregate,
  GrammarProgressState,
  MistakeItemSnapshot,
  MistakeKind,
  MistakeRecord,
  MistakeStatus,
  MyWordRecord,
  SimpleProgress,
  SimpleSettings,
  SimpleStoreSnapshot,
  StageReportRecord,
  StageSessionState,
} from "@/lib/simple/schemas";
import type { FsrsCardRecord } from "@/services/learningPath.schemas";

export interface RecordMistakeInput {
  id?: string;
  kind: MistakeKind;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  whyWrong?: string | null;
  whyRight?: string | null;
  why?: string | null;
  tip?: string | null;
  patternTag?: string | null;
  arWhy?: string | null;
  ruleId?: number | null;
  wordId?: string | null;
  word?: string | null;
  stageId?: string | null;
  sourceLabel: string;
  itemSnapshot?: MistakeItemSnapshot | null;
  status?: MistakeStatus;
  fsrsCard?: FsrsCardRecord;
}

export interface SimpleStore {
  getSettings(): Promise<SimpleSettings>;
  saveSettings(settings: SimpleSettings): Promise<SimpleSettings>;

  getProgress(): Promise<SimpleProgress>;
  saveProgress(progress: SimpleProgress): Promise<SimpleProgress>;

  listMyWords(): Promise<MyWordRecord[]>;
  upsertMyWord(word: MyWordRecord): Promise<MyWordRecord>;
  removeMyWord(id: string): Promise<void>;

  getStageState(stageId: string): Promise<StageSessionState | null>;
  saveStageState(state: StageSessionState): Promise<StageSessionState>;

  saveReport(report: StageReportRecord): Promise<StageReportRecord>;
  getReport(sessionId: string): Promise<StageReportRecord | null>;
  listReports(): Promise<StageReportRecord[]>;

  getGrammarState(): Promise<GrammarProgressState>;
  saveGrammarState(state: GrammarProgressState): Promise<GrammarProgressState>;

  listMistakes(): Promise<MistakeRecord[]>;
  recordMistake(input: RecordMistakeInput): Promise<MistakeRecord>;
  upsertMistake(mistake: MistakeRecord): Promise<MistakeRecord>;
  removeMistake(id: string): Promise<void>;
  clearMistakes(): Promise<void>;

  appendActivity(events: ActivityEvent | readonly ActivityEvent[]): Promise<void>;
  listActivity(dayKey?: string): Promise<ActivityEvent[]>;
  saveDailyAggregate(aggregate: DailyActivityAggregate): Promise<DailyActivityAggregate>;
  getDailyAggregate(dayKey: string): Promise<DailyActivityAggregate | null>;
  listDailyAggregates(): Promise<DailyActivityAggregate[]>;
  clearActivityHistory(): Promise<void>;

  getSnapshot(): Promise<SimpleStoreSnapshot>;
  resetAll(): Promise<SimpleStoreSnapshot>;
  subscribe(listener: () => void): () => void;
}
