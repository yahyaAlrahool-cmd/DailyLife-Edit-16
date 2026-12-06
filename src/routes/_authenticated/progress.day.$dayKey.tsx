import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const DayReportPage = lazy(() =>
  import("@/components/simple/DayReportPage").then((m) => ({ default: m.DayReportPage })),
);

export const Route = createFileRoute("/_authenticated/progress/day/$dayKey")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [{ title: "End-of-Day Report — Daily Hour" }],
  }),
  component: ProgressDayRoute,
});

function ProgressDayRoute() {
  const { dayKey } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <DayReportPage dayKey={dayKey} />
    </Suspense>
  );
}
