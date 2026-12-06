import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

const LibraryStoryPage = lazy(() =>
  import("@/components/simple/LibraryStoryPage").then((m) => ({
    default: m.LibraryStoryPage,
  })),
);

export const Route = createFileRoute("/_authenticated/library/$storyId")({
  head: () => ({
    meta: [{ title: "Story — Daily Hour" }],
  }),
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  component: StoryRoute,
});

function StoryRoute() {
  const { storyId } = Route.useParams();
  return (
    <Suspense fallback={<SimplePendingFallback />}>
      <LibraryStoryPage storyId={storyId} />
    </Suspense>
  );
}
