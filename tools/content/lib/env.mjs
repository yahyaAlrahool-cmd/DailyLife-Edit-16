import fs from "node:fs";
import path from "node:path";

/**
 * Loads key=value pairs from a local .env file without external dependencies.
 * Windows CRLF safe; never exposes values outside Node CLI scripts.
 */
export function readLocalEnvFile(envPath = path.join(process.cwd(), ".env")) {
  if (!fs.existsSync(envPath)) return {};
  const raw = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
  /** @type {Record<string, string>} */
  const vars = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

export function resolveGeminiApiKey(envPath = path.join(process.cwd(), ".env")) {
  const fromProcess = process.env["GEMINI_API_KEY"]?.trim();
  if (fromProcess) return fromProcess;
  const fromFile = readLocalEnvFile(envPath)["GEMINI_API_KEY"]?.trim();
  return fromFile || null;
}
