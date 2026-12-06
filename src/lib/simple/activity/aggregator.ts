import {
  DEFAULT_DAY_START_HOUR,
  buildStudyDayHoursOrder,
  formatHourLabel,
  getStudyDayKey,
  shiftDayKey,
} from "@/lib/simple/activity/day-boundary";
import {
  STUDY_AREAS,
  type ActivityEvent,
  type DailyActivityAggregate,
  type DailyHighlight,
  type DailyHourBucket,
  type DailyRuleStat,
  type DailySkillStat,
  type DailySuggestion,
  type StudyArea,
} from "@/lib/simple/activity/schemas";
import type {
  GrammarRule,
  MistakeRecord,
  MyWordRecord,
  SimpleProgress,
  SimpleSettings,
  StageReportRecord,
} from "@/lib/simple/schemas";

export function evaluateGoalResult(
  activeMinutes: number,
  goalMinutes: number,
): { goalResult: "reached" | "partly" | "not_reached"; verdictLine: string } {
  const safeGoal = Math.max(1, Math.round(goalMinutes));
  const safeMins = Math.max(0, Math.round(activeMinutes));

  if (safeMins >= safeGoal) {
    return {
      goalResult: "reached",
      verdictLine: `Goal reached: ${safeMins} of ${safeGoal} minutes studied today.`,
    };
  }
  if (safeMins >= Math.max(5, Math.round(safeGoal * 0.25))) {
    return {
      goalResult: "partly",
      verdictLine: `Partly reached: ${safeMins} of ${safeGoal} minutes completed today.`,
    };
  }
  if (safeMins > 0) {
    return {
      goalResult: "not_reached",
      verdictLine: `Just started: ${safeMins} of ${safeGoal} minutes studied today.`,
    };
  }
  return {
    goalResult: "not_reached",
    verdictLine: `Not reached: 0 of ${safeGoal} minutes logged for this day.`,
  };
}

function mapEventToSkillKey(
  ev: ActivityEvent,
): "listening" | "words" | "reading" | "grammar" | "writing" | "speaking" | "exams" {
  const raw = (ev.skill ?? ev.itemType ?? "").toLowerCase();
  if (raw.includes("listen")) return "listening";
  if (raw.includes("read")) return "reading";
  if (raw.includes("write") || raw.includes("writing")) return "writing";
  if (raw.includes("speak") || raw.includes("pron")) return "speaking";
  if (raw.includes("exam")) return "exams";
  if (
    raw.includes("word") ||
    raw.includes("vocab") ||
    ev.area === "vocabulary"
  ) {
    return "words";
  }
  if (
    ev.ruleId !== undefined &&
    ev.ruleId !== null
  ) {
    return "grammar";
  }
  if (ev.area === "listening") return "listening";
  if (ev.area === "reading") return "reading";
  if (ev.area === "writing") return "writing";
  if (ev.area === "speaking") return "speaking";
  if (ev.area === "exams") return "exams";
  return "grammar";
}

export interface AggregateDayParams {
  dayKey: string;
  events: readonly ActivityEvent[];
  settings: Pick<SimpleSettings, "dailyGoalMinutes" | "dayStartHour">;
  progress: Pick<SimpleProgress, "streakDays" | "minutesByDay">;
  myWords: readonly MyWordRecord[];
  mistakes: readonly MistakeRecord[];
  reports?: readonly StageReportRecord[];
  grammarRules?: readonly GrammarRule[];
  previousAggregates?: Record<string, DailyActivityAggregate>;
  finishedByUser?: boolean;
  nowMs?: number;
}

export function aggregateDayActivity(params: AggregateDayParams): DailyActivityAggregate {
  const {
    dayKey,
    events,
    settings,
    progress,
    myWords,
    mistakes,
    reports = [],
    grammarRules = [],
    previousAggregates = {},
    finishedByUser = false,
    nowMs = Date.now(),
  } = params;

  const dayStartHour = settings.dayStartHour ?? DEFAULT_DAY_START_HOUR;
  const dayEvents = events.filter((e) => e.dayKey === dayKey);
  const ruleTitleMap = new Map(grammarRules.map((r) => [r.id, r.titleEn]));

  const timeByAreaSec: Record<string, number> = {};
  for (const area of STUDY_AREAS) {
    if (area !== "other") {
      timeByAreaSec[area] = 0;
    }
  }

  const hourlySecMap = new Map<number, number>();
  for (const h of buildStudyDayHoursOrder(dayStartHour)) {
    hourlySecMap.set(h, 0);
  }

  let hasActiveTimeEvents = false;
  let activeTimeSumSec = 0;
  let fallbackAreaSumSec = 0;
  const completedStagesSet = new Set<string>();
  let sessionEndCount = 0;
  let stepsCompleted = 0;
  let itemsAnswered = 0;
  let itemsCorrect = 0;
  const wordsPickedSet = new Set<string>();
  const wordsAddedSet = new Set<string>();
  const wordsPracticedSet = new Set<string>();
  const wordsMovedStrongSet = new Set<string>();

  const ruleMap = new Map<
    number,
    { ruleId: number; ruleTitle: string; attempts: number; correct: number }
  >();
  const skillAccMap = new Map<string, { attempts: number; correct: number }>();

  const itemBucketMap = new Map<
    string,
    {
      label: string;
      detail: string;
      attempts: number;
      correct: number;
      ruleId?: number | null;
      word?: string | null;
    }
  >();

  let typingAccSum = 0;
  let typingWpmSum = 0;
  let typingPhrasesCount = 0;
  let writingWords = 0;
  let writingQuestionsAnswered = 0;
  let speakingSeconds = 0;
  let speakingWords = 0;
  let listeningSeconds = 0;
  let readingPages = 0;
  let mistakesCreated = 0;
  let mistakesImproved = 0;
  let mistakesFixed = 0;

  const addItemBucket = (
    key: string,
    label: string,
    detail: string,
    correct: boolean,
    meta?: { ruleId?: number | null; word?: string | null },
  ) => {
    const existing = itemBucketMap.get(key) ?? {
      label,
      detail,
      attempts: 0,
      correct: 0,
      ...(meta?.ruleId !== undefined ? { ruleId: meta.ruleId } : {}),
      ...(meta?.word !== undefined ? { word: meta.word } : {}),
    };
    existing.attempts += 1;
    if (correct) existing.correct += 1;
    itemBucketMap.set(key, existing);
  };

  for (const ev of dayEvents) {
    const localHour = new Date(ev.ts).getHours();

    if (ev.type === "active_time") {
      hasActiveTimeEvents = true;
      const sec = Math.max(0, ev.seconds ?? 0);
      activeTimeSumSec += sec;
      const area: StudyArea = ev.area === "other" ? "reading" : ev.area;
      timeByAreaSec[area] = (timeByAreaSec[area] ?? 0) + sec;
      hourlySecMap.set(localHour, (hourlySecMap.get(localHour) ?? 0) + sec);
      if (area === "listening") {
        listeningSeconds += sec;
      }
      continue;
    }

    if (ev.type === "session_end") {
      sessionEndCount += 1;
      if (ev.stageId) completedStagesSet.add(ev.stageId);
      if (ev.seconds && ev.seconds > 0) {
        fallbackAreaSumSec += ev.seconds;
      }
      continue;
    }

    if (ev.type === "step_end") {
      stepsCompleted += 1;
      continue;
    }

    if (ev.type === "listening_tick") {
      const sec = Math.max(0, ev.seconds ?? 0);
      listeningSeconds += sec;
      if (!hasActiveTimeEvents && sec > 0) {
        fallbackAreaSumSec += sec;
        timeByAreaSec["listening"] = (timeByAreaSec["listening"] ?? 0) + sec;
        hourlySecMap.set(localHour, (hourlySecMap.get(localHour) ?? 0) + sec);
      }
      continue;
    }

    if (ev.type === "reading_page") {
      readingPages += 1;
      continue;
    }

    if (ev.type === "typing_phrase") {
      typingPhrasesCount += 1;
      typingAccSum += ev.accuracyPct ?? 100;
      typingWpmSum += ev.wpm ?? 0;
      continue;
    }

    if (ev.type === "word_picked" && ev.word) {
      wordsPickedSet.add(ev.word.trim().toLowerCase());
      continue;
    }

    if (ev.type === "word_added" && ev.word) {
      wordsAddedSet.add(ev.word.trim().toLowerCase());
      continue;
    }

    if (ev.type === "word_practiced" && ev.word) {
      const clean = ev.word.trim().toLowerCase();
      wordsPracticedSet.add(clean);
      if (ev.movedToStrong) {
        wordsMovedStrongSet.add(clean);
      }
      continue;
    }

    if (ev.type === "writing_submitted") {
      writingWords += ev.wordCount ?? 0;
      writingQuestionsAnswered += ev.questionsAnswered ?? 0;
      continue;
    }

    if (ev.type === "speaking_recorded") {
      const sec = Math.max(0, ev.seconds ?? 0);
      speakingSeconds += sec;
      speakingWords += ev.wordCount ?? 0;
      if (!hasActiveTimeEvents && sec > 0) {
        fallbackAreaSumSec += sec;
        timeByAreaSec["speaking"] = (timeByAreaSec["speaking"] ?? 0) + sec;
        hourlySecMap.set(localHour, (hourlySecMap.get(localHour) ?? 0) + sec);
      }
      continue;
    }

    if (ev.type === "item_answered") {
      const isCorrect = Boolean(ev.correct);
      itemsAnswered += 1;
      if (isCorrect) itemsCorrect += 1;

      const sk = mapEventToSkillKey(ev);
      const skRec = skillAccMap.get(sk) ?? { attempts: 0, correct: 0 };
      skRec.attempts += 1;
      if (isCorrect) skRec.correct += 1;
      skillAccMap.set(sk, skRec);

      if (typeof ev.ruleId === "number") {
        const title =
          ev.ruleTitle ?? ruleTitleMap.get(ev.ruleId) ?? `Rule ${ev.ruleId}`;
        const rRec = ruleMap.get(ev.ruleId) ?? {
          ruleId: ev.ruleId,
          ruleTitle: title,
          attempts: 0,
          correct: 0,
        };
        rRec.attempts += 1;
        if (isCorrect) rRec.correct += 1;
        ruleMap.set(ev.ruleId, rRec);

        addItemBucket(
          `rule-${ev.ruleId}`,
          `Rule ${ev.ruleId}: ${title}`,
          ev.sentence ?? ev.prompt ?? title,
          isCorrect,
          { ruleId: ev.ruleId },
        );
      } else if (ev.word) {
        const cleanWord = ev.word.trim().toLowerCase();
        wordsPracticedSet.add(cleanWord);
        addItemBucket(
          `word-${cleanWord}`,
          `Word: "${cleanWord}"`,
          ev.sentence ?? ev.prompt ?? `Practiced word "${cleanWord}"`,
          isCorrect,
          { word: cleanWord },
        );
      } else if (ev.sentence || ev.prompt) {
        const text = (ev.sentence ?? ev.prompt ?? "").trim();
        addItemBucket(
          `sent-${text.slice(0, 60).toLowerCase()}`,
          `Sentence: "${text.slice(0, 56)}${text.length > 56 ? "..." : ""}"`,
          text,
          isCorrect,
        );
      }
      continue;
    }

    if (ev.type === "grammar_lab_session" && ev.ruleIds) {
      for (const rId of ev.ruleIds) {
        if (!ruleMap.has(rId)) {
          ruleMap.set(rId, {
            ruleId: rId,
            ruleTitle: ruleTitleMap.get(rId) ?? `Rule ${rId}`,
            attempts: 0,
            correct: 0,
          });
        }
      }
      continue;
    }

    if (ev.type === "exam_finished" && ev.bySkill) {
      for (const [skillKey, pct] of Object.entries(ev.bySkill)) {
        if (!skillAccMap.has(skillKey)) {
          skillAccMap.set(skillKey, {
            attempts: 1,
            correct: pct >= 70 ? 1 : 0,
          });
        }
      }
      continue;
    }

    if (ev.type === "mistake_created") {
      mistakesCreated += 1;
      continue;
    }
    if (ev.type === "mistake_improved") {
      mistakesImproved += 1;
      continue;
    }
    if (ev.type === "mistake_fixed") {
      mistakesFixed += 1;
      continue;
    }
  }

  // Also check words moved to Strong or added on this study day from store state
  for (const w of myWords) {
    const createdDay = getStudyDayKey(new Date(w.createdAt), dayStartHour);
    const updatedDay = getStudyDayKey(new Date(w.updatedAt), dayStartHour);
    if (createdDay === dayKey) {
      wordsAddedSet.add(w.word.toLowerCase());
    }
    if (updatedDay === dayKey && w.status === "Strong") {
      wordsMovedStrongSet.add(w.word.toLowerCase());
    }
  }

  const totalAreaSec = Object.values(timeByAreaSec).reduce((acc, s) => acc + s, 0);
  const rawActiveSec = hasActiveTimeEvents
    ? activeTimeSumSec
    : Math.max(fallbackAreaSumSec, totalAreaSec, (progress.minutesByDay[dayKey] ?? 0) * 60);

  const activeSeconds = Math.round(rawActiveSec);
  const activeMinutes = Math.round(activeSeconds / 60);
  const { goalResult, verdictLine } = evaluateGoalResult(
    activeMinutes,
    settings.dailyGoalMinutes,
  );

  const overallAccuracyPct =
    itemsAnswered > 0 ? Math.round((itemsCorrect / itemsAnswered) * 100) : 0;

  const grammarRulesTouched: DailyRuleStat[] = Array.from(ruleMap.values())
    .sort((a, b) => a.ruleId - b.ruleId)
    .map((r) => ({
      ruleId: r.ruleId,
      ruleTitle: r.ruleTitle,
      attempts: r.attempts,
      correct: r.correct,
      accuracyPct: r.attempts > 0 ? Math.round((r.correct / r.attempts) * 100) : 100,
    }));

  const skillAccuracy: Record<string, DailySkillStat> = {};
  for (const [k, rec] of skillAccMap.entries()) {
    skillAccuracy[k] = {
      attempts: rec.attempts,
      correct: rec.correct,
      accuracyPct: rec.attempts > 0 ? Math.round((rec.correct / rec.attempts) * 100) : 0,
    };
  }

  const bucketList = Array.from(itemBucketMap.values()).map((b) => ({
    ...b,
    accuracyPct: b.attempts > 0 ? Math.round((b.correct / b.attempts) * 100) : 0,
  }));

  const bestStrengths: DailyHighlight[] = bucketList
    .filter((b) => b.accuracyPct >= 75)
    .sort((a, b) => b.accuracyPct - a.accuracyPct || b.attempts - a.attempts)
    .slice(0, 3)
    .map((b) => ({
      label: b.label,
      detail: `${b.correct}/${b.attempts} right · ${b.detail}`,
      accuracyPct: b.accuracyPct,
      ...(b.ruleId !== undefined ? { ruleId: b.ruleId } : {}),
      ...(b.word !== undefined ? { word: b.word } : {}),
    }));

  const worstWeakSpots: DailyHighlight[] = bucketList
    .filter((b) => b.accuracyPct < 85 || b.correct < b.attempts)
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.attempts - a.attempts)
    .slice(0, 3)
    .map((b) => ({
      label: b.label,
      detail: `${b.correct}/${b.attempts} right · ${b.detail}`,
      accuracyPct: b.accuracyPct,
      ...(b.ruleId !== undefined ? { ruleId: b.ruleId } : {}),
      ...(b.word !== undefined ? { word: b.word } : {}),
    }));

  // Fallback weak spots from unresolved mistakes touched today if item buckets are empty
  if (worstWeakSpots.length === 0) {
    const todayMistakes = mistakes.filter((m) => {
      const mDay = getStudyDayKey(new Date(m.updatedAt), dayStartHour);
      return mDay === dayKey && m.status !== "Fixed";
    });
    for (const m of todayMistakes.slice(0, 3)) {
      worstWeakSpots.push({
        label: m.word
          ? `Word: "${m.word}"`
          : m.ruleId
            ? `Rule ${m.ruleId}: ${ruleTitleMap.get(m.ruleId) ?? "Grammar rule"}`
            : `Prompt: "${m.prompt.slice(0, 48)}"`,
        detail: `${m.userAnswer} -> ${m.correctAnswer}`,
        accuracyPct: 0,
        ...(m.ruleId !== null ? { ruleId: m.ruleId } : {}),
        ...(m.word !== null ? { word: m.word } : {}),
      });
    }
  }

  const typingAccuracyPct =
    typingPhrasesCount > 0 ? Math.round(typingAccSum / typingPhrasesCount) : 0;
  const typingWpm =
    typingPhrasesCount > 0 ? Math.round(typingWpmSum / typingPhrasesCount) : 0;

  const wordsPicked = wordsPickedSet.size;
  const wordsAdded = wordsAddedSet.size;
  const wordsPracticed = wordsPracticedSet.size;
  const wordsMovedToStrong = Array.from(wordsMovedStrongSet);
  const wordsLearned = new Set([...wordsAddedSet, ...wordsMovedStrongSet]).size;

  const whatImproved: string[] = [];
  if (mistakesFixed > 0) {
    whatImproved.push(`Fixed ${mistakesFixed} mistake${mistakesFixed === 1 ? "" : "s"} today.`);
  }
  if (mistakesImproved > 0) {
    whatImproved.push(
      `Improved ${mistakesImproved} mistake${mistakesImproved === 1 ? "" : "s"} toward Fixed.`,
    );
  }
  if (wordsMovedToStrong.length > 0) {
    whatImproved.push(
      `Moved ${wordsMovedToStrong.length} word${wordsMovedToStrong.length === 1 ? "" : "s"} to Strong: ${wordsMovedToStrong.slice(0, 5).join(", ")}.`,
    );
  }
  if (typingWpm > 0) {
    whatImproved.push(`Typed ${typingPhrasesCount} phrases at ${typingWpm} WPM (${typingAccuracyPct}%).`);
  }

  const whatNeedsWork: string[] = [];
  for (const w of worstWeakSpots) {
    whatNeedsWork.push(`${w.label} (${w.accuracyPct}% · ${w.detail})`);
  }
  const openMistakesToday = mistakes.filter((m) => m.status === "Open");
  if (whatNeedsWork.length < 3 && openMistakesToday.length > 0) {
    whatNeedsWork.push(
      `${openMistakesToday.length} open mistake${openMistakesToday.length === 1 ? "" : "s"} waiting in Mistakes Bank.`,
    );
  }

  // Plain-code "Tomorrow" suggestions
  const tomorrowSuggestions: DailySuggestion[] = [];
  const endOfTomorrowMs = nowMs + 86_400_000;
  const dueWordsCount = myWords.filter(
    (w) => Date.parse(w.fsrsCard.dueAt) <= endOfTomorrowMs,
  ).length;
  if (dueWordsCount > 0) {
    tomorrowSuggestions.push({
      id: "sug-due-words",
      text: `Review ${dueWordsCount} due word${dueWordsCount === 1 ? "" : "s"} in Words.`,
      route: "/words",
      metric: `${dueWordsCount} due`,
    });
  }

  const weakestRule = grammarRulesTouched
    .filter((r) => r.attempts > 0)
    .slice()
    .sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
  if (weakestRule && weakestRule.accuracyPct < 90) {
    tomorrowSuggestions.push({
      id: `sug-rule-${weakestRule.ruleId}`,
      text: `Practice Rule ${weakestRule.ruleId} (${weakestRule.ruleTitle}) — ${weakestRule.accuracyPct}% today.`,
      route: `/grammar/rule/${weakestRule.ruleId}`,
      metric: `${weakestRule.accuracyPct}%`,
    });
  }

  const activeMistakes = mistakes.filter((m) => m.status !== "Fixed");
  if (activeMistakes.length > 0) {
    const kindCounts = new Map<string, number>();
    for (const m of activeMistakes) {
      kindCounts.set(m.kind, (kindCounts.get(m.kind) ?? 0) + 1);
    }
    const topKind = Array.from(kindCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topKind) {
      tomorrowSuggestions.push({
        id: `sug-mistakes-${topKind[0]}`,
        text: `Redo ${topKind[1]} ${topKind[0]} mistake${topKind[1] === 1 ? "" : "s"} in Mistakes Bank.`,
        route: "/mistakes",
        metric: `${topKind[1]} items`,
      });
    }
  }

  const suggestedGoalMin =
    goalResult === "reached"
      ? Math.min(360, settings.dailyGoalMinutes + 15)
      : activeMinutes > 0 && activeMinutes < settings.dailyGoalMinutes
        ? Math.max(30, Math.min(settings.dailyGoalMinutes, Math.ceil((activeMinutes + 15) / 15) * 15))
        : settings.dailyGoalMinutes;
  tomorrowSuggestions.push({
    id: "sug-goal-time",
    text:
      goalResult === "reached"
        ? `Target ${suggestedGoalMin} minutes tomorrow to build on today's ${activeMinutes}m win.`
        : `Set a focused ${suggestedGoalMin}-minute session tomorrow to stay consistent.`,
    route: "/learn",
    metric: `${suggestedGoalMin}m goal`,
  });

  // Hourly timeline
  const hourlyTimeline: DailyHourBucket[] = buildStudyDayHoursOrder(dayStartHour).map((h) => {
    const sec = Math.round(hourlySecMap.get(h) ?? 0);
    return {
      hour: h,
      label: formatHourLabel(h),
      activeSeconds: sec,
      activeMinutes: Math.round(sec / 60),
    };
  });

  // Yesterday & 7-day average comparison
  const yesterdayKey = shiftDayKey(dayKey, -1);
  const yesterdayAgg = previousAggregates[yesterdayKey];
  const comparisonYesterday = yesterdayAgg
    ? {
        hasYesterdayData: true,
        activeMinutesDelta: activeMinutes - yesterdayAgg.activeMinutes,
        accuracyDelta:
          itemsAnswered > 0 && yesterdayAgg.itemsAnswered > 0
            ? overallAccuracyPct - yesterdayAgg.overallAccuracyPct
            : null,
        wordsDelta: wordsLearned - yesterdayAgg.wordsLearned,
      }
    : {
        hasYesterdayData: false,
        activeMinutesDelta: 0,
        accuracyDelta: null,
        wordsDelta: 0,
      };

  const prev7List: DailyActivityAggregate[] = [];
  for (let i = 1; i <= 7; i += 1) {
    const k = shiftDayKey(dayKey, -i);
    const agg = previousAggregates[k];
    if (agg) prev7List.push(agg);
  }

  const avgMinutes =
    prev7List.length > 0
      ? Math.round(prev7List.reduce((acc, d) => acc + d.activeMinutes, 0) / prev7List.length)
      : 0;
  const prev7WithAcc = prev7List.filter((d) => d.itemsAnswered > 0);
  const avgAccuracy =
    prev7WithAcc.length > 0
      ? Math.round(
          prev7WithAcc.reduce((acc, d) => acc + d.overallAccuracyPct, 0) / prev7WithAcc.length,
        )
      : null;
  const avgWords =
    prev7List.length > 0
      ? Math.round(prev7List.reduce((acc, d) => acc + d.wordsLearned, 0) / prev7List.length)
      : 0;

  const comparison7DayAvg = {
    daysCount: prev7List.length,
    avgMinutes,
    avgAccuracy,
    activeMinutesDelta: prev7List.length > 0 ? activeMinutes - avgMinutes : 0,
    accuracyDelta:
      prev7WithAcc.length > 0 && itemsAnswered > 0 && avgAccuracy !== null
        ? overallAccuracyPct - avgAccuracy
        : null,
    wordsDelta: prev7List.length > 0 ? wordsLearned - avgWords : 0,
  };

  // Count completed stages today from either session_end events or StageReports dated today
  const reportsToday = reports.filter(
    (r) => getStudyDayKey(new Date(r.completedAt), dayStartHour) === dayKey,
  );
  const stagesCompleted = Math.max(
    completedStagesSet.size,
    sessionEndCount,
    reportsToday.length,
  );

  return {
    dayKey,
    generatedAt: new Date(nowMs).toISOString(),
    finishedByUser,
    goalMinutes: settings.dailyGoalMinutes,
    activeMinutes,
    activeSeconds,
    goalResult,
    verdictLine,
    stagesCompleted,
    stepsCompleted,
    itemsAnswered,
    itemsCorrect,
    overallAccuracyPct,
    wordsLearned,
    wordsPicked,
    wordsAdded,
    wordsPracticed,
    wordsMovedToStrong,
    grammarRulesTouched,
    typingAccuracyPct,
    typingWpm,
    typingPhrasesCount,
    writingWords,
    writingQuestionsAnswered,
    speakingSeconds: Math.round(speakingSeconds),
    speakingMinutes: Math.round(speakingSeconds / 60),
    speakingWords,
    listeningSeconds: Math.round(listeningSeconds),
    readingPages,
    mistakesCreated,
    mistakesImproved,
    mistakesFixed,
    streakDays: progress.streakDays,
    timeByAreaSec,
    skillAccuracy,
    bestStrengths,
    worstWeakSpots,
    whatImproved,
    whatNeedsWork,
    tomorrowSuggestions,
    hourlyTimeline,
    comparisonYesterday,
    comparison7DayAvg,
  };
}
