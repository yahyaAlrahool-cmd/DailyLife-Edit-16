import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { GrammarRule } from "@/lib/simple/schemas";
import { loadGrammarRules } from "@/lib/simple/data";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { flushActivityQueueSync, logActivity } from "@/lib/simple/activity/logger";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
import type { GrammarExerciseType } from "@/lib/simple/grammar-exercises";
import { StageStep6Grammar } from "@/components/simple/stage/StageStep6Grammar";
import { SimpleConfirmDialog } from "@/components/simple/SimpleConfirmDialog";
import {
  SessionWorkspaceProvider,
  type SessionFooterState,
} from "@/components/simple/SessionWorkspaceContext";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageHeader } from "@/components/simple/stage/StageHeader";
import { StageBody } from "@/components/simple/stage/StageBody";
import { StageFooter } from "@/components/simple/stage/StageFooter";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

const EXERCISE_TYPE_CARDS: Array<{
  key: GrammarExerciseType;
  title: string;
  subtitle: string;
}> = [
  { key: "fill_gap", title: "Fill the gap", subtitle: "choose the word" },
  { key: "word_order", title: "Word order", subtitle: "arrange the words" },
  { key: "scramble", title: "Scramble", subtitle: "letters or words" },
  { key: "fix_error", title: "Fix the error", subtitle: "find the mistake" },
];

export function GrammarLabPage() {
  const { settings, grammar, updateGrammar, updateSettings } = useSimpleStore();
  const lang = settings.uiLang;
  const [rules, setRules] = useState<GrammarRule[]>([]);
  const [selectedRuleIds, setSelectedRuleIds] = useState<number[]>([9, 10]);
  const [selectedTypes, setSelectedTypes] = useState<GrammarExerciseType[]>([
    "fill_gap",
    "word_order",
    "fix_error",
  ]);
  const [lengthMinutes, setLengthMinutes] = useState<10 | 20 | 30>(20);
  const [practicing, setPracticing] = useState(false);
  const [resetSeed, setResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const lastArrowAtRef = useRef(0);

  useEffect(() => {
    let active = true;
    void loadGrammarRules().then((list) => {
      if (active) setRules(list);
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

  useEffect(() => {
    if (!practicing || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const modalOpen = confirmRestartOpen || Boolean(footerState.modalOpen);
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
  }, [practicing, confirmRestartOpen, footerState]);

  const toggleRule = (id: number) => {
    setSelectedRuleIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id],
    );
  };

  const toggleType = (key: GrammarExerciseType) => {
    setSelectedTypes((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((x) => x !== key)
          : prev
        : [...prev, key],
    );
  };

  const sortedSelected = selectedRuleIds.slice().sort((a, b) => a - b);

  if (practicing && rules.length > 0) {
    const pickedRules = rules.filter((r) => selectedRuleIds.includes(r.id));
    const itemTarget = lengthMinutes === 10 ? 6 : lengthMinutes === 20 ? 10 : 14;

    return (
      <SessionWorkspaceProvider value={workspaceContextValue}>
        <StageRoot motion={settings.motion}>
          <StageHeader
            progressFraction={0.5}
            stepBadge={`${lengthMinutes} min Lab`}
            stepTitle={`Rules ${sortedSelected.join(", ")}`}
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
              logActivity({
                type: "grammar_lab_session",
                area: "grammar",
                route: "/grammar",
                action: "finish",
                ruleIds: sortedSelected,
                exerciseTypes: selectedTypes,
              });
              setPracticing(false);
            }}
            exitLabel={pickUi(UI_STRINGS.grammar.backToLab, lang)}
          />

          <StageBody>
            <StageStep6Grammar
              key={`grammar-lab-${resetSeed}`}
              grammarStageId={selectedRuleIds[0] === 1 ? 1 : 9}
              grammarRules={pickedRules}
              grammarState={grammar}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              overrideKind="mix"
              allowedTypes={selectedTypes}
              exerciseCount={itemTarget}
              sourcePrefix="Grammar Lab"
              onSaveGrammarProgress={updateGrammar}
              onRecordCounts={() => {}}
              onBackStep={() => {
                audioManager.stop();
                logActivity({
                  type: "grammar_lab_session",
                  area: "grammar",
                  route: "/grammar",
                  action: "finish",
                  ruleIds: sortedSelected,
                  exerciseTypes: selectedTypes,
                });
                setPracticing(false);
              }}
              onCompleteStep={() => {
                audioManager.stop();
                logActivity({
                  type: "grammar_lab_session",
                  area: "grammar",
                  route: "/grammar",
                  action: "finish",
                  ruleIds: sortedSelected,
                  exerciseTypes: selectedTypes,
                });
                setPracticing(false);
              }}
            />
          </StageBody>

          <StageFooter
            footerState={footerState}
            uiLang={lang}
            fallbackStat={`Rules ${sortedSelected.join(", ")}`}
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

  return (
    <div className="dh-fade-up space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div dir={lang === "ar" ? "rtl" : "ltr"}>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
            {pickUi(UI_STRINGS.grammar.labTitle, lang)}
          </h1>
          <p className="mt-1 text-sm text-[#a8a2a3]">
            {pickUi(UI_STRINGS.grammar.labSubtitle, lang)}
          </p>
        </div>

        <Link
          to="/grammar/path"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-surface"
        >
          {pickUi(UI_STRINGS.grammar.pathTitle, lang)}
        </Link>
      </header>

      <section className="dh-simple-card flex flex-wrap items-center justify-between gap-4 border-[#2fd37a]/40 bg-[#0e2016] p-5">
        <div dir={lang === "ar" ? "rtl" : "ltr"} className={lang === "ar" ? "dh-ar" : ""}>
          <p className="text-xs font-bold text-[#34d880]">A1 · Rule 1</p>
          <h2 className="mt-1 text-lg font-extrabold text-[#f4f1f0]">
            {lang === "ar" ? "أجزاء الكلام" : "Parts of Speech"}
          </h2>
        </div>
        <Link
          to="/grammar/rule/$id"
          params={{ id: "1" }}
          className="dh-simple-btn dh-simple-btn-primary px-5"
        >
          {lang === "ar" ? "ابدأ" : "Open Rule 1"}
        </Link>
      </section>

      <section className="space-y-3">
        <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-semibold text-[#a8a2a3]">
          {pickUi(UI_STRINGS.grammar.pickRulesPrompt, lang)}
        </p>
        <div className="flex flex-wrap gap-2.5">
          {Array.from({ length: 17 }, (_, i) => i + 1).map((ruleId) => {
            const isSelected = selectedRuleIds.includes(ruleId);
            const acc = grammar.ruleAccuracy[String(ruleId)];
            const practiced = acc !== undefined;
            const ruleObj = rules.find((r) => r.id === ruleId);

            return (
              <button
                key={ruleId}
                type="button"
                aria-pressed={isSelected}
                title={ruleObj?.titleEn ?? `Rule ${ruleId}`}
                onClick={() => toggleRule(ruleId)}
                className={`dh-simple-tabular flex size-12 items-center justify-center rounded-[14px] border text-sm font-extrabold transition-colors ${
                  isSelected
                    ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                    : practiced
                      ? "border-[#2fd37a]/60 bg-[#1b1819] text-[#f4f1f0] hover:bg-[#231f21]"
                      : "border-[#2b2728] bg-[#1b1819] text-[#a8a2a3] hover:bg-[#231f21]"
                }`}
              >
                {ruleId}
              </button>
            );
          })}
        </div>

        {sortedSelected.length > 0 && rules.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {sortedSelected.map((id) => {
              const title = rules.find((r) => r.id === id)?.titleEn ?? `Rule ${id}`;
              return (
                <Link
                  key={id}
                  to="/grammar/rule/$id"
                  params={{ id: String(id) }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#2b2728] bg-[#1b1819] px-3 py-1 text-xs font-semibold text-[#2fd37a] hover:border-[#2fd37a]"
                >
                  <span>
                    {id}. {title}
                  </span>
                  <span className="text-[11px] text-[#a8a2a3]">
                    · {pickUi(UI_STRINGS.grammar.ruleViewTitle, lang)}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-semibold text-[#a8a2a3]">
          {pickUi(UI_STRINGS.grammar.exerciseType, lang)}
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EXERCISE_TYPE_CARDS.map((card) => {
            const active = selectedTypes.includes(card.key);
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleType(card.key)}
                className={`dh-simple-card flex flex-col items-start gap-1 p-4 text-left transition-colors ${
                  active ? "border-[#2fd37a] bg-[#2fd37a]/10" : "hover:bg-[#231f21]"
                }`}
              >
                <span className="text-base font-extrabold text-[#f4f1f0]">{card.title}</span>
                <span className="text-xs text-[#a8a2a3]">{card.subtitle}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-wrap items-center gap-3">
        <span dir={lang === "ar" ? "rtl" : "ltr"} className="text-sm font-semibold text-[#a8a2a3]">
          {pickUi(UI_STRINGS.grammar.lengthLabel, lang)}
        </span>
        {([10, 20, 30] as const).map((mins) => (
          <button
            key={mins}
            type="button"
            data-active={lengthMinutes === mins}
            onClick={() => setLengthMinutes(mins)}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            {mins} min
          </button>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => {
            setResetSeed((n) => n + 1);
            logActivity({
              type: "grammar_lab_session",
              area: "grammar",
              route: "/grammar",
              action: "start",
              ruleIds: sortedSelected,
              exerciseTypes: selectedTypes,
            });
            setPracticing(true);
          }}
          className="dh-simple-btn dh-simple-btn-primary px-7"
        >
          {pickUi(UI_STRINGS.grammar.startLab, lang)}
        </button>
        <Link
          to="/grammar/path"
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-surface"
        >
          {pickUi(UI_STRINGS.grammar.pathTitle, lang)}
        </Link>
        <Link
          to="/grammar/rule/$id"
          params={{ id: String(sortedSelected[0] ?? 1) }}
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-btn dh-simple-btn-surface"
        >
          {pickUi(UI_STRINGS.grammar.rulesTitle, lang)}
        </Link>
      </div>
    </div>
  );
}
