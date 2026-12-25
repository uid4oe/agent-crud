import { TRPCClientError } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLazyDemoLink, type DemoLinkModule, resolveWebSocketUrl } from "./trpc";

describe("resolveWebSocketUrl", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("converts http: and https: URLs into ws: and wss: WebSocket URLs", () => {
    expect(resolveWebSocketUrl("http://localhost:3000/trpc")).toBe("ws://localhost:3000/trpc");
    expect(resolveWebSocketUrl("https://api.example.com/trpc")).toBe("wss://api.example.com/trpc");
    expect(resolveWebSocketUrl("http://127.0.0.1:4000/trpc?v=1")).toBe(
      "ws://127.0.0.1:4000/trpc?v=1",
    );
  });

  it("resolves relative /trpc URLs against explicit origin, window.location.origin, or localhost fallback", () => {
    expect(resolveWebSocketUrl("/trpc", "https://workspace.example.com")).toBe(
      "wss://workspace.example.com/trpc",
    );
    expect(resolveWebSocketUrl("/trpc", "http://localhost:8080")).toBe("ws://localhost:8080/trpc");
    expect(resolveWebSocketUrl("/trpc")).toBe("ws://localhost:3000/trpc");

    globalThis.window = {
      location: { origin: "https://hosted.example.com" },
    } as unknown as Window & typeof globalThis;
    expect(resolveWebSocketUrl("/trpc")).toBe("wss://hosted.example.com/trpc");
  });
});

describe("createLazyDemoLink", () => {
  const sampleOpArgs = {
    op: {
      id: 1,
      type: "query" as const,
      path: "task.list",
      input: undefined,
      context: {},
      signal: undefined,
    },
    next: () => {
      throw new Error("Terminating link should not call next");
    },
  };

  it("does not subscribe or emit when unsubscribed before the lazy module resolves", async () => {
    let resolveModule!: (mod: DemoLinkModule) => void;
    const loader = vi.fn(
      () =>
        new Promise<DemoLinkModule>((resolve) => {
          resolveModule = resolve;
        }),
    );
    const innerCalled = vi.fn();

    const opLink = createLazyDemoLink(false, loader)({});
    const onNext = vi.fn();
    const onError = vi.fn();
    const onComplete = vi.fn();

    const sub = opLink(sampleOpArgs).subscribe({
      next: onNext,
      error: onError,
      complete: onComplete,
    });
    sub.unsubscribe();

    resolveModule({
      createDemoLink: () => () => () => {
        innerCalled();
        return observable((observer) => {
          observer.next({ result: { type: "data", data: [] } });
          observer.complete();
        });
      },
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(loader).toHaveBeenCalledTimes(1);
    expect(innerCalled).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("forwards unsubscribe to the active inner subscription once loaded", async () => {
    const innerUnsubscribe = vi.fn();
    let resolveSubscribed!: () => void;
    const subscribed = new Promise<void>((resolve) => {
      resolveSubscribed = resolve;
    });

    const loader = vi.fn(
      async (): Promise<DemoLinkModule> => ({
        createDemoLink: () => () => () =>
          observable(() => {
            resolveSubscribed();
            return () => {
              innerUnsubscribe();
            };
          }),
      }),
    );

    const opLink = createLazyDemoLink(false, loader)({});
    const sub = opLink(sampleOpArgs).subscribe({});

    await subscribed;

    sub.unsubscribe();
    expect(innerUnsubscribe).toHaveBeenCalledTimes(1);
  });

  it("surfaces loader errors as TRPCClientError, resets cache for retry, and suppresses errors after unsubscribe", async () => {
    let attempt = 0;
    const loader = vi.fn(async (): Promise<DemoLinkModule> => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error("Chunk load failed");
      }
      return {
        createDemoLink: () => () => () =>
          observable((observer) => {
            observer.next({ result: { type: "data", data: { ok: true } } });
            observer.complete();
          }),
      };
    });

    const opLink = createLazyDemoLink(false, loader)({});

    // First call fails and forwards TRPCClientError
    const firstErr = await new Promise<unknown>((resolve) => {
      opLink(sampleOpArgs).subscribe({
        error: (err) => resolve(err),
      });
    });
    expect(firstErr).toBeInstanceOf(TRPCClientError);
    expect((firstErr as Error).message).toContain("Chunk load failed");

    // Second call retries fresh because failed module promise was cleared
    const secondResult = await new Promise<unknown>((resolve, reject) => {
      opLink(sampleOpArgs).subscribe({
        next: (envelope) => resolve(envelope.result),
        error: reject,
      });
    });
    expect(secondResult).toEqual({ type: "data", data: { ok: true } });
    expect(loader).toHaveBeenCalledTimes(2);

    // Unsubscribing before a rejecting loader settles suppresses observer.error
    let rejectPending!: (err: Error) => void;
    const failingLoader = vi.fn(
      () =>
        new Promise<DemoLinkModule>((_resolve, reject) => {
          rejectPending = reject;
        }),
    );
    const onError = vi.fn();
    const sub = createLazyDemoLink(
      false,
      failingLoader,
    )({})(sampleOpArgs).subscribe({
      error: onError,
    });
    sub.unsubscribe();
    rejectPending(new Error("Late failure"));

    await Promise.resolve();
    await Promise.resolve();
    expect(onError).not.toHaveBeenCalled();
  });

  it("handles eager preload failures silently until an operation executes", async () => {
    const loader = vi.fn(async (): Promise<DemoLinkModule> => {
      throw new Error("Offline chunk error");
    });

    const opLink = createLazyDemoLink(true, loader)({});
    await Promise.resolve();
    await Promise.resolve();

    const receivedErr = await new Promise<unknown>((resolve) => {
      opLink(sampleOpArgs).subscribe({
        error: (err) => resolve(err),
      });
    });
    expect(receivedErr).toBeInstanceOf(TRPCClientError);
    expect((receivedErr as Error).message).toContain("Offline chunk error");
  });
});
