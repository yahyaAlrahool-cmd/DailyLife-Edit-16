import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import simpleTokensCss from "../styles/simple-tokens.css?url";
import simpleMotionCss from "../styles/simple-motion.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { AuthProvider } from "@/lib/auth";
import { isDevAuthBypassEnabled } from "@/lib/dev-auth";
import { globalActivityTracker } from "@/lib/simple/activity/tracker";
import { Toaster } from "@/components/ui/sonner";

const GOOGLE_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Tajawal:wght@400;500;700&display=swap";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0f0d0e] px-4 text-[#f4f1f0]">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-[#f4f1f0]">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-[#f4f1f0]">Page not found</h2>
        <p className="mt-2 text-sm text-[#a8a2a3]">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link to="/learn" className="dh-simple-btn dh-simple-btn-primary inline-flex">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0f0d0e] px-4 text-[#f4f1f0]">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-[#f4f1f0]">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-[#a8a2a3]">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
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

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Daily Hour — English practice" },
      {
        name: "description",
        content:
          "Focused daily English practice through listening, reading, words, speaking and writing.",
      },
      { property: "og:title", content: "Daily Hour — English practice" },
      {
        property: "og:description",
        content:
          "Focused daily English practice through listening, reading, words, speaking and writing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
      { rel: "preload", as: "style", href: GOOGLE_FONTS_HREF },
      { rel: "stylesheet", href: GOOGLE_FONTS_HREF },
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: simpleTokensCss },
      { rel: "stylesheet", href: simpleMotionCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
    ].filter((l) => Boolean(l.href)),
    styles: [
      {
        children:
          "html,body{background-color:#0f0d0e;color:#f4f1f0;margin:0;padding:0;min-height:100%;}",
      },
    ],
  }),
  pendingComponent: SimplePendingFallback,
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className="dark"
      style={{ backgroundColor: "#0f0d0e", color: "#f4f1f0", colorScheme: "dark" }}
    >
      <head>
        <HeadContent />
      </head>
      <body style={{ backgroundColor: "#0f0d0e", color: "#f4f1f0" }}>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const AUTH_PAGES = ["/auth", "/forgot-password", "/reset-password"];

let cacheCleanupRan = false;

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const path = useRouterState({
    select: (s) => s.location.pathname,
  });

  const isFullscreenRoute =
    path.startsWith("/learn/session") || AUTH_PAGES.some((p) => path.startsWith(p));

  // One-time cleanup on app start to remove any stale Service Workers and CacheStorage entries
  useEffect(() => {
    if (cacheCleanupRan || typeof window === "undefined") return;
    cacheCleanupRan = true;
    try {
      if (
        "serviceWorker" in navigator &&
        typeof navigator.serviceWorker.getRegistrations === "function"
      ) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
      }
      if ("caches" in window && typeof window.caches.keys === "function") {
        void window.caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  // Track study routes & active time globally (pauses automatically when hidden or idle >30s)
  useEffect(() => {
    globalActivityTracker.start(path);
    return () => {
      globalActivityTracker.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    globalActivityTracker.onRouteChange(path);
  }, [path]);

  // Simple Mode is dark-only
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {isFullscreenRoute ? (
          <Outlet />
        ) : (
          <SimpleShell>
            <Outlet />
          </SimpleShell>
        )}
        {isDevAuthBypassEnabled() &&
          !path.startsWith("/learn/session") &&
          !path.startsWith("/grammar/stage") &&
          !path.startsWith("/grammar/rule") && (
            <div
              role="status"
              aria-label="Development mode notice"
              className="pointer-events-none fixed right-16 top-3 z-30 rounded-md border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 font-mono text-[11px] font-medium text-[#2fd37a] lg:right-3"
            >
              DEV MODE: auth bypassed, mock data only
            </div>
          )}
        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}
