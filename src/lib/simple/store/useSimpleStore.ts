import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  DailyActivityAggregate,
  GrammarProgressState,
  MistakeRecord,
  MyWordRecord,
  SimpleProgress,
  SimpleSettings,
  SimpleStoreSnapshot,
  StageReportRecord,
  StageSessionState,
} from "@/lib/simple/schemas";
import {
  createDefaultSnapshot,
  localSimpleStore,
  readSnapshotSync,
} from "@/lib/simple/store/local";
import type { RecordMistakeInput, SimpleStore } from "@/lib/simple/store/types";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

export function useSimpleStoreSelector<T>(
  selector: (snapshot: SimpleStoreSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
  store: SimpleStore = localSimpleStore,
): T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const isEqualRef = useRef(isEqual);
  isEqualRef.current = isEqual;

  const [selected, setSelected] = useState<T>(() => selector(createDefaultSnapshot()));
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useIsomorphicLayoutEffect(() => {
    const applyLatest = () => {
      const next = selectorRef.current(readSnapshotSync());
      if (!isEqualRef.current(selectedRef.current, next)) {
        selectedRef.current = next;
        setSelected(next);
      }
    };
    applyLatest();
    return store.subscribe(applyLatest);
  }, [store]);

  return selected;
}

export function useSimpleStoreActions(store: SimpleStore = localSimpleStore) {
  const updateSettings = useCallback(
    (patch: Partial<SimpleSettings>) => {
      const syncedPatch = { ...patch };
      if (patch.showArabic !== undefined && patch.showVerifiedArabic === undefined) {
        syncedPatch.showVerifiedArabic = patch.showArabic;
      } else if (patch.showVerifiedArabic !== undefined && patch.showArabic === undefined) {
        syncedPatch.showArabic = patch.showVerifiedArabic;
      }
      if (patch.motion !== undefined) {
        syncedPatch.reduceMotion = patch.motion === "reduce";
      } else if (patch.reduceMotion !== undefined) {
        syncedPatch.motion = patch.reduceMotion ? "reduce" : "always";
      }
      const next: SimpleSettings = { ...readSnapshotSync().settings, ...syncedPatch };
      return store.saveSettings(next);
    },
    [store],
  );

  const updateProgress = useCallback(
    (patch: Partial<SimpleProgress>) => {
      const next: SimpleProgress = { ...readSnapshotSync().progress, ...patch };
      return store.saveProgress(next);
    },
    [store],
  );

  const upsertWord = useCallback((word: MyWordRecord) => store.upsertMyWord(word), [store]);

  const removeWord = useCallback((id: string) => store.removeMyWord(id), [store]);

  const saveStageState = useCallback(
    (state: StageSessionState) => store.saveStageState(state),
    [store],
  );

  const saveReport = useCallback((report: StageReportRecord) => store.saveReport(report), [store]);

  const updateGrammar = useCallback(
    (patch: Partial<GrammarProgressState>) => {
      const next: GrammarProgressState = { ...readSnapshotSync().grammar, ...patch };
      return store.saveGrammarState(next);
    },
    [store],
  );

  const recordMistake = useCallback(
    (input: RecordMistakeInput) => store.recordMistake(input),
    [store],
  );

  const upsertMistake = useCallback(
    (mistake: MistakeRecord) => store.upsertMistake(mistake),
    [store],
  );

  const removeMistake = useCallback((id: string) => store.removeMistake(id), [store]);

  const clearMistakes = useCallback(() => store.clearMistakes(), [store]);

  const saveDailyAggregate = useCallback(
    (agg: DailyActivityAggregate) => store.saveDailyAggregate(agg),
    [store],
  );

  const clearActivityHistory = useCallback(() => store.clearActivityHistory(), [store]);

  const resetAll = useCallback(() => store.resetAll(), [store]);

  return useMemo(
    () => ({
      store,
      updateSettings,
      updateProgress,
      upsertWord,
      removeWord,
      saveStageState,
      saveReport,
      updateGrammar,
      recordMistake,
      upsertMistake,
      removeMistake,
      clearMistakes,
      saveDailyAggregate,
      clearActivityHistory,
      resetAll,
    }),
    [
      store,
      updateSettings,
      updateProgress,
      upsertWord,
      removeWord,
      saveStageState,
      saveReport,
      updateGrammar,
      recordMistake,
      upsertMistake,
      removeMistake,
      clearMistakes,
      saveDailyAggregate,
      clearActivityHistory,
      resetAll,
    ],
  );
}

export function useSimpleStore(store: SimpleStore = localSimpleStore) {
  const [snapshot, setSnapshot] = useState<SimpleStoreSnapshot>(() => createDefaultSnapshot());

  useIsomorphicLayoutEffect(() => {
    setSnapshot(readSnapshotSync());
    return store.subscribe(() => {
      setSnapshot(readSnapshotSync());
    });
  }, [store]);

  const actions = useSimpleStoreActions(store);

  return {
    ...actions,
    snapshot,
    settings: snapshot.settings,
    progress: snapshot.progress,
    myWords: snapshot.myWords,
    stageStates: snapshot.stageStates,
    reports: snapshot.reports,
    grammar: snapshot.grammar,
    mistakes: snapshot.mistakes,
    activityEvents: snapshot.activityEvents,
    dailyAggregates: snapshot.dailyAggregates,
  };
}
