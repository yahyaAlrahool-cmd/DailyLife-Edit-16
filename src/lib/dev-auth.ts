import type { Session, User } from "@supabase/supabase-js";

export const DEV_BYPASS_USER_ID = "dev-user";
export const DEV_BYPASS_EMAIL = "dev@local";

/**
 * Pure resolver for the DEV-only authentication bypass.
 * Requires `DEV === true` and `VITE_DEV_SKIP_AUTH !== "false"` (default ON in DEV).
 * In production (`DEV !== true`), it is impossible to enable regardless of env vars.
 */
export function resolveDevAuthBypass(env: {
  DEV?: unknown;
  VITE_DEV_SKIP_AUTH?: unknown;
}): boolean {
  if (env.DEV !== true) return false;
  const flag = env.VITE_DEV_SKIP_AUTH;
  return flag !== "false" && flag !== false;
}

export function isDevAuthBypassEnabled(): boolean {
  if (import.meta.env.DEV !== true) return false;
  return resolveDevAuthBypass({
    DEV: import.meta.env.DEV,
    VITE_DEV_SKIP_AUTH: import.meta.env["VITE_DEV_SKIP_AUTH"],
  });
}

export function getDevBypassUser(): User {
  const ts = "2026-01-01T00:00:00.000Z";
  return {
    id: DEV_BYPASS_USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: DEV_BYPASS_EMAIL,
    email_confirmed_at: ts,
    phone: "",
    confirmed_at: ts,
    last_sign_in_at: ts,
    app_metadata: { provider: "email", providers: ["email"], dev_bypass: true },
    user_metadata: { display_name: "Dev Learner" },
    identities: [],
    created_at: ts,
    updated_at: ts,
    is_anonymous: false,
  };
}

export function getDevBypassSession(): Session {
  const user = getDevBypassUser();
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 7;
  return {
    access_token: "dev-bypass-token",
    refresh_token: "dev-bypass-refresh",
    expires_in: 3600 * 24 * 7,
    expires_at: exp,
    token_type: "bearer",
    user,
  };
}
