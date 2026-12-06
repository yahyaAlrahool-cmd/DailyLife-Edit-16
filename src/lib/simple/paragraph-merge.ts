/**
 * Merges timed subtitle/story segments into continuous paragraphs.
 * Never returns 1 block per segment when at least 2 segments exist.
 */
export function groupSegmentsIntoParagraphs<T>(
  segments: readonly T[],
  targetPerParagraph = 6,
): T[][] {
  const count = segments.length;
  if (count === 0) return [];
  if (count === 1) return [[segments[0]!]];
  if (count <= 5) return [[...segments]];
  if (count <= 14) {
    const splitAt = Math.ceil(count / 2);
    return [segments.slice(0, splitAt), segments.slice(splitAt)];
  }

  const size = Math.max(2, Math.min(8, targetPerParagraph));
  const paragraphs: T[][] = [];
  for (let i = 0; i < count; i += size) {
    paragraphs.push(segments.slice(i, i + size));
  }

  // Merge a trailing singleton into the preceding paragraph so every paragraph flows cleanly.
  if (paragraphs.length > 1 && paragraphs[paragraphs.length - 1]!.length === 1) {
    const last = paragraphs.pop()!;
    paragraphs[paragraphs.length - 1]!.push(last[0]!);
  }
  return paragraphs;
}
