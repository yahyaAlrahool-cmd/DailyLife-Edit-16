import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import {
  emailSchema,
  passwordSchema,
  PASSWORD_MIN,
  validateEmail,
  validatePassword,
  safeRedirect,
  friendlyAuthError,
  isConfirmedRecovery,
} from "@/lib/auth-validators";

export {
  PASSWORD_MIN,
  validateEmail,
  validatePassword,
  safeRedirect,
  friendlyAuthError,
  isConfirmedRecovery,
};

export async function signUp(email: string, password: string) {
  return supabase.auth.signUp({
    email: emailSchema.parse(email),
    password: passwordSchema.parse(password),
    options: { emailRedirectTo: window.location.origin },
  });
}
export async function signIn(email: string, password: string) {
  return supabase.auth.signInWithPassword({
    email: emailSchema.parse(email),
    password: z.string().min(1).max(128).parse(password),
  });
}
export async function requestPasswordReset(email: string) {
  return supabase.auth.resetPasswordForEmail(emailSchema.parse(email), {
    redirectTo: `${window.location.origin}/reset-password`,
  });
}
export const getValidatedUser = () => supabase.auth.getUser();
export const getAuthSession = () => supabase.auth.getSession();
export function subscribeAuth(callback: (event: AuthChangeEvent, session: Session | null) => void) {
  return supabase.auth.onAuthStateChange(callback);
}
export async function endSession() {
  // Local sign-out reliably removes this browser's credentials, even if the network is unavailable.
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw error;
}
export async function resetPassword(password: string) {
  return supabase.auth.updateUser({ password: passwordSchema.parse(password) });
}

export {
  DEV_BYPASS_EMAIL,
  DEV_BYPASS_USER_ID,
  getDevBypassSession,
  getDevBypassUser,
  isDevAuthBypassEnabled,
  resolveDevAuthBypass,
} from "@/lib/dev-auth";
