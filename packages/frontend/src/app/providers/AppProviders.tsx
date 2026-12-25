import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef } from "react";
import { ErrorBoundary } from "../../components/feedback/ErrorBoundary";
import { ToastContainer } from "../../components/feedback/ToastContainer";
import { env } from "../../config";
import {
  subscribeDemoStoreExternalSync,
  subscribeDemoStoreStorageError,
} from "../../demo/demo-store";
import { trpc, trpcClient } from "../../lib/trpc";
import { ToastProvider, useToast } from "./ToastProvider";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60, // 1 minute
      retry: 1,
    },
  },
});

const STORAGE_ERROR_TOAST_COOLDOWN_MS = 10_000;

function DemoStoreBridge() {
  const { addToast } = useToast();
  const lastStorageErrorAtRef = useRef(0);

  useEffect(() => {
    if (!env.DEMO_MODE) return;

    const unsubscribeSync = subscribeDemoStoreExternalSync(() => {
      void queryClient.invalidateQueries();
    });

    const unsubscribeStorageError = subscribeDemoStoreStorageError(() => {
      const now = Date.now();
      if (now - lastStorageErrorAtRef.current < STORAGE_ERROR_TOAST_COOLDOWN_MS) {
        return;
      }
      lastStorageErrorAtRef.current = now;
      addToast(
        "Browser storage is full or unavailable. Changes stay in memory for this session.",
        "error",
      );
    });

    return () => {
      unsubscribeSync();
      unsubscribeStorageError();
    };
  }, [addToast]);

  return null;
}

interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  return (
    <ErrorBoundary>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <DemoStoreBridge />
            {children}
            <ToastContainer />
          </ToastProvider>
        </QueryClientProvider>
      </trpc.Provider>
    </ErrorBoundary>
  );
}
