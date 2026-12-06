import { createFileRoute, redirect } from "@tanstack/react-router";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";

export const Route = createFileRoute("/_authenticated/")({
  beforeLoad: () => {
    throw redirect({ to: "/learn", replace: true });
  },
  errorComponent: SimpleRouteError,
  notFoundComponent: SimpleNotFound,
  head: () => ({
    meta: [
      { title: "Daily Hour — English practice" },
      {
        name: "description",
        content:
          "Your daily English plan: one focused session of listening, reading, words, speaking and writing.",
      },
    ],
  }),
  component: IndexRedirectFallback,
});

function IndexRedirectFallback() {
  return <div aria-busy="true" className="min-h-[100dvh] w-full bg-[#0f0d0e]" />;
}
