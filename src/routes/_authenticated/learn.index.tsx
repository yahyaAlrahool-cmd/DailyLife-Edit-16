import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const HomePage = lazy(() =>
  import("@/components/simple/HomePage").then((m) => ({ default: m.HomePage })),
);

export const Route = createFileRoute("/_authenticated/learn/")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [{ title: "Learn — Daily Hour" }],
  }),
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <HomePage />
    </Suspense>
  ),
});
