import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { AuthLayout, Field, FormError, PasswordInput } from "@/components/auth/AuthLayout";
import { useAuth } from "@/lib/auth";
import { friendlyAuthError, validatePassword } from "@/lib/auth-validators";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Choose a new password — Daily Hour" },
      { name: "description", content: "Set a new password for your Daily Hour account." },
      { property: "og:title", content: "Choose a new password — Daily Hour" },
      { property: "og:description", content: "Set a new password for your Daily Hour account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const { ready, recoveryReady } = useAuth();
  const queryClient = useQueryClient();
  // "checking" until the recovery link's session is established.
  const [status, setStatus] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string | null; confirm?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready) return;
    setStatus((s) => (s === "done" ? s : recoveryReady ? "ready" : "invalid"));
  }, [ready, recoveryReady]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!recoveryReady) {
      setStatus("invalid");
      return;
    }
    setFormError(null);
    const next = {
      password: validatePassword(password),
      confirm: confirm !== password ? "Passwords don't match." : null,
    };
    setErrors(next);
    if (next.password || next.confirm) return;
    setBusy(true);
    try {
      const { endSession, resetPassword } = await import("@/services/auth");
      const { error } = await resetPassword(password);
      if (error) return setFormError(friendlyAuthError(error.message));
      setStatus("done");
      await queryClient.cancelQueries();
      queryClient.clear();
      await endSession();
    } catch {
      setFormError("We couldn't complete that request. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (status === "checking")
    return (
      <AuthLayout title="Checking your link…">
        <p className="text-sm text-[#a8a2a3]">One moment.</p>
      </AuthLayout>
    );

  if (status === "invalid") {
    return (
      <AuthLayout
        title="This link has expired"
        sub="Reset links work once and expire after a while."
      >
        <Link to="/forgot-password" className="dh-simple-btn dh-simple-btn-primary min-h-12 w-full">
          Send a new link
        </Link>
      </AuthLayout>
    );
  }

  if (status === "done") {
    return (
      <AuthLayout title="Password updated">
        <div className="flex items-start gap-3 rounded-[12px] border border-[#2b2728] bg-[#0f0d0e] p-4 text-sm text-[#f4f1f0]">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#2fd37a]" aria-hidden="true" />
          <p>Your new password is saved. Sign in with it to continue.</p>
        </div>
        <Link to="/auth" className="dh-simple-btn dh-simple-btn-primary mt-6 min-h-12 w-full">
          Sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Choose a new password"
      sub="At least 8 characters, with a letter and a number."
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field id="password" label="New password" error={errors.password}>
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            invalid={!!errors.password}
          />
        </Field>
        <Field id="confirm" label="Confirm new password" error={errors.confirm}>
          <PasswordInput
            id="confirm"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            invalid={!!errors.confirm}
          />
        </Field>
        <Button
          type="submit"
          variant="unstyled"
          size="content"
          disabled={busy}
          className="dh-simple-btn dh-simple-btn-primary min-h-12 w-full text-base"
        >
          {busy ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
