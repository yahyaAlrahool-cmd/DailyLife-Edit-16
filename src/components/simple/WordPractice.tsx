import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, Globe, Mic, Plus, RefreshCw, Volume2, X } from "lucide-react";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { resolveDisplayArabic } from "@/lib/simple/arabic";
import { loadOxfordLevels, loadWords350 } from "@/lib/simple/data";
import {
  findStoryExampleSentences,
  getCachedOnlineDictionaryEntry,
  lookupLocalDictionary,
  lookupOnlineDictionary,
  type OnlineDictionaryLookupResult,
} from "@/lib/simple/dictionary";
import { explainWrongAnswer } from "@/lib/simple/explain/registry";
import { analyzeLowPronunciation } from "@/lib/simple/explain/typing-speech";
import {
  resolvePracticeFeedback,
  type PracticeFeedbackResolution,
} from "@/lib/simple/practice-feedback";
import type {
  MyWordRecord,
  OxfordWord,
  Word350Entry,
  Word350Pos,
  WordSourceTag,
} from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { scoreSpokenWordMatch } from "@/lib/simple/typing-matcher";
import { useSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import {
  buildWordQuizQuestion,
  createMyWordRecord,
  deriveWordStatus,
  formatWordSourceTag,
  rateMyWordWithFsrs,
} from "@/lib/simple/word-bank";
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { InlineTextTypist } from "@/components/simple/stage/InlineTextTypist";
import { PracticeFeedbackPanel } from "@/components/simple/stage/PracticeFeedbackPanel";
import { TapTranslate } from "@/components/simple/stage/TapTranslate";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

export type WordPracticeDrillMode = "listen" | "say" | "type" | "quiz";

export interface WordDetailSubject {
  word: string;
  pos?: string | null | undefined;
  cefr?: string | null | undefined;
  sectionLabel?: string | null | undefined;
  meaningAr?: string | null | undefined;
  meaningEn?: string | null | undefined;
  examples?: readonly string[] | undefined;
  source: WordSourceTag;
  savedRecord?: MyWordRecord | null | undefined;
}

const SECTION_LABEL_BY_POS: Record<Word350Pos, string> = {
  core: "Core 100",
  noun: "Nouns 100",
  verb: "Verbs 100",
  adjective: "Adjectives 50",
};

interface WordPracticeProps {
  subject: WordDetailSubject;
  layout?: "page" | "drawer";
  words350?: readonly Word350Entry[] | undefined;
  oxford?: readonly OxfordWord[] | undefined;
  modalOpen?: boolean | undefined;
  resetSignal?: number | undefined;
  secondarySlot?: React.ReactNode;
  onPracticeOutcome?: ((isCorrect: boolean, userAnswer?: string) => void) | undefined;
}

export function WordPractice({
  subject,
  layout = "page",
  words350: words350Prop,
  oxford: oxfordProp,
  modalOpen = false,
  resetSignal = 0,
  secondarySlot,
  onPracticeOutcome,
}: WordPracticeProps) {
  const { myWords, settings, upsertWord, recordMistake } = useSimpleStore();
  const lang = settings.uiLang;

  const [loaded350, setLoaded350] = useState<Word350Entry[]>([]);
  const [loadedOxford, setLoadedOxford] = useState<OxfordWord[]>([]);

  useEffect(() => {
    if (words350Prop && oxfordProp) return;
    let active = true;
    void Promise.all([loadWords350(), loadOxfordLevels()]).then(([w, o]) => {
      if (!active) return;
      setLoaded350(w);
      setLoadedOxford(o);
    });
    return () => {
      active = false;
    };
  }, [words350Prop, oxfordProp]);

  useEffect(() => {
    const onPageHide = () => {
      flushActivityQueueSync();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      audioManager.stop();
      flushActivityQueueSync();
    };
  }, []);

  const words350 = words350Prop ?? loaded350;
  const oxford = oxfordProp ?? loadedOxford;

  const wordClean = subject.word.trim();
  const wordLower = wordClean.toLowerCase();

  const savedRecord = useMemo(
    () => myWords.find((w) => w.word.toLowerCase() === wordLower) ?? subject.savedRecord ?? null,
    [myWords, wordLower, subject.savedRecord],
  );

  const match350 = useMemo(
    () => words350.find((w) => w.word.toLowerCase() === wordLower) ?? null,
    [words350, wordLower],
  );

  const matchOxford = useMemo(
    () => oxford.find((o) => o.word.toLowerCase() === wordLower) ?? null,
    [oxford, wordLower],
  );

  const displayPos = savedRecord?.pos ?? subject.pos ?? match350?.pos ?? matchOxford?.pos ?? "word";
  const displayCefr = subject.cefr ?? matchOxford?.cefr ?? null;
  const displaySection =
    subject.sectionLabel ?? (match350 ? SECTION_LABEL_BY_POS[match350.pos] : null);
  const displaySource = savedRecord?.source ?? subject.source;

  const localDictEntries = useMemo(() => lookupLocalDictionary(wordClean), [wordClean]);
  const storyExamples = useMemo(() => findStoryExampleSentences(wordClean), [wordClean]);

  const [onlineLookup, setOnlineLookup] = useState<OnlineDictionaryLookupResult | null>(() => {
    const cached = getCachedOnlineDictionaryEntry(wordClean);
    return cached
      ? { status: "found", source: "online dictionary", fromCache: true, entry: cached }
      : null;
  });
  const [lookingUpOnline, setLookingUpOnline] = useState(false);

  const [drill, setDrill] = useState<WordPracticeDrillMode>("type");
  const [typeMatched, setTypeMatched] = useState(false);
  const [typeResetNonce, setTypeResetNonce] = useState(0);
  const [typeFocusSignal, setTypeFocusSignal] = useState(0);
  const [sayMatch, setSayMatch] = useState<number | null>(null);
  const [quizAnswer, setQuizAnswer] = useState<{
    chosenIdx: number;
    isCorrect: boolean;
    userAnswer: string;
    feedback: PracticeFeedbackResolution;
  } | null>(null);
  const [savingWord, setSavingWord] = useState(false);
  const [nextReviewLabel, setNextReviewLabel] = useState("soon");

  const speech = useSpeechRecognition({
    continuous: false,
    interimResults: false,
    lang: "en-US",
    onFinalSegment: (segment) => {
      const score = scoreSpokenWordMatch(wordClean, segment);
      setSayMatch(score);
      let movedToStrong = false;
      if (savedRecord) {
        const nextRec = rateMyWordWithFsrs(savedRecord, score >= 75 ? "Good" : "Hard");
        movedToStrong = savedRecord.status !== "Strong" && nextRec.status === "Strong";
        void upsertWord(nextRec);
      }
      logActivity({
        type: "pronunciation_score",
        area: "vocabulary",
        stageId: displaySource.stageId,
        wordId: savedRecord?.id ?? null,
        word: wordClean,
        scorePct: score,
      });
      logActivity({
        type: "word_practiced",
        area: "vocabulary",
        stageId: displaySource.stageId,
        wordId: savedRecord?.id ?? null,
        word: wordClean,
        movedToStrong,
      });
      if (score >= 75) {
        onPracticeOutcome?.(true, segment);
      }
      const lowPron = analyzeLowPronunciation({
        expectedText: wordClean,
        transcript: segment,
        scorePct: score,
      });
      if (lowPron.isLowScore) {
        void recordMistake({
          kind: "pronunciation",
          prompt: `Say the word "${wordClean}" aloud`,
          userAnswer: segment.trim() || "(unclear speech)",
          correctAnswer: wordClean,
          whyWrong: `Recognised "${segment.trim() || "(none)"}" (${score}% match) instead of "${wordClean}".`,
          whyRight: `Listen to "${wordClean}" and stress each syllable clearly.`,
          why: `Speech match was ${score}%; unrecognised words: ${lowPron.unrecognisedWords.join(", ")}.`,
          tip: `Play the audio for "${wordClean}" and repeat slowly.`,
          ruleId: null,
          wordId: savedRecord?.id ?? `word-${wordLower}`,
          word: wordClean,
          stageId: displaySource.stageId,
          sourceLabel: `Word drill · Say it · ${wordClean}`,
          itemSnapshot: {
            exerciseType: "pronunciation",
            prompt: `Say the word "${wordClean}" aloud`,
            options: [],
            correctAnswer: wordClean,
            word: wordClean,
            audioText: wordClean,
            ...(allExamples[0] ? { sentence: allExamples[0] } : {}),
          },
        });
      }
    },
  });

  // Reset local drill state when switching to a different word or when parent signals restart
  useEffect(() => {
    audioManager.stop();
    speech.stop();
    setDrill("type");
    setTypeMatched(false);
    setTypeResetNonce((n) => n + 1);
    setSayMatch(null);
    setQuizAnswer(null);
    setLookingUpOnline(false);
    const cached = getCachedOnlineDictionaryEntry(wordClean);
    setOnlineLookup(
      cached
        ? { status: "found", source: "online dictionary", fromCache: true, entry: cached }
        : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wordLower, resetSignal]);

  useEffect(() => {
    if (!savedRecord) return;
    const days = Math.max(
      0,
      Math.ceil((new Date(savedRecord.fsrsCard.dueAt).getTime() - Date.now()) / 86_400_000),
    );
    setNextReviewLabel(days === 0 ? "due today" : days === 1 ? "tomorrow" : `in ${days}d`);
  }, [savedRecord]);

  const allExamples = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (txt: string | null | undefined) => {
      const clean = txt?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      merged.push(clean);
    };

    if (savedRecord) {
      for (const ex of savedRecord.examples) pushUnique(ex);
    }
    if (subject.examples) {
      for (const ex of subject.examples) pushUnique(ex);
    }
    if (match350?.exampleEn) pushUnique(match350.exampleEn);
    for (const d of localDictEntries) {
      for (const ex of d.examplePhrases) pushUnique(ex);
    }
    if (onlineLookup?.status === "found") {
      for (const ex of onlineLookup.entry.examples) pushUnique(ex);
    }
    for (const ex of storyExamples) pushUnique(ex);

    return merged.slice(0, 4);
  }, [
    savedRecord,
    subject.examples,
    match350?.exampleEn,
    localDictEntries,
    onlineLookup,
    storyExamples,
  ]);

  const quiz = useMemo(() => {
    const fallbackMeaning =
      localDictEntries[0]?.simpleEnglishDefinition ??
      (onlineLookup?.status === "found"
        ? onlineLookup.entry.meanings[0]?.definitions[0]?.definition
        : undefined) ??
      savedRecord?.meaningEn ??
      subject.meaningEn ??
      wordClean;

    return buildWordQuizQuestion({
      targetWord: wordClean,
      sentence: allExamples[0] ?? fallbackMeaning,
      words350,
      oxford,
      myWords,
    });
  }, [
    wordClean,
    allExamples,
    localDictEntries,
    onlineLookup,
    savedRecord?.meaningEn,
    subject.meaningEn,
    words350,
    oxford,
    myWords,
  ]);

  const meaningAr = resolveDisplayArabic(
    settings.showArabic,
    wordClean,
    savedRecord?.meaningAr ?? match350?.arMeaning ?? subject.meaningAr ?? null,
    {
      showDraftArabic: settings.showDraftArabic,
      kind: "word",
    },
  );

  const savedStatus = savedRecord ? deriveWordStatus(savedRecord) : null;

  const handleStartSayIt = async () => {
    setDrill("say");
    setSayMatch(null);
    audioManager.stop();
    await speech.start({ continuous: false });
  };

  const handleLookupOnline = async () => {
    if (lookingUpOnline) return;
    setLookingUpOnline(true);
    try {
      const result = await lookupOnlineDictionary(wordClean);
      setOnlineLookup(result);
    } finally {
      setLookingUpOnline(false);
    }
  };

  const handleAddToMyWords = async () => {
    if (savedRecord || savingWord) return;
    setSavingWord(true);
    try {
      const localDef = localDictEntries[0]?.simpleEnglishDefinition;
      const onlineDef =
        onlineLookup?.status === "found"
          ? onlineLookup.entry.meanings[0]?.definitions[0]?.definition
          : undefined;
      const resolvedMeaningEn =
        localDef ??
        onlineDef ??
        subject.meaningEn ??
        match350?.exampleEn ??
        allExamples[0] ??
        formatWordSourceTag(subject.source);

      const newRecord = createMyWordRecord({
        word: wordClean,
        pos: displayPos,
        meaningEn: resolvedMeaningEn,
        meaningAr: match350?.arMeaning ?? subject.meaningAr ?? null,
        examples: allExamples.slice(0, 3),
        source: subject.source,
      });
      logActivity({
        type: "word_added",
        area: "vocabulary",
        stageId: subject.source.stageId,
        wordId: newRecord.id,
        word: wordClean,
      });
      await upsertWord(newRecord);
    } finally {
      setSavingWord(false);
    }
  };

  const primaryBlock = (
    <div className="flex flex-col justify-center space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex w-fit items-center rounded-full border border-[#2b2728] bg-[#1b1819] px-3.5 py-1.5 text-xs font-semibold text-[#2fd37a]">
          {formatWordSourceTag(displaySource)}
        </span>
        {displayCefr && (
          <span className="inline-flex items-center rounded-full border border-[#2b2728] bg-[#0f0d0e] px-3 py-1 text-xs font-bold text-[#2fd37a]">
            {displayCefr}
          </span>
        )}
        {displaySection && (
          <span className="inline-flex items-center rounded-full border border-[#2b2728] bg-[#0f0d0e] px-3 py-1 text-xs font-semibold text-[#a8a2a3]">
            {displaySection}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <InlineTextTypist
            targetText={wordClean}
            resetKey={`${wordLower}-${typeResetNonce}`}
            focusSignal={typeFocusSignal}
            active={drill !== "quiz" && !modalOpen}
            modalOpen={modalOpen}
            autoAdvanceDelayMs={0}
            align="left"
            ariaLabel={`Type ${wordClean}`}
            textClassName={
              layout === "drawer"
                ? "text-[clamp(34px,5vw,56px)] font-extrabold leading-none tracking-tight"
                : "text-[clamp(44px,6vw,88px)] font-extrabold leading-none tracking-tight"
            }
            onDirtyChange={(dirty) => {
              if (dirty && drill !== "type") {
                speech.stop();
                setDrill("type");
              }
            }}
            onComplete={(stats) => {
              setTypeMatched(true);
              let movedToStrong = false;
              if (savedRecord) {
                const nextRec = rateMyWordWithFsrs(savedRecord, "Good");
                movedToStrong = savedRecord.status !== "Strong" && nextRec.status === "Strong";
                void upsertWord(nextRec);
              }
              logActivity({
                type: "word_practiced",
                area: "vocabulary",
                stageId: displaySource.stageId,
                wordId: savedRecord?.id ?? null,
                word: wordClean,
                movedToStrong,
              });
              logActivity({
                type: "item_answered",
                area: "vocabulary",
                stageId: displaySource.stageId,
                correct: stats.errorCount === 0,
                itemType: "typing",
                skill: "words",
                wordId: savedRecord?.id ?? null,
                word: wordClean,
              });
              onPracticeOutcome?.(true, wordClean);
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => audioManager.speakText(wordClean, settings.audioSpeed)}
          aria-label={`Listen to ${wordClean}`}
          className="flex size-12 shrink-0 items-center justify-center rounded-full border border-[#2b2728] bg-[#1b1819] text-[#2fd37a] hover:bg-[#231f21]"
        >
          <Volume2 className="size-5" aria-hidden="true" />
        </button>
      </div>

      <p className="text-sm text-[#a8a2a3]">
        {displayPos}
        {savedStatus ? ` · ${savedStatus} · next review ${nextReviewLabel}` : ""}
        {onlineLookup?.status === "found" && onlineLookup.entry.phonetic
          ? ` · ${onlineLookup.entry.phonetic}`
          : ""}
      </p>

      {meaningAr && (
        <ArabicText text={meaningAr.text} source={meaningAr.source} fontSizePx={20} muted={true} />
      )}

      {/* Add to My Words + 4 Practice Actions */}
      <div className="flex flex-wrap gap-2.5 pt-1">
        {!savedRecord ? (
          <button
            type="button"
            disabled={savingWord}
            onClick={() => void handleAddToMyWords()}
            className="dh-simple-btn dh-simple-btn-primary min-h-[48px] px-4 text-sm"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Add to My Words</span>
          </button>
        ) : (
          <span className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[#2fd37a]/40 bg-[#2fd37a]/15 px-4 text-xs font-bold text-[#2fd37a]">
            <Check className="size-4" aria-hidden="true" />
            <span>Saved in My Words ({savedStatus})</span>
          </span>
        )}

        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => {
            speech.stop();
            setDrill("listen");
            audioManager.speakText(wordClean, settings.audioSpeed);
          }}
          className={`dh-simple-btn min-h-[48px] px-4 text-sm ${
            drill === "listen" ? "dh-simple-btn-primary" : "dh-simple-btn-surface"
          }`}
        >
          {pickUi(UI_STRINGS.words.listen, lang)}
        </button>

        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => {
            if (speech.listening) {
              speech.stop();
            } else {
              void handleStartSayIt();
            }
          }}
          aria-pressed={speech.listening}
          className={`dh-simple-btn min-h-[48px] px-4 text-sm ${
            drill === "say" ? "dh-simple-btn-primary" : "dh-simple-btn-surface"
          } ${speech.listening ? "dh-mic-pulse" : ""}`}
        >
          <Mic className="size-4" aria-hidden="true" />
          <span>{speech.listening ? "..." : pickUi(UI_STRINGS.words.sayIt, lang)}</span>
        </button>

        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => {
            speech.stop();
            setDrill("type");
            if (typeMatched) {
              setTypeMatched(false);
              setTypeResetNonce((n) => n + 1);
            }
            setTypeFocusSignal((s) => s + 1);
          }}
          className={`dh-simple-btn min-h-[48px] px-4 text-sm ${
            drill === "type" ? "dh-simple-btn-primary" : "dh-simple-btn-surface"
          }`}
        >
          {pickUi(UI_STRINGS.words.typeIt, lang)}
        </button>

        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => {
            speech.stop();
            setQuizAnswer(null);
            setDrill("quiz");
          }}
          className={`dh-simple-btn min-h-[48px] px-4 text-sm ${
            drill === "quiz" ? "dh-simple-btn-primary" : "dh-simple-btn-surface"
          }`}
        >
          {pickUi(UI_STRINGS.words.quizMe, lang)}
        </button>
      </div>

      {drill === "say" && (
        <div className="dh-simple-card space-y-3 p-4 text-sm">
          {sayMatch !== null ? (
            <p className={`font-semibold ${sayMatch < 80 ? "text-[#ffb454]" : "text-[#2fd37a]"}`}>
              Pronunciation match: {sayMatch}%
            </p>
          ) : (
            <p className="text-[#a8a2a3]">
              {speech.listening
                ? "Listening... speak the word clearly."
                : "Tap Say it above and speak the word aloud."}
            </p>
          )}

          {speech.errorMessage && (
            <div className="flex w-full flex-col gap-3 rounded-[12px] border border-[#ffb454]/40 bg-[#ffb454]/10 p-3.5 text-sm text-[#ffb454]">
              <p className="leading-relaxed">{speech.errorMessage}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void speech.retryPermission()}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs text-[#f4f1f0]"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Try again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrill("type")}
                  className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs text-[#f4f1f0]"
                >
                  {pickUi(UI_STRINGS.words.typeIt, lang)}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {drill === "type" && (
        <div className="dh-simple-card space-y-2 p-4">
          <p className="text-xs text-[#a8a2a3]">
            Start typing directly on the word above. Mistakes show in red until Backspace.
          </p>
          {typeMatched && (
            <p className="text-xs font-semibold text-[#2fd37a]">
              {savedRecord ? "Matched & updated FSRS!" : "Matched!"}
            </p>
          )}
        </div>
      )}

      {drill === "quiz" && (
        <div className="dh-simple-card space-y-3 p-4">
          <p className="text-base font-bold text-[#f4f1f0]">{quiz.prompt}</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {quiz.options.map((opt, idx) => {
              const right = idx === quiz.correctIndex;
              const picked = quizAnswer?.chosenIdx === idx;
              const showRight = Boolean(quizAnswer) && right;
              const showWrong = Boolean(quizAnswer) && picked && !right;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={Boolean(quizAnswer)}
                  onClick={() => {
                    if (quizAnswer) return;
                    const correctAnswer = quiz.options[quiz.correctIndex] ?? wordClean;
                    const explainer = right
                      ? null
                      : explainWrongAnswer({
                          ruleId: null,
                          prompt: quiz.prompt,
                          userAnswer: opt,
                          correctAnswer,
                          itemType: "word_quiz",
                          context: {
                            sentence: allExamples[0] ?? savedRecord?.meaningEn ?? "",
                            words350,
                            oxford,
                            myWords,
                          },
                        });
                    const feedback = resolvePracticeFeedback({
                      source: "word_detail",
                      itemId: `word-detail-${wordLower}`,
                      prompt: quiz.prompt,
                      isCorrect: right,
                      userAnswer: opt,
                      correctAnswer,
                      moduleWhyRight: quiz.explanation,
                      moduleWhyWrong: quiz.whyWrong,
                      explainer,
                      isFirstAttempt: true,
                    });
                    setQuizAnswer({
                      chosenIdx: idx,
                      isCorrect: right,
                      userAnswer: opt,
                      feedback,
                    });
                    let movedToStrong = false;
                    if (savedRecord) {
                      const nextRec = rateMyWordWithFsrs(savedRecord, right ? "Good" : "Again");
                      movedToStrong =
                        savedRecord.status !== "Strong" && nextRec.status === "Strong";
                      void upsertWord(nextRec);
                    }
                    logActivity({
                      type: "word_practiced",
                      area: "vocabulary",
                      stageId: displaySource.stageId,
                      wordId: savedRecord?.id ?? null,
                      word: wordClean,
                      movedToStrong,
                    });
                    logActivity({
                      type: "item_answered",
                      area: "vocabulary",
                      stageId: displaySource.stageId,
                      correct: right,
                      itemType: "word_quiz",
                      skill: "words",
                      wordId: savedRecord?.id ?? null,
                      word: wordClean,
                      prompt: quiz.prompt,
                    });
                    onPracticeOutcome?.(right, opt);
                    if (!right) {
                      void recordMistake({
                        kind: "word",
                        prompt: quiz.prompt,
                        userAnswer: opt,
                        correctAnswer,
                        whyWrong: feedback.hasModuleWhyWrong
                          ? (feedback.why ?? feedback.whyWrong)
                          : null,
                        whyRight:
                          feedback.tip ?? (feedback.hasModuleWhyRight ? feedback.whyRight : null),
                        why:
                          feedback.why ?? (feedback.hasModuleWhyWrong ? feedback.whyWrong : null),
                        tip: feedback.tip ?? null,
                        patternTag: feedback.patternTag ?? null,
                        arWhy: feedback.arWhy ?? null,
                        ruleId: null,
                        wordId: savedRecord?.id ?? `word-${wordLower}`,
                        word: wordClean,
                        stageId: displaySource.stageId,
                        sourceLabel: `Word drill · ${wordClean}`,
                        itemSnapshot: {
                          exerciseType: "word_quiz",
                          prompt: quiz.prompt,
                          options: quiz.options,
                          correctAnswer,
                          word: wordClean,
                          ...(allExamples[0] ? { sentence: allExamples[0] } : {}),
                        },
                      });
                    }
                  }}
                  className={`flex min-h-[48px] items-center justify-between rounded-[12px] border px-3.5 text-left text-sm font-semibold ${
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
            status={quizAnswer ? (quizAnswer.isCorrect ? "correct" : "wrong") : "idle"}
            userAnswer={quizAnswer?.userAnswer ?? null}
            correctAnswer={quiz.options[quiz.correctIndex] ?? wordClean}
            whyRight={quizAnswer?.feedback.whyRight ?? null}
            whyWrong={quizAnswer?.feedback.whyWrong ?? null}
            why={quizAnswer?.feedback.why ?? null}
            tip={quizAnswer?.feedback.tip ?? null}
            patternTag={quizAnswer?.feedback.patternTag ?? null}
            arWhy={quizAnswer?.feedback.arWhy ?? null}
            {...(quizAnswer?.feedback.arWhySource
              ? { arWhySource: quizAnswer.feedback.arWhySource }
              : {})}
            showArabic={settings.showArabic}
            showDraftArabic={settings.showDraftArabic}
            reviewLink={{ to: "/words", label: "Review the rule" }}
            nextLabel="Next"
            onNext={quizAnswer ? () => setQuizAnswer(null) : null}
            showNextButton={Boolean(quizAnswer)}
            idlePrompt="Choose an option to check immediately."
          />
        </div>
      )}
    </div>
  );

  const meaningAndExamplesBlock = (
    <div className="flex flex-col gap-3">
      {/* English Meaning Card (Local Dictionary OR Online Dictionary OR Story Examples + Lookup CTA) */}
      <div className="dh-simple-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>Meaning</span>
          </span>
          {localDictEntries.length > 0 ? (
            <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-[11px] font-semibold text-[#a8a2a3]">
              local dictionary
            </span>
          ) : onlineLookup?.status === "found" ? (
            <span className="rounded-full border border-[#2b2728] bg-[#0f0d0e] px-2.5 py-0.5 text-[11px] font-semibold text-[#2fd37a]">
              online dictionary
            </span>
          ) : null}
        </div>

        {localDictEntries.length > 0 ? (
          <div className="space-y-2.5">
            {localDictEntries.map((entry) => (
              <div key={entry.id} className="space-y-1">
                {entry.partOfSpeech && (
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#a8a2a3]">
                    {entry.partOfSpeech}
                    {entry.topic ? ` · ${entry.topic}` : ""}
                  </p>
                )}
                <p className="text-sm font-semibold text-[#f4f1f0]">
                  {entry.simpleEnglishDefinition}
                </p>
              </div>
            ))}
          </div>
        ) : onlineLookup?.status === "found" ? (
          <div className="space-y-2.5">
            {onlineLookup.entry.meanings.map((m, idx) => (
              <div key={`${m.partOfSpeech}-${idx}`} className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#a8a2a3]">
                  {m.partOfSpeech}
                </p>
                {m.definitions.map((d, dIdx) => (
                  <p key={dIdx} className="text-sm font-semibold text-[#f4f1f0]">
                    {d.definition}
                  </p>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[#a8a2a3]">
              {allExamples.length > 0
                ? "No local dictionary entry yet. See story examples below or look up the English definition online."
                : "No local dictionary entry for this word yet."}
            </p>

            {onlineLookup && (
              <p
                role="status"
                className="rounded-[10px] border border-[#ffb454]/40 bg-[#ffb454]/10 px-3 py-2 text-xs text-[#ffb454]"
              >
                {onlineLookup.message}
              </p>
            )}

            <button
              type="button"
              disabled={lookingUpOnline}
              onClick={() => void handleLookupOnline()}
              className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
            >
              <Globe className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
              <span>{lookingUpOnline ? "Looking up..." : "Look up online"}</span>
            </button>
          </div>
        )}
      </div>

      {/* Examples */}
      {allExamples.length > 0 &&
        allExamples.slice(0, 3).map((ex, i) => (
          <div
            key={`${ex}-${i}`}
            className="dh-simple-card flex items-center justify-between gap-4 p-4 sm:p-5"
          >
            <TapTranslate
              englishText={ex}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              kind="sentence"
              className="flex-1"
              englishClassName={
                layout === "drawer"
                  ? "text-base font-bold text-[#f4f1f0]"
                  : "text-[clamp(18px,1.5vw,26px)] font-bold text-[#f4f1f0]"
              }
            />
            <button
              type="button"
              onClick={() => audioManager.speakText(ex, settings.audioSpeed)}
              aria-label={`Play example ${i + 1}`}
              className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a]"
            >
              <Volume2 className="size-5" aria-hidden="true" />
            </button>
          </div>
        ))}

      {secondarySlot}
    </div>
  );

  if (layout === "drawer") {
    return (
      <div className="space-y-5">
        {primaryBlock}
        {meaningAndExamplesBlock}
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-start">
      {primaryBlock}
      {meaningAndExamplesBlock}
    </div>
  );
}
