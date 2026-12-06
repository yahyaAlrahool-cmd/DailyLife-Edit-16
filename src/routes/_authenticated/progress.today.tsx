import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const TodayPage = lazy(() =>
  import("@/components/simple/TodayPage").then((m) => ({ default: m.TodayPage })),
);

export const Route = createFileRoute("/_authenticated/progress/today")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [{ title: "Today's study summary — Daily Hour" }],
  }),
  component: ProgressTodayRoute,
});

function ProgressTodayRoute() {
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <TodayPage />
    </Suspense>
  );
}
