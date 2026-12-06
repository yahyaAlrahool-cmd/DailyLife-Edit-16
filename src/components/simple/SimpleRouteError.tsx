import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { reportLovableError } from "@/lib/lovable-error-reporting";

export function SimpleRouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();

  useEffect(() => {
    reportLovableError(error, { boundary: "simple_route_error_component" });
  }, [error]);

  return (
    <div className="dh-simple flex min-h-[60dvh] items-center justify-center px-4 py-12">
      <div className="dh-simple-card w-full max-w-md space-y-5 p-6 text-center sm:p-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#ffb454]">
            Something went wrong
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#f4f1f0]">
            This page couldn&apos;t load
          </h1>
          <p className="text-sm leading-relaxed text-[#a8a2a3]">
            Please try again or return to Learn to continue your practice.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              void router.invalidate();
              reset();
            }}
            className="dh-simple-btn dh-simple-btn-primary"
          >
            Try again
          </button>
          <Link to="/learn" className="dh-simple-btn dh-simple-btn-surface">
            Back to Learn
          </Link>
        </div>
      </div>
    </div>
  );
}

export function SimpleNotFound() {
  return (
    <div className="dh-simple flex min-h-[60dvh] items-center justify-center px-4 py-12">
      <div className="dh-simple-card w-full max-w-md space-y-5 p-6 text-center sm:p-8">
        <div className="space-y-2">
          <p className="dh-simple-tabular text-5xl font-extrabold text-[#f4f1f0]">404</p>
          <h1 className="text-xl font-bold text-[#f4f1f0]">Page not found</h1>
          <p className="text-sm leading-relaxed text-[#a8a2a3]">
            The page you&apos;re looking for doesn&apos;t exist or has been moved.
          </p>
        </div>

        <div className="flex justify-center pt-1">
          <Link to="/learn" className="dh-simple-btn dh-simple-btn-primary">
            Back to Learn
          </Link>
        </div>
      </div>
    </div>
  );
}
