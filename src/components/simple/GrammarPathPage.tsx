import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { GRAMMAR_PATH_116, type GrammarStageNode } from "@/lib/simple/grammar-path";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

interface GrammarGroupRow {
  key: string;
  title: string;
  ruleId?: number;
  nodes: GrammarStageNode[];
}

export function GrammarPathPage() {
  const { grammar, settings } = useSimpleStore();
  const lang = settings.uiLang;
  const [visibleGroups, setVisibleGroups] = useState(12);

  const groups = useMemo<GrammarGroupRow[]>(() => {
    const out: GrammarGroupRow[] = [];

    // Group Rule 1 (stages 1..4)
    out.push({
      key: "rule-1",
      title: "Rule 1",
      ruleId: 1,
      nodes: GRAMMAR_PATH_116.slice(0, 4),
    });

    // Rules 2..17 each contribute Rule N (4 stages) + Mix 1..N (3 stages)
    let cursor = 4;
    for (let r = 2; r <= 17; r++) {
      out.push({
        key: `rule-${r}`,
        title: `Rule ${r}`,
        ruleId: r,
        nodes: GRAMMAR_PATH_116.slice(cursor, cursor + 4),
      });
      cursor += 4;
      out.push({
        key: `mix-${r}`,
        title: r === 2 ? "Mix 1+2" : `Mix 1 to ${r}`,
        nodes: GRAMMAR_PATH_116.slice(cursor, cursor + 3),
      });
      cursor += 3;
    }

    return out;
  }, []);

  const completedSet = useMemo(
    () => new Set(grammar.completedGrammarStageIds),
    [grammar.completedGrammarStageIds],
  );

  return (
    <div className="dh-fade-up space-y-6">
      <Link
        to="/grammar"
        dir={lang === "ar" ? "rtl" : "ltr"}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        <span>{pickUi(UI_STRINGS.grammar.backToLab, lang)}</span>
      </Link>

      <header dir={lang === "ar" ? "rtl" : "ltr"}>
        <p className="text-xs font-semibold text-[#2fd37a]">
          {pickUi(UI_STRINGS.grammar.pathTitle, lang)}
        </p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
          {pickUi(UI_STRINGS.grammar.pathHeadline, lang)}
        </h1>
      </header>

      {/* Windowed Grid of Rule + Mix Groups */}
      <div className="flex flex-wrap gap-6">
        {groups.slice(0, visibleGroups).map((group) => (
          <div key={group.key} className="dh-simple-cv-auto space-y-2">
            {group.ruleId ? (
              <Link
                to="/grammar/rule/$id"
                params={{ id: String(group.ruleId) }}
                className="inline-block text-xs font-semibold text-[#2fd37a] hover:underline"
              >
                {group.title}
              </Link>
            ) : (
              <p className="text-xs font-semibold text-[#a8a2a3]">{group.title}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {group.nodes.map((node) => {
                const done = completedSet.has(node.stageId);
                const tileClass =
                  node.kind === "intro"
                    ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                    : node.kind === "mix"
                      ? "border-[#ffb454] bg-[#ffb454] text-[#072213]"
                      : "border-[#2fd37a]/65 bg-[#1b1819] text-[#f4f1f0] hover:bg-[#231f21]";

                return (
                  <Link
                    key={node.stageId}
                    to="/grammar/stage/$id"
                    params={{ id: String(node.stageId) }}
                    aria-label={`${node.label}${done ? " (completed)" : ""}`}
                    className={`dh-simple-tabular relative flex size-14 items-center justify-center rounded-[14px] border text-base font-extrabold transition-transform hover:scale-[1.03] ${tileClass}`}
                  >
                    {node.stageId}
                    {done && (
                      <span
                        className="absolute right-1.5 top-1.5 size-2 rounded-full bg-current opacity-85"
                        aria-hidden="true"
                      />
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {groups.length > visibleGroups && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setVisibleGroups((v) => Math.min(groups.length, v + 12))}
            className="dh-simple-btn dh-simple-btn-surface"
          >
            Show next rules
          </button>
          <button
            type="button"
            onClick={() => setVisibleGroups(groups.length)}
            className="dh-simple-btn dh-simple-btn-surface"
          >
            Show all 116 stages
          </button>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap gap-5 pt-2 text-xs text-[#a8a2a3]">
        <span className="inline-flex items-center gap-2">
          <span className="size-4 rounded bg-[#2fd37a]" aria-hidden="true" />
          New rule: learn and practice
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-4 rounded border border-[#2fd37a]" aria-hidden="true" />
          Review (3 stages)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-4 rounded bg-[#ffb454]" aria-hidden="true" />
          Mix of all rules so far (3 stages)
        </span>
      </div>

      <p className="max-w-3xl text-xs leading-relaxed text-[#a8a2a3]">
        Rule 1 takes 4 stages. Every next rule takes 4 stages plus 3 mix stages with all earlier
        rules. 17 rules = 116 stages. The Grammar Lab trains the same rules with no limit.
      </p>
    </div>
  );
}
