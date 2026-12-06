/** Shared word counting for Speaking and Writing. */
export const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};
export const uniqueWordCount = (text: string): number =>
  new Set(text.toLowerCase().split(/\s+/).map(w => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter(Boolean)).size;
export const formatClock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9’'\s-]/g, ' ').replace(/\s+/g, ' ').trim();
/** Which of the suggested words/phrases already appear in the learner's text (whole-word, case-insensitive). */
export function usedTargets(text: string, targets: string[]): Set<string> {
  const used = new Set<string>();
  const haystack = ` ${squash(text)} `;
  for (const target of targets) {
    const needle = squash(target);
    if (needle && haystack.includes(` ${needle} `)) used.add(target);
  }
  return used;
}
