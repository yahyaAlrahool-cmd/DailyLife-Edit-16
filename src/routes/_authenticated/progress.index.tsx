import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const SimpleProgressPage = lazy(() =>
  import("@/components/simple/ProgressPage").then((m) => ({ default: m.ProgressPage })),
);

export const Route = createFileRoute("/_authenticated/progress/")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [
      { title: "Progress — Daily Hour" },
      { name: "description", content: "Progress in Daily Hour, your daily English practice." },
      { property: "og:title", content: "Progress — Daily Hour" },
      { property: "og:description", content: "Progress in Daily Hour." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProgressIndexRoute,
});

function ProgressIndexRoute() {
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <SimpleProgressPage />
    </Suspense>
  );
}
