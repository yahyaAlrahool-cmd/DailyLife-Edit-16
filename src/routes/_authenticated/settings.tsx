import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const SimpleSettingsPage = lazy(() =>
  import("@/components/simple/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

export const Route = createFileRoute("/_authenticated/settings")({
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [
      { title: "Settings — Daily Hour" },
      { name: "description", content: "Your Daily Hour profile, preferences and account." },
      { property: "og:title", content: "Settings — Daily Hour" },
      { property: "og:description", content: "Your Daily Hour profile, preferences and account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsRouteEntry,
});

function SettingsRouteEntry() {
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <SimpleSettingsPage />
    </Suspense>
  );
}
