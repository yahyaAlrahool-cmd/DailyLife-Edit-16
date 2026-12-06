import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { AuthLayout, Field, FormError } from "@/components/auth/AuthLayout";
import { friendlyAuthError, validateEmail } from "@/lib/auth-validators";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — Daily Hour" },
      { name: "description", content: "Get a link to reset your Daily Hour password." },
      { property: "og:title", content: "Reset your password — Daily Hour" },
      { property: "og:description", content: "Get a link to reset your Daily Hour password." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ForgotPassword,
});

function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v = validateEmail(email);
    setError(v);
    setFormError(null);
    if (v) return;
    setBusy(true);
    try {
      const { requestPasswordReset } = await import("@/services/auth");
      const { error } = await requestPasswordReset(email);
      if (error) return setFormError(friendlyAuthError(error.message));
      setSent(true);
    } catch {
      setFormError("We couldn't connect. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout
        title="Check your email"
        sub={`If an account exists for ${email.trim()}, we've sent a link to reset your password.`}
      >
        <p className="text-sm text-[#a8a2a3]">
          The link opens a page where you choose a new password. Check your spam folder if it
          doesn't arrive in a few minutes.
        </p>
        <Link to="/auth" className="dh-simple-btn dh-simple-btn-primary mt-6 min-h-12 w-full">
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      sub="Enter your email and we'll send you a reset link."
      footer={
        <Link
          to="/auth"
          className="font-semibold text-[#2fd37a] underline-offset-4 hover:underline"
        >
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field id="email" label="Email" error={error}>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? "email-error" : undefined}
            className="field min-h-12 w-full"
          />
        </Field>
        <Button
          type="submit"
          variant="unstyled"
          size="content"
          disabled={busy}
          className="dh-simple-btn dh-simple-btn-primary min-h-12 w-full text-base"
        >
          {busy ? "Sending…" : "Send reset link"}
        </Button>
      </form>
    </AuthLayout>
  );
}
