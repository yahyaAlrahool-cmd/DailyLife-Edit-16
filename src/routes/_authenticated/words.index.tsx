import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const WordsHubPage = lazy(() =>
  import("@/components/simple/WordsHubPage").then((m) => ({ default: m.WordsHubPage })),
);

type WordsSearch = {
  tab?: string | undefined;
};

export const Route = createFileRoute("/_authenticated/words/")({
  validateSearch: (s: Record<string, unknown>): WordsSearch => ({
    tab: typeof s["tab"] === "string" ? s["tab"] : undefined,
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [
      { title: "Words — Daily Hour" },
      { name: "description", content: "Words in Daily Hour, your daily English practice." },
    ],
  }),
  component: WordsIndexRoute,
});

function WordsIndexRoute() {
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <WordsHubPage />
    </Suspense>
  );
}
