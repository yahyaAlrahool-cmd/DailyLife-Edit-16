import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, RotateCcw, Volume2 } from "lucide-react";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import { WordPractice } from "@/components/simple/WordPractice";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

export function WordDetailPage({ wordId }: { wordId: string }) {
  const { myWords, settings } = useSimpleStore();
  const lang = settings.uiLang;
  const record = myWords.find((w) => w.id === wordId);

  const [resetSignal, setResetSignal] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);

  if (!record) {
    return (
      <div className="dh-simple-card mx-auto max-w-md space-y-4 p-6 text-center">
        <h1 className="text-2xl font-extrabold text-[#f4f1f0]">Word not found</h1>
        <p className="text-xs text-[#a8a2a3]">
          Pick words in Step 3 of a stage to practice and review them here.
        </p>
        <Link
          to="/words"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-primary"
        >
          {pickUi(UI_STRINGS.words.backToAllWords, lang)}
        </Link>
      </div>
    );
  }

  const handleRestartDrill = () => {
    audioManager.stop();
    setConfirmRestartOpen(false);
    setResetSignal((n) => n + 1);
  };

  return (
    <div className="dh-fade-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/words"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{pickUi(UI_STRINGS.words.backToAllWords, lang)}</span>
        </Link>

        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => setConfirmRestartOpen(true)}
          className="dh-simple-btn dh-simple-btn-surface min-h-[40px] px-3.5 text-xs"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>{pickUi(UI_STRINGS.session.restart, lang)}</span>
        </button>
      </div>

      <WordPractice
        subject={{
          word: record.word,
          pos: record.pos,
          meaningAr: record.meaningAr,
          meaningEn: record.meaningEn,
          examples: record.examples,
          source: record.source,
          savedRecord: record,
        }}
        layout="page"
        modalOpen={confirmRestartOpen}
        resetSignal={resetSignal}
        secondarySlot={
          record.source.stageId !== "oxford" && record.source.stageId !== "350-list" ? (
            <Link
              to="/learn/session/$stageId"
              params={{ stageId: record.source.stageId }}
              className="dh-simple-card flex items-center justify-between gap-4 p-5 hover:border-[#2fd37a] sm:p-6"
            >
              <div>
                <p className="text-base font-bold text-[#f4f1f0]">
                  Open story: Stage {record.source.stageId}, Part {record.source.part}
                </p>
                {record.source.sentenceText && (
                  <p className="mt-1 text-xs text-[#a8a2a3]">{record.source.sentenceText}</p>
                )}
              </div>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#2b2728] bg-[#0f0d0e] text-[#2fd37a]">
                <Volume2 className="size-5" aria-hidden="true" />
              </span>
            </Link>
          ) : null
        }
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
            onClick: handleRestartDrill,
            variant: "danger",
          },
        ]}
      />
    </div>
  );
}
