import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const LevelPage = lazy(() =>
  import("@/components/simple/LevelPage").then((m) => ({ default: m.LevelPage })),
);

export const Route = createFileRoute("/_authenticated/learn/level")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [{ title: "My level — Daily Hour" }],
  }),
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <LevelPage />
    </Suspense>
  ),
});
