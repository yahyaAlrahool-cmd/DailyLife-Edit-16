import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const LibraryPage = lazy(() =>
  import("@/components/simple/LibraryPage").then((m) => ({ default: m.LibraryPage })),
);

export const Route = createFileRoute("/_authenticated/library/")({
  head: () => ({
    meta: [{ title: "Library — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <LibraryPage />
    </Suspense>
  ),
});
