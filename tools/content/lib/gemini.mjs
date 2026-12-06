import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

export const FREE_MODELS = {
  flash: "gemini-4-hydrogen",
  lite: "gemini-3.1-flash-lite",
};

const PROHIBITED_MODELS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
  "gemini-2.0-flash",
  "gemini-2.0-pro",
  "gemini-2.0-flash-thinking",
]);

const PAID_MODELS = new Set([
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-argon",
  "gemini-3-pro-image",
  "gemini-nano-banana-2.1",
  "gemini-3.1-flash-lite-image",
  "gemini-omni-1.2-flash",
  "genie-4",
  "lyria-3-clip-preview",
  "lyria-3-pro-preview",
]);

export function resolveFreeModel(input = "flash") {
  const key = String(input).trim().toLowerCase();
  if (key === "flash" || key === "hydrogen") return FREE_MODELS.flash;
  if (key === "lite" || key === "flash-lite") return FREE_MODELS.lite;
  if (PROHIBITED_MODELS.has(key)) {
    throw new Error(`Model "${input}" is deprecated and prohibited. Use "flash" or "lite".`);
  }
  if (PAID_MODELS.has(key)) {
    throw new Error(
      `Model "${input}" requires billing. Free-only constraint allows only free models (${FREE_MODELS.flash}, ${FREE_MODELS.lite}).`,
    );
  }
  return input;
}

export function computePromptHash({
  model,
  systemInstruction,
  prompt,
  schemaVersion = "v1",
  extra = "",
}) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ model, systemInstruction, prompt, schemaVersion, extra }))
    .digest("hex");
}

function isRetryableError(err) {
  const msg = String(err?.message ?? err ?? "").toLowerCase();
  const status = err?.status ?? err?.code ?? err?.statusCode;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout")
  );
}

function parseRetryDelayMs(err, attempt) {
  const msg = String(err?.message ?? "");
  const match = msg.match(/retry\s*(?:in|after)?\s*(\d+(?:\.\d+)?)\s*s/i);
  if (match?.[1]) {
    return Math.min(90_000, Math.ceil(Number(match[1]) * 1000) + 500);
  }
  const base = 4000 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 1000);
  return Math.min(90_000, base + jitter);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createGeminiRunner({
  apiKey,
  model = FREE_MODELS.flash,
  cacheDir,
  useCache = true,
  maxRetries = 5,
}) {
  const resolvedModel = resolveFreeModel(model);
  const ai = apiKey
    ? new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      })
    : null;

  const stats = {
    liveCalls: 0,
    cacheHits: 0,
    retries: 0,
  };

  async function generateJson({ systemInstruction, prompt, responseSchema, cacheExtra = "" }) {
    const promptHash = computePromptHash({
      model: resolvedModel,
      systemInstruction,
      prompt,
      cacheExtra,
    });
    const cacheFile = cacheDir ? path.join(cacheDir, `${promptHash}.json`) : null;

    if (useCache && cacheFile && fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      stats.cacheHits += 1;
      return {
        data: cached.data,
        promptHash,
        model: cached.model ?? resolvedModel,
        fromCache: true,
      };
    }

    if (!ai) {
      throw new Error(
        "GEMINI_API_KEY is missing. Add GEMINI_API_KEY=... to your local .env file (never commit .env).",
      );
    }

    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        stats.liveCalls += 1;
        const response = await ai.models.generateContent({
          model: resolvedModel,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema,
          },
        });

        const rawText = (response.text ?? "").trim();
        if (!rawText) {
          throw new Error("Gemini returned an empty response body.");
        }
        const parsed = JSON.parse(rawText);

        if (cacheFile) {
          fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
          fs.writeFileSync(
            cacheFile,
            JSON.stringify(
              {
                promptHash,
                model: resolvedModel,
                cachedAt: new Date().toISOString(),
                data: parsed,
              },
              null,
              2,
            ),
            "utf8",
          );
        }

        return {
          data: parsed,
          promptHash,
          model: resolvedModel,
          fromCache: false,
        };
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries && isRetryableError(err)) {
          const waitMs = parseRetryDelayMs(err, attempt);
          stats.retries += 1;
          console.warn(
            `[gemini] Rate-limit/transient error (attempt ${attempt + 1}/${maxRetries + 1}); retrying in ${Math.round(waitMs / 1000)}s...`,
          );
          await sleep(waitMs);
          continue;
        }
        throw err;
      }
    }

    throw lastErr ?? new Error("Gemini generation failed.");
  }

  return {
    model: resolvedModel,
    stats,
    generateJson,
  };
}
