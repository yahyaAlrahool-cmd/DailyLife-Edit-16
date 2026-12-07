import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { SimplePendingFallback } from "@/components/simple/SimplePendingFallback";
import { SimpleNotFound, SimpleRouteError } from "@/components/simple/SimpleRouteError";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { safeCancelSynth } from "@/lib/simple/audio/safe-start";
import { stopAllSpeechRecognition } from "@/lib/simple/useSpeechRecognition";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultPendingMs: 150,
    defaultPendingMinMs: 0,
    defaultPendingComponent: SimplePendingFallback,
    defaultErrorComponent: SimpleRouteError,
    defaultNotFoundComponent: SimpleNotFound,
  });

  router.subscribe("onBeforeNavigate", ({ fromLocation, toLocation, pathChanged }) => {
    if (!fromLocation || !toLocation) return;
    if (!pathChanged && fromLocation.pathname === toLocation.pathname) return;
    audioManager.stop();
    stopAllSpeechRecognition();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      safeCancelSynth(window.speechSynthesis as never);
    }
  });

  return router;
};
