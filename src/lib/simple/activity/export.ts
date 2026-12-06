import { getStudyDayKey } from "@/lib/simple/activity/day-boundary";
import type { ActivityEvent, DailyActivityAggregate } from "@/lib/simple/activity/schemas";
import type {
  GrammarProgressState,
  MistakeRecord,
  MyWordRecord,
  SimpleProgress,
  SimpleSettings,
  SimpleStoreSnapshot,
  StageReportRecord,
} from "@/lib/simple/schemas";

export interface SimpleActivityExportData {
  app: "Daily Hour";
  exportVersion: 1;
  exportedAt: string;
  dayStartHour: number;
  settings: SimpleSettings;
  progress: SimpleProgress;
  myWords: MyWordRecord[];
  grammar: GrammarProgressState;
  mistakes: MistakeRecord[];
  reports: StageReportRecord[];
  activityEvents: ActivityEvent[];
  dailyAggregates: Record<string, DailyActivityAggregate>;
}

export function buildActivityExportData(
  snapshot: SimpleStoreSnapshot,
  nowIso = new Date().toISOString(),
): SimpleActivityExportData {
  return {
    app: "Daily Hour",
    exportVersion: 1,
    exportedAt: nowIso,
    dayStartHour: snapshot.settings.dayStartHour,
    settings: snapshot.settings,
    progress: snapshot.progress,
    myWords: snapshot.myWords,
    grammar: snapshot.grammar,
    mistakes: snapshot.mistakes,
    reports: snapshot.reports,
    activityEvents: snapshot.activityEvents,
    dailyAggregates: snapshot.dailyAggregates,
  };
}

export function downloadActivityExportJson(snapshot: SimpleStoreSnapshot): string {
  const payload = buildActivityExportData(snapshot);
  const json = JSON.stringify(payload, null, 2);
  if (typeof document !== "undefined" && typeof URL !== "undefined") {
    const dayKey = getStudyDayKey(new Date(), snapshot.settings.dayStartHour);
    const filename = `daily-hour-activity-${dayKey}.json`;
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return json;
}
