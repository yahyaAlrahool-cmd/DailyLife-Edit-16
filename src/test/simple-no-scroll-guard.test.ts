import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const STAGE_DIR = path.join(ROOT, "src/components/simple/stage");
const EXTRA_GUARDED_FILES = [
  "src/components/simple/StageSessionPage.tsx",
  "src/components/simple/SessionWorkspaceContext.tsx",
  "src/components/simple/PageNavigator.tsx",
  "src/components/simple/StageReportPage.tsx",
  "src/components/simple/GrammarStagePage.tsx",
  "src/components/simple/GrammarLabPage.tsx",
  "src/components/simple/GrammarRulePage.tsx",
  "src/components/simple/WordDetailPage.tsx",
  "src/components/simple/WordsHubPage.tsx",
  "src/components/simple/MistakesBankPage.tsx",
  "src/components/simple/SimplePendingFallback.tsx",
  "src/styles/simple-tokens.css",
  "src/styles/simple-motion.css",
];

const FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp; allowInStageRoot?: boolean }> = [
  { label: "overflow-y-auto", regex: /\boverflow-y-auto\b/ },
  { label: "overflow-auto", regex: /\boverflow-auto\b/ },
  { label: "overflow-scroll", regex: /\boverflow-scroll\b/ },
  { label: "overflow-y-scroll", regex: /\boverflow-y-scroll\b/ },
  { label: "max-h-", regex: /\bmax-h-/ },
  { label: "h-screen", regex: /\bh-screen\b/ },
  { label: "min-h-screen", regex: /\bmin-h-screen\b/ },
  { label: "100vh", regex: /100vh/, allowInStageRoot: true },
  { label: "100dvh", regex: /100dvh/, allowInStageRoot: true },
  { label: "sticky", regex: /\bsticky\b/ },
  { label: "<details", regex: /<details\b/ },
  { label: "overflow-y: auto", regex: /overflow-y:\s*auto/ },
  { label: "overflow: auto", regex: /overflow:\s*auto/ },
  { label: "position: sticky", regex: /position:\s*sticky/ },
  { label: "FillList", regex: /\bFillList\b|dh-fill-list/ },
];

describe("No-scroll & unified stage layout guard", () => {
  it("forbids inner scroll, fixed screen heights, sticky asides, and details panels in session/stage/step files", () => {
    const stageFiles = fs
      .readdirSync(STAGE_DIR)
      .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
      .map((f) => path.join("src/components/simple/stage", f));

    const allTargets = [...stageFiles, ...EXTRA_GUARDED_FILES];
    const violations: string[] = [];

    for (const relPath of allTargets) {
      const fullPath = path.join(ROOT, relPath);
      const source = fs.readFileSync(fullPath, "utf8");
      const isStageRoot = relPath.endsWith("StageRoot.tsx");

      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.allowInStageRoot && isStageRoot) continue;
        if (rule.regex.test(source)) {
          violations.push(`${relPath}: contains forbidden pattern "${rule.label}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
