import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const GrammarPathPage = lazy(() =>
  import("@/components/simple/GrammarPathPage").then((m) => ({
    default: m.GrammarPathPage,
  })),
);

export const Route = createFileRoute("/_authenticated/grammar/path")({
  head: () => ({
    meta: [{ title: "Grammar path — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <GrammarPathPage />
    </Suspense>
  ),
});
