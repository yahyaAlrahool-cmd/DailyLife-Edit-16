import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";

const auth = vi.hoisted(() => ({ signOut: vi.fn(), updateUser: vi.fn(), signUp: vi.fn(), signInWithPassword: vi.fn(), resetPasswordForEmail: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
import { endSession, isConfirmedRecovery, requestPasswordReset, resetPassword, safeRedirect, signUp, validateEmail, validatePassword } from "@/services/auth";
import { profilePatchSchema } from "@/services/account";
import { signOut } from "@/lib/auth";

describe("Authentication security", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it("does not allow external sign-in redirects", () => {
    for (const input of ["https://attacker.example", "//attacker.example", "/\\attacker.example", "/auth?redirect=/auth"]) expect(safeRedirect(input)).toBe("/");
    expect(safeRedirect("/settings?tab=profile")).toBe("/settings?tab=profile");
  });
  it("rejects invalid email addresses before contacting authentication", async () => {
    expect(validateEmail("not-an-email")).not.toBeNull();
    await expect(signUp("not-an-email", "Secure123")).rejects.toThrow();
    expect(auth.signUp).not.toHaveBeenCalled();
  });
  it("validates passwords before resetting them", async () => {
    expect(validatePassword("short1")).not.toBeNull();
    expect(validatePassword("Secure123")).toBeNull();
    await expect(resetPassword("short1")).rejects.toThrow();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });
  it("preserves confirmation-required signup with no session", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: "a" }, session: null }, error: null });
    expect((await signUp("test@example.com", "Secure123")).data.session).toBeNull();
    expect(auth.signUp).toHaveBeenCalledWith(expect.objectContaining({ options: { emailRedirectTo: window.location.origin } }));
  });
  it("requires a confirmed recovery session, not an ordinary signed-in session", () => {
    const session = { access_token: "test-only-token" } as Session;
    expect(isConfirmedRecovery("PASSWORD_RECOVERY", session)).toBe(true);
    expect(isConfirmedRecovery("SIGNED_IN", session)).toBe(false);
    expect(isConfirmedRecovery("INITIAL_SESSION", session)).toBe(false);
    expect(isConfirmedRecovery("PASSWORD_RECOVERY", null)).toBe(false);
  });
  it("uses the public password reset page for recovery emails", async () => {
    await requestPasswordReset("test@example.com");
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("test@example.com", { redirectTo: `${window.location.origin}/reset-password` });
  });
  it("does not send a current password for recovery", async () => {
    await resetPassword("Secure123");
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "Secure123" });
  });
  it("cancels and clears private data before logout, then replaces the protected URL", async () => {
    const order: string[] = [];
    const queryClient = { cancelQueries: vi.fn(async () => { order.push("cancel"); }), clear: vi.fn(() => { order.push("clear"); }) };
    auth.signOut.mockImplementation(async () => { order.push("logout"); return { error: null }; });
    const navigate = vi.fn(async () => { order.push("navigate"); });
    await signOut(navigate, queryClient as unknown as Parameters<typeof signOut>[1]);
    expect(order).toEqual(["cancel", "clear", "logout", "navigate"]);
    expect(navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });
  it("reports logout failure instead of pretending logout succeeded", async () => {
    auth.signOut.mockResolvedValue({ error: new Error("network unavailable") });
    await expect(endSession()).rejects.toThrow("network unavailable");
  });
  it("rejects profile ownership fields from editable input", () => {
    expect(profilePatchSchema.safeParse({ id: "other-user", display_name: "Name" }).success).toBe(false);
  });
});