export interface SplitStoryChunk {
  partNumber: number;
  sentences: string[];
  text: string;
  estimatedMinutes: number;
}

/**
 * Splits a long story/article into short sequential parts (~3 min, <= maxSentencesPerPart sentences)
 * preferring paragraph boundaries and never breaking mid-sentence.
 */
export function splitStoryIntoParts(rawText: string, maxSentencesPerPart = 15): SplitStoryChunk[] {
  const limit = Math.max(1, maxSentencesPerPart);
  const paragraphs = rawText
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return [];

  const paragraphSentences: string[][] = paragraphs.map((p) => {
    const matches = p.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [p];
    return matches.map((s) => s.trim()).filter(Boolean);
  });

  const chunks: string[][] = [];
  let current: string[] = [];

  for (const paraSents of paragraphSentences) {
    // If paragraph fits cleanly in remaining space, keep paragraph together
    if (current.length > 0 && current.length + paraSents.length > limit) {
      chunks.push(current);
      current = [];
    }

    for (const s of paraSents) {
      current.push(s);
      if (current.length >= limit) {
        chunks.push(current);
        current = [];
      }
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.map((sentences, idx) => {
    const text = sentences.join(" ");
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const estimatedMinutes = Math.max(1, Math.round(wordCount / 55));
    return {
      partNumber: idx + 1,
      sentences,
      text,
      estimatedMinutes,
    };
  });
}
