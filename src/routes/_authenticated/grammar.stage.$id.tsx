import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const GrammarStagePage = lazy(() =>
  import("@/components/simple/GrammarStagePage").then((m) => ({
    default: m.GrammarStagePage,
  })),
);

export const Route = createFileRoute("/_authenticated/grammar/stage/$id")({
  head: () => ({
    meta: [{ title: "Grammar stage — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: GrammarStageRoute,
});

function GrammarStageRoute() {
  const { id } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <GrammarStagePage stageId={id} />
    </Suspense>
  );
}
