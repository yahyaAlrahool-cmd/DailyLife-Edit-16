import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";

function SimpleBrandLogo() {
  return (
    <Link
      to="/learn"
      aria-label="Daily Hour home"
      className="inline-flex items-baseline gap-1.5 text-2xl font-extrabold tracking-tight text-[#f4f1f0]"
    >
      <span>Daily</span>
      <span className="text-[#2fd37a]">Hour</span>
    </Link>
  );
}

export function AuthLayout({
  title,
  sub,
  children,
  footer,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="dh-simple grid min-h-dvh place-items-center bg-[#0f0d0e] px-4 py-10 text-[#f4f1f0]">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <SimpleBrandLogo />
        </div>
        <div className="dh-simple-card p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#f4f1f0]">{title}</h1>
          {sub && <p className="mt-2 text-sm text-[#a8a2a3]">{sub}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="text-center text-sm text-[#a8a2a3]">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-[#f4f1f0]">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-[#ff5d5d]">
          {error}
        </p>
      )}
    </div>
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  invalid?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        maxLength={128}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className="field min-h-12 w-full pr-12"
      />
      <Button
        type="button"
        variant="unstyled"
        size="content"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center text-[#a8a2a3] hover:text-[#f4f1f0]"
      >
        {show ? (
          <EyeOff className="size-5" aria-hidden="true" />
        ) : (
          <Eye className="size-5" aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-[12px] border border-[#ff5d5d]/40 bg-[#ff5d5d]/10 px-3 py-2 text-sm text-[#ff5d5d]"
    >
      {message}
    </p>
  );
}
