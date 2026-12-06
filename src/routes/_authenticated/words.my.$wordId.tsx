import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const WordDetailPage = lazy(() =>
  import("@/components/simple/WordDetailPage").then((m) => ({ default: m.WordDetailPage })),
);

export const Route = createFileRoute("/_authenticated/words/my/$wordId")({
  head: () => ({
    meta: [{ title: "Word practice — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: WordDetailRoute,
});

function WordDetailRoute() {
  const { wordId } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <WordDetailPage wordId={wordId} />
    </Suspense>
  );
}
