import { createFileRoute } from "@tanstack/react-router";
import { MistakesBankPage } from "@/components/simple/MistakesBankPage";

export const Route = createFileRoute("/_authenticated/mistakes")({
  component: MistakesRouteComponent,
});

function MistakesRouteComponent() {
  return <MistakesBankPage />;
}
