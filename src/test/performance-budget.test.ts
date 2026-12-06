import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, ".output/public/assets");

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function ensureBuiltAssets(): string[] {
  if (!fs.existsSync(ASSETS_DIR)) {
    execSync("npm run build", { cwd: ROOT, stdio: "pipe" });
  }
  return fs.readdirSync(ASSETS_DIR).filter((f) => f.endsWith(".js"));
}

function collectStaticImportClosure(assetFiles: string[], seedPattern: RegExp): string[] {
  const fileSet = new Set(assetFiles);
  const seen = new Set<string>();
  const queue = assetFiles.filter((f) => seedPattern.test(f));

  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);

    const source = fs.readFileSync(path.join(ASSETS_DIR, file), "utf8");
    const staticImports = source.matchAll(
      /\bfrom\s*["']\.\/([^"']+\.js)["']|\bimport\s*["']\.\/([^"']+\.js)["']/g,
    );
    for (const match of staticImports) {
      const dep = match[1] ?? match[2];
      if (dep && fileSet.has(dep) && !seen.has(dep)) {
        queue.push(dep);
      }
    }
  }

  return [...seen];
}

describe("Performance budget & GPU-motion guard (Part C)", () => {
  it("forbids transition-all and backdrop-blur/filter in Simple Mode components and CSS", () => {
    const simpleFiles = walkTsFiles(path.join(ROOT, "src/components/simple"));
    const cssFiles = [
      path.join(ROOT, "src/styles/simple-motion.css"),
      path.join(ROOT, "src/styles/simple-tokens.css"),
    ];

    const violations: string[] = [];
    for (const file of [...simpleFiles, ...cssFiles]) {
      const rel = path.relative(ROOT, file);
      const source = fs.readFileSync(file, "utf8");
      if (/\btransition-all\b/.test(source)) {
        violations.push(`${rel}: contains transition-all`);
      }
      if (/\bbackdrop-blur\b|backdrop-filter\s*:/.test(source)) {
        violations.push(`${rel}: contains backdrop-blur/backdrop-filter`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("forbids layout-animating properties (width/height/top/left) in Simple Mode keyframes and transitions", () => {
    const cssFiles = [
      path.join(ROOT, "src/styles/simple-motion.css"),
      path.join(ROOT, "src/styles/simple-tokens.css"),
    ];

    const violations: string[] = [];
    const layoutPropRegex = /\b(width|height|top|left)\b/i;

    for (const file of cssFiles) {
      const rel = path.relative(ROOT, file);
      const source = fs.readFileSync(file, "utf8");

      // Check every @keyframes body for width/height/top/left animations
      const keyframeMatches = source.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g);
      for (const match of keyframeMatches) {
        const name = match[1];
        const body = match[2] ?? "";
        if (layoutPropRegex.test(body)) {
          violations.push(`${rel}: @keyframes ${name} animates layout property`);
        }
      }

      // Check every transition declaration value for width/height/top/left/all
      const transitionMatches = source.matchAll(/transition\s*:\s*([^;]+);/gi);
      for (const match of transitionMatches) {
        const value = match[1] ?? "";
        if (/\ball\b/i.test(value) || layoutPropRegex.test(value)) {
          violations.push(`${rel}: transition animates forbidden property ("${value.trim()}")`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("requests only Inter and Tajawal fonts with font-display swap in __root.tsx", () => {
    const rootSource = fs.readFileSync(path.join(ROOT, "src/routes/__root.tsx"), "utf8");
    const fontHrefMatch = rootSource.match(/https:\/\/fonts\.googleapis\.com\/css2\?[^"']+/);
    expect(fontHrefMatch).not.toBeNull();
    const href = fontHrefMatch![0];
    expect(href).toContain("family=Inter");
    expect(href).toContain("family=Tajawal");
    expect(href).toContain("display=swap");
    expect(href).not.toMatch(/family=(Sora|Manrope|JetBrains\+Mono)/);
  });

  it(
    "ships zero jsxDEV chunks, keeps every JS chunk <= 250 KB gzip, and keeps /learn first-route JS <= 300 KB gzip",
    { timeout: 60_000 },
    () => {
      const assetFiles = ensureBuiltAssets();
      expect(assetFiles.length).toBeGreaterThan(0);

      const jsxDevChunks: string[] = [];
      const oversizedChunks: string[] = [];

      for (const file of assetFiles) {
        const buf = fs.readFileSync(path.join(ASSETS_DIR, file));
        const text = buf.toString("utf8");
        if (text.includes("jsxDEV") || file.includes("jsx-dev-runtime")) {
          jsxDevChunks.push(file);
        }
        const gzBytes = gzipSync(buf).length;
        if (gzBytes > 250 * 1024) {
          oversizedChunks.push(`${file} (${(gzBytes / 1024).toFixed(2)} KB gz)`);
        }
      }

      expect(jsxDevChunks).toEqual([]);
      expect(oversizedChunks).toEqual([]);

      const learnClosure = collectStaticImportClosure(
        assetFiles,
        /^(index|route|learn|learn\.index|SimpleShell|HomePage)-[A-Za-z0-9_-]+\.js$/,
      );
      expect(learnClosure.length).toBeGreaterThan(0);

      const learnClosureGzBytes = learnClosure.reduce((sum, file) => {
        const buf = fs.readFileSync(path.join(ASSETS_DIR, file));
        return sum + gzipSync(buf).length;
      }, 0);

      expect(learnClosureGzBytes).toBeLessThanOrEqual(300 * 1024);
    },
  );
});
