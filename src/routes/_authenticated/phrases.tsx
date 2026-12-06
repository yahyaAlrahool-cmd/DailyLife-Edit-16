import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/phrases")({
  beforeLoad: () => {
    throw redirect({ to: "/words", replace: true });
  },
  component: () => <div className="min-h-[100dvh] w-full bg-[#0f0d0e]" />,
});
