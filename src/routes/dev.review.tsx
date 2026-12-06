import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";

const DevReviewPage = lazy(() =>
  import("@/components/path/DevReviewPage").then((m) => ({ default: m.DevReviewPage })),
);

export const Route = createFileRoute("/dev/review")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Content Review (DEV) — Daily Hour" }],
  }),
  component: () => (
    <Suspense fallback={<SimplePendingFallback />}>
      <DevReviewPage />
    </Suspense>
  ),
});
