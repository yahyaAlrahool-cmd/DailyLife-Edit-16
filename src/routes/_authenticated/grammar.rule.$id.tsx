import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const GrammarRulePage = lazy(() =>
  import("@/components/simple/GrammarRulePage").then((m) => ({
    default: m.GrammarRulePage,
  })),
);

export const Route = createFileRoute("/_authenticated/grammar/rule/$id")({
  head: () => ({
    meta: [{ title: "Grammar rule — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: GrammarRuleRoute,
});

function GrammarRuleRoute() {
  const { id } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <GrammarRulePage ruleId={id} />
    </Suspense>
  );
}
