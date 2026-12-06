import { z } from "zod";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";

export const emailSchema = z.string().trim().email().max(254);
export const passwordSchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/[A-Za-z]/)
  .regex(/\d/);

export const PASSWORD_MIN = 8;

export function validateEmail(email: string): string | null {
  return emailSchema.safeParse(email).success
    ? null
    : "Enter a valid email address (up to 254 characters).";
}

export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > 128) return "Use no more than 128 characters.";
  return passwordSchema.safeParse(password).success
    ? null
    : "Use at least one letter and one number.";
}

/** Only local application destinations are accepted, never auth-loop or external URLs. */
export function safeRedirect(value?: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\r\n]/.test(value)) {
    return "/";
  }
  try {
    const url = new URL(value, "https://daily-hour.invalid");
    if (
      url.origin !== "https://daily-hour.invalid" ||
      /^\/(auth|forgot-password|reset-password)(\/|$)/.test(url.pathname)
    ) {
      return "/";
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login")) return "That email and password don't match. Try again.";
  if (m.includes("email not confirmed"))
    return "Please confirm your email first — check your inbox.";
  if (m.includes("email address is not allowed")) {
    return "Use an email address that can receive your confirmation link. Placeholder or mistyped domains aren’t accepted.";
  }
  if (m.includes("already registered") || m.includes("already been registered")) {
    return "An account with this email already exists. Try signing in.";
  }
  if (m.includes("rate limit") || m.includes("too many")) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  if (m.includes("same password") || m.includes("different from the old")) {
    return "Choose a password different from your current one.";
  }
  if (m.includes("weak") || m.includes("pwned")) {
    return "This password is too easy to guess. Choose a stronger one.";
  }
  if (m.includes("expired") || m.includes("session missing")) {
    return "Your session has expired. Please sign in again.";
  }
  return "We couldn't complete that request. Please try again.";
}

/** Recovery permission comes only from the client's successful recovery exchange event. */
export function isConfirmedRecovery(event: AuthChangeEvent, session: Session | null): boolean {
  return !!session && event === "PASSWORD_RECOVERY";
}
