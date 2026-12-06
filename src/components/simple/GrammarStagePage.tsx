import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { GrammarRule } from "@/lib/simple/schemas";
import { loadGrammarRules } from "@/lib/simple/data";
import { getGrammarStageNode } from "@/lib/simple/grammar-path";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { evaluatePageArrowKey } from "@/lib/simple/navigator-state";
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

export function GrammarStagePage({ stageId }: { stageId: string }) {
  const navigate = useNavigate();
  const { settings, grammar, updateGrammar, updateSettings } = useSimpleStore();
  const lang = settings.uiLang;
  const [rules, setRules] = useState<GrammarRule[]>([]);
  const [resetSeed, setResetSeed] = useState(0);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [footerState, setFooterState] = useState<SessionFooterState>({});
  const workspaceContextValue = useMemo(() => ({ setFooterState }), [setFooterState]);
  const lastArrowAtRef = useRef(0);

  const numericId = Math.max(1, Math.min(116, Number.parseInt(stageId, 10) || 1));
  const node = getGrammarStageNode(numericId);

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
    if (typeof window === "undefined") return;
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
  }, [confirmRestartOpen, footerState]);

  return (
    <SessionWorkspaceProvider value={workspaceContextValue}>
      <StageRoot motion={settings.motion}>
        <StageHeader
          progressFraction={node.stageId / 116}
          stepBadge={`Stage ${node.stageId} of 116`}
          stepTitle={node.label}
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
            void navigate({ to: "/grammar/path" });
          }}
        />

        <StageBody centerShort={rules.length === 0}>
          {rules.length === 0 ? (
            <div className="dh-simple-card mx-auto w-full max-w-md p-6 text-center text-xs text-[#a8a2a3]">
              Loading grammar stage {node.stageId}...
            </div>
          ) : (
            <StageStep6Grammar
              key={`grammar-stage-${node.stageId}-${resetSeed}`}
              grammarStageId={node.stageId}
              grammarRules={rules}
              grammarState={grammar}
              showArabic={settings.showArabic}
              showDraftArabic={settings.showDraftArabic}
              sourcePrefix={`Grammar Path · Stage ${node.stageId}`}
              onSaveGrammarProgress={updateGrammar}
              onRecordCounts={() => {}}
              onBackStep={() => {
                audioManager.stop();
                void navigate({ to: "/grammar/path" });
              }}
              onCompleteStep={() => {
                audioManager.stop();
                if (node.stageId < 116) {
                  void navigate({
                    to: "/grammar/stage/$id",
                    params: { id: String(node.stageId + 1) },
                  });
                } else {
                  void navigate({ to: "/grammar/path" });
                }
              }}
            />
          )}
        </StageBody>

        <StageFooter
          footerState={footerState}
          uiLang={lang}
          fallbackStat={`Stage ${node.stageId} of 116`}
          fallbackBackDisabled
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
