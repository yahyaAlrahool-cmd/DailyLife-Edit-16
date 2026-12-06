import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthLayout, Field, FormError, PasswordInput } from "@/components/auth/AuthLayout";
import {
  friendlyAuthError,
  safeRedirect,
  validateEmail,
  validatePassword,
} from "@/lib/auth-validators";

type Search = { mode?: "signin" | "signup" | undefined; redirect?: string | undefined };

function postAuthDestination(rawRedirect?: string): string {
  const safe = safeRedirect(rawRedirect);
  if (safe === "/") return "/learn";
  return safe;
}

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): Search => ({
    mode: s["mode"] === "signup" ? "signup" : "signin",
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
  }),
  beforeLoad: async ({ search }) => {
    const { getValidatedUser } = await import("@/services/auth");
    const { data } = await getValidatedUser();
    if (data.user) throw redirect({ to: postAuthDestination(search.redirect) });
  },
  head: () => ({
    meta: [
      { title: "Sign in — Daily Hour" },
      {
        name: "description",
        content:
          "Sign in or create your Daily Hour account to keep your English practice in one place.",
      },
      { property: "og:title", content: "Sign in — Daily Hour" },
      { property: "og:description", content: "Sign in or create your Daily Hour account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { mode = "signin", redirect: to } = Route.useSearch();
  const navigate = useNavigate();
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    email?: string | null;
    password?: string | null;
    confirm?: string | null;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next = {
      email: validateEmail(email),
      password: signup ? validatePassword(password) : password ? null : "Enter your password.",
      confirm: signup && confirm !== password ? "Passwords don't match." : null,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    setBusy(true);
    try {
      const { signIn, signUp } = await import("@/services/auth");
      if (signup) {
        const { data, error } = await signUp(email, password);
        if (error) return setFormError(friendlyAuthError(error.message));
        // Supabase hides existing accounts by returning a user with no identities.
        if (data.user && data.user.identities?.length === 0)
          return setFormError("An account with this email already exists. Try signing in.");
        if (data.session) return void navigate({ to: postAuthDestination(), replace: true });
        setPendingEmail(email.trim());
      } else {
        const { error } = await signIn(email, password);
        if (error) return setFormError(friendlyAuthError(error.message));
        await navigate({ to: postAuthDestination(to), replace: true });
      }
    } catch {
      setFormError("We couldn't connect. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (pendingEmail) {
    return (
      <AuthLayout title="Check your email" sub={`We sent a confirmation link to ${pendingEmail}.`}>
        <div className="flex items-start gap-3 rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-4 text-sm text-[#f4f1f0]">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-[#2fd37a]" aria-hidden="true" />
          <p>
            Open the link to confirm your account, then come back and sign in. Your account isn't
            active until it's confirmed. Can't find it? Check your spam folder.
          </p>
        </div>
        <Link
          to="/auth"
          search={{ mode: "signin" }}
          onClick={() => setPendingEmail(null)}
          className="dh-simple-btn dh-simple-btn-primary mt-6 min-h-12 w-full"
        >
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={signup ? "Create your account" : "Welcome back"}
      sub={
        signup ? "One focused hour of English, every day." : "Sign in to continue your daily hour."
      }
      footer={
        signup ? (
          <>
            Already have an account?{" "}
            <Link
              to="/auth"
              search={{ mode: "signin", redirect: to }}
              className="font-semibold text-[#2fd37a] underline-offset-4 hover:underline"
            >
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to Daily Hour?{" "}
            <Link
              to="/auth"
              search={{ mode: "signup", redirect: to }}
              className="font-semibold text-[#2fd37a] underline-offset-4 hover:underline"
            >
              Create an account
            </Link>
          </>
        )
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field id="email" label="Email" error={errors.email}>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errors.email || undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
            className="field min-h-12 w-full"
          />
        </Field>
        <Field id="password" label="Password" error={errors.password}>
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete={signup ? "new-password" : "current-password"}
            invalid={!!errors.password}
          />
        </Field>
        {signup && (
          <Field id="confirm" label="Confirm password" error={errors.confirm}>
            <PasswordInput
              id="confirm"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              invalid={!!errors.confirm}
            />
          </Field>
        )}
        {signup ? (
          <p className="text-xs text-[#a8a2a3]">
            At least 8 characters, with a letter and a number.
          </p>
        ) : (
          <div className="text-right">
            <Link
              to="/forgot-password"
              className="text-sm font-semibold text-[#2fd37a] underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        )}
        <Button
          type="submit"
          variant="unstyled"
          size="content"
          disabled={busy}
          className="dh-simple-btn dh-simple-btn-primary min-h-12 w-full text-base"
        >
          {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
