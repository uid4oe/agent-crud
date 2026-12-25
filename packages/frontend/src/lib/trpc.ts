import {
  createWSClient,
  httpBatchLink,
  splitLink,
  TRPCClientError,
  type TRPCLink,
  wsLink,
} from "@trpc/client";
import { createTRPCReact } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "backend";
import { env } from "../config/env";

export const trpc = createTRPCReact<AppRouter>();

/**
 * Resolve an absolute or relative tRPC HTTP URL (such as "/trpc" behind nginx)
 * into a valid `ws:` / `wss:` WebSocket URL.
 */
export function resolveWebSocketUrl(httpUrl: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  const resolved = new URL(httpUrl, base);
  resolved.protocol = resolved.protocol === "https:" ? "wss:" : "ws:";
  return resolved.toString();
}

export interface DemoLinkModule {
  createDemoLink: () => TRPCLink<AppRouter>;
}

export function createLazyDemoLink(
  eager = false,
  loadDemoLinkModule: () => Promise<DemoLinkModule> = () => import("../demo/demo-link"),
): TRPCLink<AppRouter> {
  let demoOpLinkPromise: Promise<ReturnType<TRPCLink<AppRouter>>> | null = null;

  return (runtime) => {
    const loadDemoOpLink = () => {
      if (!demoOpLinkPromise) {
        demoOpLinkPromise = loadDemoLinkModule()
          .then(({ createDemoLink }) => createDemoLink()(runtime))
          .catch((err: unknown) => {
            demoOpLinkPromise = null;
            throw err;
          });
      }
      return demoOpLinkPromise;
    };

    if (eager) {
      void loadDemoOpLink().catch(() => {
        // Surface load failures when an operation runs
      });
    }

    return (args) =>
      observable((observer) => {
        let unsubscribed = false;
        let innerSub: { unsubscribe: () => void } | null = null;

        void loadDemoOpLink()
          .then((demoOpLink) => {
            if (unsubscribed) return;
            innerSub = demoOpLink(args).subscribe({
              next: (value) => observer.next(value),
              error: (err) => observer.error(err),
              complete: () => observer.complete(),
            });
          })
          .catch((err: unknown) => {
            if (unsubscribed) return;
            observer.error(
              TRPCClientError.from(err instanceof Error ? err : new Error(String(err))),
            );
          });

        return () => {
          unsubscribed = true;
          innerSub?.unsubscribe();
          innerSub = null;
        };
      });
  };
}

function createClientLinks(): TRPCLink<AppRouter>[] {
  // Compile-time branch lets static demo builds tree-shake WebSocket and HTTP links completely
  if (import.meta.env.VITE_DEMO_MODE === "true") {
    return [createLazyDemoLink(true)];
  }

  if (env.DEMO_MODE) {
    return [createLazyDemoLink()];
  }

  const wsClient = createWSClient({
    url: resolveWebSocketUrl(env.API_URL),
    retryDelayMs: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30_000),
  });

  return [
    splitLink({
      condition: (op) => op.type === "subscription",
      true: wsLink({
        client: wsClient,
      }),
      false: httpBatchLink({
        url: env.API_URL,
      }),
    }),
  ];
}

export const trpcClient = trpc.createClient({
  links: createClientLinks(),
});
