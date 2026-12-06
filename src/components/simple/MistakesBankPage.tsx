import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  BookOpen,
  Check,
  Hammer,
  Mic,
  Play,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { loadGrammarRules, loadOxfordLevels, loadWords350 } from "@/lib/simple/data";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { explainWrongAnswer } from "@/lib/simple/explain/registry";
import { analyzeLowPronunciation } from "@/lib/simple/explain/typing-speech";
import { findGrammarRule, GRAMMAR_PATH_116 } from "@/lib/simple/grammar-path";
import type { GrammarExerciseItem } from "@/lib/simple/grammar-exercises";
import {
  applyMistakePracticeOutcome,
  buildReplayItemForMistake,
  buildSimilarRulePracticeItems,
  extractFocusWordFromMistake,
  extractSentenceBuilderData,
  formatMistakeKindLabel,
  getMistakeExplanationSummary,
  getMistakeTimesWrong,
  groupMistakes,
  inferRuleIdFromMistake,
  selectMistakePracticeQueue,
  summarizeWeakestRules,
} from "@/lib/simple/mistakes-bank";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
import {
  MISSING_EXPLANATION_TEXT,
  resolvePracticeFeedback,
  type PracticeFeedbackResolution,
} from "@/lib/simple/practice-feedback";
import type {
  GrammarRule,
  MistakeRecord,
  MistakeStatus,
  OxfordWord,
  Word350Entry,
} from "@/lib/simple/schemas";
import {
  shallowEqual,
  useSimpleStoreActions,
  useSimpleStoreSelector,
} from "@/lib/simple/store/useSimpleStore";
import { scoreSpokenWordMatch } from "@/lib/simple/typing-matcher";
import { useSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import { logActivity } from "@/lib/simple/activity/logger";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import {
  SessionWorkspaceProvider,
  type SessionFooterState,
} from "@/components/simple/SessionWorkspaceContext";
import { WordDetailDrawer } from "@/components/simple/WordDetailDrawer";
import { WordPractice, type WordDetailSubject } from "@/components/simple/WordPractice";
import { DraggableWordBuilder } from "@/components/simple/stage/DraggableWordBuilder";
import { InlineTextTypist } from "@/components/simple/stage/InlineTextTypist";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import type { MotionSetting } from "@/lib/simple/schemas";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";

type StatusFilter = "All" | MistakeStatus;
type GroupByMode = "rule" | "kind";
type SessionSize = 10 | 20 | 30;

type ActivePracticeMode =
  | { type: "bank" }
  | { type: "practice_queue"; sessionSize: SessionSize; queueIds: string[] }
  | {
      type: "similar";
      mistake: MistakeRecord;
      ruleId: number;
      items: GrammarExerciseItem[];
    }
  | {
      type: "word";
      mistake: MistakeRecord;
      word: string;
    }
  | {
      type: "builder";
      mistake: MistakeRecord;
    };

function statusBadgeStyle(status: MistakeStatus): string {
  switch (status) {
    case "Open":
      return "border-[#ff5d5d]/50 bg-[#ff5d5d]/10 text-[#ff5d5d]";
    case "Improving":
      return "border-[#ffb454]/50 bg-[#ffb454]/10 text-[#ffb454]";
    case "Fixed":
      return "border-[#2fd37a]/50 bg-[#2fd37a]/10 text-[#2fd37a]";
  }
}

export function MistakesBankPage() {
  const { mistakes, myWords, settings, grammar } = useSimpleStoreSelector(
    (s) => ({
      mistakes: s.mistakes,
      myWords: s.myWords,
      settings: s.settings,
      grammar: s.grammar,
    }),
    shallowEqual,
  );
  const { upsertMistake, removeMistake, updateSettings, updateGrammar } = useSimpleStoreActions();

  const lang = settings.uiLang;
  const [grammarRules, setGrammarRules] = useState<GrammarRule[]>([]);
  const [words350, setWords350] = useState<Word350Entry[]>([]);
  const [oxford, setOxford] = useState<OxfordWord[]>([]);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [groupBy, setGroupBy] = useState<GroupByMode>("rule");
  const [ruleFilterId, setRuleFilterId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sessionSize, setSessionSize] = useState<SessionSize>(10);
  const [mode, setMode] = useState<ActivePracticeMode>({ type: "bank" });
  const [explainMistake, setExplainMistake] = useState<MistakeRecord | null>(null);
  const [detailSubject, setDetailSubject] = useState<WordDetailSubject | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([loadGrammarRules(), loadWords350(), loadOxfordLevels()]).then(
      ([gr, w350, ox]) => {
        if (!active) return;
        setGrammarRules(gr);
        setWords350(w350);
        setOxford(ox);
      },
    );
    return () => {
      active = false;
      audioManager.stop();
    };
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      All: mistakes.length,
      Open: 0,
      Improving: 0,
      Fixed: 0,
    };
    for (const m of mistakes) {
      counts[m.status] += 1;
    }
    return counts;
  }, [mistakes]);

  const weakestRules = useMemo(
    () => summarizeWeakestRules(mistakes, grammarRules),
    [mistakes, grammarRules],
  );

  const filteredMistakes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const ruleMap = new Map(grammarRules.map((r) => [r.id, r]));

    return mistakes.filter((m) => {
      if (statusFilter !== "All" && m.status !== statusFilter) return false;
      if (ruleFilterId !== null && m.ruleId !== ruleFilterId) return false;
      if (!q) return true;
      const ruleTitle = m.ruleId !== null ? (ruleMap.get(m.ruleId)?.titleEn ?? "") : "";
      const hay = [
        m.prompt,
        m.userAnswer,
        m.correctAnswer,
        m.sourceLabel,
        m.word ?? "",
        m.why ?? "",
        m.whyWrong ?? "",
        m.whyRight ?? "",
        m.tip ?? "",
        ruleTitle,
        formatMistakeKindLabel(m.kind),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [mistakes, statusFilter, ruleFilterId, searchQuery, grammarRules]);

  const grouped = useMemo(
    () => groupMistakes(filteredMistakes, groupBy, grammarRules),
    [filteredMistakes, groupBy, grammarRules],
  );

  const startPracticeMyMistakes = () => {
    if (mistakes.length === 0) return;
    audioManager.stop();
    const queued = selectMistakePracticeQueue(mistakes, sessionSize);
    setMode({
      type: "practice_queue",
      sessionSize,
      queueIds: queued.map((m) => m.id),
    });
  };

  const handleOpenSimilar = (mistake: MistakeRecord) => {
    audioManager.stop();
    const ruleId = mistake.ruleId ?? inferRuleIdFromMistake(mistake);
    const items = buildSimilarRulePracticeItems(mistake, grammarRules, 6);
    setMode({
      type: "similar",
      mistake,
      ruleId,
      items,
    });
  };

  const handleOpenWordDrill = (mistake: MistakeRecord) => {
    audioManager.stop();
    const word = extractFocusWordFromMistake(mistake);
    setMode({
      type: "word",
      mistake,
      word,
    });
  };

  const handleOpenBuilder = (mistake: MistakeRecord) => {
    audioManager.stop();
    setMode({
      type: "builder",
      mistake,
    });
  };

  if (mode.type === "practice_queue") {
    return (
      <PracticeMistakesRunner
        queueIds={mode.queueIds}
        sessionSize={mode.sessionSize}
        mistakes={mistakes}
        grammarRules={grammarRules}
        showArabic={settings.showArabic}
        showDraftArabic={settings.showDraftArabic}
        motion={settings.motion}
        audioSpeed={settings.audioSpeed}
        uiLang={lang}
        onToggleArabic={() =>
          void updateSettings({
            showArabic: !settings.showArabic,
            showVerifiedArabic: !settings.showArabic,
          })
        }
        onUpsertMistake={upsertMistake}
        onRestartQueue={() => {
          const refreshed = selectMistakePracticeQueue(mistakes, mode.sessionSize);
          setMode({
            type: "practice_queue",
            sessionSize: mode.sessionSize,
            queueIds: refreshed.map((m) => m.id),
          });
        }}
        onExit={() => {
          audioManager.stop();
          setMode({ type: "bank" });
        }}
      />
    );
  }

  if (mode.type === "similar" && grammarRules.length > 0) {
    return (
      <SimilarRulePracticeRunner
        mistake={mode.mistake}
        ruleId={mode.ruleId}
        items={mode.items}
        grammarRules={grammarRules}
        grammarState={grammar}
        showArabic={settings.showArabic}
        showDraftArabic={settings.showDraftArabic}
        motion={settings.motion}
        uiLang={lang}
        onToggleArabic={() =>
          void updateSettings({
            showArabic: !settings.showArabic,
            showVerifiedArabic: !settings.showArabic,
          })
        }
        onSaveGrammarProgress={updateGrammar}
        onExit={() => {
          audioManager.stop();
          setMode({ type: "bank" });
        }}
      />
    );
  }

  if (mode.type === "word") {
    return (
      <MistakeWordDrillRunner
        mistake={mode.mistake}
        focusWord={mode.word}
        words350={words350}
        oxford={oxford}
        showArabic={settings.showArabic}
        motion={settings.motion}
        uiLang={lang}
        onToggleArabic={() =>
          void updateSettings({
            showArabic: !settings.showArabic,
            showVerifiedArabic: !settings.showArabic,
          })
        }
        onUpsertMistake={upsertMistake}
        onExit={() => {
          audioManager.stop();
          setMode({ type: "bank" });
        }}
      />
    );
  }

  if (mode.type === "builder") {
    return (
      <MistakeSentenceBuilderRunner
        mistake={mode.mistake}
        grammarRules={grammarRules}
        showArabic={settings.showArabic}
        showDraftArabic={settings.showDraftArabic}
        motion={settings.motion}
        audioSpeed={settings.audioSpeed}
        uiLang={lang}
        onToggleArabic={() =>
          void updateSettings({
            showArabic: !settings.showArabic,
            showVerifiedArabic: !settings.showArabic,
          })
        }
        onUpsertMistake={upsertMistake}
        onExit={() => {
          audioManager.stop();
          setMode({ type: "bank" });
        }}
      />
    );
  }

  const resolvedExplainRule = explainMistake
    ? findGrammarRule(grammarRules, explainMistake.ruleId ?? inferRuleIdFromMistake(explainMistake))
    : null;
  const explainFocusWord = explainMistake ? extractFocusWordFromMistake(explainMistake) : "";
  const explainSavedWord = myWords.find(
    (w) => w.word.toLowerCase() === explainFocusWord.toLowerCase(),
  );
  const openMistakeWordDetail = (m: MistakeRecord, wordOverride?: string) => {
    const focus = wordOverride ?? m.word ?? extractFocusWordFromMistake(m);
    if (!focus) return;
    audioManager.stop();
    const saved = myWords.find((w) => w.word.toLowerCase() === focus.toLowerCase()) ?? null;
    setDetailSubject({
      word: focus,
      pos: saved?.pos,
      meaningAr: saved?.meaningAr,
      meaningEn: saved?.meaningEn,
      examples: m.itemSnapshot?.sentence ? [m.itemSnapshot.sentence] : saved?.examples,
      source: saved?.source ?? {
        stageId: m.stageId ?? "mistakes",
        part: 1,
        stepName: "Mistakes Bank",
        ...(m.itemSnapshot?.sentence ? { sentenceText: m.itemSnapshot.sentence } : {}),
      },
      savedRecord: saved,
    });
  };

  return (
    <div className="dh-fade-up space-y-6">
      {/* Header & Practice Launcher */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div dir={lang === "ar" ? "rtl" : "ltr"}>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
            {pickUi(UI_STRINGS.nav.mistakes, lang)}
          </h1>
          <p className="mt-1 text-sm text-[#a8a2a3]">
            Every wrong answer is saved here with its rule, explanation, and replayable drill.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-[14px] border border-[#2b2728] bg-[#141112] p-1">
            {([10, 20, 30] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                aria-pressed={sessionSize === sz}
                onClick={() => setSessionSize(sz)}
                className={`dh-simple-tabular min-h-[34px] rounded-[10px] px-3 text-xs font-bold transition-colors ${
                  sessionSize === sz
                    ? "bg-[#2fd37a] text-[#072213]"
                    : "text-[#a8a2a3] hover:text-[#f4f1f0]"
                }`}
              >
                {sz} items
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={mistakes.length === 0}
            onClick={startPracticeMyMistakes}
            className={`dh-simple-btn dh-simple-btn-primary ${
              mistakes.length === 0 ? "opacity-45" : ""
            }`}
          >
            <Play className="size-4" aria-hidden="true" />
            <span>Practice my mistakes</span>
          </button>
        </div>
      </header>

      {/* Weakest rules breakdown */}
      {weakestRules.length > 0 && (
        <section className="dh-simple-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#a8a2a3]">
              Weakest rules &amp; areas ({weakestRules.length})
            </h2>
            {ruleFilterId !== null && (
              <button
                type="button"
                onClick={() => setRuleFilterId(null)}
                className="text-xs font-semibold text-[#2fd37a] hover:underline"
              >
                Clear rule filter
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {weakestRules.slice(0, 8).map((item) => {
              const selected = item.ruleId !== null && ruleFilterId === item.ruleId;
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.ruleId === null}
                  onClick={() =>
                    setRuleFilterId((prev) =>
                      item.ruleId === null ? prev : prev === item.ruleId ? null : item.ruleId,
                    )
                  }
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selected
                      ? "border-[#2fd37a] bg-[#2fd37a]/15 text-[#2fd37a]"
                      : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0] hover:border-[#2fd37a]/60"
                  }`}
                >
                  <span>{item.title}</span>
                  <span className="dh-simple-tabular rounded-full bg-[#231f21] px-2 py-0.5 text-[11px] font-bold text-[#ffb454]">
                    {item.totalCount}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Status filters, Group toggle, and Search */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(["All", "Open", "Improving", "Fixed"] as const).map((status) => (
            <button
              key={status}
              type="button"
              data-active={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className="dh-simple-pill min-h-[38px] px-3.5 text-xs"
            >
              {status} ({statusCounts[status]})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-[12px] border border-[#2b2728] bg-[#141112] p-1">
            <button
              type="button"
              aria-pressed={groupBy === "rule"}
              onClick={() => setGroupBy("rule")}
              className={`min-h-[32px] rounded-[8px] px-3 text-xs font-semibold ${
                groupBy === "rule" ? "bg-[#231f21] text-[#f4f1f0]" : "text-[#a8a2a3]"
              }`}
            >
              Group by rule
            </button>
            <button
              type="button"
              aria-pressed={groupBy === "kind"}
              onClick={() => setGroupBy("kind")}
              className={`min-h-[32px] rounded-[8px] px-3 text-xs font-semibold ${
                groupBy === "kind" ? "bg-[#231f21] text-[#f4f1f0]" : "text-[#a8a2a3]"
              }`}
            >
              Group by kind
            </button>
          </div>

          <label className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 size-4 text-[#a8a2a3]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search mistakes..."
              aria-label="Search mistakes"
              className="min-h-[40px] w-56 rounded-[12px] border border-[#2b2728] bg-[#141112] pl-9 pr-3 text-xs text-[#f4f1f0] placeholder:text-[#a8a2a3] focus:border-[#2fd37a] focus:outline-none"
            />
          </label>
        </div>
      </section>

      {/* Rule / Word Explanation Drawer Panel */}
      {explainMistake && resolvedExplainRule && (
        <section
          role="dialog"
          aria-label="Rule and word explanation"
          className="dh-simple-card dh-fade-up space-y-4 border-[#2fd37a]/50 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
                Rule {resolvedExplainRule.id} · {resolvedExplainRule.titleEn}
              </p>
              <h2 className="mt-1 text-lg font-extrabold text-[#f4f1f0]">
                {resolvedExplainRule.formula}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setExplainMistake(null)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
            >
              Close
            </button>
          </div>

          <p className="text-sm leading-relaxed text-[#a8a2a3]">{resolvedExplainRule.usage}</p>

          <div className="grid gap-2 sm:grid-cols-2">
            {resolvedExplainRule.examples.slice(0, 2).map((ex, i) => (
              <div
                key={i}
                className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-3.5 py-2.5 text-xs font-semibold text-[#f4f1f0]"
              >
                {ex.en}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/grammar/rule/$id"
              params={{ id: String(resolvedExplainRule.id) }}
              className="dh-simple-btn dh-simple-btn-primary min-h-[40px] px-4 text-xs"
            >
              Open full rule page
            </Link>
            {explainFocusWord && (
              <button
                type="button"
                onClick={() => {
                  if (explainMistake) openMistakeWordDetail(explainMistake, explainFocusWord);
                }}
                className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-4 text-xs"
              >
                Open word &ldquo;{explainSavedWord?.word ?? explainFocusWord}&rdquo;
              </button>
            )}
          </div>
        </section>
      )}

      {/* Mistakes List or Empty State */}
      {mistakes.length === 0 ? (
        <div className="dh-simple-card space-y-3 p-8 text-center">
          <p className="text-lg font-extrabold text-[#f4f1f0]">No mistakes saved yet</p>
          <p className="text-sm text-[#a8a2a3]">
            Wrong answers from grammar, word quizzes, typing, speaking, listening, and final exams
            automatically land here.
          </p>
          <Link to="/learn/level" className="dh-simple-btn dh-simple-btn-primary">
            Go to stages
          </Link>
        </div>
      ) : grouped.length === 0 ? (
        <div className="dh-simple-card space-y-2 p-6 text-center">
          <p className="text-base font-bold text-[#f4f1f0]">No matching mistakes</p>
          <p className="text-xs text-[#a8a2a3]">Try clearing your search or status filter.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <section key={group.key} className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[#2b2728] pb-2">
                <h2 className="text-sm font-extrabold text-[#f4f1f0]">
                  {group.label}{" "}
                  <span className="dh-simple-tabular text-xs font-semibold text-[#a8a2a3]">
                    ({group.items.length})
                  </span>
                </h2>
                {group.ruleId !== null && (
                  <Link
                    to="/grammar/rule/$id"
                    params={{ id: String(group.ruleId) }}
                    className="text-xs font-bold text-[#2fd37a] hover:underline"
                  >
                    Rule {group.ruleId} details
                  </Link>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {group.items.map((m) => {
                  const timesWrong = getMistakeTimesWrong(m);
                  const explanation = getMistakeExplanationSummary(m);

                  return (
                    <article
                      key={m.id}
                      data-testid={`mistake-card-${m.id}`}
                      className="dh-simple-card flex flex-col justify-between gap-4 p-4 sm:p-5"
                    >
                      <div className="space-y-2.5">
                        {/* Badges row */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeStyle(
                                m.status,
                              )}`}
                            >
                              {m.status}
                            </span>
                            <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-[11px] font-semibold text-[#a8a2a3]">
                              {formatMistakeKindLabel(m.kind)}
                            </span>
                            <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-[11px] font-medium text-[#a8a2a3]">
                              {m.sourceLabel}
                            </span>
                          </div>

                          <span className="dh-simple-tabular text-xs font-extrabold text-[#ffb454]">
                            ×{timesWrong} wrong
                          </span>
                        </div>

                        {/* Question */}
                        <p className="text-base font-bold text-[#f4f1f0]">{m.prompt}</p>

                        {/* User vs Correct answer */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
                          <span className="font-bold text-[#ff5d5d]">
                            Your answer: {m.userAnswer}
                          </span>
                          <span className="font-bold text-[#2fd37a]">
                            Correct answer: {m.correctAnswer}
                          </span>
                        </div>

                        {/* Explanation */}
                        <p className="text-xs leading-relaxed text-[#a8a2a3]">
                          <span className="font-semibold text-[#f4f1f0]">Why: </span>
                          <span>{explanation}</span>
                          {m.tip && (
                            <>
                              {" · "}
                              <span className="font-semibold text-[#ffb454]">Tip: </span>
                              <span>{m.tip}</span>
                            </>
                          )}
                        </p>
                      </div>

                      {/* 4 Required Actions + Remove */}
                      <div className="space-y-2 border-t border-[#2b2728] pt-3">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setExplainMistake(m)}
                            className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
                          >
                            <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Explain the rule</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenSimilar(m)}
                            className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
                          >
                            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Practice similar sentences</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenWordDrill(m)}
                            className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
                          >
                            <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Practice this word</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenBuilder(m)}
                            className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
                          >
                            <Hammer className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Build the sentence</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {(() => {
                            const cardFocusWord = m.word ?? extractFocusWordFromMistake(m);
                            if (!cardFocusWord) return <span />;
                            return (
                              <button
                                type="button"
                                onClick={() => openMistakeWordDetail(m, cardFocusWord)}
                                className="text-xs font-bold text-[#2fd37a] underline-offset-4 hover:underline"
                              >
                                Word details: {cardFocusWord}
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => void removeMistake(m.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#a8a2a3] hover:text-[#ff5d5d]"
                          >
                            <Trash2 className="size-3" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <WordDetailDrawer
        subject={detailSubject}
        onClose={() => setDetailSubject(null)}
        words350={words350}
        oxford={oxford}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Fullscreen "Practice my mistakes" Session (10, 20, or 30 items)            */
/* -------------------------------------------------------------------------- */

function PracticeMistakesRunner({
  queueIds,
  sessionSize,
  mistakes,
  grammarRules,
  showArabic,
  showDraftArabic,
  motion,
  audioSpeed,
  uiLang,
  onToggleArabic,
  onUpsertMistake,
  onRestartQueue,
  onExit,
}: {
  queueIds: string[];
  sessionSize: SessionSize;
  mistakes: readonly MistakeRecord[];
  grammarRules: readonly GrammarRule[];
  showArabic: boolean;
  showDraftArabic: boolean;
  motion: MotionSetting;
  audioSpeed: number;
  uiLang: "en" | "ar";
  onToggleArabic: () => void;
  onUpsertMistake: (mistake: MistakeRecord) => Promise<MistakeRecord>;
  onRestartQueue: () => void;
  onExit: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [resetSeed, setResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  const [outcomes, setOutcomes] = useState<
    Record<
      string,
      {
        isCorrect: boolean;
        nextStatus: MistakeStatus;
        userAnswer: string;
        feedback: PracticeFeedbackResolution;
      }
    >
  >({});
  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const [typingWrongTouched, setTypingWrongTouched] = useState(false);
  const [pronSayScore, setPronSayScore] = useState<number | null>(null);
  const [pronSayTranscript, setPronSayTranscript] = useState("");
  const lastArrowAtRef = useRef(0);

  const mistakeMap = useMemo(() => new Map(mistakes.map((m) => [m.id, m])), [mistakes]);
  const initialSnapshotsRef = useRef<Map<string, MistakeRecord>>(new Map());
  useMemo(() => {
    for (const id of queueIds) {
      const m = mistakeMap.get(id);
      if (m && !initialSnapshotsRef.current.has(id)) {
        initialSnapshotsRef.current.set(id, m);
      }
    }
  }, [queueIds, mistakeMap]);

  const queue = useMemo(
    () =>
      queueIds
        .map((id) => mistakeMap.get(id) ?? initialSnapshotsRef.current.get(id))
        .filter((m): m is MistakeRecord => Boolean(m)),
    [queueIds, mistakeMap],
  );

  const currentMistake = queue[idx];
  const currentOutcome = currentMistake ? outcomes[currentMistake.id] : undefined;

  const replay = useMemo(
    () => (currentMistake ? buildReplayItemForMistake(currentMistake, grammarRules) : null),
    [currentMistake, grammarRules],
  );

  const speech = useSpeechRecognition({
    continuous: false,
    interimResults: false,
    lang: "en-US",
    onFinalSegment: (segment) => {
      if (!currentMistake || !replay || replay.kind !== "pronunciation" || currentOutcome) return;
      const score = scoreSpokenWordMatch(replay.targetText, segment);
      setPronSayScore(score);
      setPronSayTranscript(segment);
      const low = analyzeLowPronunciation({
        expectedText: replay.targetText,
        transcript: segment,
        scorePct: score,
      });
      void submitOutcome(!low.isLowScore, segment.trim() || "(unclear speech)");
    },
  });

  useEffect(() => {
    setTypingWrongTouched(false);
    setPronSayScore(null);
    setPronSayTranscript("");
  }, [idx, resetSeed]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const modalOpen = confirmRestartOpen || confirmExitOpen || Boolean(footerState.modalOpen);
      const el = event.target instanceof HTMLElement ? event.target : null;
      const dir = evaluatePageArrowKey({
        key: event.key,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        targetTagName: el?.tagName ?? null,
        isTypistProxyInput: Boolean(el?.hasAttribute?.("data-dh-typist-proxy")),
        isDndGrabbed: Boolean(el?.closest?.('[data-dh-dnd-grabbed="true"]')),
        isContentEditable: Boolean(el?.isContentEditable),
        isInsideTextRole: Boolean(el?.closest?.('[role="textbox"]')),
        typingInProgress: Boolean(footerState.typingInProgress),
        modalOpen,
      });
      if (!dir) return;
      const now = Date.now();
      if (now - lastArrowAtRef.current < 500) {
        event.preventDefault();
        return;
      }
      if (dir === "next" && footerState.onPrimary && !footerState.primaryDisabled) {
        event.preventDefault();
        lastArrowAtRef.current = now;
        footerState.onPrimary();
      } else if (dir === "prev" && footerState.onBack && !footerState.backDisabled) {
        event.preventDefault();
        lastArrowAtRef.current = now;
        footerState.onBack();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [confirmRestartOpen, confirmExitOpen, footerState]);

  const submitOutcome = async (isCorrect: boolean, userAnswerRaw: string) => {
    if (!currentMistake || currentOutcome) return;
    const userAnswer = userAnswerRaw.trim() || "(empty)";
    const rule =
      currentMistake.ruleId !== null ? findGrammarRule(grammarRules, currentMistake.ruleId) : null;

    const explainer = isCorrect
      ? null
      : explainWrongAnswer({
          ruleId: currentMistake.ruleId,
          prompt: currentMistake.prompt,
          userAnswer,
          correctAnswer: currentMistake.correctAnswer,
          itemType: replay?.kind === "typing" ? "fill_gap" : (replay?.kind ?? "fill_gap"),
          context: {
            ...(rule ? { ruleTitle: rule.titleEn, formula: rule.formula } : {}),
            ...(replay?.kind === "mcq" ? { options: replay.options } : {}),
          },
        });

    const feedback = resolvePracticeFeedback({
      source: "mistakes_practice",
      itemId: currentMistake.id,
      prompt: currentMistake.prompt,
      isCorrect,
      userAnswer,
      correctAnswer: currentMistake.correctAnswer,
      moduleWhyRight: isCorrect
        ? currentMistake.tip || currentMistake.why || "Nice — remembered accurately."
        : null,
      moduleWhyWrong: !isCorrect ? currentMistake.why || currentMistake.whyWrong || null : null,
      explainer,
      isFirstAttempt: true,
    });

    const updated = applyMistakePracticeOutcome(
      currentMistake,
      isCorrect,
      new Date(),
      isCorrect ? undefined : userAnswer,
    );

    setOutcomes((prev) => ({
      ...prev,
      [currentMistake.id]: {
        isCorrect,
        nextStatus: updated.status,
        userAnswer,
        feedback,
      },
    }));

    await onUpsertMistake(updated);
    logActivity({
      type: "item_answered",
      area: "mistakes",
      ...(currentMistake.stageId ? { stageId: currentMistake.stageId } : {}),
      correct: isCorrect,
      itemType: replay?.kind ?? currentMistake.kind,
      skill: currentMistake.kind,
      ruleId: currentMistake.ruleId,
      wordId: currentMistake.wordId,
      word: currentMistake.word,
      prompt: currentMistake.prompt,
      mistakeId: currentMistake.id,
      mistakeKind: currentMistake.kind,
    });
  };

  const goNext = () => {
    audioManager.stop();
    if (idx < queue.length - 1) {
      setIdx((v) => v + 1);
    } else {
      setFinished(true);
    }
  };

  const fixedInSession = Object.values(outcomes).filter((o) => o.nextStatus === "Fixed").length;
  const improvingInSession = Object.values(outcomes).filter(
    (o) => o.nextStatus === "Improving",
  ).length;
  const openInSession = Object.values(outcomes).filter((o) => o.nextStatus === "Open").length;

  return (
    <SessionWorkspaceProvider value={workspaceContextValue}>
      <StageRoot motion={motion}>
        <StageHeader
          progressFraction={queue.length > 0 ? (idx + 1) / queue.length : 1}
          stepBadge={`Mistakes drill (${sessionSize})`}
          stepTitle={
            finished
              ? "Session complete"
              : currentMistake
                ? `${idx + 1} of ${queue.length} · ${formatMistakeKindLabel(currentMistake.kind)}`
                : "Mistakes drill"
          }
          uiLang={uiLang}
          showArabicToggle
          showArabic={showArabic}
          onToggleArabic={onToggleArabic}
          onRestart={() => setConfirmRestartOpen(true)}
          onExit={() => setConfirmExitOpen(true)}
          exitLabel={pickUi(UI_STRINGS.session.exit, uiLang)}
        />

        <StageBody centerShort>
          {finished || !currentMistake || !replay ? (
            <div className="dh-simple-card dh-fade-up mx-auto w-full max-w-lg space-y-5 p-7 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#2fd37a] text-[#072213]">
                <Check className="size-7 stroke-[3]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-extrabold text-[#f4f1f0]">Mistakes practice complete</h2>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                  <p className="dh-simple-tabular text-2xl font-extrabold text-[#2fd37a]">
                    {fixedInSession}
                  </p>
                  <p className="text-xs text-[#a8a2a3]">Fixed</p>
                </div>
                <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                  <p className="dh-simple-tabular text-2xl font-extrabold text-[#ffb454]">
                    {improvingInSession}
                  </p>
                  <p className="text-xs text-[#a8a2a3]">Improving</p>
                </div>
                <div className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-3">
                  <p className="dh-simple-tabular text-2xl font-extrabold text-[#ff5d5d]">
                    {openInSession}
                  </p>
                  <p className="text-xs text-[#a8a2a3]">Still Open</p>
                </div>
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIdx(0);
                    setOutcomes({});
                    setFinished(false);
                    setResetSeed((n) => n + 1);
                    onRestartQueue();
                  }}
                  className="dh-simple-btn dh-simple-btn-surface"
                >
                  Practice another set
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  className="dh-simple-btn dh-simple-btn-primary"
                >
                  Back to Mistakes Bank
                </button>
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-2xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusBadgeStyle(
                      currentMistake.status,
                    )}`}
                  >
                    {currentMistake.status}
                  </span>
                  <span className="text-xs text-[#a8a2a3]">{currentMistake.sourceLabel}</span>
                </div>
                <span className="dh-simple-tabular text-xs font-bold text-[#ffb454]">
                  ×{getMistakeTimesWrong(currentMistake)} wrong
                </span>
              </div>

              <h2 className="text-xl font-extrabold text-[#f4f1f0] sm:text-2xl">{replay.prompt}</h2>

              {replay.audioText && (
                <button
                  type="button"
                  onClick={() => audioManager.speakText(replay.audioText!, audioSpeed)}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[42px] px-4 text-xs"
                >
                  <Volume2 className="size-4 text-[#2fd37a]" aria-hidden="true" />
                  <span>Play audio</span>
                </button>
              )}

              {replay.kind === "mcq" && (
                <div className="grid max-w-md gap-2.5">
                  {replay.options.map((opt, oIdx) => {
                    const checked = Boolean(currentOutcome);
                    const isRight = opt === replay.correctAnswer;
                    const isPicked = currentOutcome?.userAnswer === opt;
                    const showRight = checked && isRight;
                    const showWrong = checked && isPicked && !isRight;
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={checked}
                        onClick={() => void submitOutcome(isRight, opt)}
                        className={`flex min-h-[54px] w-full items-center justify-between rounded-[14px] border px-4 text-left text-base font-semibold transition-colors ${
                          showRight
                            ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                            : showWrong
                              ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                              : "border-[#2b2728] bg-[#141112] text-[#f4f1f0] hover:bg-[#1b1819]"
                        }`}
                      >
                        <span>{opt}</span>
                        {showRight && <Check className="size-4 shrink-0" aria-hidden="true" />}
                        {showWrong && <X className="size-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {(replay.kind === "word_order" || replay.kind === "scramble") && (
                <DraggableWordBuilder
                  key={`replay-dnd-${currentMistake.id}-${resetSeed}`}
                  tokens={replay.tokens}
                  expectedTokens={replay.expectedTokens}
                  mode={replay.kind === "scramble" ? "letters" : "words"}
                  checked={Boolean(currentOutcome)}
                  motion={motion}
                  onCheckResult={(res) => void submitOutcome(res.isCorrect, res.userText)}
                />
              )}

              {replay.kind === "typing" && (
                <div className="dh-simple-card space-y-4 p-5">
                  <InlineTextTypist
                    targetText={replay.targetText}
                    resetKey={`replay-type-${currentMistake.id}-${resetSeed}`}
                    active={!currentOutcome && !confirmRestartOpen && !confirmExitOpen}
                    modalOpen={confirmRestartOpen || confirmExitOpen}
                    autoAdvanceDelayMs={0}
                    align="left"
                    ariaLabel={`Type ${replay.targetText}`}
                    textClassName="text-3xl font-extrabold tracking-tight"
                    onFirstWrongChar={() => setTypingWrongTouched(true)}
                    onComplete={() => void submitOutcome(!typingWrongTouched, replay.targetText)}
                  />
                  {!currentOutcome && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void submitOutcome(false, "(needs review)")}
                        className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3.5 text-xs"
                      >
                        Show answer
                      </button>
                    </div>
                  )}
                </div>
              )}

              {replay.kind === "pronunciation" && (
                <div className="dh-simple-card space-y-4 p-5">
                  <p className="text-3xl font-extrabold text-[#f4f1f0]">{replay.targetText}</p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => audioManager.speakText(replay.targetText, audioSpeed)}
                      className="dh-simple-btn dh-simple-btn-surface"
                    >
                      <Volume2 className="size-4 text-[#2fd37a]" aria-hidden="true" />
                      <span>Listen</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(currentOutcome)}
                      onClick={() => {
                        if (speech.listening) {
                          speech.stop();
                        } else {
                          void speech.start({ continuous: false });
                        }
                      }}
                      className={`dh-simple-btn dh-simple-btn-primary ${
                        speech.listening ? "dh-mic-pulse" : ""
                      }`}
                    >
                      <Mic className="size-4" aria-hidden="true" />
                      <span>{speech.listening ? "Listening..." : "Say it"}</span>
                    </button>
                    {!currentOutcome && (
                      <button
                        type="button"
                        onClick={() => void submitOutcome(true, replay.targetText)}
                        className="dh-simple-btn dh-simple-btn-surface text-xs"
                      >
                        Mark practiced
                      </button>
                    )}
                  </div>
                  {pronSayScore !== null && (
                    <p className="text-xs text-[#a8a2a3]">
                      Heard &ldquo;{pronSayTranscript}&rdquo; · Match {pronSayScore}%
                    </p>
                  )}
                </div>
              )}

              <PracticeFeedbackPanel
                status={currentOutcome ? (currentOutcome.isCorrect ? "correct" : "wrong") : "idle"}
                userAnswer={currentOutcome?.userAnswer ?? null}
                correctAnswer={currentMistake.correctAnswer}
                whyRight={currentOutcome?.feedback.whyRight ?? null}
                whyWrong={currentOutcome?.feedback.whyWrong ?? null}
                why={currentOutcome?.feedback.why ?? null}
                tip={currentOutcome?.feedback.tip ?? null}
                patternTag={currentOutcome?.feedback.patternTag ?? null}
                arWhy={currentOutcome?.feedback.arWhy ?? null}
                {...(currentOutcome?.feedback.arWhySource
                  ? { arWhySource: currentOutcome.feedback.arWhySource }
                  : {})}
                showArabic={showArabic}
                showDraftArabic={showDraftArabic}
                reviewLink={
                  currentMistake.ruleId !== null
                    ? {
                        to: "/grammar/rule/$id",
                        params: { id: String(currentMistake.ruleId) },
                        label: "Review the rule",
                      }
                    : null
                }
                nextLabel={idx < queue.length - 1 ? "Next mistake" : "Finish practice"}
                onNext={currentOutcome ? goNext : null}
                showNextButton={Boolean(currentOutcome)}
                idlePrompt="Answer this mistake to see instant feedback and update its status."
              />
            </div>
          )}
        </StageBody>

        {!finished && queue.length > 0 && (
          <StageFooter
            uiLang={uiLang}
            footerState={{
              backLabel: pickUi(UI_STRINGS.session.back, uiLang),
              backDisabled: idx <= 0,
              onBack: () => {
                audioManager.stop();
                setIdx((v) => Math.max(0, v - 1));
              },
              primaryLabel:
                idx < queue.length - 1
                  ? pickUi(UI_STRINGS.session.next, uiLang)
                  : "Finish practice",
              primaryDisabled: !currentOutcome,
              onPrimary: goNext,
              centerStat: `${idx + 1} of ${queue.length}`,
            }}
          />
        )}

        <SimpleConfirmDialog
          open={confirmRestartOpen}
          title={pickUi(UI_STRINGS.session.restartConfirmTitle, uiLang)}
          description={pickUi(UI_STRINGS.session.restartSimpleConfirmBody, uiLang)}
          dir={uiLang === "ar" ? "rtl" : "ltr"}
          onClose={() => setConfirmRestartOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.settings.cancel, uiLang),
              onClick: () => setConfirmRestartOpen(false),
              variant: "surface",
            },
            {
              label: pickUi(UI_STRINGS.session.yesRestart, uiLang),
              onClick: () => {
                audioManager.stop();
                setConfirmRestartOpen(false);
                setIdx(0);
                setOutcomes({});
                setFinished(false);
                setResetSeed((n) => n + 1);
                onRestartQueue();
              },
              variant: "danger",
            },
          ]}
        />

        <SimpleConfirmDialog
          open={confirmExitOpen}
          title="Leave mistakes practice?"
          description="Your updated mistake progress has already been saved."
          dir={uiLang === "ar" ? "rtl" : "ltr"}
          onClose={() => setConfirmExitOpen(false)}
          actions={[
            {
              label: "Stay",
              onClick: () => setConfirmExitOpen(false),
              variant: "surface",
            },
            {
              label: "Exit to Mistakes Bank",
              onClick: () => {
                setConfirmExitOpen(false);
                onExit();
              },
              variant: "primary",
            },
          ]}
        />
      </StageRoot>
    </SessionWorkspaceProvider>
  );
}

/* -------------------------------------------------------------------------- */
/* Fullscreen Action: "Practice similar sentences"                            */
/* -------------------------------------------------------------------------- */

function SimilarRulePracticeRunner({
  ruleId,
  items,
  grammarRules,
  grammarState,
  showArabic,
  showDraftArabic,
  motion,
  uiLang,
  onToggleArabic,
  onSaveGrammarProgress,
  onExit,
}: {
  mistake: MistakeRecord;
  ruleId: number;
  items: readonly GrammarExerciseItem[];
  grammarRules: readonly GrammarRule[];
  grammarState: Parameters<typeof StageStep6Grammar>[0]["grammarState"];
  showArabic: boolean;
  showDraftArabic: boolean;
  motion: MotionSetting;
  uiLang: "en" | "ar";
  onToggleArabic: () => void;
  onSaveGrammarProgress: Parameters<typeof StageStep6Grammar>[0]["onSaveGrammarProgress"];
  onExit: () => void;
}) {
  const [resetSeed, setResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const rule = findGrammarRule(grammarRules, ruleId);
  const introNode = GRAMMAR_PATH_116.find((n) => n.primaryRuleId === rule.id && n.kind === "intro");

  return (
    <SessionWorkspaceProvider value={workspaceContextValue}>
      <StageRoot motion={motion}>
        <StageHeader
          progressFraction={0.5}
          stepBadge={`Similar sentences · Rule ${rule.id}`}
          stepTitle={`${rule.titleEn} (${items.length} items)`}
          uiLang={uiLang}
          showArabicToggle
          showArabic={showArabic}
          onToggleArabic={onToggleArabic}
          onRestart={() => setConfirmRestartOpen(true)}
          onExit={onExit}
          exitLabel="Back to Mistakes Bank"
        />

        <StageBody>
          <StageStep6Grammar
            key={`similar-${rule.id}-${resetSeed}`}
            grammarStageId={introNode?.stageId ?? 1}
            grammarRules={grammarRules}
            grammarState={grammarState}
            showArabic={showArabic}
            showDraftArabic={showDraftArabic}
            overrideKind="review"
            initialShowingIntro={false}
            exercisesOverride={items}
            sourcePrefix={`Similar rule ${rule.id}`}
            onSaveGrammarProgress={onSaveGrammarProgress}
            onRecordCounts={() => {}}
            onBackStep={onExit}
            onCompleteStep={onExit}
          />
        </StageBody>

        <StageFooter
          footerState={footerState}
          uiLang={uiLang}
          fallbackStat={`Rule ${rule.id} · ${items.length} items`}
        />

        <SimpleConfirmDialog
          open={confirmRestartOpen}
          title={pickUi(UI_STRINGS.session.restartConfirmTitle, uiLang)}
          description={pickUi(UI_STRINGS.session.restartSimpleConfirmBody, uiLang)}
          dir={uiLang === "ar" ? "rtl" : "ltr"}
          onClose={() => setConfirmRestartOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.settings.cancel, uiLang),
              onClick: () => setConfirmRestartOpen(false),
              variant: "surface",
            },
            {
              label: pickUi(UI_STRINGS.session.yesRestart, uiLang),
              onClick: () => {
                audioManager.stop();
                setConfirmRestartOpen(false);
                setResetSeed((n) => n + 1);
              },
              variant: "danger",
            },
          ]}
        />
      </StageRoot>
    </SessionWorkspaceProvider>
  );
}

/* -------------------------------------------------------------------------- */
/* Fullscreen Action: "Practice this word"                                    */
/* -------------------------------------------------------------------------- */

function MistakeWordDrillRunner({
  mistake,
  focusWord,
  words350,
  oxford,
  showArabic,
  motion,
  uiLang,
  onToggleArabic,
  onUpsertMistake,
  onExit,
}: {
  mistake: MistakeRecord;
  focusWord: string;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  showArabic: boolean;
  motion: MotionSetting;
  uiLang: "en" | "ar";
  onToggleArabic: () => void;
  onUpsertMistake: (m: MistakeRecord) => Promise<MistakeRecord>;
  onExit: () => void;
}) {
  const [resetSignal, setResetSignal] = useState(0);
  const subject: WordDetailSubject = useMemo(
    () => ({
      word: focusWord,
      examples: mistake.itemSnapshot?.sentence
        ? [mistake.itemSnapshot.sentence]
        : [mistake.correctAnswer],
      source: {
        stageId: mistake.stageId ?? "mistakes",
        part: 1,
        stepName: "Mistakes Bank",
        ...(mistake.itemSnapshot?.sentence ? { sentenceText: mistake.itemSnapshot.sentence } : {}),
      },
    }),
    [focusWord, mistake],
  );

  return (
    <StageRoot motion={motion}>
      <StageHeader
        progressFraction={1}
        stepBadge="Practice this word"
        stepTitle={focusWord}
        uiLang={uiLang}
        showArabicToggle
        showArabic={showArabic}
        onToggleArabic={onToggleArabic}
        onRestart={() => {
          audioManager.stop();
          setResetSignal((n) => n + 1);
        }}
        onExit={onExit}
        exitLabel="Back to Mistakes Bank"
      />

      <StageBody centerShort>
        <div className="mx-auto w-full max-w-2xl space-y-5">
          <WordPractice
            subject={subject}
            layout="drawer"
            words350={words350}
            oxford={oxford}
            resetSignal={resetSignal}
            onPracticeOutcome={(isCorrect, userAnswer) => {
              logActivity({
                type: "item_answered",
                area: "mistakes",
                ...(mistake.stageId ? { stageId: mistake.stageId } : {}),
                correct: isCorrect,
                itemType: mistake.kind,
                skill: mistake.kind,
                ruleId: mistake.ruleId,
                wordId: mistake.wordId,
                word: focusWord,
                prompt: mistake.prompt,
                mistakeId: mistake.id,
                mistakeKind: mistake.kind,
              });
              void onUpsertMistake(
                applyMistakePracticeOutcome(
                  mistake,
                  isCorrect,
                  new Date(),
                  isCorrect ? undefined : userAnswer,
                ),
              );
            }}
          />
        </div>
      </StageBody>

      <StageFooter
        uiLang={uiLang}
        footerState={{
          backLabel: "Back to Mistakes Bank",
          onBack: onExit,
          primaryLabel: "Done",
          onPrimary: onExit,
          centerStat: focusWord,
        }}
      />
    </StageRoot>
  );
}

/* -------------------------------------------------------------------------- */
/* Fullscreen Action: "Build the sentence" (DraggableWordBuilder)             */
/* -------------------------------------------------------------------------- */

function MistakeSentenceBuilderRunner({
  mistake,
  grammarRules,
  showArabic,
  showDraftArabic,
  motion,
  audioSpeed,
  uiLang,
  onToggleArabic,
  onUpsertMistake,
  onExit,
}: {
  mistake: MistakeRecord;
  grammarRules: readonly GrammarRule[];
  showArabic: boolean;
  showDraftArabic: boolean;
  motion: MotionSetting;
  audioSpeed: number;
  uiLang: "en" | "ar";
  onToggleArabic: () => void;
  onUpsertMistake: (m: MistakeRecord) => Promise<MistakeRecord>;
  onExit: () => void;
}) {
  const builderData = useMemo(() => extractSentenceBuilderData(mistake), [mistake]);
  const [resetSeed, setResetSeed] = useState(0);
  const [attempt, setAttempt] = useState<{
    isCorrect: boolean;
    userAnswer: string;
    feedback: PracticeFeedbackResolution;
  } | null>(null);

  const rule = mistake.ruleId !== null ? findGrammarRule(grammarRules, mistake.ruleId) : null;

  return (
    <StageRoot motion={motion}>
      <StageHeader
        progressFraction={1}
        stepBadge="Build the sentence"
        stepTitle={mistake.sourceLabel}
        uiLang={uiLang}
        showArabicToggle
        showArabic={showArabic}
        onToggleArabic={onToggleArabic}
        onRestart={() => {
          setAttempt(null);
          setResetSeed((n) => n + 1);
        }}
        onExit={onExit}
        exitLabel="Back to Mistakes Bank"
      />

      <StageBody centerShort>
        <div className="mx-auto w-full max-w-2xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-[#f4f1f0] sm:text-2xl">
              {builderData.prompt}
            </h2>
            <button
              type="button"
              onClick={() => audioManager.speakText(builderData.sentence, audioSpeed)}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              <Volume2 className="size-4 text-[#2fd37a]" aria-hidden="true" />
              <span>Listen</span>
            </button>
          </div>

          <DraggableWordBuilder
            key={`builder-${mistake.id}-${resetSeed}`}
            tokens={builderData.tokens}
            expectedTokens={builderData.expectedTokens}
            mode={builderData.mode}
            checked={Boolean(attempt)}
            motion={motion}
            onCheckResult={(res) => {
              const feedback = resolvePracticeFeedback({
                source: "mistakes_builder",
                itemId: `builder-${mistake.id}`,
                prompt: builderData.prompt,
                isCorrect: res.isCorrect,
                userAnswer: res.userText,
                correctAnswer: builderData.correctText,
                moduleWhyRight:
                  res.isCorrect && rule
                    ? `${rule.titleEn}: ${rule.formula}`
                    : res.isCorrect
                      ? "Built in the exact order."
                      : null,
                moduleWhyWrong: !res.isCorrect
                  ? (mistake.why ?? mistake.whyWrong ?? MISSING_EXPLANATION_TEXT)
                  : null,
                isFirstAttempt: true,
              });
              setAttempt({ isCorrect: res.isCorrect, userAnswer: res.userText, feedback });
              logActivity({
                type: "item_answered",
                area: "mistakes",
                ...(mistake.stageId ? { stageId: mistake.stageId } : {}),
                correct: res.isCorrect,
                itemType: builderData.mode === "letters" ? "scramble" : "word_order",
                skill: mistake.kind,
                ruleId: mistake.ruleId,
                wordId: mistake.wordId,
                word: mistake.word,
                prompt: builderData.prompt,
                mistakeId: mistake.id,
                mistakeKind: mistake.kind,
              });
              void onUpsertMistake(
                applyMistakePracticeOutcome(
                  mistake,
                  res.isCorrect,
                  new Date(),
                  res.isCorrect ? undefined : res.userText,
                ),
              );
            }}
          />

          <PracticeFeedbackPanel
            status={attempt ? (attempt.isCorrect ? "correct" : "wrong") : "idle"}
            userAnswer={attempt?.userAnswer ?? null}
            correctAnswer={builderData.correctText}
            whyRight={attempt?.feedback.whyRight ?? null}
            whyWrong={attempt?.feedback.whyWrong ?? null}
            why={attempt?.feedback.why ?? null}
            tip={attempt?.feedback.tip ?? null}
            showArabic={showArabic}
            showDraftArabic={showDraftArabic}
            reviewLink={
              mistake.ruleId !== null
                ? {
                    to: "/grammar/rule/$id",
                    params: { id: String(mistake.ruleId) },
                    label: "Review the rule",
                  }
                : null
            }
            nextLabel="Done"
            onNext={attempt ? onExit : null}
            showNextButton={Boolean(attempt)}
            idlePrompt="Arrange all tiles in order and press Check."
          />
        </div>
      </StageBody>

      <StageFooter
        uiLang={uiLang}
        footerState={{
          backLabel: "Back to Mistakes Bank",
          onBack: onExit,
          primaryLabel: attempt ? "Done" : "Check first",
          primaryDisabled: !attempt,
          onPrimary: onExit,
          centerStat: builderData.mode === "letters" ? "Word builder" : "Sentence builder",
        }}
      />
    </StageRoot>
  );
}
