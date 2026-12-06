import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const StageReportPage = lazy(() =>
  import("@/components/simple/StageReportPage").then((m) => ({
    default: m.StageReportPage,
  })),
);

export const Route = createFileRoute("/_authenticated/learn/report/$sessionId")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [{ title: "Stage report — Daily Hour" }],
  }),
  component: ReportRoute,
});

function ReportRoute() {
  const { sessionId } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <StageReportPage sessionId={sessionId} />
    </Suspense>
  );
}
