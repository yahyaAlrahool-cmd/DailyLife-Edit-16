import { z } from "zod";

const READING = {
  title: "A Quiet Morning",
  body: [
    "Before the city wakes up, I enjoy ten quiet minutes at a small corner cafe.",
    "I order a warm drink, open my notebook, and write down three simple goals for the day.",
    "That brief routine helps me feel calm and focused before work begins.",
  ],
  vocab: {
    routine: "a regular way of doing things each day",
    focused: "giving full attention to what you are doing",
    brief: "lasting for a short time",
  },
};

export const passageSchema = z.object({
  id: z.string(),
  title: z.string(),
  passage: z.string().min(1),
  description: z.string(),
  difficulty_level: z.string(),
  topic: z.string(),
  estimated_reading_seconds: z.number().positive(),
  vocabulary_references: z.record(z.string()),
  source: z.string(),
  image_url: z.string().nullable(),
  is_sample: z.boolean(),
});
export type ReadingPassage = z.infer<typeof passageSchema>;
export const READING_SAMPLES: ReadingPassage[] = [
  {
    id: "morning-cafe-a2",
    title: READING.title,
    passage: READING.body.join("\n\n"),
    description: "A quiet moment before a busy day.",
    difficulty_level: "A2",
    topic: "Daily life",
    estimated_reading_seconds: 90,
    vocabulary_references: READING.vocab,
    source: "Daily Hour original development sample",
    image_url: null,
    is_sample: true,
  },
  {
    id: "community-garden-b1",
    title: "A Garden for Everyone",
    difficulty_level: "B1",
    topic: "Community",
    description: "Neighbours discover what they can grow together.",
    estimated_reading_seconds: 120,
    passage:
      "When a small piece of land behind the library became available, Maya suggested turning it into a community garden. Some neighbours liked the idea immediately. Others worried that nobody would have enough time to look after it.\n\nRather than asking everyone to make a large commitment, Maya invited them to a short meeting. They agreed to share the work. One person brought tools, another knew how to improve the soil, and several families offered to water the plants on different days.\n\nThe first vegetables were not perfect. A few plants died, and birds ate some of the seeds. However, the neighbours learned from each problem. By the end of summer, they had grown enough tomatoes to share with people nearby.\n\nThe garden gave them more than fresh food. People who had lived on the same street for years finally knew each other’s names. A project that began with a question about empty land became a place where everyone felt welcome.",
    vocabulary_references: {
      commitment: "a promise to give your time or effort",
      soil: "the earth in which plants grow",
      suggested: "offered an idea for others to consider",
    },
    source: "Daily Hour original development sample",
    image_url: null,
    is_sample: true,
  },
];
export const normalizeReadingWord = (text: string) =>
  text
    .normalize("NFKC")
    .trim()
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")
    .toLowerCase();
export const readingSentences = (paragraph: string) =>
  paragraph.match(/[^.!?]+[.!?]+["”']?|[^.!?]+$/g) ?? [paragraph];
export function selectedReadingText(selection: Selection | null, article: HTMLElement | null) {
  if (
    !selection ||
    !article ||
    selection.isCollapsed ||
    !selection.anchorNode ||
    !selection.focusNode ||
    !article.contains(selection.anchorNode) ||
    !article.contains(selection.focusNode)
  )
    return null;
  const text = selection.toString();
  return text.trim() && text.length <= 20000 ? text : null;
}
