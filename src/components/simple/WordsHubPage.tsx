import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Search, Trash2, Volume2, X } from "lucide-react";
import { loadOxfordLevels, loadWords350 } from "@/lib/simple/data";
import type {
  MyWordRecord,
  OxfordWord,
  Word350Entry,
  Word350Pos,
  WordStatus,
} from "@/lib/simple/schemas";
import {
  shallowEqual,
  useSimpleStoreActions,
  useSimpleStoreSelector,
} from "@/lib/simple/store/useSimpleStore";
import type { RecordMistakeInput } from "@/lib/simple/store/types";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { resolveDisplayArabic } from "@/lib/simple/arabic";
import { extractFocusWordFromMistake } from "@/lib/simple/mistakes-bank";
import {
  buildWordQuizQuestion,
  createMyWordRecord,
  deriveWordStatus,
  formatWordSourceTag,
  rateMyWordWithFsrs,
} from "@/lib/simple/word-bank";
import {
  MISSING_EXPLANATION_TEXT,
  resolvePracticeFeedback,
  type PracticeFeedbackResolution,
} from "@/lib/simple/practice-feedback";
import { explainWrongAnswer } from "@/lib/simple/explain/registry";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import { WordDetailDrawer } from "@/components/simple/WordDetailDrawer";
import type { WordDetailSubject } from "@/components/simple/WordPractice";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

type WordsTab = "my_words" | "list_350" | "oxford" | "mistakes";
type StatusFilter = "All" | WordStatus;

const PAGE_SIZE = 40;

const POS_SECTION_LABELS: Record<Word350Pos, string> = {
  core: "Core 100",
  noun: "Nouns 100",
  verb: "Verbs 100",
  adjective: "Adjectives 50",
};

const POS_SECTIONS: Array<{ key: "all" | Word350Pos; label: string }> = [
  { key: "all", label: "All" },
  { key: "core", label: "Core 100" },
  { key: "noun", label: "Nouns 100" },
  { key: "verb", label: "Verbs 100" },
  { key: "adjective", label: "Adjectives 50" },
];

export function WordsHubPage() {
  const { myWords, mistakes, settings, minutesByDay } = useSimpleStoreSelector(
    (s) => ({
      myWords: s.myWords,
      mistakes: s.mistakes,
      settings: s.settings,
      minutesByDay: s.progress.minutesByDay,
    }),
    shallowEqual,
  );
  const { upsertWord, updateSettings, recordMistake, removeMistake, clearMistakes } =
    useSimpleStoreActions();
  const lang = settings.uiLang;

  const [tab, setTab] = useState<WordsTab>("my_words");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [posSection, setPosSection] = useState<"all" | Word350Pos>("all");
  const [cefrFilter, setCefrFilter] = useState<"All" | "A1" | "A2" | "B1" | "B2">("All");
  const [search350, setSearch350] = useState("");
  const [searchOxford, setSearchOxford] = useState("");
  const [detailSubject, setDetailSubject] = useState<WordDetailSubject | null>(null);
  const [myWordsLimit, setMyWordsLimit] = useState(PAGE_SIZE);
  const [list350Limit, setList350Limit] = useState(PAGE_SIZE);
  const [oxfordLimit, setOxfordLimit] = useState(PAGE_SIZE);
  const [reviewingDue, setReviewingDue] = useState(false);
  const [quizzing350, setQuizzing350] = useState(false);
  const [deckIdx, setDeckIdx] = useState(0);
  const [deckResetSeed, setDeckResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);

  const [words350, setWords350] = useState<Word350Entry[]>([]);
  const [oxford, setOxford] = useState<OxfordWord[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.all([loadWords350(), loadOxfordLevels()]).then(([w350, ox]) => {
      if (!active) return;
      setWords350(w350);
      setOxford(ox);
    });
    const onPageHide = () => {
      flushActivityQueueSync();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      active = false;
      window.removeEventListener("pagehide", onPageHide);
      audioManager.stop();
      flushActivityQueueSync();
    };
  }, []);

  // Single-pass indexing & status grouping for saved words
  const myWordIndex = useMemo(() => {
    type Enriched = MyWordRecord & { computedStatus: WordStatus };
    const byStatus: Record<StatusFilter, Enriched[]> = {
      All: [],
      New: [],
      Learning: [],
      Strong: [],
      Due: [],
    };
    const dueWords: Enriched[] = [];
    const savedSet = new Set<string>();
    const byWordLower = new Map<string, MyWordRecord>();

    for (const w of myWords) {
      const computedStatus = deriveWordStatus(w);
      const enriched: Enriched = { ...w, computedStatus };
      byStatus.All.push(enriched);
      byStatus[computedStatus].push(enriched);
      if (computedStatus === "Due" || computedStatus === "New") {
        dueWords.push(enriched);
      }
      const lower = w.word.toLowerCase();
      savedSet.add(lower);
      if (!byWordLower.has(lower)) {
        byWordLower.set(lower, w);
      }
    }

    const statusCounts: Record<StatusFilter, number> = {
      All: byStatus.All.length,
      New: byStatus.New.length,
      Learning: byStatus.Learning.length,
      Strong: byStatus.Strong.length,
      Due: byStatus.Due.length,
    };

    return {
      byStatus,
      dueWords,
      statusCounts,
      savedSet,
      byWordLower,
    };
  }, [myWords]);

  const words350ByPos = useMemo(() => {
    const map = new Map<Word350Pos, Word350Entry[]>();
    for (const entry of words350) {
      let bucket = map.get(entry.pos);
      if (!bucket) {
        bucket = [];
        map.set(entry.pos, bucket);
      }
      bucket.push(entry);
    }
    return map;
  }, [words350]);

  const oxfordByCefr = useMemo(() => {
    const map = new Map<string, OxfordWord[]>();
    for (const item of oxford) {
      let bucket = map.get(item.cefr);
      if (!bucket) {
        bucket = [];
        map.set(item.cefr, bucket);
      }
      bucket.push(item);
    }
    return map;
  }, [oxford]);

  const dueWords = myWordIndex.dueWords;
  const filteredMyWords = myWordIndex.byStatus[statusFilter];
  const sectionWords350 = useMemo(
    () => (posSection === "all" ? words350 : (words350ByPos.get(posSection) ?? [])),
    [posSection, words350, words350ByPos],
  );

  const filtered350All = useMemo(() => {
    const q = search350.trim().toLowerCase();
    if (!q) return sectionWords350;
    return sectionWords350.filter(
      (entry) =>
        entry.word.toLowerCase().includes(q) ||
        entry.pos.toLowerCase().includes(q) ||
        (entry.exampleEn?.toLowerCase().includes(q) ?? false),
    );
  }, [sectionWords350, search350]);

  const visible350 = useMemo(
    () => filtered350All.slice(0, list350Limit),
    [filtered350All, list350Limit],
  );

  const todayNew350 = useMemo(() => {
    const unlearned = sectionWords350.filter(
      (w) => !myWordIndex.savedSet.has(w.word.toLowerCase()),
    );
    const pool = unlearned.length > 0 ? unlearned : sectionWords350;
    return pool.slice(0, 10);
  }, [sectionWords350, myWordIndex.savedSet]);

  const learned350Count = useMemo(() => {
    let count = 0;
    for (const w of words350) {
      if (myWordIndex.savedSet.has(w.word.toLowerCase())) count += 1;
    }
    return count;
  }, [words350, myWordIndex.savedSet]);

  const studyDayCount = Math.max(1, Object.keys(minutesByDay).length);

  const filteredOxfordAll = useMemo(() => {
    const base = cefrFilter === "All" ? oxford : (oxfordByCefr.get(cefrFilter) ?? []);
    const q = searchOxford.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (ox) => ox.word.toLowerCase().includes(q) || ox.pos.toLowerCase().includes(q),
    );
  }, [cefrFilter, oxford, oxfordByCefr, searchOxford]);

  const visibleOxford = useMemo(
    () => filteredOxfordAll.slice(0, oxfordLimit),
    [filteredOxfordAll, oxfordLimit],
  );

  const statusFilterLabel = (s: StatusFilter) => {
    switch (s) {
      case "All":
        return pickUi(UI_STRINGS.words.all, lang);
      case "New":
        return pickUi(UI_STRINGS.words.newStatus, lang);
      case "Learning":
        return pickUi(UI_STRINGS.words.learningStatus, lang);
      case "Strong":
        return pickUi(UI_STRINGS.words.strongStatus, lang);
      case "Due":
        return pickUi(UI_STRINGS.words.dueStatus, lang);
    }
  };

  if (quizzing350 && todayNew350.length > 0) {
    const safeIdx = Math.max(0, Math.min(todayNew350.length - 1, deckIdx));
    const entry = todayNew350[safeIdx] ?? todayNew350[0]!;
    const existing = myWordIndex.byWordLower.get(entry.word.toLowerCase());
    const record =
      existing ??
      createMyWordRecord({
        word: entry.word,
        pos: entry.pos,
        meaningAr: entry.arMeaning ?? null,
        examples: entry.exampleEn ? [entry.exampleEn] : [],
        source: {
          stageId: "350-list",
          part: 1,
          stepName: "350 List",
          sentenceText: entry.exampleEn ?? undefined,
        },
      });

    return (
      <StageRoot motion={settings.motion}>
        <StageHeader
          progressFraction={(safeIdx + 1) / todayNew350.length}
          stepBadge={pickUi(UI_STRINGS.words.list350Tab, lang)}
          stepTitle={pickUi(UI_STRINGS.words.todayNewWords, lang)}
          uiLang={lang}
          showArabicToggle
          showArabic={settings.showArabic}
          onToggleArabic={() =>
            void updateSettings({
              showArabic: !settings.showArabic,
              showVerifiedArabic: !settings.showArabic,
            })
          }
          onRestart={() => setConfirmRestartOpen(true)}
          onExit={() => {
            audioManager.stop();
            setQuizzing350(false);
          }}
        />

        <StageBody centerShort>
          <div className="mx-auto w-full max-w-2xl">
            <DueReviewCard
              key={`quiz350-${deckResetSeed}-${record.word}-${safeIdx}`}
              wordRecord={record}
              words350={words350}
              oxford={oxford}
              myWords={myWords}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              isSavedWord={Boolean(existing)}
              onRecordMistake={recordMistake}
              onReviewLinkClick={() => {
                audioManager.stop();
                setQuizzing350(false);
              }}
              onRate={async (rating) => {
                const nextRec = rateMyWordWithFsrs(record, rating);
                await upsertWord(nextRec);
                logActivity({
                  type: "word_practiced",
                  area: "vocabulary",
                  word: record.word,
                  movedToStrong:
                    (existing?.status ?? record.status) !== "Strong" && nextRec.status === "Strong",
                });
                if (safeIdx < todayNew350.length - 1) {
                  setDeckIdx(safeIdx + 1);
                } else {
                  audioManager.stop();
                  setQuizzing350(false);
                }
              }}
            />
          </div>
        </StageBody>

        <StageFooter
          uiLang={lang}
          footerState={{
            backLabel: pickUi(UI_STRINGS.session.back, lang),
            backDisabled: safeIdx <= 0,
            onBack: () => {
              audioManager.stop();
              setDeckIdx(Math.max(0, safeIdx - 1));
            },
            primaryLabel: pickUi(UI_STRINGS.session.next, lang),
            onPrimary: () => {
              audioManager.stop();
              if (safeIdx < todayNew350.length - 1) {
                setDeckIdx(safeIdx + 1);
              } else {
                setQuizzing350(false);
              }
            },
            pageIndex: safeIdx,
            totalPages: todayNew350.length,
            onJumpPage: (i) => {
              audioManager.stop();
              setDeckIdx(i);
            },
            centerStat: `${safeIdx + 1} of ${todayNew350.length}`,
          }}
        />

        <SimpleConfirmDialog
          open={confirmRestartOpen}
          title={pickUi(UI_STRINGS.session.restartConfirmTitle, lang)}
          description={pickUi(UI_STRINGS.session.restartSimpleConfirmBody, lang)}
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClose={() => setConfirmRestartOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.settings.cancel, lang),
              onClick: () => setConfirmRestartOpen(false),
              variant: "surface",
            },
            {
              label: pickUi(UI_STRINGS.session.yesRestart, lang),
              onClick: () => {
                audioManager.stop();
                setConfirmRestartOpen(false);
                setDeckIdx(0);
                setDeckResetSeed((n) => n + 1);
              },
              variant: "danger",
            },
          ]}
        />
      </StageRoot>
    );
  }

  if (reviewingDue && dueWords.length > 0) {
    const safeIdx = Math.max(0, Math.min(dueWords.length - 1, deckIdx));
    const target = dueWords[safeIdx] ?? dueWords[0]!;

    return (
      <StageRoot motion={settings.motion}>
        <StageHeader
          progressFraction={(safeIdx + 1) / dueWords.length}
          stepBadge="FSRS Review"
          stepTitle={`${pickUi(UI_STRINGS.words.reviewDue, lang)} (${dueWords.length})`}
          uiLang={lang}
          showArabicToggle
          showArabic={settings.showArabic}
          onToggleArabic={() =>
            void updateSettings({
              showArabic: !settings.showArabic,
              showVerifiedArabic: !settings.showArabic,
            })
          }
          onRestart={() => setConfirmRestartOpen(true)}
          onExit={() => {
            audioManager.stop();
            setReviewingDue(false);
          }}
          exitLabel={pickUi(UI_STRINGS.words.backToAllWords, lang)}
        />

        <StageBody centerShort>
          <div className="mx-auto w-full max-w-2xl">
            <DueReviewCard
              key={`due-${deckResetSeed}-${target.id}-${safeIdx}`}
              wordRecord={target}
              words350={words350}
              oxford={oxford}
              myWords={myWords}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              isSavedWord={true}
              onRecordMistake={recordMistake}
              onReviewLinkClick={() => {
                audioManager.stop();
                setReviewingDue(false);
              }}
              onRate={async (rating) => {
                const nextRec = rateMyWordWithFsrs(target, rating);
                await upsertWord(nextRec);
                logActivity({
                  type: "word_practiced",
                  area: "vocabulary",
                  word: target.word,
                  movedToStrong: target.status !== "Strong" && nextRec.status === "Strong",
                });
                if (safeIdx < dueWords.length - 1) {
                  setDeckIdx(safeIdx + 1);
                } else {
                  audioManager.stop();
                  setReviewingDue(false);
                }
              }}
            />
          </div>
        </StageBody>

        <StageFooter
          uiLang={lang}
          footerState={{
            backLabel: pickUi(UI_STRINGS.session.back, lang),
            backDisabled: safeIdx <= 0,
            onBack: () => {
              audioManager.stop();
              setDeckIdx(Math.max(0, safeIdx - 1));
            },
            primaryLabel: pickUi(UI_STRINGS.session.next, lang),
            onPrimary: () => {
              audioManager.stop();
              if (safeIdx < dueWords.length - 1) {
                setDeckIdx(safeIdx + 1);
              } else {
                setReviewingDue(false);
              }
            },
            pageIndex: safeIdx,
            totalPages: dueWords.length,
            onJumpPage: (i) => {
              audioManager.stop();
              setDeckIdx(i);
            },
            centerStat: `${safeIdx + 1} of ${dueWords.length}`,
          }}
        />

        <SimpleConfirmDialog
          open={confirmRestartOpen}
          title={pickUi(UI_STRINGS.session.restartConfirmTitle, lang)}
          description={pickUi(UI_STRINGS.session.restartSimpleConfirmBody, lang)}
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClose={() => setConfirmRestartOpen(false)}
          actions={[
            {
              label: pickUi(UI_STRINGS.settings.cancel, lang),
              onClick: () => setConfirmRestartOpen(false),
              variant: "surface",
            },
            {
              label: pickUi(UI_STRINGS.session.yesRestart, lang),
              onClick: () => {
                audioManager.stop();
                setConfirmRestartOpen(false);
                setDeckIdx(0);
                setDeckResetSeed((n) => n + 1);
              },
              variant: "danger",
            },
          ]}
        />
      </StageRoot>
    );
  }

  return (
    <div className="dh-fade-up space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div dir={lang === "ar" ? "rtl" : "ltr"}>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
            {pickUi(UI_STRINGS.words.myWordsTab, lang)}
          </h1>
          <p className="mt-1 text-sm text-[#a8a2a3]">{pickUi(UI_STRINGS.words.subtitle, lang)}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            dir={lang === "ar" ? "rtl" : "ltr"}
            data-active={tab === "my_words"}
            onClick={() => {
              audioManager.stop();
              setTab("my_words");
            }}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            {pickUi(UI_STRINGS.words.myWordsTab, lang)} ({myWords.length})
          </button>
          <button
            type="button"
            dir={lang === "ar" ? "rtl" : "ltr"}
            data-active={tab === "list_350"}
            onClick={() => {
              audioManager.stop();
              setTab("list_350");
            }}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            {pickUi(UI_STRINGS.words.list350Tab, lang)}
          </button>
          <button
            type="button"
            dir={lang === "ar" ? "rtl" : "ltr"}
            data-active={tab === "oxford"}
            onClick={() => {
              audioManager.stop();
              setTab("oxford");
            }}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            {pickUi(UI_STRINGS.words.oxfordTab, lang)}
          </button>
          <button
            type="button"
            dir={lang === "ar" ? "rtl" : "ltr"}
            data-active={tab === "mistakes"}
            onClick={() => {
              audioManager.stop();
              setTab("mistakes");
            }}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            Mistakes ({mistakes.length})
          </button>
        </div>
      </header>

      {tab === "my_words" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(["All", "New", "Learning", "Strong", "Due"] as const).map((status) => {
                const count = myWordIndex.statusCounts[status];
                return (
                  <button
                    key={status}
                    type="button"
                    dir={lang === "ar" ? "rtl" : "ltr"}
                    data-active={statusFilter === status}
                    onClick={() => {
                      setStatusFilter(status);
                      setMyWordsLimit(PAGE_SIZE);
                    }}
                    className="dh-simple-pill min-h-[38px] px-3.5 text-xs"
                  >
                    {statusFilterLabel(status)} {count > 0 ? count : ""}
                  </button>
                );
              })}
            </div>

            {dueWords.length > 0 && (
              <button
                type="button"
                dir={lang === "ar" ? "rtl" : "ltr"}
                onClick={() => {
                  audioManager.stop();
                  setDeckIdx(0);
                  setDeckResetSeed((n) => n + 1);
                  setReviewingDue(true);
                }}
                className="dh-simple-btn dh-simple-btn-primary"
              >
                {pickUi(UI_STRINGS.words.reviewDue, lang)} ({dueWords.length})
              </button>
            )}
          </div>

          {filteredMyWords.length === 0 ? (
            <div className="dh-simple-card space-y-3 p-6 text-center">
              <p className="text-base font-bold text-[#f4f1f0]">
                {myWords.length === 0
                  ? "No saved words yet"
                  : `No words in "${statusFilter}" right now`}
              </p>
              <p className="text-xs text-[#a8a2a3]">
                Pick words during Step 3 of any stage to save them here with their story sentence.
              </p>
              <Link to="/learn/level" className="dh-simple-btn dh-simple-btn-primary">
                {pickUi(UI_STRINGS.level.title, lang)}
              </Link>
            </div>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                {filteredMyWords.slice(0, myWordsLimit).map((item) => {
                  const computedStatus = item.computedStatus;
                  return (
                    <div
                      key={item.id}
                      className="dh-simple-card dh-simple-cv-auto flex items-center justify-between gap-4 p-4 transition-colors hover:border-[#2fd37a]/60"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          audioManager.stop();
                          setDetailSubject({
                            word: item.word,
                            pos: item.pos,
                            meaningAr: item.meaningAr,
                            meaningEn: item.meaningEn,
                            examples: item.examples,
                            source: item.source,
                            savedRecord: item,
                          });
                        }}
                        className="min-w-0 flex-1 space-y-1 text-left focus:outline-none"
                      >
                        <p className="truncate text-lg font-extrabold text-[#f4f1f0] hover:text-[#2fd37a]">
                          {item.word}
                        </p>
                        <p className="truncate text-xs text-[#a8a2a3]">
                          {formatWordSourceTag(item.source)}
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-3 py-1 text-xs font-semibold text-[#f4f1f0]">
                          {statusFilterLabel(computedStatus)}
                        </span>
                        <button
                          type="button"
                          onClick={() => audioManager.speakText(item.word, settings.audioSpeed)}
                          aria-label={`Play pronunciation for ${item.word}`}
                          className="flex size-10 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a] hover:bg-[#231f21]"
                        >
                          <Volume2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {filteredMyWords.length > myWordsLimit && (
                <button
                  type="button"
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  onClick={() => setMyWordsLimit((v) => v + PAGE_SIZE)}
                  className="dh-simple-btn dh-simple-btn-surface"
                >
                  {pickUi(UI_STRINGS.words.loadMore, lang)} ({filteredMyWords.length - myWordsLimit}
                  )
                </button>
              )}
            </>
          )}
        </div>
      )}

      {tab === "list_350" && (
        <div className="space-y-5">
          <div className="dh-simple-card flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="space-y-1">
              <p
                dir={lang === "ar" ? "rtl" : "ltr"}
                className="text-sm font-extrabold text-[#f4f1f0]"
              >
                {pickUi(UI_STRINGS.words.todayNewWords, lang)}
              </p>
              <p className="dh-simple-tabular text-xs text-[#a8a2a3]">
                {learned350Count} of {words350.length || 350} learned · Day {studyDayCount}
              </p>
            </div>
            {todayNew350.length > 0 && (
              <button
                type="button"
                dir={lang === "ar" ? "rtl" : "ltr"}
                onClick={() => {
                  audioManager.stop();
                  setDeckIdx(0);
                  setDeckResetSeed((n) => n + 1);
                  setQuizzing350(true);
                }}
                className="dh-simple-btn dh-simple-btn-primary min-h-[42px] px-4 text-xs"
              >
                {pickUi(UI_STRINGS.words.quizTheseWords, lang)}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {POS_SECTIONS.map((sec) => (
                <button
                  key={sec.key}
                  type="button"
                  data-active={posSection === sec.key}
                  onClick={() => {
                    setPosSection(sec.key);
                    setList350Limit(PAGE_SIZE);
                  }}
                  className="dh-simple-pill min-h-[40px] px-4 text-xs"
                >
                  {sec.key === "all" ? pickUi(UI_STRINGS.words.all, lang) : sec.label}
                </button>
              ))}
            </div>

            <label className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 size-4 text-[#a8a2a3]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search350}
                onChange={(e) => {
                  setSearch350(e.target.value);
                  setList350Limit(PAGE_SIZE);
                }}
                placeholder="Search 350 list..."
                aria-label="Search 350 list"
                className="min-h-[40px] w-60 rounded-[12px] border border-[#2b2728] bg-[#141112] pl-9 pr-3 text-xs text-[#f4f1f0] placeholder:text-[#a8a2a3] focus:border-[#2fd37a] focus:outline-none"
              />
            </label>
          </div>

          <p className="text-xs text-[#a8a2a3]">
            Click any word to open its details, meaning, examples, and practice drills.
          </p>

          {filtered350All.length === 0 ? (
            <div className="dh-simple-card space-y-2 p-6 text-center">
              <p className="text-base font-bold text-[#f4f1f0]">No matching words in 350 list</p>
              <p className="text-xs text-[#a8a2a3]">Try clearing your search or section filter.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visible350.map((entry) => {
                const entryAr = resolveDisplayArabic(
                  settings.showArabic,
                  entry.word,
                  entry.arMeaning,
                  { showDraftArabic: settings.showDraftArabic, kind: "word" },
                );
                return (
                  <div
                    key={entry.id}
                    className="dh-simple-card dh-simple-cv-auto flex items-center justify-between gap-3 p-4 transition-colors hover:border-[#2fd37a]/60"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        audioManager.stop();
                        setDetailSubject({
                          word: entry.word,
                          pos: entry.pos,
                          sectionLabel: POS_SECTION_LABELS[entry.pos],
                          meaningAr: entry.arMeaning,
                          examples: entry.exampleEn ? [entry.exampleEn] : [],
                          source: {
                            stageId: "350-list",
                            part: 1,
                            stepName: "Words · 350 list",
                            ...(entry.exampleEn ? { sentenceText: entry.exampleEn } : {}),
                          },
                        });
                      }}
                      className="min-w-0 flex-1 text-left focus:outline-none"
                    >
                      <p className="truncate text-base font-extrabold text-[#f4f1f0] hover:text-[#2fd37a]">
                        {entry.word}
                      </p>
                      <p className="truncate text-xs text-[#a8a2a3]">{entry.pos}</p>
                      {entryAr && (
                        <ArabicText
                          text={entryAr.text}
                          source={entryAr.source}
                          fontSizePx={15}
                          muted
                        />
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-xs font-semibold text-[#2fd37a]">
                        {POS_SECTION_LABELS[entry.pos]}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          audioManager.speakText(entry.word, settings.audioSpeed);
                        }}
                        aria-label={`Listen to ${entry.word}`}
                        className="flex size-9 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a] hover:bg-[#231f21]"
                      >
                        <Volume2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filtered350All.length > list350Limit && (
            <button
              type="button"
              dir={lang === "ar" ? "rtl" : "ltr"}
              onClick={() => setList350Limit((v) => v + PAGE_SIZE)}
              className="dh-simple-btn dh-simple-btn-surface"
            >
              {pickUi(UI_STRINGS.words.loadMore, lang)} ({filtered350All.length - list350Limit})
            </button>
          )}
        </div>
      )}

      {tab === "oxford" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(["All", "A1", "A2", "B1", "B2"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  data-active={cefrFilter === lvl}
                  onClick={() => {
                    setCefrFilter(lvl);
                    setOxfordLimit(PAGE_SIZE);
                  }}
                  className="dh-simple-pill min-h-[38px] px-4 text-xs"
                >
                  {lvl === "All" ? pickUi(UI_STRINGS.words.all, lang) : lvl}
                </button>
              ))}
            </div>

            <label className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 size-4 text-[#a8a2a3]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchOxford}
                onChange={(e) => {
                  setSearchOxford(e.target.value);
                  setOxfordLimit(PAGE_SIZE);
                }}
                placeholder="Search Oxford words..."
                aria-label="Search Oxford words"
                className="min-h-[40px] w-60 rounded-[12px] border border-[#2b2728] bg-[#141112] pl-9 pr-3 text-xs text-[#f4f1f0] placeholder:text-[#a8a2a3] focus:border-[#2fd37a] focus:outline-none"
              />
            </label>
          </div>

          {filteredOxfordAll.length === 0 ? (
            <div className="dh-simple-card space-y-2 p-6 text-center">
              <p className="text-base font-bold text-[#f4f1f0]">No matching Oxford words</p>
              <p className="text-xs text-[#a8a2a3]">Try clearing your search or level filter.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleOxford.map((ox, i) => {
                const oxAr = resolveDisplayArabic(settings.showArabic, ox.word, null, {
                  showDraftArabic: settings.showDraftArabic,
                  kind: "word",
                });
                return (
                  <div
                    key={`${ox.word}-${ox.pos}-${i}`}
                    className="dh-simple-card dh-simple-cv-auto flex items-center justify-between gap-3 p-4 transition-colors hover:border-[#2fd37a]/60"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        audioManager.stop();
                        setDetailSubject({
                          word: ox.word,
                          pos: ox.pos,
                          cefr: ox.cefr,
                          source: {
                            stageId: "oxford",
                            part: 1,
                            stepName: "Words · Oxford",
                          },
                        });
                      }}
                      className="min-w-0 flex-1 text-left focus:outline-none"
                    >
                      <p className="truncate text-base font-extrabold text-[#f4f1f0] hover:text-[#2fd37a]">
                        {ox.word}
                      </p>
                      <p className="truncate text-xs text-[#a8a2a3]">{ox.pos}</p>
                      {oxAr && (
                        <ArabicText text={oxAr.text} source={oxAr.source} fontSizePx={15} muted />
                      )}
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-xs font-semibold text-[#2fd37a]">
                        {ox.cefr}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          audioManager.speakText(ox.word, settings.audioSpeed);
                        }}
                        aria-label={`Listen to ${ox.word}`}
                        className="flex size-9 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a] hover:bg-[#231f21]"
                      >
                        <Volume2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredOxfordAll.length > oxfordLimit && (
            <button
              type="button"
              dir={lang === "ar" ? "rtl" : "ltr"}
              onClick={() => setOxfordLimit((v) => v + PAGE_SIZE)}
              className="dh-simple-btn dh-simple-btn-surface"
            >
              {pickUi(UI_STRINGS.words.loadMore, lang)} ({filteredOxfordAll.length - oxfordLimit})
            </button>
          )}
        </div>
      )}

      {tab === "mistakes" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#a8a2a3]">
              Wrong answers from grammar, word, reading, and block practice are saved here
              automatically.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/mistakes"
                className="dh-simple-btn dh-simple-btn-primary min-h-[38px] px-3.5 text-xs"
              >
                Open Mistakes Bank
              </Link>
              {mistakes.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearMistakes()}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3.5 text-xs"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>Clear all</span>
                </button>
              )}
            </div>
          </div>

          {mistakes.length === 0 ? (
            <div className="dh-simple-card space-y-2 p-6 text-center">
              <p className="text-base font-bold text-[#f4f1f0]">No saved mistakes yet</p>
              <p className="text-xs text-[#a8a2a3]">
                Any wrong practice answer is recorded here with the correct answer and module
                explanation.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {mistakes
                .slice()
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map((m) => (
                  <div
                    key={m.id}
                    className="dh-simple-card flex flex-col justify-between gap-3 p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-[11px] font-semibold text-[#a8a2a3]">
                          {m.sourceLabel}
                        </span>
                        {m.count > 1 && (
                          <span className="dh-simple-tabular text-xs font-bold text-[#ffb454]">
                            ×{m.count}
                          </span>
                        )}
                      </div>

                      <p className="text-sm font-bold text-[#f4f1f0]">{m.prompt}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span className="font-bold text-[#ff5d5d]">
                          Your answer: {m.userAnswer}
                        </span>
                        <span className="font-bold text-[#2fd37a]">
                          Correct answer: {m.correctAnswer}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-[#a8a2a3]">
                        <span className="font-semibold text-[#ff5d5d]">Why: </span>
                        <span>{m.whyWrong ?? MISSING_EXPLANATION_TEXT}</span>
                        {m.whyRight && (
                          <>
                            {" · "}
                            <span className="font-semibold text-[#ffb454]">Tip: </span>
                            <span>{m.whyRight}</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2b2728] pt-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        {m.ruleId !== null && (
                          <Link
                            to="/grammar/rule/$id"
                            params={{ id: String(m.ruleId) }}
                            className="text-xs font-bold text-[#2fd37a] underline-offset-4 hover:underline"
                          >
                            Review the rule
                          </Link>
                        )}
                        {(() => {
                          const focusWord = m.word ?? extractFocusWordFromMistake(m);
                          if (!focusWord) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                audioManager.stop();
                                setDetailSubject({
                                  word: focusWord,
                                  examples: m.itemSnapshot?.sentence
                                    ? [m.itemSnapshot.sentence]
                                    : [],
                                  source: {
                                    stageId: m.stageId ?? "mistakes",
                                    part: 1,
                                    stepName: "Mistakes Bank",
                                    ...(m.itemSnapshot?.sentence
                                      ? { sentenceText: m.itemSnapshot.sentence }
                                      : {}),
                                  },
                                });
                              }}
                              className="text-xs font-bold text-[#2fd37a] underline-offset-4 hover:underline"
                            >
                              Open word
                            </button>
                          );
                        })()}
                      </div>

                      <button
                        type="button"
                        onClick={() => void removeMistake(m.id)}
                        className="text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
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

export function DueReviewCard({
  wordRecord,
  words350,
  oxford,
  myWords,
  showArabic,
  showDraftArabic = true,
  isSavedWord = true,
  onRecordMistake,
  onReviewLinkClick,
  onRate,
}: {
  wordRecord: MyWordRecord;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  myWords: readonly MyWordRecord[];
  showArabic: boolean;
  showDraftArabic?: boolean;
  isSavedWord?: boolean;
  onRecordMistake: (input: RecordMistakeInput) => Promise<unknown>;
  onReviewLinkClick?: () => void;
  onRate: (rating: "Again" | "Hard" | "Good" | "Easy") => Promise<void>;
}) {
  const [answerState, setAnswerState] = useState<{
    chosenIdx: number;
    isCorrect: boolean;
    userAnswer: string;
    feedback: PracticeFeedbackResolution;
  } | null>(null);

  const quiz = useMemo(
    () =>
      buildWordQuizQuestion({
        targetWord: wordRecord.word,
        sentence: wordRecord.examples[0] ?? wordRecord.meaningEn,
        words350,
        oxford,
        myWords,
      }),
    [wordRecord, words350, oxford, myWords],
  );

  const resolvedAr = resolveDisplayArabic(showArabic, wordRecord.word, wordRecord.meaningAr, {
    allowDraft: false,
  });

  const handleChooseOption = (idx: number) => {
    if (answerState) return;
    const isCorrect = idx === quiz.correctIndex;
    const userAnswer = quiz.options[idx] ?? "";
    const correctAnswer = quiz.options[quiz.correctIndex] ?? wordRecord.word;
    const explainer = isCorrect
      ? null
      : explainWrongAnswer({
          ruleId: null,
          prompt: quiz.prompt,
          userAnswer,
          correctAnswer,
          itemType: "word_quiz",
          context: {
            sentence: wordRecord.examples[0] ?? wordRecord.meaningEn ?? "",
            words350,
            oxford,
            myWords,
          },
        });
    const feedback = resolvePracticeFeedback({
      source: "due_review",
      itemId: `due-${wordRecord.id}`,
      prompt: quiz.prompt,
      isCorrect,
      userAnswer,
      correctAnswer,
      moduleWhyRight: quiz.explanation,
      moduleWhyWrong: quiz.whyWrong,
      explainer,
      isFirstAttempt: true,
    });

    setAnswerState({
      chosenIdx: idx,
      isCorrect,
      userAnswer,
      feedback,
    });

    logActivity({
      type: "item_answered",
      area: "vocabulary",
      skill: "vocabulary",
      word: wordRecord.word,
      correct: isCorrect,
      ...(wordRecord.examples[0] ? { sentence: wordRecord.examples[0] } : {}),
    });

    if (!isCorrect) {
      void onRecordMistake({
        kind: "word",
        prompt: quiz.prompt,
        userAnswer,
        correctAnswer,
        whyWrong: feedback.hasModuleWhyWrong ? (feedback.why ?? feedback.whyWrong) : null,
        whyRight: feedback.tip ?? (feedback.hasModuleWhyRight ? feedback.whyRight : null),
        why: feedback.why ?? (feedback.hasModuleWhyWrong ? feedback.whyWrong : null),
        tip: feedback.tip ?? null,
        patternTag: feedback.patternTag ?? null,
        arWhy: feedback.arWhy ?? null,
        ruleId: null,
        wordId: wordRecord.id,
        word: wordRecord.word,
        stageId: wordRecord.source.stageId,
        sourceLabel: `Words review · ${wordRecord.word}`,
        itemSnapshot: {
          exerciseType: "word_quiz",
          prompt: quiz.prompt,
          options: quiz.options,
          correctAnswer,
          word: wordRecord.word,
          ...(wordRecord.examples[0] ? { sentence: wordRecord.examples[0] } : {}),
        },
      });
    }
  };

  const wrongLocked = Boolean(answerState && !answerState.isCorrect);

  return (
    <div className="dh-simple-card space-y-5 p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-[#2fd37a]">{wordRecord.pos}</span>
          <h2 className="text-4xl font-extrabold text-[#f4f1f0]">{wordRecord.word}</h2>
          {resolvedAr && (
            <ArabicText text={resolvedAr.text} source={resolvedAr.source} fontSizePx={20} />
          )}
        </div>
        <button
          type="button"
          onClick={() => audioManager.speakText(wordRecord.word)}
          aria-label={`Play ${wordRecord.word}`}
          className="flex size-12 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a]"
        >
          <Volume2 className="size-5" aria-hidden="true" />
        </button>
      </div>

      <p className="text-base text-[#f4f1f0]">{quiz.prompt}</p>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {quiz.options.map((opt, idx) => {
          const isCorrect = idx === quiz.correctIndex;
          const isPicked = answerState?.chosenIdx === idx;
          const showRight = Boolean(answerState) && isCorrect;
          const showWrong = Boolean(answerState) && isPicked && !isCorrect;
          return (
            <button
              key={idx}
              type="button"
              disabled={Boolean(answerState)}
              onClick={() => handleChooseOption(idx)}
              className={`flex min-h-[52px] items-center justify-between rounded-[12px] border px-4 text-left text-sm font-semibold ${
                showRight
                  ? "dh-correct-anim border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                  : showWrong
                    ? "dh-wrong-shake border-[#ff5d5d] bg-[#ff5d5d]/15 text-[#ff5d5d]"
                    : "border-[#2b2728] bg-[#0f0d0e] text-[#f4f1f0]"
              }`}
            >
              <span>{opt}</span>
              {showRight && <Check className="size-4" aria-hidden="true" />}
              {showWrong && <X className="size-4" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <PracticeFeedbackPanel
        status={answerState ? (answerState.isCorrect ? "correct" : "wrong") : "idle"}
        userAnswer={answerState?.userAnswer ?? null}
        correctAnswer={quiz.options[quiz.correctIndex] ?? wordRecord.word}
        whyRight={answerState?.feedback.whyRight ?? null}
        whyWrong={answerState?.feedback.whyWrong ?? null}
        why={answerState?.feedback.why ?? null}
        tip={answerState?.feedback.tip ?? null}
        patternTag={answerState?.feedback.patternTag ?? null}
        arWhy={answerState?.feedback.arWhy ?? null}
        {...(answerState?.feedback.arWhySource
          ? { arWhySource: answerState.feedback.arWhySource }
          : {})}
        showArabic={showArabic}
        showDraftArabic={showDraftArabic}
        reviewLink={
          isSavedWord
            ? {
                to: "/words/my/$wordId",
                params: { wordId: wordRecord.id },
                label: "Review the rule",
              }
            : {
                to: "/words",
                label: "Review the rule",
              }
        }
        onReviewLinkClick={onReviewLinkClick}
        nextLabel="Next"
        onNext={answerState ? () => void onRate(answerState.isCorrect ? "Good" : "Again") : null}
        showNextButton={Boolean(answerState)}
        idlePrompt="Choose an option to check immediately."
      />

      <div className="flex flex-wrap gap-2.5 pt-1">
        {(["Again", "Hard", "Good", "Easy"] as const).map((r) => {
          const disabled = wrongLocked && r !== "Again";
          return (
            <button
              key={r}
              type="button"
              disabled={disabled}
              onClick={() => void onRate(wrongLocked ? "Again" : r)}
              className={`dh-simple-btn flex-1 text-sm ${
                wrongLocked && r === "Again"
                  ? "dh-simple-btn-primary"
                  : r === "Good" && !wrongLocked
                    ? "dh-simple-btn-primary"
                    : "dh-simple-btn-surface"
              } ${disabled ? "opacity-40" : ""}`}
            >
              {r}
            </button>
          );
        })}
      </div>
    </div>
  );
}
