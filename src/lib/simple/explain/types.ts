import { z } from "zod";
import { logPerfEvent } from "@/lib/simple/perf-logger";
import type { MyWordRecord, OxfordWord, Word350Entry } from "@/lib/simple/schemas";

export type ArabicSourceTag = "verified" | "draft";

export interface ExplainContextData {
  ruleTitle?: string;
  formula?: string;
  sentence?: string;
  options?: readonly string[];
  /** Authored distractor explanations keyed by distractor option text. */
  distractorReasons?: Record<string, string>;
  targetWord?: string;
  words350?: readonly Word350Entry[];
  oxford?: readonly OxfordWord[];
  myWords?: readonly MyWordRecord[];
  skill?: string;
}

export interface ExplainContext {
  ruleId: number | null;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  itemType: string;
  context?: ExplainContextData;
}

export interface ExplanationResult {
  /** 1-2 short, plain A1/A2 sentences explaining why user's answer is wrong and why correct is right. */
  why: string;
  /** One-line practical tip or pattern reminder. */
  tip: string;
  /** Short machine/UI tag naming the pattern (e.g. "he-she-it-s", "time-at-clock"). */
  patternTag: string;
  /** Optional short Arabic explanation from verified or AR_DRAFT sources only (never invented). */
  arWhy?: string | null;
  /** Provenance for arWhy so UI can respect draft toggle and render the draft tag. */
  arWhySource?: ArabicSourceTag;
  /** True only when no specific explainer matched ruleId + itemType. */
  isFallback?: boolean;
}

export type RuleExplainerFn = (ctx: ExplainContext) => ExplanationResult | null;

/**
 * Zod schema for authored grammar items:
 * every distractor option MUST carry its own non-empty whyWrong explanation.
 */
export const authoredGrammarItemSchema = z
  .object({
    id: z.string().min(1),
    ruleId: z.number().int().min(1).max(17),
    ruleTitle: z.string().min(1).optional(),
    type: z.enum(["fill_gap", "word_order", "scramble", "fix_error"]),
    prompt: z.string().min(1),
    hint: z.string().optional(),
    options: z.array(z.string().min(1)).min(2),
    correctAnswer: z.string().min(1),
    explanation: z.string().optional(),
    wrongReasons: z.record(z.string(), z.string().min(1)),
  })
  .superRefine((item, ctx) => {
    const correctNorm = item.correctAnswer.trim().toLowerCase();
    for (const opt of item.options) {
      if (opt.trim().toLowerCase() === correctNorm) continue;
      const reason = item.wrongReasons[opt]?.trim();
      if (!reason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["wrongReasons", opt],
          message: `Authored distractor "${opt}" must include a non-empty whyWrong reason.`,
        });
      }
    }
  });

export type AuthoredGrammarItem = z.infer<typeof authoredGrammarItemSchema>;

export interface AuthoredValidationOutput {
  validItems: AuthoredGrammarItem[];
  rejectedCount: number;
  warnings: string[];
}

export function validateAuthoredGrammarItems(rawItems: readonly unknown[]): AuthoredValidationOutput {
  const validItems: AuthoredGrammarItem[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const raw = rawItems[i];
    const parsed = authoredGrammarItemSchema.safeParse(raw);
    if (parsed.success) {
      validItems.push(parsed.data);
    } else {
      const firstIssue = parsed.error.issues[0];
      const msg = `[authored-grammar] Rejected item[${i}]: ${firstIssue?.message ?? "Invalid authored grammar item"}`;
      warnings.push(msg);
      logPerfEvent("explain:authoredRejected", msg);
      if (import.meta.env.DEV) {
        console.warn(msg, parsed.error.issues);
      }
    }
  }

  return {
    validItems,
    rejectedCount: rawItems.length - validItems.length,
    warnings,
  };
}

export function cleanSentenceTokens(text: string): string[] {
  return text
    .trim()
    .replace(/[.!?]+$/, "")
    .split(/\s+/)
    .filter(Boolean);
}

export function findDifferingWord(
  userSentence: string,
  correctSentence: string,
): { userWord: string; correctWord: string } | null {
  const uWords = cleanSentenceTokens(userSentence);
  const cWords = cleanSentenceTokens(correctSentence);
  const max = Math.max(uWords.length, cWords.length);
  for (let i = 0; i < max; i += 1) {
    const u = uWords[i] ?? "";
    const c = cWords[i] ?? "";
    if (u.toLowerCase() !== c.toLowerCase()) {
      return { userWord: u, correctWord: c };
    }
  }
  return null;
}

export function extractPromptSentence(prompt: string): string {
  const quoted = prompt.match(/"([^"]+)"/);
  if (quoted?.[1]) return quoted[1].trim();
  return prompt.replace(/^(Fill the gap|Choose.*?):\s*/i, "").trim();
}

export function wordAfterBlank(prompt: string): string {
  const sentence = extractPromptSentence(prompt);
  const match = sentence.match(/____+\s+([A-Za-z0-9'-]+)/);
  return match?.[1]?.toLowerCase() ?? "";
}

export function wordBeforeBlank(prompt: string): string {
  const sentence = extractPromptSentence(prompt);
  const match = sentence.match(/([A-Za-z0-9'-]+)\s+____+/);
  return match?.[1]?.toLowerCase() ?? "";
}

export function phraseAfterBlank(prompt: string): string {
  const sentence = extractPromptSentence(prompt);
  const idx = sentence.indexOf("____");
  if (idx < 0) return sentence.toLowerCase();
  return sentence.slice(idx + 4).replace(/^_+\s*/, "").trim().toLowerCase();
}
