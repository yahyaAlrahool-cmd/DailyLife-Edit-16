import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { loadGrammarRules } from "@/lib/simple/data";
import { findGrammarRule, GRAMMAR_PATH_116 } from "@/lib/simple/grammar-path";
import { resolveDisplayArabic } from "@/lib/simple/arabic";
import type { GrammarRule } from "@/lib/simple/schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
import { GrammarRule1Lesson } from "@/components/simple/GrammarRule1Lesson";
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
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { TapTranslate } from "@/components/simple/stage/TapTranslate";

export function GrammarRulePage({ ruleId }: { ruleId: string }) {
  const navigate = useNavigate();
  const numericId = Math.max(1, Math.min(17, Number.parseInt(ruleId, 10) || 1));

  if (numericId === 1) {
    return (
      <GrammarRule1Lesson
        onExit={() => void navigate({ to: "/grammar" })}
        onNextRule={() => void navigate({ to: "/grammar/rule/$id", params: { id: "2" } })}
      />
    );
  }

  return <LegacyGrammarRulePage numericId={numericId} />;
}

function LegacyGrammarRulePage({ numericId }: { numericId: number }) {
  const { settings, grammar, updateGrammar, updateSettings } = useSimpleStore();
  const [rules, setRules] = useState<GrammarRule[]>([]);
  const [practicing, setPracticing] = useState(false);
  const [resetSeed, setResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const lastArrowAtRef = useRef(0);

  const lang = settings.uiLang;

  useEffect(() => {
    let active = true;
    void loadGrammarRules().then((list) => {
      if (active) setRules(list);
    });
    return () => {
      active = false;
      audioManager.stop();
    };
  }, []);

  useEffect(() => {
    audioManager.stop();
    setPracticing(false);
  }, [numericId]);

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

  if (rules.length === 0) {
    return (
      <div className="dh-simple-card p-6 text-xs text-[#a8a2a3]">Loading rule {numericId}...</div>
    );
  }

  const rule = findGrammarRule(rules, numericId);
  const introNode = GRAMMAR_PATH_116.find(
    (node) => node.primaryRuleId === numericId && node.kind === "intro",
  );
  const introStageId = introNode?.stageId ?? 1;

  if (practicing) {
    return (
      <SessionWorkspaceProvider value={workspaceContextValue}>
        <StageRoot motion={settings.motion}>
          <StageHeader
            progressFraction={rule.id / 17}
            stepBadge={`Rule ${rule.id} of 17`}
            stepTitle={rule.titleEn}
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
              setPracticing(false);
            }}
          />

          <StageBody>
            <StageStep6Grammar
              key={`grammar-rule-${rule.id}-${resetSeed}`}
              grammarStageId={introStageId}
              grammarRules={rules}
              grammarState={grammar}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              overrideKind="review"
              exerciseCount={5}
              sourcePrefix={`Grammar Rule ${rule.id}`}
              onSaveGrammarProgress={updateGrammar}
              onRecordCounts={() => {}}
              onBackStep={() => {
                audioManager.stop();
                setPracticing(false);
              }}
              onCompleteStep={() => {
                audioManager.stop();
                setPracticing(false);
              }}
            />
          </StageBody>

          <StageFooter
            footerState={footerState}
            uiLang={lang}
            fallbackStat={`Rule ${rule.id} of 17`}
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

  const ruleTitleAr = resolveDisplayArabic(settings.showArabic, rule.titleEn, rule.titleAr, {
    showDraftArabic: settings.showDraftArabic,
    kind: "any",
  });

  return (
    <div className="dh-fade-up space-y-6 pb-6">
      <div className="flex flex-wrap gap-2" role="navigation" aria-label="Grammar rules 1 to 17">
        {Array.from({ length: 17 }, (_, i) => i + 1).map((id) => {
          const active = id === rule.id;
          return (
            <Link
              key={id}
              to="/grammar/rule/$id"
              params={{ id: String(id) }}
              aria-current={active ? "page" : undefined}
              className={`dh-simple-tabular flex size-10 items-center justify-center rounded-[12px] border text-xs font-extrabold transition-colors ${
                active
                  ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                  : "border-[#2b2728] bg-[#1b1819] text-[#a8a2a3] hover:bg-[#231f21] hover:text-[#f4f1f0]"
              }`}
            >
              {id}
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-start">
        <div className="space-y-4">
          <p className="text-xs font-semibold text-[#2fd37a]">Rule {rule.id} of 17</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-5xl">
            {rule.titleEn}
          </h1>
          {ruleTitleAr && (
            <ArabicText text={ruleTitleAr.text} source={ruleTitleAr.source} fontSizePx={22} muted />
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {rule.formula.split("·").map((chunk, i) => (
              <span
                key={i}
                className={`rounded-[12px] px-4 py-2 text-xs font-bold ${
                  i === 0
                    ? "bg-[#2fd37a] text-[#072213]"
                    : "border border-[#2b2728] bg-[#1b1819] text-[#f4f1f0]"
                }`}
              >
                {chunk.trim()}
              </span>
            ))}
          </div>

          <p className="text-sm leading-relaxed text-[#a8a2a3]">{rule.usage}</p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setResetSeed((n) => n + 1);
                setPracticing(true);
              }}
              className="dh-simple-btn dh-simple-btn-primary"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              {pickUi(UI_STRINGS.grammar.start5Items, lang)}
            </button>
            <Link
              to="/grammar"
              className="dh-simple-btn dh-simple-btn-surface"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              {pickUi(UI_STRINGS.session.back, lang)}
            </Link>
          </div>
        </div>

        <div className="dh-simple-card space-y-3 p-5">
          <p className="text-xs font-semibold text-[#a8a2a3]">Examples</p>
          {rule.examples.map((ex, i) => (
            <div key={i} className="rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] px-4 py-3">
              <TapTranslate
                englishText={ex.en}
                verifiedArabic={ex.ar}
                showArabic={settings.showArabic}
                showDraftArabic={settings.showDraftArabic}
                kind="sentence"
                englishClassName="text-sm font-bold text-[#f4f1f0]"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-center pt-2">
        <span className="dh-simple-tabular rounded-full border border-[#2b2728] bg-[#1b1819] px-5 py-2 text-xs font-semibold text-[#f4f1f0]">
          Rule {rule.id} of 17
        </span>
      </div>
    </div>
  );
}
