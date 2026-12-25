import { type AddressInfo, createServer as createNetServer } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { resetConfig } from "./infrastructure/config/config.js";
import { start } from "./main.js";

async function allocateEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

describe("main.start process handler guards", () => {
  const originalEnv = { ...process.env };
  const started: Array<Awaited<ReturnType<typeof start>>> = [];

  afterEach(async () => {
    while (started.length > 0) {
      const instance = started.pop()!;
      instance.cleanup();
      for (const client of instance.wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => instance.wss.close(() => resolve()));
      await new Promise<void>((resolve) => instance.server.close(() => resolve()));
      await instance.container.shutdown();
    }
    process.env = { ...originalEnv };
    resetConfig();
    vi.restoreAllMocks();
  });

  it("replaces process shutdown listeners across multiple start() calls and handles non-Error rejections", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const [port1, port2] = await Promise.all([allocateEphemeralPort(), allocateEphemeralPort()]);

    process.env.NODE_ENV = "test";
    process.env.HOST = "127.0.0.1";
    process.env.PORT = String(port1);
    process.env.DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/agent_crud";
    process.env.GEMINI_API_KEY = "test-key";
    process.env.LANGFUSE_ENABLED = "false";
    process.env.LOG_FORMAT = "json";
    resetConfig();

    const baseSigterm = process.listenerCount("SIGTERM");
    const baseSigint = process.listenerCount("SIGINT");
    const baseUncaught = process.listenerCount("uncaughtException");
    const baseUnhandled = process.listenerCount("unhandledRejection");

    const first = await start();
    started.push(first);
    expect(process.listenerCount("SIGTERM")).toBe(baseSigterm + 1);
    expect(process.listenerCount("SIGINT")).toBe(baseSigint + 1);
    expect(process.listenerCount("uncaughtException")).toBe(baseUncaught + 1);
    expect(process.listenerCount("unhandledRejection")).toBe(baseUnhandled + 1);

    process.env.PORT = String(port2);
    resetConfig();
    const second = await start();
    started.push(second);
    // Listener counts must stay +1 rather than leaking duplicates
    expect(process.listenerCount("SIGTERM")).toBe(baseSigterm + 1);
    expect(process.listenerCount("SIGINT")).toBe(baseSigint + 1);
    expect(process.listenerCount("uncaughtException")).toBe(baseUncaught + 1);
    expect(process.listenerCount("unhandledRejection")).toBe(baseUnhandled + 1);

    // Invoke our registered unhandledRejection handler directly with a non-Error value
    const rejectionListeners = process.listeners("unhandledRejection");
    const ourHandler = rejectionListeners[rejectionListeners.length - 1] as (
      reason: unknown,
    ) => void;
    expect(() => ourHandler("plain string reason")).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("plain string reason"));

    // Cleaning up the superseded first instance must not unregister the second instance's handlers
    first.cleanup();
    expect(process.listenerCount("SIGTERM")).toBe(baseSigterm + 1);
    expect(process.listenerCount("SIGINT")).toBe(baseSigint + 1);

    // Cleanup on the active instance unregisters handlers cleanly
    second.cleanup();
    expect(process.listenerCount("SIGTERM")).toBe(baseSigterm);
    expect(process.listenerCount("SIGINT")).toBe(baseSigint);
    expect(process.listenerCount("uncaughtException")).toBe(baseUncaught);
    expect(process.listenerCount("unhandledRejection")).toBe(baseUnhandled);
  });

  it("enforces max concurrent WebSocket connection cap in verifyClient", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const port = await allocateEphemeralPort();
    process.env.NODE_ENV = "test";
    process.env.HOST = "127.0.0.1";
    process.env.PORT = String(port);
    process.env.DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/agent_crud";
    process.env.GEMINI_API_KEY = "test-key";
    process.env.LANGFUSE_ENABLED = "false";
    process.env.LOG_FORMAT = "json";
    resetConfig();

    const instance = await start({ maxWsConnections: 2 });
    started.push(instance);

    const openSocket = () =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/trpc`);
        ws.on("open", () => resolve(ws));
        ws.on("error", reject);
      });

    const ws1 = await openSocket();
    const ws2 = await openSocket();

    try {
      const rejectedStatus = await new Promise<number>((resolve, reject) => {
        const ws3 = new WebSocket(`ws://127.0.0.1:${port}/trpc`);
        ws3.on("error", () => {});
        ws3.on("unexpected-response", (_req, res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        ws3.on("open", () => {
          ws3.close();
          reject(new Error("WebSocket exceeded max concurrent cap"));
        });
      });
      expect(rejectedStatus).toBe(503);
    } finally {
      ws1.close();
      ws2.close();
    }
  });
});
