/** Builds optional Speaking suggestions and Writing topics from today's learning content. Pure and deterministic — no AI service. */
export type PromptSource = {
  listeningTopic?: string | null; listeningTitle?: string | null;
  readingTitle?: string | null; readingTopic?: string | null;
  words?: string[]; phrases?: string[]; seed?: string;
};
export type ActivityPrompt = { text: string; useWords: string[]; usePhrases: string[]; basedOn: string[] };

const hash = (value: string) => { let h = 2166136261; for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const pick = (items: string[], seed: string): string => items[hash(seed) % items.length] ?? '';
const clean = (v?: string | null) => (v ?? '').replace(/\s+/g, ' ').trim();

function context(src: PromptSource) {
  const topic = clean(src.listeningTopic) || clean(src.readingTopic);
  const title = clean(src.readingTitle);
  const basedOn: string[] = [];
  if (clean(src.listeningTopic)) basedOn.push(`Listening: ${clean(src.listeningTopic)}`);
  if (title) basedOn.push(`Reading: ${title}`);
  const words = [...new Set((src.words ?? []).map(clean).filter(Boolean))].slice(0, 5);
  const phrases = [...new Set((src.phrases ?? []).map(clean).filter(p => p && p.length <= 90))].slice(0, 3);
  if (words.length) basedOn.push('Your new words');
  if (phrases.length) basedOn.push('Your saved phrases');
  return { topic, title, words, phrases, basedOn };
}

export function buildSpeakingPrompt(src: PromptSource): ActivityPrompt {
  const { topic, title, words, phrases, basedOn } = context(src);
  const seed = `${src.seed ?? ''}|speaking|${topic}|${title}`;
  const options: string[] = [];
  if (topic) options.push(`Talk about ${topic.toLowerCase()}: what do you already know, and what would you like to learn?`, `Describe a time when ${topic.toLowerCase()} mattered to you.`, `What did you notice about ${topic.toLowerCase()} in today’s listening? Share your opinion.`);
  if (title) options.push(`Imagine a friend asks you about “${title}”. What would you tell them?`);
  if (!options.length) options.push('Tell me about your day so far.', 'Talk about something you did this week.', 'What are you looking forward to? Explain why.');
  return { text: pick(options, seed), useWords: words, usePhrases: phrases, basedOn };
}

export function buildWritingPrompt(src: PromptSource): ActivityPrompt {
  const { topic, title, words, phrases, basedOn } = context(src);
  const seed = `${src.seed ?? ''}|writing|${topic}|${title}`;
  const options: string[] = [];
  if (topic) options.push(`Write about ${topic.toLowerCase()} in your own life.`, `What does ${topic.toLowerCase()} mean to you? Explain with an example.`, `Describe a moment from your day that connects to ${topic.toLowerCase()}.`);
  if (title) options.push(`Write a short note to a friend about “${title}”.`);
  if (!options.length) options.push('Describe your perfect weekend.', 'Write about something you learned recently.', 'Describe a place you enjoy spending time in.');
  return { text: pick(options, seed), useWords: words, usePhrases: phrases, basedOn };
}
