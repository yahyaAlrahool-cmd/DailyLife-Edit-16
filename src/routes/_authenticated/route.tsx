import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getDevBypassUser, isDevAuthBypassEnabled } from "@/lib/dev-auth";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    if (isDevAuthBypassEnabled()) {
      return { user: getDevBypassUser() };
    }
    const { supabase } = await import("@/integrations/supabase/client");
    const { data } = await supabase.auth.getUser();
    if (data.user) return { user: data.user };
    throw redirect({ to: "/auth", search: { redirect: location.href } });
  },
  component: () => <Outlet />,
});
