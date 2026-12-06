import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const StageSessionPage = lazy(() =>
  import("@/components/simple/StageSessionPage").then((m) => ({
    default: m.StageSessionPage,
  })),
);

type SessionSearch = {
  step?: number | undefined;
};

export const Route = createFileRoute("/_authenticated/learn/session/$stageId")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  validateSearch: (s: Record<string, unknown>): SessionSearch => {
    const raw = Number(s["step"]);
    return {
      step: Number.isInteger(raw) && raw >= 1 && raw <= 9 ? raw : undefined,
    };
  },
  head: () => ({
    meta: [{ title: "Session — Daily Hour" }],
  }),
  component: SessionRoute,
});

function SessionRoute() {
  const { stageId } = Route.useParams();
  const { step } = Route.useSearch();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <StageSessionPage stageId={stageId} {...(step !== undefined ? { initialStep: step } : {})} />
    </Suspense>
  );
}
