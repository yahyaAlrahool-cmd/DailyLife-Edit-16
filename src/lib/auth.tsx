import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { getDevBypassSession, getDevBypassUser, isDevAuthBypassEnabled } from "@/lib/dev-auth";
import { isConfirmedRecovery } from "@/lib/auth-validators";
export {
  PASSWORD_MIN,
  validatePassword,
  validateEmail,
  friendlyAuthError,
} from "@/lib/auth-validators";

type AuthState = {
  user: User | null;
  session: Session | null;
  ready: boolean;
  recoveryReady: boolean;
};
const Ctx = createContext<AuthState>({
  user: null,
  session: null,
  ready: false,
  recoveryReady: false,
});

function devFallbackState(): AuthState {
  if (isDevAuthBypassEnabled()) {
    return {
      user: getDevBypassUser(),
      session: getDevBypassSession(),
      ready: true,
      recoveryReady: false,
    };
  }
  return { user: null, session: null, ready: true, recoveryReady: false };
}

/** The single auth listener for the app; keeps router + cache in sync with the session. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(() =>
    isDevAuthBypassEnabled()
      ? {
          user: getDevBypassUser(),
          session: getDevBypassSession(),
          ready: true,
          recoveryReady: false,
        }
      : { user: null, session: null, ready: false, recoveryReady: false },
  );

  useEffect(() => {
    if (isDevAuthBypassEnabled()) {
      setState(devFallbackState());
      return;
    }
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void import("@/services/auth")
      .then(({ getAuthSession, getValidatedUser, subscribeAuth }) => {
        if (!active) return;
        const { data: sub } = subscribeAuth((event, session) => {
          if (!active) return;
          if (!session) {
            setState(devFallbackState());
          } else {
            setState((old) => ({
              user: session.user,
              session,
              ready: true,
              recoveryReady: old.recoveryReady || isConfirmedRecovery(event, session),
            }));
          }
          if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
            void router.invalidate();
            if (event === "SIGNED_OUT") {
              void queryClient.cancelQueries().then(() => queryClient.clear());
            } else {
              void queryClient.invalidateQueries();
            }
          }
        });
        unsubscribe = () => sub.subscription.unsubscribe();

        return getAuthSession().then(async ({ data }) => {
          if (!data.session || !active) return;
          const validated = await getValidatedUser();
          if (!active) return;
          if (!validated.data.user) {
            await queryClient.cancelQueries();
            queryClient.clear();
            setState(devFallbackState());
            void router.invalidate();
          }
        });
      })
      .catch(() => {
        if (active) setState(devFallbackState());
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [router, queryClient]);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

export async function signOut(
  navigate: (opts: { to: "/auth"; replace: true }) => unknown,
  queryClient?: ReturnType<typeof useQueryClient>,
) {
  if (queryClient) {
    await queryClient.cancelQueries();
    queryClient.clear();
  }
  const { endSession } = await import("@/services/auth");
  await endSession();
  await navigate({ to: "/auth", replace: true });
}
