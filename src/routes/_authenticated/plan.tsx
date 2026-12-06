import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const PlanPage = lazy(() =>
  import("@/components/simple/PlanPage").then((m) => ({ default: m.PlanPage })),
);

export const Route = createFileRoute("/_authenticated/plan")({
  head: () => ({
    meta: [{ title: "Weekly routine — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <PlanPage />
    </Suspense>
  ),
});
